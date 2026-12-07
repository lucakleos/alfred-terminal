"""Session outlook for the 41 watchlist stocks: the same 17 models + Quant as for SPY and QQQ, run on each stock's own
prices, plus stock-only extras: earnings days (from SEC filings), an earnings multiplier in the Range model, a big-move
forecast and a 10% drop forecast (instead of 5%).

Called from outlook.run after the index funds. Runs only when there is a new closing bar (the morning robot run reuses
the evening's result). The models for the 41 stocks run in parallel on the robot's CPU cores.

Output: site/data/outlook_stocks.json (one line per stock + how each model did across all 41) and
site/data/outlook/<SYM>.json (the full detail for one stock, same shape as a target in outlook.json).
Robot memory (state/cache): oh_stk (10 years of daily bars, fetched monthly), oh_earn (earnings report days),
oh_chronos_stk (Chronos forecasts for the stocks).
"""
import datetime as dt
import math
import multiprocessing as mp
import os
import time
import traceback
from types import SimpleNamespace

import numpy as np
import pandas as pd

import outlook as O
from common import DATA, SEC_UA, cache_get, cache_put, get, iso, read_json, safe_name, sec_get, today, write_json
from config import WATCHLIST, sec_symbol

VERSION = 3             # bump when the stock models change, so the next run recomputes even without a new bar
STK_START = "2014-01-01"
MIN_ROWS = O.WARM + 300   # sessions needed (about 3 years); younger stocks (USAR, listed March 2025) wait until they have them
CHRONOS_ROWS = 750      # Chronos is replayed on the last ~3 years per stock (CPU time on the free robot)
CHRONOS_BUDGET = 420    # seconds per run for all stocks together; the rest continues next run
EARN_FROM = "2014-01-01"


# ---------------------------------------------------------------- prices
def _merge(base_rows, recent_rows):
    """10-year base (monthly) + recent bars (daily robot). If a split happened in between, the older part is rescaled."""
    if not base_rows:
        return list(recent_rows or [])
    if not recent_rows:
        return list(base_rows)
    rec = {r[0]: r for r in recent_rows}
    common_days = [r[0] for r in base_rows if r[0] in rec]
    ratio = 1.0
    if common_days:
        d = common_days[-1]
        b = next(r for r in reversed(base_rows) if r[0] == d)
        if b[4] and rec[d][4]:
            ratio = rec[d][4] / b[4]
    out = []
    first_recent = recent_rows[0][0]
    for r in base_rows:
        if r[0] >= first_recent:
            break
        if abs(ratio - 1) > 0.02:   # different scale (a split): bring the old part to today's scale
            out.append([r[0], r[1] * ratio, r[2] * ratio, r[3] * ratio, r[4] * ratio, int(r[5] / ratio)])
        else:
            out.append(r)
    return out + [list(r) for r in recent_rows]


def stock_history(errors):
    base = cache_get("oh_stk", {}) or {}
    bars = cache_get("bars", {}) or {}
    month, changed = today().strftime("%Y-%m"), False
    H = {}
    for sym, _, _ in WATCHLIST:
        b = base.get(sym)
        if not b or b.get("month") != month:
            try:
                rows = O.nasdaq_hist(sym, "stocks", STK_START)
                if len(rows) >= 300:
                    base[sym], changed = {"month": month, "rows": rows}, True
                else:
                    errors[f"stk {sym}"] = f"only {len(rows)} rows from Nasdaq"
            except Exception as e:
                errors[f"stk {sym}"] = str(e)[:80]
        rows = _merge((base.get(sym) or {}).get("rows") or [], bars.get(sym) or [])
        if rows:
            H[sym] = rows
    if changed:
        cache_put("oh_stk", base)
    return H


# ---------------------------------------------------------------- earnings days
def _sec_days(page, since):
    """From one block of SEC filings: days with an 8-K item 2.02 (results of operations) and 10-Q/10-K filing days."""
    n = len(page.get("accessionNumber") or [])
    items = page.get("items") or [""] * n
    e8, q = set(), set()
    for i in range(n):
        d, form = page["filingDate"][i], page["form"][i]
        if d < since:
            continue
        if form == "8-K" and "2.02" in (items[i] or ""):
            e8.add(d)
        elif form in ("10-Q", "10-K"):
            q.add(d)
    return e8, q


# Companies whose SEC id changed when they re-incorporated: their older reports sit under the old id.
# The name check guards against a wrong id pulling in another company's filings.
OLD_CIKS = {"XOM": [("0000034088", "exxon")], "AVGO": [("0001649338", "broadcom")]}


def _fts_202(cik, start, name=None):
    """Days with an 8-K item 2.02 from SEC full-text search (reaches back to 2001, unlike the per-company pages for big filers)."""
    ck, out, seen = str(cik).zfill(10), set(), set()
    for frm in range(0, 1500, 100):
        j = get("https://efts.sec.gov/LATEST/search-index",
                params={"q": '"Results of Operations and Financial Condition"', "dateRange": "custom", "startdt": start, "enddt": today().isoformat(),
                        "forms": "8-K", "ciks": ck, "from": frm}, headers={"User-Agent": SEC_UA}, host_gap=0.35, tries=2)
        hh = ((j or {}).get("hits") or {}).get("hits") or []
        for h in hh:
            s = h.get("_source") or {}
            a = s.get("adsh") or (h.get("_id") or "").split(":")[0]
            if a in seen or ck not in (s.get("ciks") or []):
                continue
            if name and not any(name in str(x).lower() for x in (s.get("display_names") or [])):
                continue
            seen.add(a)
            if any(str(i).startswith("2.02") for i in (s.get("items") or [])) and s.get("file_date"):
                out.add(s["file_date"])
        if len(hh) < 100:
            break
    return out


def _xbrl_q(cik, name=None):
    """10-Q/10-K filing days from the company's XBRL cover-page facts (one small file, back to ~2009)."""
    try:
        j = sec_get(f"https://data.sec.gov/api/xbrl/companyconcept/CIK{str(cik).zfill(10)}/dei/EntityCommonStockSharesOutstanding.json")
    except Exception:   # some filers have no such fact: the submissions pages still give their 10-Q/10-K days
        return set()
    if name and name not in str((j or {}).get("entityName") or "").lower():
        return set()
    out = set()
    for rows in ((j or {}).get("units") or {}).values():
        for r in rows:
            if r.get("form") in ("10-Q", "10-K") and r.get("filed"):
                out.add(r["filed"])
    return out


def pick_reports(e8, q):
    """One report day per quarter: the last 8-K item 2.02 within 75 days before each 10-Q/10-K (the 10-Q/10-K day itself when
    there is none, e.g. Berkshire releases results with the 10-Q). This drops other 2.02 filings such as delivery numbers or
    pre-announcements. Plus the newest release whose 10-Q is not out yet."""
    D = dt.date.fromisoformat
    e8, q = sorted(set(e8)), sorted(set(q))
    if not q:
        return e8
    out, used = set(), set()
    for qd in q:
        prior = [d for d in e8 if 0 <= (D(qd) - D(d)).days <= 75 and d not in used]
        pick = prior[-1] if prior else qd   # no fresh release before it: the 10-Q/10-K was the news
        used.add(pick)
        out.add(pick)
    tail = [d for d in e8 if (D(d) - D(q[-1])).days > 75]
    if tail:
        out.add(tail[-1])
    return sorted(out)


def earnings_days(errors):
    """Report days per stock. Older SEC pages are read once; the recent block is re-read weekly.
    Once per stock, full-text search and XBRL facts fill what the per-company pages miss (big filers like JPM or XOM)."""
    st = cache_get("oh_earn", {}) or {}
    cm = cache_get("cik_map", {}) or {}
    now = time.time()
    for sym, _, _ in WATCHLIST:
        e = st.get(sym) or {}
        cik = cm.get(sec_symbol(sym))
        if not cik:
            errors[f"earn {sym}"] = "no SEC id"
            continue
        want = [(cik, None)] + OLD_CIKS.get(sym, [])
        if e.get("full") and (not e.get("filled") or (e.get("fillciks") or [cik]) != [c for c, _ in want]):
            try:
                e8f, qxf = set(), set()
                for c, nm in want:
                    e8f |= _fts_202(c, EARN_FROM, nm)
                    qxf |= _xbrl_q(c, nm)
                e["e8fts"], e["qx"], e["fillciks"] = sorted(e8f), sorted(qxf), [c for c, _ in want]
                e["filled"] = bool(e["e8fts"] or e["qx"])   # nothing at all: try again next run
                e["e8"] = sorted(set(e.get("e8") or []) | set(e["e8fts"]))
                e["q"] = sorted(set(e.get("q") or []) | set(d for d in e["qx"] if d >= EARN_FROM))
                st[sym] = e
            except Exception as ex:
                errors[f"earn fill {sym}"] = f"{type(ex).__name__}: {str(ex)[:80]}"
        if e.get("at") and now - e["at"] < 6.5 * 86400:
            continue
        try:
            s = sec_get(f"https://data.sec.gov/submissions/CIK{cik}.json")
            e8, q = _sec_days(s["filings"]["recent"], EARN_FROM)
            e8 |= set(e.get("e8old") or []) | set(e.get("e8fts") or [])
            q |= set(e.get("qold") or []) | set(d for d in (e.get("qx") or []) if d >= EARN_FROM)
            if not e.get("full"):   # first time: older pages back to 2014 (big filers like JPM have many)
                old8, oldq = set(), set()
                for f in (s["filings"].get("files") or [])[:25]:
                    if (f.get("filingTo") or "") < EARN_FROM:
                        continue
                    a, b = _sec_days(sec_get(f"https://data.sec.gov/submissions/{f['name']}"), EARN_FROM)
                    old8 |= a
                    oldq |= b
                e["e8old"], e["qold"], e["full"] = sorted(old8), sorted(oldq), True
                e8 |= old8
                q |= oldq
            e.update({"at": now, "e8": sorted(e8), "q": sorted(q)})
            st[sym] = e
        except Exception as ex:
            errors[f"earn {sym}"] = f"{type(ex).__name__}: {str(ex)[:80]}"
    cache_put("oh_earn", st)
    return st


def reaction_sessions(report_days, idx, v):
    """The session that reacted to each report: the report day's session or the next one, whichever traded more
    vs its 20-day average (a report after the close moves the next session, one before the open moves the same day)."""
    pos = {d: i for i, d in enumerate(idx)}
    rel = (v / v.rolling(20, min_periods=5).mean().shift(1)).values
    out = []
    for d in sorted(set(report_days)):
        i = int(np.searchsorted(np.array(idx), d))
        if i >= len(idx):
            continue
        j = i + 1 if i + 1 < len(idx) else None
        a, b = rel[i], rel[j] if j is not None else np.nan
        k = j if (j is not None and np.nan_to_num(b) > np.nan_to_num(a)) else i
        if not out or pos[out[-1]] < k - 3:   # one reaction per report (8-K and 10-Q close together count once)
            out.append(idx[k])
    return out


def _sessions_until(last, target, cap=80):
    """How many sessions after `last` the session `target` is (1 = the next session)."""
    d, k = last, 0
    while k < cap:
        d = O.next_trading_day(d)
        k += 1
        if d >= target:
            return k, d
    return None, None


def upcoming(sym, ext, react, last_bar):
    """Next earnings report: from the Nasdaq/Zacks calendar if known, otherwise estimated from the usual gap."""
    nx = ((ext.get(sym) or {}).get("next") or {})
    d, when, est = nx.get("date"), (nx.get("when") or "").strip(), False
    if not d and len(react) >= 4:
        gaps = [(dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days for a, b in zip(react[-5:], react[-4:])]
        d, est, when = (dt.date.fromisoformat(react[-1]) + dt.timedelta(days=int(np.median(gaps)))).isoformat(), True, ""
    if not d:
        return {"date": None}
    day_before = (dt.date.fromisoformat(d) - dt.timedelta(days=1)).isoformat()
    first = O.next_trading_day(day_before)          # the report day, or the next trading day if it is a holiday/weekend
    sess = O.next_trading_day(d) if "after" in when.lower() else first   # after the close -> the next session reacts
    if sess <= last_bar:
        return {"date": None}
    k, _ = _sessions_until(last_bar, sess)
    return {"date": d, "when": when if when and "not" not in when.lower() else "", "est": est, "k": k, "session": sess,
            "quarter": nx.get("quarter"), "eps": nx.get("eps")}


def reactions_table(f, react, ext_hist):
    """Every past earnings reaction: gap at the open, the session, the whole day, volume vs normal."""
    c, o, v = f["c"], f["o"], f["v"].replace(0, np.nan)
    r = np.log(c).diff()
    typ = r.abs().rolling(20).mean().shift(1)
    v20 = v.rolling(20).mean().shift(1)
    idx = list(f.index)
    pos = {d: i for i, d in enumerate(idx)}
    hist = {h.get("date"): h for h in ext_hist or [] if h.get("date")}
    rows = []
    for d in react:
        i = pos.get(d)
        if i is None or i == 0 or np.isnan(c.iloc[i - 1]):
            continue
        pc_, day = c.iloc[i - 1], c.iloc[i] / c.iloc[i - 1] - 1
        sur = None
        for hd, h in hist.items():   # Zacks surprise for the report behind this reaction (report day = this or the previous day)
            if hd in (d, idx[i - 1]):
                sur = h.get("surprise")
        rows.append({"d": d, "gap": O.R(o.iloc[i] / pc_ - 1, 4), "sess": O.R(c.iloc[i] / o.iloc[i] - 1, 4), "day": O.R(day, 4),
                     "vol": O.R(v.iloc[i] / v20.iloc[i], 2) if v20.iloc[i] else None, "x": O.R(abs(math.log(1 + day)) / typ.iloc[i], 1) if typ.iloc[i] else None,
                     "sur": sur})
    days = np.array([x["day"] for x in rows if x["day"] is not None])
    norm = float(np.nanmedian(r.abs().values[-750:])) if len(r) > 60 else None
    summ = None
    if len(days):
        summ = {"n": int(len(days)), "avgAbs": O.R(float(np.mean(np.abs(days))), 4), "medAbs": O.R(float(np.median(np.abs(days))), 4),
                "up": O.R(float((days > 0).mean()), 3), "normal": O.R(norm, 4),
                "ratio": O.R(float(np.median(np.abs(days))) / norm, 1) if norm else None,
                "gapShare": O.R(float(np.median([abs(x["gap"]) / max(1e-9, abs(x["day"])) for x in rows if x["day"] and x["gap"] is not None])), 2),
                "vol": O.R(float(np.nanmedian([x["vol"] for x in rows if x["vol"]])), 1) if any(x["vol"] for x in rows) else None,
                "big": O.R(float(np.mean(np.abs(days) >= 0.05)), 3)}
    return rows[-16:][::-1], summ


# ---------------------------------------------------------------- the models, one stock per worker process
_G = {}


def _init(shared, pipe_err):
    import outlook_more as OM
    _G.update(shared)
    OM._PIPE[1] = pipe_err or "time limit, continues next run"   # workers never load the neural network


def _work(task):
    sym, frame, earn_set, earn_info, cfrom, dp = task
    errs = {}
    try:
        idx_T = list(frame.index)
        F = {s: f.reindex(idx_T) for s, f in _G["F"].items()}
        F[sym] = frame
        ev = {**_G["ev"], "earn": set(earn_set)}
        res = O.run_target(sym, idx_T, F, _G["news"], ev, _G["macro"], errs,
                           opts={"stock": True, "chronos_cache": "oh_chronos_stk", "chronos_from": cfrom, "chronos_deadline": 1, "earn_info": earn_info,
                                 "drop_pool": dp})
        return sym, res, errs
    except Exception as e:
        traceback.print_exc()
        errs[sym] = f"{type(e).__name__}: {str(e)[:150]}"
        return sym, None, errs


def _chronos(frames, deadline, errors):
    """Chronos for all stocks in the main process, newest days first, in rounds so every stock gets recent days first."""
    import outlook_more as OM
    for cut in (250, 500, CHRONOS_ROWS):
        for sym, f in frames.items():
            n = len(f)
            X = SimpleNamespace(T=sym, c=f["c"], idx=list(f.index), chronos_cache="oh_chronos_stk",
                                chronos_from=max(O.WARM, n - cut), chronos_deadline=deadline)
            try:
                OM.m_chronos(X)
            except Exception as e:
                errors[f"chronos {sym}"] = f"{type(e).__name__}: {str(e)[:100]}"
            if OM._PIPE[0] is None and OM._PIPE[1]:   # not installed or failed to load: nothing more to do
                return OM._PIPE[1]
        if time.time() > deadline:
            return None
    return None


# ---------------------------------------------------------------- summaries
def _best(res):
    """The model with the strongest track record on this stock at any horizon (luck test z), if any is convincing."""
    best = None
    for k, m in res["models"].items():
        for h in ("next", "week", "month"):
            y = m if h == "next" else (m.get("hz") or {}).get(h) or {}
            s = y.get("stats") or {}
            if (s.get("calls") or 0) >= 60 and s.get("z") is not None and (best is None or s["z"] > best["z"]):
                best = {"id": k, "h": h, "z": s["z"], "hit": s.get("hit"), "expected": s.get("expected"), "view": y.get("view"), "p": y.get("p")}
    return best


def summary(sym, name, grp, res, earn, f):
    hz = {}
    for h in ("next", "week", "month"):
        v = res["hz"][h]
        bk = (res["buckets"] if h == "next" else res["hzBuckets"][h]).get(v.get("bucket")) or {}
        hz[h] = {**v, "like": {"upRate": bk.get("upRate"), "n": bk.get("n"), "base": bk.get("base")} if bk else None}
    ev = {}
    for k, e in (res.get("events") or {}).items():
        ev[k] = {"p": e.get("p"), "base": e.get("base"), "auc": (e.get("stats") or {}).get("auc")}
        if k == "squeeze":
            ev[k]["on"] = e.get("on")
    ch = res["models"].get("chronos") or {}
    fan = (ch.get("extra") or {}).get("fan") or {}
    med = fan["q"]["50"][-1] / fan["c0"] - 1 if fan.get("q") and fan.get("c0") and fan.get("d") == res["lastBar"] else None
    rg = res.get("range") or {}
    c = f["c"].dropna()
    return {"t": sym, "name": name, "group": grp, "close": O.R(c.iloc[-1], 2), "chg": O.R(c.iloc[-1] / c.iloc[-2] - 1, 4) if len(c) > 1 else None,
            "lastBar": res["lastBar"], "hz": hz, "events": ev, "chronos": {"month": O.R(med, 4), "p": (ch.get("hz") or {}).get("month", {}).get("p")},
            "range": {k: rg.get(k) for k in ("range", "move", "word", "pctile", "bigDay", "bigThr", "earn", "earnMult")},
            "earn": {"next": earn["next"], "summ": earn["summ"]}, "best": _best(res),
            "storm": ((res["models"].get("regime") or {}).get("extra") or {}).get("pStorm"), "sessions": len(f)}


def pooled(results, meta_ids):
    """How each model did across all the stocks (each stock tested on its own): on how many it beat chance, and the
    combined hit rate vs what the usual up-rate alone would give."""
    out = {}
    for h in ("next", "week", "month"):
        mm = {}
        for k in meta_ids:
            zs, hits, exp, calls = [], 0.0, 0.0, 0
            for res in results.values():
                m = res["models"].get(k) or {}
                s = (m if h == "next" else (m.get("hz") or {}).get(h) or {}).get("stats") or {}
                if not s.get("calls") or s.get("hit") is None:
                    continue
                zs.append(s.get("z") or 0.0)
                hits += s["hit"] * s["calls"]
                exp += (s.get("expected") or 0) * s["calls"]
                calls += s["calls"]
            if zs:
                mm[k] = {"stocks": len(zs), "beat": int(sum(z >= 2 for z in zs)), "maybe": int(sum(1 <= z < 2 for z in zs)),
                         "worse": int(sum(z <= -1 for z in zs)), "pos": int(sum(z > 0 for z in zs)), "medZ": O.R(float(np.median(zs)), 2),
                         "hit": O.R(hits / calls, 4) if calls else None, "expected": O.R(exp / calls, 4) if calls else None, "calls": calls}
        bk = {}
        for name in ("allUp", "mostUp", "split", "mostDown", "allDown"):
            n = up = base = 0.0
            for res in results.values():
                x = (res["buckets"] if h == "next" else res["hzBuckets"][h]).get(name)
                if x and x.get("upRate") is not None:
                    n += x["n"]
                    up += x["upRate"] * x["n"]
                    base += (x.get("base") or 0) * x["n"]
            if n:
                bk[name] = {"n": int(n), "upRate": O.R(up / n, 4), "base": O.R(base / n, 4)}
        out[h] = {"models": mm, "buckets": bk}
    evs = {}
    for res in results.values():
        for k, e in (res.get("events") or {}).items():
            a = (e.get("stats") or {}).get("auc")
            if a is not None:
                evs.setdefault(k, []).append(a)
    out["events"] = {k: {"medAuc": O.R(float(np.median(v)), 3), "n": len(v)} for k, v in evs.items()}
    return out


# ---------------------------------------------------------------- run
def run(F, idx, news, ev, macro, mode, errors):
    t0 = time.time()
    prev = read_json(DATA / "outlook_stocks.json", {}) or {}
    if prev.get("version") == VERSION and prev.get("lastBar") == idx[-1] and prev.get("chronosDone"):
        print(f"  outlook stocks: no new bar since {idx[-1]}, kept the last result", flush=True)
        return
    H = stock_history(errors)
    est = earnings_days(errors)
    ext = cache_get("ext_earn", {}) or {}
    names = {s: (n, g) for s, n, g in WATCHLIST}
    frames, tasks, earn, young = {}, [], {}, {}
    for sym, _, _ in WATCHLIST:
        rows = H.get(sym) or []
        df = pd.DataFrame(rows, columns=["d", "o", "h", "l", "c", "v"]).drop_duplicates("d", keep="last").set_index("d").astype(float)
        df = df[df.index <= idx[-1]]
        first = df.index[0] if len(df) else None
        idx_T = [d for d in idx if first and d >= first]
        if len(idx_T) < MIN_ROWS:
            if len(idx_T) >= 60:   # a recent listing, not a data problem: the models start once it has enough history
                young[sym] = {"sessions": len(idx_T), "needs": MIN_ROWS, "first": idx_T[0]}
            else:
                errors[f"stk {sym}"] = f"only {len(idx_T)} sessions of history"
            continue
        f = df.reindex(idx_T)
        f[["o", "h", "l", "c"]] = f[["o", "h", "l", "c"]].ffill(limit=3)
        frames[sym] = f
        e = est.get(sym) or {}
        days = pick_reports(e.get("e8") or [], e.get("q") or [])
        days = sorted(set(days) | {h["date"] for h in (ext.get(sym) or {}).get("hist") or [] if h.get("date")})
        react = reaction_sessions(days, idx_T, f["v"].replace(0, np.nan))
        nx = upcoming(sym, ext, react, idx_T[-1])
        rows_tbl, summ = reactions_table(f, react, (ext.get(sym) or {}).get("hist"))
        earn[sym] = {"next": nx, "summ": summ, "rows": rows_tbl, "src": "SEC filings: earnings releases (8-K item 2.02) matched to each 10-Q/10-K"}
        es = set(react) | ({nx["session"]} if nx.get("session") else set())
        tasks.append((sym, f, sorted(es), nx, max(O.WARM, len(f) - CHRONOS_ROWS)))
    if not tasks:
        errors["stocks"] = "no stock history"
        return
    import outlook_more as OM
    try:
        dpool = OM.drop_pool(frames, list(idx))
    except Exception as e:
        traceback.print_exc()
        errors["stocks drop10"] = f"{type(e).__name__}: {str(e)[:120]}"
        dpool = {}
    tasks = [(*t, dpool.get(t[0])) for t in tasks]
    pipe_err = _chronos(frames, time.time() + CHRONOS_BUDGET, errors)
    t1 = time.time()
    cc = (cache_get("oh_chronos_stk", {}) or {})
    left = sum(1 for sym, f, *_ in tasks for d in f.index[max(O.WARM, len(f) - CHRONOS_ROWS):] if d not in (cc.get(sym) or {}))
    shared = {"F": F, "news": news, "ev": ev, "macro": macro}
    results, errs = {}, {}
    try:
        ctx = mp.get_context("spawn")   # fresh processes: nothing of the neural network's threads is copied
        with ctx.Pool(max(1, min(4, os.cpu_count() or 1)), initializer=_init, initargs=(shared, pipe_err)) as pool:
            for sym, res, e in pool.imap_unordered(_work, tasks):
                errs.update(e)
                if res:
                    results[sym] = res
    except Exception as e:   # no worker processes: one by one
        errors["stocks pool"] = f"{type(e).__name__}: {str(e)[:100]}"
        _init(shared, pipe_err)
        for t in tasks:
            if t[0] in results:
                continue
            sym, res, e = _work(t)
            errs.update(e)
            if res:
                results[sym] = res
    errors.update({k: v for k, v in list(errs.items())[:20]})
    import outlook_more as OM
    meta_ids = [m["id"] for m in O.MODELS + OM.PUBLISHED]
    stocks = {}
    for sym, _, _ in WATCHLIST:
        res = results.get(sym)
        if not res:
            continue
        n, g = names[sym]
        stocks[sym] = summary(sym, n, g, res, earn[sym], frames[sym])
        write_json(DATA / "outlook" / f"{safe_name(sym)}.json",
                   {"t": sym, "name": n, "group": g, "generated": iso(), "session": O.next_trading_day(idx[-1]), "target": res,
                    "earnings": earn[sym]})
    if not stocks:
        return
    write_json(DATA / "outlook_stocks.json", {"version": VERSION, "generated": iso(), "lastBar": idx[-1], "session": O.next_trading_day(idx[-1]),
                                              "stocks": stocks, "young": young, "pooled": pooled(results, meta_ids), "errors": {k: v for k, v in errors.items() if k.startswith(("stk", "earn", "chronos", "stocks"))},
                                              "secs": {"chronos": round(t1 - t0), "models": round(time.time() - t1)},
                                              "chronosDone": left == 0 or bool(pipe_err), "chronosLeft": left})
    up = sum(1 for s in stocks.values() if s["hz"]["next"].get("bucket") in ("allUp", "mostUp"))
    dn = sum(1 for s in stocks.values() if s["hz"]["next"].get("bucket") in ("allDown", "mostDown"))
    print(f"  outlook stocks: {len(stocks)} stocks, {up} lean up / {dn} lean down for the next session, chronos {round(t1 - t0)}s, "
          f"models {round(time.time() - t1)}s", flush=True)
