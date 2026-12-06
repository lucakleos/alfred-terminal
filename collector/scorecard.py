"""Weekly model scorecard (S6): what each forecast model called on the 40 watchlist stocks last week, and how it went.

Reads the per-stock outlook files the outlook robot writes (site/data/outlook/<SYM>.json: each model's recent
next-session calls with the move that followed, the council's votes and the closes) and writes one small file per
week to site/data/scorecard/<Monday>.json plus an index. Runs after the outlook robot; costs no network calls.

Next-session calls: a model "calls" a session when its opinion is clear enough to count as up or down (the same rule as
on the outlook pages). Right = the session (open to close) moved the way it said. The week view: the calls each model
made for the whole next week on the evening before the week began (saved by this robot), graded close to close.
"""
import datetime as dt
import math

from common import DATA, cache_get, cache_put, iso, read_json, write_json

OUT = DATA / "scorecard"
BULL, BEAR = {"allUp", "mostUp"}, {"allDown", "mostDown"}


def _d(s):
    return dt.date.fromisoformat(s)


def _monday(d):
    return d - dt.timedelta(days=d.weekday())


def _sign(x):
    return 1 if x > 0 else -1 if x < 0 else 0


def _verdict(right, calls):
    if calls < 12:
        return "few", "Too few calls to judge"
    hit, se = right / calls, math.sqrt(0.25 / calls)
    if hit - 0.5 > 2 * se:
        return "good", "Clearly better than a coin this week"
    if 0.5 - hit > 2 * se:
        return "bad", "Clearly worse than a coin this week"
    return "luck", "Within what luck alone gives"


def run():
    errors = {}
    stocks = {}
    for f in sorted((DATA / "outlook").glob("*.json")):
        d = read_json(f, {}) or {}
        if d.get("t") and d.get("target"):
            stocks[d["t"]] = d
    if not stocks:
        return {"_all": "no per-stock outlook files yet"}
    last = max(s["target"].get("lastBar") or "" for s in stocks.values())
    if not last:
        return {"_all": "no last bar"}
    meta = read_json(DATA / "outlook.json", {}) or {}
    names = {m["id"]: {"name": m.get("name"), "style": m.get("style")} for m in (meta.get("models") or []) + (meta.get("published") or [])}
    names.setdefault("quant", {"name": "Quant", "style": "Learns from all the others"})
    names.setdefault("chronos", {"name": "Chronos", "style": "Pretrained forecaster"})

    # ---- remember this weekend's calls for the coming week, to grade them when the week is over
    wk = cache_get("sc_weekcalls", {}) or {}
    nxt = meta.get("session")
    if nxt and _monday(_d(nxt)) > _monday(_d(last)):          # between two weeks: the next session starts a new week
        key = _monday(_d(nxt)).isoformat()
        if key not in wk:
            snap = {}
            for t, s in stocks.items():
                T = s["target"]
                if T.get("lastBar") != last:
                    continue
                views = {k: (m.get("hz") or {}).get("week", {}).get("view", 0) for k, m in (T.get("models") or {}).items()}
                b = ((T.get("hz") or {}).get("week") or {}).get("bucket")
                snap[t] = {"from": last, "close": T.get("prevClose"), "v": {k: v for k, v in views.items() if v}, "council": 1 if b in BULL else -1 if b in BEAR else 0}
            wk[key] = snap
        cutk = (_monday(_d(last)) - dt.timedelta(days=120)).isoformat()
        wk = {k: v for k, v in wk.items() if k >= cutk}
        cache_put("sc_weekcalls", wk)

    # ---- the latest finished week: its last session is the latest bar and the next session is in a later week
    lastd = _d(last)
    if nxt and _monday(_d(nxt)) > _monday(lastd):
        mon = _monday(lastd)
    else:
        mon = _monday(lastd) - dt.timedelta(days=7)
    fri = mon + dt.timedelta(days=4)
    lo, hi = mon.isoformat(), fri.isoformat()
    path = OUT / f"{lo}.json"
    old = read_json(path, {}) or {}

    # raw calls: model -> stock -> {date: [view, move]}; merged with what an earlier run saw (calls never disappear)
    raw = old.get("raw") or {}
    sessions = set(old.get("sessions") or [])
    rets = {}
    for t, s in stocks.items():
        T = s["target"]
        for k, m in (T.get("models") or {}).items():
            for d, v, r in m.get("dots") or []:
                if lo <= d <= hi and r is not None and v:
                    raw.setdefault(k, {}).setdefault(t, {})[d] = [int(v), r]
                    sessions.add(d)
        for row in T.get("history") or []:      # [date, ups, downs, quant p, move, bucket]
            d, mv, bk = row[0], row[4], row[5]
            if lo <= d <= hi and mv is not None:
                sessions.add(d)
                rets.setdefault(t, {})[d] = mv
                v = 1 if bk in BULL else -1 if bk in BEAR else 0
                if v:
                    raw.setdefault("council", {}).setdefault(t, {})[d] = [v, mv]
    if not raw:
        return {"_all": f"no calls found for the week of {lo}"}
    for t, x in (old.get("rets") or {}).items():
        for d, mv in x.items():
            rets.setdefault(t, {}).setdefault(d, mv)

    def score(cells):
        n = sum(1 for v, r in cells if _sign(r) != 0)
        ok = sum(1 for v, r in cells if _sign(r) == v)
        follow = sum(v * r for v, r in cells)
        return ok, n, follow

    models = []
    for k, per in raw.items():
        cells = [c for t in per for c in per[t].values()]
        ok, n, follow = score(cells)
        by = []
        for t, dd in per.items():
            o, nn, fo = score(list(dd.values()))
            by.append([t, o, nn, round(fo * 100, 2)])
        by.sort(key=lambda x: (x[1] - (x[2] - x[1]), x[3]), reverse=True)
        # long-run hit rate of this model on these stocks (walk-forward test over ~7 years), weighted by calls
        num = den = 0.0
        for t, s in stocks.items():
            if k == "council":   # the council's record: how often "most models up / down" sessions went that way
                for b, x in (s["target"].get("buckets") or {}).items():
                    if b in BULL | BEAR and x.get("n") and x.get("upRate") is not None:
                        num += x["n"] * (x["upRate"] if b in BULL else 1 - x["upRate"])
                        den += x["n"]
                continue
            m = ((s["target"].get("models") or {}).get(k) or {}).get("stats") or {}
            if m.get("hit") is not None and m.get("calls"):
                num += m["hit"] * m["calls"]
                den += m["calls"]
        v, vtxt = _verdict(ok, n)
        models.append({"id": k, "name": "Council (majority of our models)" if k == "council" else (names.get(k) or {}).get("name") or k,
                       "style": "" if k == "council" else (names.get(k) or {}).get("style") or "",
                       "calls": n, "right": ok, "hit": round(ok / n, 3) if n else None, "longHit": round(num / den, 3) if den else None,
                       "followPct": round(follow * 100, 2), "perCall": round(follow / n * 100, 3) if n else None,
                       "up": sum(1 for vv, r in cells if vv > 0), "down": sum(1 for vv, r in cells if vv < 0),
                       "verdict": v, "verdictText": vtxt, "best": by[:3], "worst": [x for x in by[::-1] if x[2]][:3],
                       "cells": {t: [o, nn] for t, o, nn, _ in by}})
    models.sort(key=lambda m: (m["id"] != "council", -(m["hit"] or 0), -m["calls"]))

    # ---- the week view, graded close to close (only for weeks whose calls this robot saved the weekend before)
    week = None
    snap = wk.get(lo)
    if snap:
        res = {}
        for t, x in snap.items():
            closes = dict((stocks.get(t) or {}).get("target", {}).get("closes") or [])
            end = max((d for d in closes if d <= hi), default=None)
            if end and end >= lo and x.get("close"):
                res[t] = closes[end] / x["close"] - 1
        cnt = {}
        for t, x in snap.items():
            if t not in res:
                continue
            for k, v in list(x["v"].items()) + ([("council", x["council"])] if x.get("council") else []):
                c = cnt.setdefault(k, [0, 0])
                c[1] += 1
                c[0] += int(_sign(res[t]) == v)
        week = {"from": next(iter(snap.values()))["from"], "moves": {t: round(r, 4) for t, r in res.items()},
                "models": {k: {"right": c[0], "calls": c[1]} for k, c in cnt.items()}}

    stock_rows = {}
    for t in stocks:
        dd = rets.get(t) or {}
        wkmove = None
        closes = dict(stocks[t]["target"].get("closes") or [])
        before = max((d for d in closes if d < lo), default=None)
        end = max((d for d in closes if d <= hi), default=None)
        if before and end and end >= lo:
            wkmove = round(closes[end] / closes[before] - 1, 4)
        cr = (raw.get("council") or {}).get(t) or {}
        stock_rows[t] = {"week": wkmove, "days": {d: round(r, 4) for d, r in sorted(dd.items())},
                         "council": [sum(1 for v, r in cr.values() if _sign(r) == v), sum(1 for v, r in cr.values() if _sign(r))]}

    tot = [m for m in models if m["id"] != "council"]
    calls = sum(m["calls"] for m in tot)
    right = sum(m["right"] for m in tot)
    out = {"generated": iso(), "week": lo, "to": hi, "sessions": sorted(sessions), "complete": len(sessions) >= 4,
           "models": models, "stocks": stock_rows, "weekView": week,
           "total": {"calls": calls, "right": right, "hit": round(right / calls, 3) if calls else None},
           "raw": raw, "rets": {t: {d: r for d, r in x.items()} for t, x in rets.items()}}
    OUT.mkdir(parents=True, exist_ok=True)
    write_json(path, out)
    # index of all weeks (newest first)
    idx = []
    for f in sorted(OUT.glob("20*.json"), reverse=True):
        x = read_json(f, {}) or {}
        if not x.get("week"):
            continue
        council = next((m for m in x.get("models", []) if m["id"] == "council"), None)
        best = next((m for m in x.get("models", []) if m["id"] != "council" and m["calls"] >= 12), None)
        idx.append({"week": x["week"], "to": x.get("to"), "calls": x["total"]["calls"], "hit": x["total"]["hit"],
                    "council": [council["right"], council["calls"]] if council else None,
                    "best": [best["id"], best["name"], best["hit"]] if best else None})
    write_json(OUT / "index.json", {"generated": iso(), "weeks": idx})
    print(f"  scorecard: week of {lo}, {calls} calls, hit {out['total']['hit']}, {len(idx)} weeks archived", flush=True)
    return errors
