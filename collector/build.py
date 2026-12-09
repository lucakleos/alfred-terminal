"""Turns the raw collected data into the ready-to-show files the website reads.

Everything the daily report needs is pre-calculated here (trend, volume vs normal, gaps,
insider activity, catalysts, correlations, alerts, consistency checks).
"""
import datetime as dt
import math
import re
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from common import CURATED, DATA, STATE, cache_get, iso, now_utc, read_json, safe_name, today, write_json
from config import AI_GROUPS, BENCHMARKS, FOCUS, GROUPS, WATCHLIST

TICKERS = [t for t, _, _ in WATCHLIST]
ALERT_KEEP_DAYS = 120       # alerts kept 4 months (Luca: more context)
SITE_NEWS_DAYS = 90         # company pages show 3 months of news (6 months kept in state for Alfred)
NAME = {t: n for t, n, _ in WATCHLIST}
GROUP = {t: g for t, _, g in WATCHLIST}
NY = ZoneInfo("America/New_York")


def _r(x, n=2):
    if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))):
        return None
    return round(float(x), n)


# ---------------------------------------------------------------- price factors
def rsi(close, n=14):
    d = np.diff(close)
    if len(d) < n + 1:
        return None
    up, dn = np.clip(d, 0, None), np.clip(-d, 0, None)
    au, ad = up[:n].mean(), dn[:n].mean()
    for i in range(n, len(d)):
        au = (au * (n - 1) + up[i]) / n
        ad = (ad * (n - 1) + dn[i]) / n
    return 100.0 if ad == 0 else 100 - 100 / (1 + au / ad)


def nasdaq_share(t, bars):
    """Share of a stock's full-market volume that Nasdaq's free minute chart shows (it only counts Nasdaq trades).
    Median over recent sessions present in both data/intraday (Nasdaq 5-min bars) and the daily bars (whole market).
    The live Watchlist cards divide Nasdaq's volume by this, so "x normal" compares like with like."""
    rows = read_json(DATA / "intraday" / f"{safe_name(t)}.json", []) or []
    if not rows or not bars:
        return None
    nas = {}
    for r in rows:
        w = dt.datetime.fromtimestamp(r[0], NY)
        if (w.hour, w.minute) >= (9, 30) and w.hour < 16:
            d = str(w.date())
            nas[d] = nas.get(d, 0) + (r[5] or 0)
    ratios = [nas[b[0]] / b[5] for b in bars[-15:] if b[0] in nas and b[5] and nas[b[0]] > 0]
    ratios = [x for x in ratios if 0.03 < x <= 1.2]
    return _r(float(np.median(ratios)), 3) if ratios else None


def price_factors(bars, spy):
    if not bars or len(bars) < 25:
        return {}
    a = np.array([b[1:6] for b in bars], dtype=float)
    o, h, l, c, v = a.T
    last, prev = c[-1], c[-2]
    sma = lambda n: c[-n:].mean() if len(c) >= n else None
    s20, s50, s200 = sma(20), sma(50), sma(200)
    s50_10ago = c[-60:-10].mean() if len(c) >= 60 else None
    avgv20 = v[-21:-1].mean() if len(v) > 21 else v[:-1].mean()
    tr = np.maximum(h[1:] - l[1:], np.maximum(abs(h[1:] - c[:-1]), abs(l[1:] - c[:-1])))
    atr = tr[-14:].mean()
    rets = np.diff(np.log(c))
    hi52, lo52 = h[-252:].max(), l[-252:].min()
    prior20hi, prior20lo = h[-21:-1].max(), l[-21:-1].min()
    f = {
        "date": bars[-1][0], "last": _r(last), "prevClose": _r(prev), "chg": _r((last / prev - 1) * 100),
        "open": _r(o[-1]), "high": _r(h[-1]), "low": _r(l[-1]), "vol": int(v[-1]), "avgVol20": int(avgv20),
        "gap": _r((o[-1] / prev - 1) * 100), "rvol": _r(v[-1] / avgv20 if avgv20 else None),
        "atr": _r(atr), "atrPct": _r(atr / last * 100), "rsi": _r(rsi(c[-120:]), 1),
        "sma20": _r(s20), "sma50": _r(s50), "sma200": _r(s200),
        "vsSma20": _r((last / s20 - 1) * 100) if s20 else None, "vsSma50": _r((last / s50 - 1) * 100) if s50 else None,
        "vsSma200": _r((last / s200 - 1) * 100) if s200 else None,
        "ret5": _r((last / c[-6] - 1) * 100) if len(c) > 6 else None,
        "ret20": _r((last / c[-21] - 1) * 100) if len(c) > 21 else None,
        "ret60": _r((last / c[-61] - 1) * 100) if len(c) > 61 else None,
        "hi52": _r(hi52), "lo52": _r(lo52), "fromHi52": _r((last / hi52 - 1) * 100), "fromLo52": _r((last / lo52 - 1) * 100),
        "vol20": _r(rets[-20:].std() * math.sqrt(252) * 100, 1),
        "spark": [_r(x) for x in c[-22:]],   # last month of closes, for the watchlist sparkline
    }
    # last 20 sessions: [date, volume vs the 20 sessions before it, % change], for the volume streaks grid
    if len(v) >= 42:
        f["volDays"] = [[bars[i][0], _r(v[i] / v[i - 20:i].mean()) if v[i - 20:i].mean() else None, _r((c[i] / c[i - 1] - 1) * 100)]
                        for i in range(len(v) - 20, len(v))]
    # volume: trend, buying vs selling pressure (up-day vs down-day volume), on-balance volume direction
    up = c[1:] > c[:-1]
    vv = v[1:]
    if len(vv) >= 50:
        u20, d20 = vv[-20:][up[-20:]].sum(), vv[-20:][~up[-20:]].sum()
        obv = np.cumsum(np.where(up, vv, -vv))
        f.update({"avgVol50": int(v[-50:].mean()), "volTrend": _r(v[-20:].mean() / v[-50:].mean()),
                  "upDownVol20": _r(u20 / d20) if d20 else None,
                  "obvTrend": _r((obv[-1] - obv[-21]) / (np.abs(vv[-20:]).sum() or 1) * 100),
                  "dollarVol20": int((c[-20:] * v[-20:]).mean()), "maxVolDay60": bars[-60:][int(np.argmax(v[-60:]))][0]})
    # relative strength and beta vs S&P 500
    if spy and len(spy) > 130:
        sd = {b[0]: b[4] for b in spy}
        pairs = [(b[4], sd[b[0]]) for b in bars[-130:] if b[0] in sd]
        if len(pairs) > 60:
            x = np.array(pairs)
            r1, r2 = np.diff(np.log(x[:, 0])), np.diff(np.log(x[:, 1]))
            f["beta"] = _r(np.cov(r1[-120:], r2[-120:])[0, 1] / r2[-120:].var(), 2)
            f["rs20"] = _r(((x[-1, 0] / x[-21, 0]) / (x[-1, 1] / x[-21, 1]) - 1) * 100)
    # trend score: -100 (strong down) .. +100 (strong up)
    s = 0
    s += 15 if last > s20 else -15
    s += (20 if last > s50 else -20) if s50 else 0
    s += (20 if last > s200 else -20) if s200 else 0
    s += (15 if s20 > s50 else -15) if s50 else 0
    s += (10 if s50 > s50_10ago else -10) if s50_10ago else 0
    s += max(-20, min(20, (f.get("rs20") or 0) * 2))
    f["trend"] = int(round(s))
    f["trendLabel"] = ("Strong up" if s >= 60 else "Up" if s >= 20 else "Neutral" if s > -20 else "Down" if s > -60 else "Strong down")
    # setups
    tags = []
    if last > prior20hi:
        tags.append("20d breakout")
    if last < prior20lo:
        tags.append("20d breakdown")
    if f["fromHi52"] is not None and f["fromHi52"] > -3:
        tags.append("Near 52w high")
    if f["fromLo52"] is not None and f["fromLo52"] < 3:
        tags.append("Near 52w low")
    if f["gap"] and abs(f["gap"]) >= 2:
        tags.append(f"Gap {'up' if f['gap'] > 0 else 'down'} {abs(f['gap']):.1f}%")
    if f["rvol"] and f["rvol"] >= 2:
        tags.append(f"Volume {f['rvol']:.1f}x normal")
    if f["rsi"] is not None and f["rsi"] >= 70:
        tags.append("RSI overbought")
    if f["rsi"] is not None and f["rsi"] <= 30:
        tags.append("RSI oversold")
    if h[-1] < h[-2] and l[-1] > l[-2]:
        tags.append("Inside day")
    rng = h - l
    if len(rng) >= 7 and rng[-1] == rng[-7:].min():
        tags.append("NR7 (tightest range in 7 days)")
    if len(c) >= 140:
        bw = pd.Series(c).rolling(20).std() / pd.Series(c).rolling(20).mean()
        if bw.iloc[-1] <= bw.iloc[-120:].min() * 1.05:
            tags.append("Squeeze (volatility very low)")
    f["setups"] = tags
    return f


# ---------------------------------------------------------------- insiders & people
CODE = {"P": "Buy (open market)", "S": "Sell (open market)", "A": "Award/grant", "M": "Option exercise",
        "F": "Tax withholding", "G": "Gift", "D": "Returned to company", "C": "Conversion", "X": "Option exercise",
        "J": "Other"}


def insider_view(parsed):
    txns, people = [], {}
    for acc, p in parsed.items():
        owners = p.get("owners", [])
        for ow in owners:
            if not ow.get("cik"):
                continue
            pe = people.setdefault(ow["cik"], {"cik": ow["cik"], "name": ow["name"], "first": p["filed"], "last": p["filed"],
                                               "director": False, "officer": False, "tenPct": False, "title": None,
                                               "forms": 0, "form3": None})
            pe["forms"] += 1
            if p["filed"] >= pe["last"]:
                pe["last"] = p["filed"]
                pe["title"] = ow.get("title") or pe["title"]
                pe["director"], pe["officer"], pe["tenPct"] = ow["director"], ow["officer"], ow["tenPct"]
            pe["first"] = min(pe["first"], p["filed"])
            if p.get("form", "").startswith("3"):
                pe["form3"] = p["filed"]
        if not p.get("form", "").startswith("4"):
            continue
        who = owners[0] if owners else {}
        for t in p.get("txns", []):
            txns.append({"date": t["date"], "filed": p["filed"], "who": who.get("name"), "cik": who.get("cik"),
                         "role": who.get("title") or ("Director" if who.get("director") else "10% owner" if who.get("tenPct") else ""),
                         "code": t["code"], "what": CODE.get(t["code"], t["code"]), "shares": t["shares"], "price": t["price"],
                         "value": round(t["shares"] * t["price"]), "after": t["after"], "plan": p.get("plan10b51", False),
                         "url": p.get("url")})
    txns.sort(key=lambda x: (x["date"] or "", x["filed"]), reverse=True)
    cut90 = str(today() - dt.timedelta(days=90))
    cut30 = str(today() - dt.timedelta(days=30))
    buys = [t for t in txns if t["code"] == "P" and (t["date"] or "") >= cut90]
    sells = [t for t in txns if t["code"] == "S" and (t["date"] or "") >= cut90]
    summary = {
        "buys90": len(buys), "buyValue90": sum(t["value"] for t in buys),
        "sells90": len(sells), "sellValue90": sum(t["value"] for t in sells),
        "net90": sum(t["value"] for t in buys) - sum(t["value"] for t in sells),
        "buyers30": len({t["cik"] for t in buys if t["date"] >= cut30}),
        "planSellPct": _r(100 * sum(t["value"] for t in sells if t["plan"]) / max(1, sum(t["value"] for t in sells)), 0),
    }
    summary["cluster"] = summary["buyers30"] >= 2
    return txns[:150], people, summary


# ---------------------------------------------------------------- news / catalysts
def news_factors(items):
    now = now_utc().timestamp()
    d1 = [i for i in items if now - (i["ts"] or 0) < 86400]
    d7 = [i for i in items if now - (i["ts"] or 0) < 7 * 86400]
    avg_day = max(len(d7) / 7, 0.3)
    return {"news24h": len(d1), "news7d": len(d7), "newsSpike": _r(len(d1) / avg_day, 1),
            "sent24h": _r(np.mean([i["sent"] for i in d1]) if d1 else None),
            "sent7d": _r(np.mean([i["sent"] for i in d7]) if d7 else None)}


def _earn_fallback(t, ext_earn, olk):
    nx = (ext_earn.get(t) or {}).get("next") or {}
    d, est, hour = nx.get("date"), False, ("amc" if "after" in (nx.get("when") or "") else "bmo" if "before" in (nx.get("when") or "") else None)
    if not d:
        o = ((olk.get(t) or {}).get("earn") or {}).get("next") or {}
        d, est = o.get("date"), bool(o.get("est"))
    if not d or d < today().isoformat():
        return None
    return {"date": d, "hour": hour, "est": est, "days": (dt.date.fromisoformat(d) - today()).days}


def next_earnings(cal, t):
    up = sorted([e for e in cal if e.get("symbol") == t and e.get("date", "") >= today().isoformat()], key=lambda e: e["date"])
    past = sorted([e for e in cal if e.get("symbol") == t and e.get("date", "") < today().isoformat()], key=lambda e: e["date"])
    nxt = up[0] if up else None
    out = {}
    if nxt:
        out["earnings"] = {"date": nxt["date"], "hour": nxt.get("hour"), "epsEst": nxt.get("epsEstimate"),
                           "revEst": nxt.get("revenueEstimate"),
                           "days": (dt.date.fromisoformat(nxt["date"]) - today()).days}
    if past:
        p = past[-1]
        out["lastEarnings"] = {"date": p["date"], "epsAct": p.get("epsActual"), "epsEst": p.get("epsEstimate"),
                               "surprise": _r(((p["epsActual"] - p["epsEstimate"]) / abs(p["epsEstimate"]) * 100)
                                              if p.get("epsActual") is not None and p.get("epsEstimate") else None)}
    return out


def attention_score(f):
    """How much this stock deserves attention today (0-100) with plain-language reasons. Heuristic, not a signal."""
    score, why, bias = 0.0, [], 0
    tr = f.get("trend") or 0
    score += abs(tr) / 100 * 25
    # bias = direction the evidence leans; the price trend counts double when strong (a news or insider
    # positive shouldn't flip a stock in a -100 downtrend to "bullish")
    bias += (2 if tr >= 60 else 1 if tr >= 20 else -2 if tr <= -60 else -1 if tr <= -20 else 0)
    if abs(tr) >= 60:
        why.append(f"{f['trendLabel']} trend ({tr:+d})")
    rv = f.get("rvol") or 0
    score += min(rv / 3, 1) * 20
    if rv >= 1.5:
        why.append(f"Volume {rv:.1f}x normal")
    g = f.get("gap") or 0
    score += min(abs(g) / 4, 1) * 10
    if abs(g) >= 1.5:
        why.append(f"Gapped {g:+.1f}%")
    if abs(g) >= 3:
        bias += 1 if g > 0 else -1
    e = f.get("earnings")
    if e and e["days"] <= 5:
        score += 12
        why.append(f"Earnings in {e['days']} day(s)")
    ins = f.get("insider") or {}
    if ins.get("buys90"):
        score += 15 if ins.get("cluster") else 8
        bias += 1
        why.append(("Cluster insider buying" if ins.get("cluster") else "Insider buying") + f" (${ins['buyValue90']:,.0f} in 90d)")
    if (f.get("newsSpike") or 0) >= 2 and f.get("news24h", 0) >= 3:
        score += 10
        why.append(f"News spike ({f['news24h']} stories in 24h)")
    s = f.get("sent24h")
    if s is not None and abs(s) >= 0.3:
        score += 5
        bias += 1 if s > 0 else -1
        why.append(f"News tone {'positive' if s > 0 else 'negative'} ({s:+.2f})")
    for tag in f.get("setups", []):
        if tag in ("20d breakout", "20d breakdown", "Near 52w high"):
            score += 8
            why.append(tag)
            bias += -1 if tag == "20d breakdown" else 1
    if f.get("filing8k"):
        score += 6
        why.append(f"New 8-K: {f['filing8k']}")
    f["attention"] = int(min(100, round(score)))
    f["bias"] = "Bullish" if bias >= 3 else "Bearish" if bias <= -3 else "Lean bullish" if bias >= 1 else "Lean bearish" if bias <= -1 else "Mixed"
    f["reasons"] = why


ITEM_8K = {"1.01": "Material agreement", "1.02": "Agreement ended", "2.01": "Acquisition/disposal", "2.02": "Earnings results",
           "2.05": "Restructuring/layoffs", "2.06": "Impairment", "3.01": "Listing notice", "4.02": "Restatement warning",
           "5.02": "Leadership change", "5.03": "Bylaws change", "5.07": "Shareholder vote", "7.01": "Reg FD disclosure",
           "8.01": "Other material event", "9.01": "Exhibits"}


def describe_items(items):
    return ", ".join(ITEM_8K.get(i.strip(), i.strip()) for i in (items or "").split(",") if i.strip() and i.strip() != "9.01")


# ---------------------------------------------------------------- correlations
def correlations(bars):
    closes = {}
    for t in TICKERS + ["SPY", "QQQ"]:
        b = bars.get(t) or []
        if len(b) > 70:
            closes[t] = pd.Series({x[0]: x[4] for x in b[-90:]})
    if len(closes) < 5:
        return None
    df = pd.DataFrame(closes).sort_index().dropna(how="all").ffill()
    rets = np.log(df).diff().iloc[-60:]
    cm = rets.corr()
    order = [t for t in TICKERS + ["SPY", "QQQ"] if t in cm.columns]
    matrix = [[_r(cm.loc[a, b]) for b in order] for a in order]
    ai = [t for t in order if GROUP.get(t) in AI_GROUPS]
    checks = []
    for t in order:
        if GROUP.get(t) != "DIV":
            continue
        avg = float(cm.loc[t, ai].mean())
        top = cm.loc[t, ai].sort_values(ascending=False).head(3)
        checks.append({"t": t, "avgVsAI": _r(avg), "vsQQQ": _r(cm.loc[t, "QQQ"]) if "QQQ" in cm else None,
                       "closest": [[k, _r(v)] for k, v in top.items()],
                       "verdict": "Too similar to AI names" if avg >= 0.5 else "Somewhat similar" if avg >= 0.3 else "Good diversifier"})
    # most correlated pairs overall (useful to avoid doubling the same bet)
    pairs = []
    for i, a in enumerate(order):
        for b in order[i + 1:]:
            if a in ("SPY", "QQQ") or b in ("SPY", "QQQ"):
                continue
            pairs.append([a, b, _r(cm.loc[a, b])])
    pairs.sort(key=lambda x: -(x[2] or 0))
    return {"window": "60 trading days of daily returns", "order": order, "matrix": matrix,
            "diversifiers": checks, "topPairs": pairs[:15], "asOf": str(df.index[-1])}


# ---------------------------------------------------------------- relationship graph
def graph(people_by_t, peers, curated):
    nodes, edges = {}, []
    for t in TICKERS:
        nodes[t] = {"id": t, "label": t, "kind": "company", "group": GROUP[t], "name": NAME[t], "watch": True}
    for eid, e in (curated.get("entities") or {}).items():
        nodes.setdefault(eid, {"id": eid, "label": e.get("short") or e["name"], "kind": e.get("kind", "company"),
                               "name": e["name"], "ticker": e.get("ticker"), "country": e.get("country"), "watch": False})
    for l in curated.get("links", []):
        if l["from"] in nodes and l["to"] in nodes:
            edges.append({"from": l["from"], "to": l["to"], "type": l["type"], "what": l.get("what"),
                          "confidence": l.get("confidence", "medium"), "verified": l.get("verified"), "source": l.get("source")})
    seen = set()
    for t, lst in (peers or {}).items():
        for p in lst or []:
            if p != t and p in nodes and nodes[p].get("watch") and (p, t) not in seen and t in nodes:
                seen.add((t, p))
                edges.append({"from": t, "to": p, "type": "peer", "what": "Same industry (Finnhub peers)", "confidence": "auto"})
    # people: everyone who is a current director/officer (seen in the last 15 months)
    cut = str(today() - dt.timedelta(days=460))
    person_cos = {}
    for t, ppl in people_by_t.items():
        for cik, p in ppl.items():
            if p["last"] < cut or not (p["director"] or p["officer"]):
                continue
            person_cos.setdefault(cik, []).append((t, p))
    for cik, lst in person_cos.items():
        pid = f"P:{cik}"
        nodes[pid] = {"id": pid, "label": lst[0][1]["name"], "kind": "person", "name": lst[0][1]["name"], "watch": False,
                      "multi": len(lst) > 1}
        for t, p in lst:
            role = p["title"] or ("Director" if p["director"] else "Officer")
            edges.append({"from": pid, "to": t, "type": "person", "what": role, "confidence": "sec"})
    # shared suppliers / shared partners
    shared = []
    for nid, n in nodes.items():
        if n["kind"] == "person":
            continue
        cust = sorted({e["to"] for e in edges if e["from"] == nid and e["type"] == "supplier" and nodes[e["to"]].get("watch")})
        if len(cust) >= 2:
            shared.append({"id": nid, "name": n["name"], "kind": "shared supplier", "companies": cust})
        buys = sorted({e["to"] for e in edges if e["from"] == nid and e["type"] in ("customer", "regulator") and nodes[e["to"]].get("watch")})
        if len(buys) >= 2:
            shared.append({"id": nid, "name": n["name"], "kind": "shared customer/regulator", "companies": buys})
        inv = sorted({e["to"] for e in edges if e["from"] == nid and e["type"] == "investor" and nodes[e["to"]].get("watch")})
        if len(inv) >= 2:
            shared.append({"id": nid, "name": n["name"], "kind": "shared investor", "companies": inv})
    for pid, lst in person_cos.items():
        if len(lst) > 1:
            shared.append({"id": f"P:{pid}", "name": lst[0][1]["name"], "kind": "shared board/executive", "companies": [t for t, _ in lst]})
    shared.sort(key=lambda x: -len(x["companies"]))
    return {"nodes": list(nodes.values()), "edges": edges, "shared": shared}


# ---------------------------------------------------------------- alerts
def _age_h(ts):
    try:
        return (now_utc() - dt.datetime.fromisoformat(str(ts).replace("Z", "+00:00"))).total_seconds() / 3600
    except Exception:
        return 1e9


def make_alerts(over, filings, insiders_txn, macro_events, prev):
    now = iso()
    hist = {a["id"]: a for a in (prev or [])}
    new = []

    def add(aid, sev, kind, t, title, detail="", url=None, ts=None):
        if aid in hist:
            return
        a = {"id": aid, "ts": ts or now, "sev": sev, "kind": kind, "t": t, "title": title, "detail": detail, "url": url}
        hist[aid] = a
        new.append(a)

    d = today().isoformat()
    dny = dt.datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    for f in over:
        t = f["t"]
        if f.get("gap") is not None and abs(f["gap"]) >= 3:
            atr_x = abs(f["open"] - f["prevClose"]) / f["atr"] if f.get("atr") else None
            add(f"gap:{t}:{f['date']}", "high", "price", t, f"{t} gapped {f['gap']:+.1f}%", f"Open {f['open']} vs close {f['prevClose']}",
                ts=_sess_ts(f["date"], "09:30"))
            hist[f"gap:{t}:{f['date']}"].setdefault("compare", f"The gap was {atr_x:.1f}x the stock's normal daily range (ATR)" if atr_x else "")
        if (f.get("rvol") or 0) >= 2:
            add(f"rvol:{t}:{f['date']}", "med", "volume", t, f"{t} volume {f['rvol']:.1f}x normal",
                f"{f['vol']:,} vs 20-day average {f['avgVol20']:,}", ts=_sess_ts(f["date"], "16:00", cap=True))
        for tag in f.get("setups", []):
            if tag in ("20d breakout", "20d breakdown", "Near 52w high", "Near 52w low"):
                add(f"setup:{t}:{tag}:{f['date']}", "med", "setup", t, f"{t}: {tag}", SETUP_TXT.get(tag, ""), ts=_sess_ts(f["date"], "16:00", cap=True))
        e = f.get("earnings")
        if e and e["days"] in (0, 1, 2) and not e.get("est"):
            when = {"bmo": "before the open", "amc": "after the close"}.get(e.get("hour"), "time not confirmed")
            add(f"earn:{t}:{e['date']}", "high" if e["days"] <= 1 else "med", "earnings", t,
                f"{t} reports earnings {e['date']} ({when})", f"EPS estimate {e.get('epsEst')}")
        if (f.get("newsSpike") or 0) >= 3 and f.get("news24h", 0) >= 4:
            # one per stock per New York day, and none if the last one is under 20 hours old (UTC midnight made doubles)
            recent = [a for k, a in hist.items() if k.startswith(f"news:{t}:") and _age_h(a.get("ts")) < 20]
            if not recent:
                add(f"news:{t}:{dny}", "med", "news", t, f"{t} news spike: {f['news24h']} stories in 24h",
                    f"Tone {f.get('sent24h')}")
    for t, fl in filings.items():
        for x in fl[:30]:
            if x["date"] < str(today() - dt.timedelta(days=3)):
                break
            if x["form"] in ("8-K", "8-K/A"):
                desc = describe_items(x.get("items"))
                sev = "high" if any(k in (x.get("items") or "") for k in ("5.02", "1.01", "2.01", "4.02", "2.05")) else "med"
                add(f"8k:{x['acc']}", sev, "filing", t, f"{t} filed 8-K: {desc or 'event'}", x.get("desc") or "", x.get("url"),
                    _accepted(x))
            elif x["form"] in ("SC 13D", "SC 13D/A", "SC 13G", "SC 13G/A", "S-3", "424B5", "10-K", "10-Q", "DEF 14A"):
                add(f"f:{x['acc']}", "low", "filing", t, f"{t} filed {x['form']}", x.get("desc") or "", x.get("url"), _accepted(x))
    acc_by_url = {x.get("url"): _accepted(x) for fl in filings.values() for x in fl}
    for t, tx in insiders_txn.items():
        for x in tx[:40]:
            when = acc_by_url.get(x.get("url")) or _sess_ts(x["filed"], "17:00", cap=True)
            if x["filed"] < str(today() - dt.timedelta(days=5)):
                continue
            if x["code"] == "P":
                add(f"ins:{t}:{x['cik']}:{x['date']}:{x['shares']}", "high", "insider", t,
                    f"{t} insider BUY: {x['who']} bought ${x['value']:,.0f}", f"{x['role']} · {x['shares']:,.0f} sh @ {x['price']}", x["url"], when)
            elif x["code"] == "S" and x["value"] >= 5_000_000:
                add(f"ins:{t}:{x['cik']}:{x['date']}:{x['shares']}", "low" if x["plan"] else "med", "insider", t,
                    f"{t} insider sale ${x['value']:,.0f} by {x['who']}", ("Pre-planned (10b5-1)" if x["plan"] else "Not marked as pre-planned"),
                    x["url"], when)
    for ev in macro_events:
        if ev["date"] in (d, (today() + dt.timedelta(days=1)).isoformat()):
            ny = dt.datetime.fromisoformat(f"{ev['date']}T{ev['nyTime']}").replace(tzinfo=ZoneInfo("America/New_York"))
            es = ny.astimezone(ZoneInfo("Europe/Madrid"))
            add(f"macro:{ev['name']}:{ev['date']}", "high" if ev["kind"] == "fomc" else "med", "macro", None,
                f"{ev['name']} {'today' if ev['date'] == d else 'tomorrow'}: {ev['nyTime']} NY / {es:%H:%M} Spain",
                "Expect volatility around the release", None)
    try:
        _world_alerts(add)
    except Exception as e:  # never let these extras break the main alerts
        print("world alerts failed:", e)
    try:
        _radar_alerts(add)
        _outlook_alerts(add)
    except Exception as e:
        print("radar alerts failed:", e)
    cutoff = iso(now_utc() - dt.timedelta(days=ALERT_KEEP_DAYS))
    out = sorted([a for a in _fix_alert_times(list(hist.values())) if a["ts"] >= cutoff], key=lambda a: a["ts"], reverse=True)
    keep, last_news = [], {}
    for a in reversed(out):   # oldest first: drop a news spike that repeats one for the same stock within 20 hours
        if a.get("kind") == "news" and a.get("t"):
            p = last_news.get(a["t"])
            if p and abs(_age_h(p) - _age_h(a["ts"])) < 20:
                continue
            last_news[a["t"]] = a["ts"]
        keep.append(a)
    out = keep[::-1]
    return out[:5000], new


def _radar_alerts(add):
    """Strong Smart-money radar cases (trades linked to a catalyst, committee, cluster...) become alerts once."""
    R = read_json(DATA / "signals.json", {}) or {}
    cut = (today() - dt.timedelta(days=10)).isoformat()
    for s in (R.get("signals") or [])[:200]:
        if s.get("level") != "strong" or (s.get("filed") or "") < cut:
            continue
        who = s["who"] + (f" ({s['party']}-{s['state']})" if s.get("party") else "") if s["src"] == "congress" else f"{s['who']} ({s.get('role') or 'insider'})"
        top = sorted(s.get("reasons") or [], key=lambda r: -r["pts"])[:2]
        add(f"radar:{s['id']}", "high" if s.get("ahead") else "med", "insider", s["t"],
            f"Radar {s['score']}: {who} {'bought' if s['side'] == 'buy' else 'sold'} {s['t']}",
            " ".join(r["text"] for r in top), "#/radar", iso(dt.datetime.fromisoformat((s.get("filed") or str(today())) + "T21:00:00+00:00")))


def _outlook_alerts(add):
    """When the forecast models all point the same way for the next session (rare), say so once."""
    O = read_json(DATA / "outlook.json", {}) or {}
    T = (O.get("targets") or {}).get("SPY") or {}
    v, s = T.get("votes") or {}, O.get("session")
    if not s or v.get("bucket") not in ("allUp", "allDown"):
        return
    up = v["bucket"] == "allUp"
    h = (T.get("buckets") or {}).get(v["bucket"]) or {}
    hist = f" On past days like this SPY's session went {'up' if up else 'down'} {round((h['upRate'] if up else 1 - h['upRate']) * 100)}% of {h['n']} times." if h.get("n") else ""
    add(f"outlook:{s}:{v['bucket']}", "med", "world", "SPY",
        f"All forecast models with a view say {'UP' if up else 'DOWN'} for the {s} session ({v['up'] if up else v['down']} of {v['have']})",
        f"No model points the other way.{hist} See the Session outlook page.", "#/outlook", O.get("generated") or iso())


BIG_LABS = {"OpenAI", "Anthropic", "Google", "xAI", "Meta", "DeepSeek", "Alibaba Qwen", "Moonshot (Kimi)", "Mistral", "Zhipu (GLM)"}


def _world_alerts(add):
    """Alerts from the World and AI & Tech pages: big moves in oil, gas, gold and copper, war-risk spikes, extreme market mood,
    new models from the big labs and big stories several major newsrooms confirmed."""
    W = read_json(DATA / "intl.json", {}) or {}
    A = read_json(DATA / "aitech.json", {}) or {}
    mine = set(TICKERS)
    # (resource key, name, medium move %, big move %, what it touches)
    for k, name, med, high in (("oil", "Oil", 4, 7), ("brent", None, 0, 0), ("gas", "US natural gas", 8, 12), ("gold", "Gold", 2.5, 4), ("copper", "Copper", 4, 6)):
        r = next((x for x in W.get("resources", []) if x.get("k") == k), None)
        mv = (r or {}).get("move") or {}
        if not name or mv.get("d1") is None or abs(mv["d1"]) < med:
            continue
        hit = [t for t in (r.get("tickers") or []) if t in mine]
        add(f"world:{k}:{mv.get('date')}", "high" if abs(mv["d1"]) >= high else "med", "world", hit[0] if hit else None,
            f"{name} {'jumped' if mv['d1'] > 0 else 'fell'} {mv['d1']:+.1f}% ({r.get('etf')} fund)",
            (r.get("why") or "") + (f" Your stocks most exposed: {', '.join(hit)}." if hit else ""), None,
            _sess_ts(mv["date"], "16:00", cap=True) if mv.get("date") else None)
    g = W.get("gpr") or {}
    if g.get("ma7") and g.get("avg3y") and g["ma7"] >= 2 * g["avg3y"]:
        wk = dt.date.fromisoformat(g["asOf"]).isocalendar()
        add(f"world:gpr:{wk[0]}-{wk[1]}", "med", "world", None, f"Geopolitical risk is high: {g['ma7']:.0f} (normal about {g['avg3y']:.0f})",
            "Newspapers are writing about wars and military tension far more than usual. Such periods often bring sell-offs and higher oil and gold.")
    fg = W.get("fearGreed") or {}
    if fg.get("score") is not None and (fg["score"] <= 25 or fg["score"] >= 75):
        lab = "extreme fear" if fg["score"] <= 25 else "extreme greed"
        add(f"world:fg:{lab}:{today().isocalendar()[1]}", "med", "world", None, f"Fear & Greed at {fg['score']:.0f}: {lab}",
            "Market mood is at an extreme. Extreme fear has often come near short-term bottoms and extreme greed near tops, but it can last for weeks.")
    cut = now_utc().timestamp() - 2 * 86400
    for m in (A.get("models") or {}).get("recent", [])[:40]:
        if m.get("lab") in BIG_LABS and (m.get("created") or 0) >= cut:
            add(f"world:model:{m['id']}", "low", "world", None, f"New AI model: {m['name']} ({m['lab']}, {m.get('country') or ''})",
                "A new model from one of the big AI labs. Big launches can move AI chip and software stocks.", None,
                iso(dt.datetime.fromtimestamp(m["created"], dt.timezone.utc)))
    cut = now_utc().timestamp() - 86400
    stories = [s for s in (W.get("news") or []) + (A.get("news") or []) if s.get("trust") == "confirmed" and (s.get("n") or 0) >= 4 and (s.get("ts") or 0) >= cut]
    for s in sorted(stories, key=lambda s: -(s.get("score") or 0))[:3]:
        hit = [t for t in (s.get("tickers") or []) if t in mine]
        add(f"world:story:{s['id']}", "med" if hit else "low", "world", hit[0] if hit else None, s["title"][:160],
            f"Reported by {s['n']} outlets including {s.get('pub') or 'a major newsroom'}." + (f" Touches {', '.join(hit[:4])}." if hit else ""),
            s.get("url"), iso(dt.datetime.fromtimestamp(s["ts"], dt.timezone.utc)))


SETUP_TXT = {"20d breakout": "Closed above its highest close of the previous 20 trading days",
             "20d breakdown": "Closed below its lowest close of the previous 20 trading days",
             "Near 52w high": "Within a few percent of its highest price of the last year",
             "Near 52w low": "Within a few percent of its lowest price of the last year"}


def _sess_ts(date, hhmm, cap=False):
    """New York wall time on a date -> UTC ISO. cap=True: never later than now (a run during the session)."""
    t = dt.datetime.fromisoformat(f"{date}T{hhmm}").replace(tzinfo=ZoneInfo("America/New_York")).astimezone(dt.timezone.utc)
    if cap:
        t = min(t, now_utc())
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def _fix_alert_times(alerts):
    """Older alerts were stamped with the robot's run time; give price alerts the time of the session they describe."""
    for a in alerts:
        parts = a.get("id", "").split(":")
        if parts[0] in ("gap", "rvol", "setup") and re.match(r"\d{4}-\d{2}-\d{2}$", parts[-1]):
            a["ts"] = _sess_ts(parts[-1], "09:30" if parts[0] == "gap" else "16:00", cap=True)
    return alerts


def _accepted(x):
    a = x.get("accepted") or ""
    return a[:19] + "Z" if a else None


# ---------------------------------------------------------------- change detection
def change_checks(profiles, people_by_t, filings, curated, fh_profiles, fins, sources, prev_facts, resolved):
    flags = []
    facts = {}

    def flag(fid, sev, t, kind, msg, how, url=None):
        if fid in resolved:
            return
        flags.append({"id": fid, "sev": sev, "t": t, "kind": kind, "msg": msg, "how": how, "url": url, "found": str(today())})

    for t in TICKERS:
        p = profiles.get(t) or {}
        old = (prev_facts or {}).get(t) or {}
        cur = {"name": p.get("name"), "address": p.get("address"), "sic": p.get("sicDescription"), "fye": p.get("fiscalYearEnd"),
               "people": {}}
        for k in ("name", "address", "sic", "fye"):
            if old.get(k) and cur[k] and old[k] != cur[k]:
                flag(f"fact:{t}:{k}:{cur[k]}", "med", t, "Company facts changed",
                     f"SEC now shows {k} = '{cur[k]}' (was '{old[k]}').", "Open the SEC company page to confirm.",
                     f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={p.get('cik')}")
        ppl = people_by_t.get(t, {})
        cut_old = str(today() - dt.timedelta(days=460))
        for cik, pe in ppl.items():
            if not (pe["director"] or pe["officer"]):
                continue
            role = pe["title"] or ("Director" if pe["director"] else "Officer")
            cur["people"][cik] = {"name": pe["name"], "role": role, "last": pe["last"]}
            o = (old.get("people") or {}).get(cik)
            # only call someone "new" if their first-ever filing is recent: the robot's filing history grows over
            # runs, so long-serving directors would otherwise show up as "new" the first time they're seen
            if old.get("people") and not o and (pe["first"] or "") >= str(today() - dt.timedelta(days=60)):
                flag(f"newperson:{t}:{cik}", "high", t, "New insider",
                     f"{pe['name']} ({role}) appeared in {t}'s insider filings for the first time ({pe['first']}).",
                     "Usually a new director or executive. Check the latest 8-K (item 5.02) or proxy.")
            elif o and o.get("role") != role:
                flag(f"role:{t}:{cik}:{role}", "med", t, "Role changed",
                     f"{pe['name']}: role was '{o['role']}', latest filing says '{role}'.", "Check the latest Form 4 / 8-K.")
            if pe["last"] < cut_old and pe["first"] < cut_old:
                flag(f"stale:{t}:{cik}", "low", t, "Possibly departed",
                     f"{pe['name']} ({role}) has not filed anything for {t} since {pe['last']}.",
                     "They may have left the company. Check the latest proxy (DEF 14A) board list.")
        for x in (filings.get(t) or [])[:200]:
            if x["form"].startswith("8-K") and "5.02" in (x.get("items") or "") and x["date"] >= str(today() - dt.timedelta(days=45)):
                flag(f"502:{x['acc']}", "high", t, "Leadership change filed",
                     f"{t} filed an 8-K on {x['date']} about directors/officers leaving or joining.",
                     "Read it and compare with the People tab; new people show up after their first Form 3.", x.get("url"))
        # cross-source check: shares outstanding SEC vs Finnhub
        fp = (fh_profiles or {}).get(t) or {}
        sec_sh = (fins.get(t) or {}).get("sharesOutstanding")
        fh_sh = fp.get("shareOutstanding")
        if sec_sh and fh_sh:
            fh_sh = fh_sh * 1e6
            diff = abs(sec_sh - fh_sh) / sec_sh
            if diff > 0.1:
                flag(f"shares:{t}:{int(sec_sh)}", "low", t, "Sources disagree",
                     f"Shares outstanding: SEC {sec_sh / 1e6:,.0f}M vs Finnhub {fh_sh / 1e6:,.0f}M ({diff * 100:.0f}% apart).",
                     "Often a split, buyback or a multi-class company. Check the latest 10-Q cover page.")
        facts[t] = cur
    # curated relationship facts: stale or older than the latest annual report
    last10k = {t: next((x["date"] for x in filings.get(t, []) if x["form"] == "10-K"), None) for t in TICKERS}
    for l in curated.get("links", []):
        ver = l.get("verified")
        ts = [x for x in (l["from"], l["to"]) if x in last10k]
        lid = f"rel:{l['from']}:{l['to']}:{l['type']}"
        if not ver:
            flag(lid + ":unverified", "low", ts[0] if ts else None, "Unverified relationship",
                 f"{l['from']} → {l['to']} ({l['type']}: {l.get('what', '')}) was entered from memory and not yet checked.",
                 "Alfred checks these against 10-K filings and company announcements.")
            continue
        newer = [t for t in ts if last10k.get(t) and last10k[t] > ver]
        if newer:
            flag(lid + f":10k:{last10k[newer[0]]}", "low", newer[0], "Recheck after new annual report",
                 f"{newer[0]} filed a new 10-K ({last10k[newer[0]]}) after this link was verified ({ver}).",
                 "Customers and suppliers are listed in the 10-K; confirm the link still holds.")
        elif ver < str(today() - dt.timedelta(days=180)):
            flag(lid + ":old", "low", ts[0] if ts else None, "Relationship check is old",
                 f"{l['from']} → {l['to']} last verified {ver}.", "Re-verify (older than 6 months).")
    # data freshness
    limits = {"prices": 2, "sec": 2, "news": 1, "macro": 3, "politics": 10}
    for src, lim in limits.items():
        s = sources.get(src) or {}
        if not s.get("ok"):
            flag(f"src:{src}:{today()}", "med", None, "Data source problem",
                 f"'{src}' has not updated successfully" + (f" since {s['ok'][:10]}" if s.get("ok") else " yet") + ".",
                 "Check the GitHub Actions run log, or the key in GitHub secrets.")
        elif s["ok"][:10] < str(today() - dt.timedelta(days=lim)):
            flag(f"src:{src}:{s['ok'][:10]}", "med", None, "Stale data", f"'{src}' last updated {s['ok'][:10]}.",
                 "Check the GitHub Actions run log.")
    order = {"high": 0, "med": 1, "low": 2}
    flags.sort(key=lambda f: (order[f["sev"]], f["t"] or ""))
    return flags, facts


# ---------------------------------------------------------------- main build
# ---------------------------------------------------------------- daily report library
REPORT_RX_T = re.compile(r"\$([A-Z]{1,5}(?:\.[A-Z])?)\b")


def report_index(bars):
    """Rebuild data/report/index.json from the report files so every report stays listed forever.
    Each entry: date, title, summary, tickers mentioned, and - when the report has a sidecar
    YYYY-MM-DD.json with picks - the scorecard: the opening gap shown on its own, the report-day grade measured
    from the open (Hit = moved at least its usual range (ATR) from the open in the called direction AND closed that
    way; Partial = one of the two), and the change from that open to the close 1, 5 and 20 trading days later."""
    rdir = DATA / "report"
    if not rdir.exists():
        return []
    out = []
    for f in sorted(rdir.glob("????-??-??.md")):
        d = f.stem
        md = f.read_text(encoding="utf-8", errors="replace")
        lines = [x.strip() for x in md.splitlines()]
        title = next((x.lstrip("# ").strip() for x in lines if x.startswith("# ")), f"Report {d}")
        summ = next((x.lstrip("> ").strip() for x in lines if x and not x.startswith("#") and not x.startswith("|") and not x.startswith("-")), "")
        tick = sorted({t for t in REPORT_RX_T.findall(md) if t in TICKERS} | {t for t in TICKERS if f"**{t}**" in md})
        e = {"date": d, "title": title[:140], "summary": summ[:300], "tickers": tick, "words": len(md.split())}
        side = read_json(rdir / f"{d}.json", None)
        if isinstance(side, dict):
            e["vibe"] = side.get("vibe")
            picks = []
            for pk in side.get("picks", [])[:30]:
                t = pk.get("t"); b = bars.get(t) or []
                idx = next((i for i, r in enumerate(b) if r[0] >= d), None)
                res = {"t": t, "bias": pk.get("bias"), "why": (pk.get("why") or "")[:200]}
                if idx is not None and idx > 0:
                    # Reports come out BEFORE the open, so the gap (prior close -> open) is already known when
                    # Luca reads them. Everything below is measured FROM THE OPEN; the gap is shown separately.
                    base = b[idx - 1][4]
                    o, h, l, c = b[idx][1], b[idx][2], b[idx][3], b[idx][4]
                    sgn = 1 if "bull" in (pk.get("bias") or "").lower() else -1 if "bear" in (pk.get("bias") or "").lower() else 0
                    if base and o:
                        res["gap"] = _r((o / base - 1) * 100, 2)
                        res["oc"] = _r((c / o - 1) * 100, 2)      # open -> close, report day
                        res["oh"] = _r((h / o - 1) * 100, 2)      # open -> high
                        res["ol"] = _r((l / o - 1) * 100, 2)      # open -> low
                        prior = b[max(1, idx - 14):idx]
                        trs = [max(r[2], q[4]) - min(r[3], q[4]) for q, r in zip(b[max(0, idx - 15):idx - 1], prior)]
                        atr_pct = (sum(trs) / len(trs)) / base * 100 if trs else None
                        res["atrPct"] = _r(atr_pct, 2) if atr_pct else None
                        if atr_pct:
                            if sgn:
                                run = res["oh"] if sgn > 0 else -res["ol"]
                                big, closed = run >= atr_pct, res["oc"] * sgn > 0
                                res["run"] = _r(run, 2)
                                res["grade"] = "Hit" if big and closed else "Partial" if (big or closed) else "Miss"
                            else:
                                res["grade"] = "Big range" if (h - l) / o * 100 >= atr_pct else "Quiet"
                        # follow-up: from the report day's OPEN to the close 1, 5 and 20 trading days later
                        for n, k in ((1, "r1"), (5, "r5"), (20, "r20")):
                            j = idx + n - 1
                            if j < len(b):
                                res[k] = _r((b[j][4] / o - 1) * 100, 2)
                        if sgn and res.get("r5") is not None:
                            res["right5"] = (res["r5"] * sgn) > 0
                picks.append(res)
            e["picks"] = picks
            ses = [x for x in picks if x.get("grade") in ("Hit", "Partial", "Miss")]
            if ses:
                e["session"] = {"hit": sum(x["grade"] == "Hit" for x in ses), "partial": sum(x["grade"] == "Partial" for x in ses), "of": len(ses)}
            graded = [x for x in picks if "right5" in x]
            if graded:
                e["hit5"] = {"right": sum(x["right5"] for x in graded), "of": len(graded)}
        out.append(e)
    out.sort(key=lambda e: e["date"], reverse=True)
    write_json(rdir / "index.json", out)
    return out


def build(sources):
    bars = cache_get("bars", {})
    profiles = cache_get("sec_profiles", {})
    filings = cache_get("sec_filings", {})
    insiders = cache_get("sec_insiders", {})
    fins = cache_get("sec_financials", {})
    news = cache_get("news", {})
    news_cut = (now_utc() - dt.timedelta(days=SITE_NEWS_DAYS)).timestamp()
    market_news = cache_get("market_news", [])
    earnings = cache_get("earnings", [])
    ext_earn = cache_get("ext_earn", {}) or {}
    olk = (read_json(DATA / "outlook_stocks.json", {}) or {}).get("stocks") or {}
    fhp = cache_get("fh_profiles", {})
    peers = cache_get("fh_peers", {})
    recs = cache_get("fh_recs", {})
    macro = cache_get("macro", {"series": [], "events": []})
    politics = cache_get("politics", {})
    metrics = cache_get("fh_metrics", {})
    ehist = cache_get("fh_earnhist", {})
    congress = cache_get("congress", {}) or {}
    shorth = cache_get("short_hist", {}) or {}
    market_ins = cache_get("market_insiders", {}) or {}
    curated = read_json(CURATED / "relationships.json", {"entities": {}, "links": []})
    resolved = set(read_json(CURATED / "checks_resolved.json", []))
    spy = bars.get("SPY")

    over, people_by_t, ins_txn = [], {}, {}
    for t in TICKERS:
        f = {"t": t, "name": NAME[t], "group": GROUP[t]}
        f.update(price_factors(bars.get(t), spy))
        ns = nasdaq_share(t, bars.get(t))
        if ns:
            f["nasdaqShare"] = ns
        txns, ppl, isum = insider_view(insiders.get(t, {}))
        people_by_t[t], ins_txn[t] = ppl, txns
        f["insider"] = isum
        f.update(news_factors(news.get(t, [])))
        f.update(next_earnings(earnings, t))
        if not f.get("earnings"):   # beyond the calendar's window: Nasdaq/Zacks date, else the outlook's estimate from SEC report history
            f["earnings"] = _earn_fallback(t, ext_earn, olk)
        recent8k = [x for x in filings.get(t, []) if x["form"].startswith("8-K") and x["date"] >= str(today() - dt.timedelta(days=2))]
        if recent8k:
            f["filing8k"] = describe_items(recent8k[0].get("items")) or "event"
        fp = fhp.get(t) or {}
        f["mcap"] = fp.get("marketCapitalization")
        f["industry"] = fp.get("finnhubIndustry")
        attention_score(f)
        over.append(f)

    bench = []
    for sym, label in BENCHMARKS:
        pf = price_factors(bars.get(sym), spy)
        if pf:
            bench.append({"t": sym, "name": label, **{k: pf.get(k) for k in ("last", "chg", "trend", "trendLabel", "ret5", "ret20", "rsi")}})

    # session vibe
    valid = [f for f in over if f.get("last")]
    tdy = today().isoformat()
    vibe = {}
    if valid:
        up = sum(1 for f in valid if (f.get("chg") or 0) > 0)
        above50 = sum(1 for f in valid if (f.get("vsSma50") or -1) > 0)
        sents = [f["sent24h"] for f in valid if f.get("sent24h") is not None]
        vix = next((b for b in bench if b["t"] == "^VIX"), {})
        spyb = next((b for b in bench if b["t"] == "SPY"), {})
        score = (up / len(valid) - 0.5) * 2 * 30 + (above50 / len(valid) - 0.5) * 2 * 30 + (spyb.get("trend") or 0) * 0.25
        score += (np.mean(sents) * 30 if sents else 0) - (max(0, (vix.get("last") or 18) - 20) * 2)
        vibe = {"upPct": _r(up / len(valid) * 100, 0), "above50Pct": _r(above50 / len(valid) * 100, 0),
                "avgTrend": _r(np.mean([f.get("trend") or 0 for f in valid]), 0), "newsTone": _r(np.mean(sents)) if sents else None,
                "unusualVolume": [f["t"] for f in valid if (f.get("rvol") or 0) >= 1.8],
                "eventsToday": [e for e in macro.get("events", []) if e["date"] == tdy],
                "earningsToday": [f["t"] for f in valid if f.get("earnings") and f["earnings"]["days"] == 0 and not f["earnings"].get("est")],
                "score": int(round(score)),
                "label": "Risk-on" if score >= 25 else "Lean risk-on" if score >= 8 else "Risk-off" if score <= -25 else "Lean risk-off" if score <= -8 else "Mixed"}
        groups = {}
        for f in valid:
            groups.setdefault(f["group"], []).append(f)
        vibe["groups"] = [{"g": g, "label": GROUPS[g], "chg": _r(np.mean([x.get("chg") or 0 for x in lst])),
                           "trend": _r(np.mean([x.get("trend") or 0 for x in lst]), 0), "n": len(lst)} for g, lst in groups.items()]

    corr = correlations(bars)
    g = graph(people_by_t, peers, curated)
    prev_alerts = read_json(STATE / "alerts.json", [])
    alerts, new_alerts = make_alerts(over, filings, ins_txn, macro.get("events", []), prev_alerts)
    flags, facts = change_checks(profiles, people_by_t, filings, curated, fhp, fins, sources,
                                 read_json(STATE / "facts.json", {}), resolved)

    # write everything
    write_json(DATA / "overview.json", {"generated": iso(), "tickers": over, "benchmarks": bench, "vibe": vibe,
                                        "groups": GROUPS, "focus": FOCUS, "opportunities": sorted(
                                            [{"t": f["t"], "attention": f.get("attention"), "bias": f.get("bias"), "reasons": f.get("reasons")}
                                             for f in valid], key=lambda x: -(x["attention"] or 0))})
    for t in TICKERS:
        b = bars.get(t) or []
        write_json(DATA / "bars" / f"{safe_name(t)}.json", b[-1300:])
        rel = [e for e in g["edges"] if (e["from"] == t or e["to"] == t) and e["type"] != "person"]
        prof = dict(profiles.get(t) or {})
        fp = fhp.get(t) or {}
        prof.update({"logo": fp.get("logo"), "weburl": fp.get("weburl") or prof.get("website"), "ipo": fp.get("ipo"),
                     "industry": fp.get("finnhubIndustry"), "mcap": fp.get("marketCapitalization"), "country": fp.get("country")})
        ppl = sorted(people_by_t.get(t, {}).values(), key=lambda p: (not p["officer"], not p["director"], p["name"] or ""))
        write_json(DATA / "company" / f"{safe_name(t)}.json", {
            "t": t, "name": NAME[t], "group": GROUP[t], "profile": prof,
            "factors": next(f for f in over if f["t"] == t),
            "people": ppl, "insiderTxns": ins_txn.get(t, []), "filings": (filings.get(t) or [])[:200],
            "financials": fins.get(t) or {}, "news": [x for x in news.get(t, []) if (x.get("ts") or 0) >= news_cut][:250], "politics": politics.get(t) or {},
            "recs": recs.get(t) or [], "relationships": rel, "peers": peers.get(t) or [],
            "checks": [c for c in flags if c["t"] == t], "metrics": metrics.get(t) or {}, "earningsHist": ehist.get(t) or [],
            "congress": [x for x in congress.get("trades", []) if x.get("t") == t][:150],
            "shortHist": shorth.get(t.replace(".", "")) or shorth.get(t) or [],
            "marketInsiders": [x for x in market_ins.get("txns", []) if x.get("t") == t][:50]})
    people_index = {}
    for t, ppl in people_by_t.items():
        for cik, p in ppl.items():
            e = people_index.setdefault(cik, {"cik": cik, "name": p["name"], "roles": []})
            e["roles"].append({"t": t, "title": p["title"], "director": p["director"], "officer": p["officer"],
                               "tenPct": p["tenPct"], "first": p["first"], "last": p["last"]})
    # other listed companies where each person filed as an insider in the last 4 months (whole market, from the daily index)
    roles_st = cache_get("market_roles", {}) or {}
    from insiders_market import elsewhere
    for cik, e in people_index.items():
        e["txns"] = [dict(x, t=t) for t in TICKERS for x in ins_txn.get(t, []) if x["cik"] == cik][:40]
        e["elsewhere"] = elsewhere(cik, roles_st.get("o", {}), roles_st.get("iss", {}), skip={r["t"] for r in e["roles"]})[:12]
    write_json(DATA / "people.json", people_index)
    if congress.get("trades"):
        mine = set(TICKERS)
        whomap = cache_get("sig_whomap", {}) or {}  # party / state of each member, from the radar robot
        ctr = []
        for x in congress["trades"][:4000]:
            w = whomap.get(x["who"]) or {}
            ctr.append({**x, "party": x.get("party") or w.get("party", ""), "state": x.get("state") or w.get("state", ""), "member": w.get("id")})
        write_json(DATA / "congress.json", {"generated": congress.get("generated"), "notes": congress.get("notes"),
                                            "trades": ctr, "mine": [x for x in ctr if x.get("t") in mine][:600]})
    if market_ins.get("txns"):
        fl = cache_get("sig_flags", {}) or {}  # funds and prices that don't match the market, from the radar robot
        itx = [{**x, "flag": fl.get(f"{x.get('url')}|{x.get('date')}|{x.get('shares')}")} for x in market_ins["txns"]]
        write_json(DATA / "insiders_market.json", {"generated": market_ins.get("generated"), "txns": itx,
                                                   "clusters": [c for c in market_ins.get("clusters") or [] if c.get("t") and c["t"] != "NONE"]})
    write_json(DATA / "graph.json", g)
    write_json(DATA / "correlations.json", corr or {})
    write_json(DATA / "macro.json", macro)
    write_json(DATA / "alerts.json", alerts)
    write_json(DATA / "checks.json", flags)
    allnews = sorted([dict(i, t=t) for t in TICKERS for i in news.get(t, [])[:60]], key=lambda x: -(x["ts"] or 0))[:800]
    write_json(DATA / "news.json", {"market": market_news, "watchlist": allnews})
    write_json(STATE / "alerts.json", alerts)
    write_json(STATE / "facts.json", facts)
    try:
        report_index(bars)
    except Exception as e:  # never let the report library break the data run
        print("report index:", e)
    try:
        import feed
        print("feed:", feed.build(over, alerts, g))
    except Exception as e:  # the timeline/calendar must never break the data run
        import traceback
        traceback.print_exc()
        print("feed:", e)
    return {"alerts_new": len(new_alerts), "checks": len(flags)}
