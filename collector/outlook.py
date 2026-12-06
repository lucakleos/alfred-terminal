"""Session outlook: ten forecasting models that each look at the NEXT New York session in a different way,
plus what betting markets (Kalshi, Polymarket) say.

No AI here: every model is a written formula or a standard statistical method. Every model is replayed day by
day over ~10 years using only the data that existed on that day (walk-forward), so the track records are honest.

Target: the SPY and QQQ session from the open to the close (Luca trades inside the session), not close to close.
Output: site/data/outlook.json. Robot memory (state/cache): oh_base + oh_recent (daily prices), oh_news (news tone),
oh_rel (CPI and jobs report days), oh_log (every live forecast, graded after the close).
"""
import datetime as dt
import json
import math
import re
import time
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from common import BROWSER_UA, DATA, FRED_KEY, cache_get, cache_put, get, iso, read_json, today, write_json

NY = ZoneInfo("America/New_York")
TARGETS = ["SPY", "QQQ"]
START = "2014-01-01"
LEAN = 0.015   # a model's chance counts as "leaning" when at least 1.5 points away from the usual up-rate
OP = 0.5       # a model has an opinion (up or down) when its score is at least half its typical size
WARM = 500     # sessions of history before the first test forecast
NASDAQ_H = {"User-Agent": BROWSER_UA, "Accept": "application/json", "Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}
SYMS = {s: (s, "etf") for s in ["SPY", "QQQ", "IWM", "XLK", "XLY", "XLP", "XLU", "XLF", "XLE", "XLV", "XLI", "XLB", "SMH",
                                 "TLT", "IEF", "HYG", "LQD", "GLD", "UUP", "USO", "SPHB", "SPLV", "CPER", "EFA"]}
SYMS.update({"^VIX": ("VIX", "index"), "^VIX9D": ("VIX9D", "index"), "^VIX3M": ("VIX3M", "index"), "^GSPC": ("SPX", "index"),
             "^NDX": ("NDX", "index"), "^VIX1D": ("VIX1D", "index"), "^SKEW": ("SKEW", "index")})
SECTORS = ["XLK", "XLY", "XLP", "XLU", "XLF", "XLE", "XLV", "XLI", "XLB"]
# FOMC statement days 2014-2020 (federalreserve.gov meeting calendars); later years come from feed.FOMC_PAST
FOMC_OLD = ["2014-01-29", "2014-03-19", "2014-04-30", "2014-06-18", "2014-07-30", "2014-09-17", "2014-10-29", "2014-12-17",
            "2015-01-28", "2015-03-18", "2015-04-29", "2015-06-17", "2015-07-29", "2015-09-17", "2015-10-28", "2015-12-16",
            "2016-01-27", "2016-03-16", "2016-04-27", "2016-06-15", "2016-07-27", "2016-09-21", "2016-11-02", "2016-12-14",
            "2017-02-01", "2017-03-15", "2017-05-03", "2017-06-14", "2017-07-26", "2017-09-20", "2017-11-01", "2017-12-13",
            "2018-01-31", "2018-03-21", "2018-05-02", "2018-06-13", "2018-08-01", "2018-09-26", "2018-11-08", "2018-12-19",
            "2019-01-30", "2019-03-20", "2019-05-01", "2019-06-19", "2019-07-31", "2019-09-18", "2019-10-30", "2019-12-11",
            "2020-01-29", "2020-03-03", "2020-03-16", "2020-04-29", "2020-06-10", "2020-07-29", "2020-09-16", "2020-11-05", "2020-12-16"]

# What each model is, in plain English. The site shows this text as is.
MODELS = [
    {"id": "band", "name": "Rubber Band", "style": "Mean reversion", "method": "Fixed formula",
     "idea": "Markets overshoot in the short run. After a fast drop the next session tends to bounce, after a fast rise it tends to cool off. It bets against the last few days.",
     "formula": ["z3 = 3-day move ÷ normal 3-day move (20-day volatility × √3)", "RSI2 = 2-day RSI (0 = sold hard, 100 = bought hard)",
                 "stretch = distance from the 5-day average ÷ normal daily move", "streak = up or down days in a row",
                 "score = −(0.4·z3 + 0.3·(RSI2−50)/30 + 0.2·stretch/1.5 + 0.1·streak/2)"],
     "data": "SPY / QQQ daily prices (Nasdaq)"},
    {"id": "tide", "name": "Tide", "style": "Trend following", "method": "Fixed formula",
     "idea": "Big trends last for months. In a long uptrend, up sessions are more common and dips get bought. In a downtrend the opposite. It ignores the last few days and looks at the big picture.",
     "formula": ["d200 = price vs its 200-day average", "cross = +1 if 50-day average is above the 200-day, −1 if below",
                 "m6 = 6-month move, m12 = 12-month move skipping the last month, slope = 100-day average's 1-month change",
                 "score = 2·(0.3·tanh(d200/5%) + 0.2·cross + 0.2·tanh(m6/10%) + 0.15·tanh(m12/15%) + 0.15·tanh(slope/2%))"],
     "data": "SPY / QQQ daily prices"},
    {"id": "flow", "name": "Flow", "style": "Volume and money flow", "method": "Fixed formula",
     "idea": "Volume shows who is in control. Heavy volume on up days means buyers are accumulating, heavy volume on down days means distribution. A huge-volume drop often marks a selling climax.",
     "formula": ["updn = log(volume on up days ÷ volume on down days, last 10 days), compared with the last year",
                 "acc − dist = days up >0.2% on rising volume minus days down >0.2% on rising volume (last 25)",
                 "climax = 1 if a big drop (1.5× normal) on 1.8× normal volume in the last 3 days",
                 "div = money flow (OBV, 20 days) vs price move (20 days)",
                 "score = 0.35·updn + 0.25·(acc−dist)/4 + 0.25·1.5·climax + 0.15·div"],
     "data": "SPY / QQQ daily prices and volume"},
    {"id": "fear", "name": "Fear Gauge", "style": "Volatility and fear", "method": "Logistic regression (learns weights)",
     "idea": "The options market prices fear. When short-term fear spikes above long-term fear (an inverted VIX curve), panic is usually near its peak and the next sessions tend to recover. When fear is cheap and rising, trouble can be starting.",
     "formula": ["curve = VIX ÷ 3-month VIX − 1 (above 0 = panic)", "spike = VIX vs its 60-day average (in standard deviations)",
                 "chg5 = VIX 5-day change", "vrp = VIX − realised 20-day volatility (fear premium)", "front = 9-day VIX ÷ VIX − 1", "level = log(VIX)",
                 "chance = 1 ÷ (1 + e^−(a + Σ wᵢ·featureᵢ)); weights wᵢ re-learned every month from past days only"],
     "data": "VIX, VIX9D, VIX3M (Cboe via Nasdaq), SPY"},
    {"id": "rotation", "name": "Rotation", "style": "Risk appetite across markets", "method": "Fixed formula",
     "idea": "Big money moves between risky and safe assets before the index moves. Junk bonds beating Treasuries, small caps beating large caps and copper beating gold mean appetite for risk is growing.",
     "formula": ["for each pair: 10-day change of A ÷ B, compared with the last year (z-score)",
                 "pairs: discretionary/staples (XLY/XLP), small/large (IWM/SPY), junk/Treasuries (HYG/IEF), high-beta/low-vol (SPHB/SPLV), copper/gold (CPER/GLD), chips/market (SMH/SPY)",
                 "breadth = share of the 9 sector funds above their 20-day average", "score = average of the pair z-scores and 3·(breadth − 0.5)"],
     "data": "13 ETFs (Nasdaq)"},
    {"id": "almanac", "name": "Almanac", "style": "Calendar effects", "method": "Historical averages (shrunk toward zero)",
     "idea": "Some days of the calendar have behaved differently for decades: the turn of the month, the day before a holiday, Fed decision days, options expiry, the Santa rally. It adds up what history says about tomorrow's date.",
     "formula": ["for every effect that applies to the next session (weekday, month, turn of month, holiday, Fed day, CPI day, jobs day, options expiry, Santa rally, mid-month):",
                 "effect = (sum of past session returns on those days − count × overall average) ÷ (count + 30)",
                 "score = sum of the effects ÷ normal session move"],
     "data": "SPY / QQQ sessions since 2014, Fed calendar, FRED release dates"},
    {"id": "news", "name": "Newsreader", "style": "Change in news mood", "method": "Fixed formula",
     "idea": "It reads the tone of thousands of news articles about the stock market and the economy, and asks whether the mood is getting better or worse than in the last weeks. The change matters, not the level.",
     "formula": ["tone = average tone of articles since the last session (GDELT, −10 very negative to +10 very positive)",
                 "change = (tone − average of the 20 days before) ÷ normal daily wobble (60 days)",
                 "score = 0.65·change(markets) + 0.35·change(economy)"],
     "data": "GDELT news database (worldwide news, updated every 15 minutes)"},
    {"id": "historian", "name": "Historian", "style": "Pattern matching", "method": "Nearest neighbours",
     "idea": "It finds the 50 past days that looked most like today (recent moves, trend, volatility, VIX, volume) and checks what happened in the session after each of them.",
     "formula": ["today = 9 numbers: 1, 5 and 20-day moves, distance from the 50 and 200-day averages, short vs long volatility, VIX rank, VIX 5-day change, volume vs normal",
                 "distance = √Σ(differences²) after putting every number on the same scale",
                 "chance = (up sessions among the 50 closest, weighted by closeness + 1) ÷ (total weight + 2)"],
     "data": "SPY / QQQ prices and volume, VIX"},
    {"id": "regime", "name": "Regime Detective", "style": "Hidden market states", "method": "Hidden Markov model",
     "idea": "Markets switch between a calm state and a stormy state that you cannot see directly. It estimates which state we are in from daily moves and ranges, and how sessions usually go in that state.",
     "formula": ["each day's (move, range) comes from one of 2 hidden states, each with its own average and spread",
                 "the states and switching odds are learned with the Baum-Welch algorithm, re-learned every 3 months",
                 "chance = Σ P(state today) × up-rate of the next session in that state"],
     "data": "SPY / QQQ daily moves and high-low ranges"},
    {"id": "quant", "name": "Quant", "style": "Learns from all the others", "method": "Stacked logistic regression",
     "idea": "It does not look at markets directly. It looks at every other model (ours and the imported ones) and learns, from the last five years, which ones have actually been right and how much to trust each. It does this separately for the next session, week and month.",
     "formula": ["inputs = each model's view (log-odds vs the usual up-rate)", "weights re-learned every month on the last 1,250 sessions, with a penalty that keeps weights small",
                 "chance = 1 ÷ (1 + e^−(a + Σ wᵢ·viewᵢ))"],
     "data": "The other 16 models"},
]
RANGE_INFO = {"name": "Range", "style": "How big the session will be", "method": "GARCH(1,1) + VIX + event calendar",
              "idea": "It does not guess the direction. It forecasts how much the index will move, so you know if it should be a calm or a wild session.",
              "formula": ["σ(GARCH) = √(ω + α·yesterday's move² + β·yesterday's variance)", "σ(VIX) = VIX ÷ √252",
                          "range = a·σ(GARCH) + b·σ(VIX), a and b fitted on past sessions", "× extra factor on Fed, CPI and jobs days (measured on past events)"],
              "data": "SPY / QQQ prices, VIX, Fed and data-release calendars"}
# how each model is classified on the "Who thinks alike" tab
_CLS = {"band": ("Mean reversion", ["Price"], "next", "Formula"), "tide": ("Trend", ["Price"], "month", "Formula"),
        "flow": ("Volume", ["Price", "Volume"], "week", "Formula"), "fear": ("Volatility", ["VIX family", "Price"], "week", "Learned"),
        "rotation": ("Cross-market", ["Sector & asset funds"], "week", "Formula"), "almanac": ("Calendar", ["Calendar", "Price"], "next", "History"),
        "news": ("Sentiment", ["News tone"], "next", "Formula"), "historian": ("Pattern matching", ["Price", "Volume", "VIX family"], "next", "Learned"),
        "regime": ("Hidden states", ["Price"], "week", "Statistical"), "quant": ("Ensemble", ["Other models"], "next", "Learned")}
for _m in MODELS:
    _f, _i, _b, _k = _CLS[_m["id"]]
    _m.update({"origin": "ours", "family": _f, "inputs": _i, "built": _b, "kind": _k})
VOTERS = [m["id"] for m in MODELS if m["id"] != "quant"]
HZ = [("next", 1), ("week", 5), ("month", 21)]   # horizon and how many sessions until its outcome is known
EFF_NAME = {**{f"dow{i}": f"{n}s" for i, n in enumerate(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])},
            **{f"m{i}": dt.date(2000, i, 1).strftime("%B") + " sessions" for i in range(1, 13)},
            "tom_last": "Last session of the month", "tom_first": "First 3 sessions of the month", "preh": "Day before a market holiday",
            "posth": "Day after a market holiday", "fomc": "Fed decision day", "fomc1": "Day after a Fed decision", "cpi": "CPI (inflation) report day",
            "jobs": "Jobs report day", "opex": "Monthly options expiry (3rd Friday)", "opex_mon": "Monday after options expiry",
            "santa": "Santa rally window (24 Dec to 2nd session of January)", "mid": "Middle of the month (9th to 15th)",
            "earn": "Earnings reaction session", "earn_pre": "Session before an earnings reaction"}


# ---------------------------------------------------------------- small helpers
def sig(x):
    return 1.0 / (1.0 + np.exp(-x))


def logit(p):
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return np.log(p / (1 - p))


def R(x, d=4):
    try:
        x = float(x)
    except Exception:
        return None
    return None if math.isnan(x) or math.isinf(x) else round(x, d)


def pc(x, d=2):
    return "–" if x is None or (isinstance(x, float) and math.isnan(x)) else f"{x * 100:+.{d}f}%"


def zr(x, n=250, mp=60):
    m, s = x.rolling(n, min_periods=mp).mean(), x.rolling(n, min_periods=mp).std()
    return (x - m) / s.replace(0, np.nan)


def rsi(c, n):
    d = c.diff()
    au = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    ad = (-d).clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + au / ad.replace(0, np.nan))


def streak(c):
    out, k = [], 0
    for x in c.diff().values:
        k = 0 if (np.isnan(x) or x == 0) else (k + 1 if k > 0 else 1) if x > 0 else (k - 1 if k < 0 else -1)
        out.append(k)
    return pd.Series(out, index=c.index, dtype=float)


def fit_logit(X, y, l2=1.0, iters=30, w0=None, off=None, intercept=True):
    """Logistic regression by Newton's method, with an L2 penalty on the weights (not the intercept).
    off: a known starting point per row (here: the usual up-rate, in log-odds), so the weights only learn the extra.
    intercept=False: no constant term, so a zero score always means exactly the usual rate."""
    n, k = X.shape
    if not intercept:
        A, Rg = X, np.eye(k) * l2
        w = np.zeros(k)
        off = np.zeros(n) if off is None else off
        for _ in range(iters):
            p = sig(A @ w + off)
            g = A.T @ (p - y) + Rg @ w
            H = (A * (p * (1 - p))[:, None]).T @ A + Rg
            try:
                step = np.linalg.solve(H, g)
            except np.linalg.LinAlgError:
                break
            w = w - step
            if np.abs(step).max() < 1e-7:
                break
        return np.concatenate([[0.0], w])
    A = np.hstack([np.ones((n, 1)), X])
    w = np.zeros(k + 1) if w0 is None else w0.copy()
    off = np.zeros(n) if off is None else off
    Rg = np.eye(k + 1) * l2
    Rg[0, 0] = 1.0
    for _ in range(iters):
        p = sig(A @ w + off)
        g = A.T @ (p - y) + Rg @ w
        H = (A * (p * (1 - p))[:, None]).T @ A + Rg
        try:
            step = np.linalg.solve(H, g)
        except np.linalg.LinAlgError:
            break
        w = w - step
        if np.abs(step).max() < 1e-7:
            break
    return w


def calibrate(s, yn, base, refit=21, minn=250, gap=1):
    """Turn a model's raw score into a chance: p = 1/(1+e^-(usual + b*score)), with b learned only from days whose
    outcome was already known. No constant term, so a zero score means exactly the usual rate and the chance is
    always on the same side as the model's opinion. b can't go below 0: if the model's logic hasn't worked,
    it goes quiet (its chance stays at the usual rate)."""
    s, yn = np.asarray(s, float), np.asarray(yn, float)
    off = logit(np.nan_to_num(np.asarray(base, float), nan=0.53))
    n, p, w, sd = len(s), np.full(len(s), np.nan), None, 1.0
    for t in range(n):
        if np.isnan(s[t]):
            continue
        if w is None or t % refit == 0:
            k = max(0, t - gap + 1)   # row i's outcome is known once row i+gap is over (gap 1 = next session)
            m = ~np.isnan(s[:k]) & ~np.isnan(yn[:k])
            if m.sum() < minn:
                continue
            x, y = s[:k][m], yn[:k][m]
            sd = float(np.std(x)) or 1.0
            w = fit_logit((x / sd)[:, None], y, l2=3.0 * gap, off=off[:k][m], intercept=False)
            if w[1] <= 0:
                w = np.array([0.0, 0.0])
        p[t] = sig(off[t] + w[0] + w[1] * s[t] / sd)
    return p, (None if w is None else {"a": float(w[0]), "b": float(w[1]), "sd": sd})


def wf_logit(F, yn, base, refit=21, minn=500, l2=5.0, window=None, gap=1):
    """Walk-forward logistic regression on several inputs (standardised on the training days), starting from
    the usual up-rate."""
    A, yn = F.values.astype(float), np.asarray(yn, float)
    off = logit(np.nan_to_num(np.asarray(base, float), nan=0.53))
    n, p, W = len(A), np.full(len(A), np.nan), None
    ok = ~np.isnan(A).any(1)
    for t in range(n):
        if not ok[t]:
            continue
        if W is None or t % refit == 0:
            k = max(0, t - gap + 1)
            lo = 0 if window is None else max(0, k - window)
            m = ok[lo:k] & ~np.isnan(yn[lo:k])
            if m.sum() < minn:
                continue
            Xt, Y = A[lo:k][m], yn[lo:k][m]
            mu, sd = Xt.mean(0), Xt.std(0) + 1e-9
            W = (fit_logit(np.clip((Xt - mu) / sd, -4, 4), Y, l2=l2, off=off[lo:k][m]), mu, sd)
        w, mu, sd = W
        p[t] = sig(off[t] + w[0] + np.clip((A[t] - mu) / sd, -4, 4) @ w[1:])
    return p, W


# ---------------------------------------------------------------- data
def _num(v):
    try:
        return float(str(v).replace("$", "").replace(",", ""))
    except Exception:
        return None


def nasdaq_hist(code, cls, start):
    j = get(f"https://api.nasdaq.com/api/quote/{code}/historical",
            params={"assetclass": cls, "fromdate": start, "todate": today().isoformat(), "limit": 9999},
            headers=NASDAQ_H, host_gap=0.6, tries=2)
    rows = (((j or {}).get("data") or {}).get("tradesTable") or {}).get("rows") or []
    out = []
    for r in rows:
        try:
            m, d, y = r["date"].split("/")
        except Exception:
            continue
        c = _num(r.get("close"))
        if not c:
            continue
        o, h, l = _num(r.get("open")) or c, _num(r.get("high")), _num(r.get("low"))
        h, l = h or max(o, c), l or min(o, c)
        out.append([f"{y}-{m}-{d}", round(o, 4), round(h, 4), round(l, 4), round(c, 4), int(_num(r.get("volume")) or 0)])
    return sorted(out)


CBOE = {"^VIX": "VIX", "^VIX9D": "VIX9D", "^VIX3M": "VIX3M", "^VIX1D": "VIX1D", "^SKEW": "SKEW"}
FREDS = {"^VIX": "VIXCLS", "^VIX3M": "VXVCLS", "^GSPC": "SP500"}


def cboe_hist(name, start=START):
    """Cboe's free daily history files (DATE,OPEN,HIGH,LOW,CLOSE or DATE,CLOSE)."""
    txt = get(f"https://cdn.cboe.com/api/global/us_indices/daily_prices/{name}_History.csv", as_json=False,
              headers={"User-Agent": BROWSER_UA}, host_gap=0.5, tries=2, timeout=40)
    rows = []
    for line in txt.splitlines()[1:]:
        p = [x.strip() for x in line.split(",")]
        try:
            m, d, y = p[0].split("/")
            vals = [float(x) for x in p[1:] if x]
        except Exception:
            continue
        ds = f"{y}-{int(m):02d}-{int(d):02d}"
        if not vals or ds < start:
            continue
        c = vals[-1]
        o, h, l = (vals[0], vals[1], vals[2]) if len(vals) >= 4 else (c, c, c)
        rows.append([ds, round(o, 4), round(h, 4), round(l, 4), round(c, 4), 0])
    return sorted(rows)


def fred_hist(sid, start=START):
    if not FRED_KEY:
        raise RuntimeError("no FRED key")
    j = get("https://api.stlouisfed.org/fred/series/observations",
            params={"series_id": sid, "api_key": FRED_KEY, "file_type": "json", "observation_start": start}, host_gap=0.55)
    return [[o["date"], *[round(float(o["value"]), 4)] * 4, 0] for o in j.get("observations") or [] if o.get("value") not in (".", "", None)]


def fetch(s, code, cls, start, errors):
    """Nasdaq first; indexes it does not serve (VIX family, S&P 500) come from Cboe's files or FRED."""
    rows = []
    try:
        rows = nasdaq_hist(code, cls, start)
    except Exception as e:
        errors[f"px {s} nasdaq"] = str(e)[:60]
    if cls != "index" or len(rows) >= 60:
        return rows
    alt = []
    if s in CBOE:
        try:
            alt = cboe_hist(CBOE[s], start)
        except Exception as e:
            errors[f"px {s} cboe"] = str(e)[:60]
    if len(alt) < 20 and s in FREDS:
        try:
            alt = fred_hist(FREDS[s], start)
        except Exception as e:
            errors[f"px {s} fred"] = str(e)[:60]
    m = {r[0]: r for r in alt}
    m.update({r[0]: r for r in rows})
    return [m[d] for d in sorted(m)]


def history(errors):
    """~10 years of daily bars. The long part is fetched once a month, the last 45 days every run."""
    base, rec = cache_get("oh_base", {}) or {}, cache_get("oh_recent", {}) or {}
    month, changed = today().strftime("%Y-%m"), False
    for s, (code, cls) in SYMS.items():
        b = base.get(s)
        if not b or b.get("month") != month or len(b.get("rows") or []) < 60:
            rows = fetch(s, code, cls, START, errors)
            if len(rows) >= 60:
                base[s], rec[s], changed = {"month": month, "rows": rows}, [], True
            else:
                errors[f"px {s}"] = f"only {len(rows)} rows"
        else:
            rows = fetch(s, code, cls, (today() - dt.timedelta(days=45)).isoformat(), errors)
            rec[s] = [r for r in rows if r[0] > b["rows"][-1][0]]
    if changed:
        cache_put("oh_base", base)
    cache_put("oh_recent", rec)
    H = {}
    for s in SYMS:
        rows = list((base.get(s) or {}).get("rows") or [])
        rows += [r for r in rec.get(s) or [] if not rows or r[0] > rows[-1][0]]
        if rows:
            H[s] = rows
    return H


def release_days(errors):
    st = cache_get("oh_rel", {}) or {}
    if st.get("cpi") and time.time() - st.get("at", 0) < 6 * 86400:
        return st
    out = {"at": time.time()}
    for key, rid in (("cpi", 10), ("jobs", 50)):
        try:
            if not FRED_KEY:
                raise RuntimeError("no FRED key")
            j = get("https://api.stlouisfed.org/fred/release/dates",
                    params={"release_id": rid, "api_key": FRED_KEY, "file_type": "json", "realtime_start": "2013-01-01",
                            "realtime_end": "9999-12-31", "include_release_dates_with_no_data": "true", "limit": 10000,
                            "sort_order": "asc"}, host_gap=0.55)
            out[key] = sorted({r["date"] for r in j.get("release_dates") or []})
        except Exception as e:
            errors[f"release {key}"] = str(e)[:80]
            out[key] = st.get(key) or []
    cache_put("oh_rel", out)
    return out


GDQ = {"mkt": '("stock market" OR "wall street" OR "stock prices" OR "S&P 500") sourcelang:english',
       "eco": '("us economy" OR inflation OR recession OR "interest rates" OR "jobs report") sourcelang:english'}


def _gdelt(q, mode, a, b):
    txt = get("https://api.gdeltproject.org/api/v2/doc/doc",
              params={"query": q, "mode": mode, "format": "json", "startdatetime": a, "enddatetime": b},
              headers={"User-Agent": BROWSER_UA}, host_gap=6.0, tries=2, timeout=60, as_json=False)
    try:
        j = json.loads(txt)
    except Exception:
        raise RuntimeError("not JSON: " + re.sub(r"\s+", " ", txt or "")[:70])
    day = {}
    for s in (j or {}).get("timeline") or []:
        for x in s.get("data") or []:
            d = str(x.get("date") or "")[:8]
            if len(d) == 8 and x.get("value") is not None:
                day.setdefault(f"{d[:4]}-{d[4:6]}-{d[6:]}", []).append(float(x["value"]))
    return day


def news_tone(errors):
    """Daily average news tone (GDELT) for the stock market and the US economy, plus article counts.
    GDELT's free search only reaches back ~3 months, so every run keeps what it got: the history grows each day."""
    st = cache_get("oh_news", {}) or {}
    now = dt.datetime.now(dt.timezone.utc)
    if time.time() - st.get("at", 0) < 2 * 3600 and st.get("mkt"):
        return st
    end, td = now.strftime("%Y%m%d%H%M%S"), now.date().isoformat()
    for key, mode in (("mkt", "timelinetone"), ("eco", "timelinetone"), ("vol", "timelinevolraw")):
        q = GDQ["eco" if key == "eco" else "mkt"]
        ser = st.get(key) or {}
        back = 85 if len(ser) < 60 else 12
        try:
            got = _gdelt(q, mode, (now - dt.timedelta(days=back)).strftime("%Y%m%d000000"), end)
            if not got:
                raise RuntimeError("empty answer")
            agg = sum if key == "vol" else (lambda v: sum(v) / len(v))
            for d, v in got.items():
                if d < td:
                    ser[d] = round(agg(v), 4)
                else:
                    st[f"{key}_today"] = round(agg(v), 4)
            st[key] = dict(sorted(ser.items()))
        except Exception as e:
            errors[f"gdelt {key}"] = str(e)[:80]
    st["at"] = time.time()
    cache_put("oh_news", st)
    return st


# ---------------------------------------------------------------- outside "crowd" forecasts
def _kprice(m, side):
    for k in (f"{side}", f"{side}_dollars"):
        v = m.get(k)
        if v not in (None, ""):
            v = float(v)
            return v / 100 if k == side and v > 1 else v
    return None


def kalshi(series, target_date, prev_close, errors):
    """Kalshi 'index above X at the close' markets for the target day -> chance the index closes above yesterday."""
    j = get("https://api.elections.kalshi.com/trade-api/v2/events",
            params={"series_ticker": series, "status": "open", "with_nested_markets": "true", "limit": 50},
            headers={"User-Agent": BROWSER_UA, "Accept": "application/json"}, host_gap=0.5, tries=2)
    want = dt.date.fromisoformat(target_date)
    evs = []
    for e in (j or {}).get("events") or []:
        m = re.search(r"-(\d\d)([A-Z]{3})(\d\d)(?:H(\d{4}))?", e.get("event_ticker") or "")
        if not m:
            continue
        try:
            d = dt.datetime.strptime(f"{m[3]}{m[2]}{m[1]}", "%d%b%y").date()
        except Exception:
            continue
        if d == want:
            evs.append((int(m[4] or 1600), e))
    for hour, e in sorted(evs, key=lambda x: -x[0])[:1]:   # the closing auction (4 pm New York) is the latest one
        pts, vol = [], 0
        for mk in e.get("markets") or []:
            bid, ask, last = _kprice(mk, "yes_bid"), _kprice(mk, "yes_ask"), _kprice(mk, "last_price")
            p = (bid + ask) / 2 if bid is not None and ask and ask > 0 else last
            st_ = mk.get("strike_type") or ""
            if p is None:
                continue
            vol += float(mk.get("volume") or 0)
            if st_.startswith("greater") and mk.get("floor_strike") is not None:
                pts.append((float(mk["floor_strike"]), p))
            elif st_.startswith("less") and mk.get("cap_strike") is not None:
                pts.append((float(mk["cap_strike"]), 1 - p))
        pts.sort()
        if len(pts) < 3:
            continue
        ks, ps = np.array([x[0] for x in pts]), np.array([x[1] for x in pts])
        ps = np.minimum.accumulate(ps)  # chance of closing above a higher level can't be bigger
        p_up = float(np.interp(prev_close, ks, ps[::-1][::-1])) if ks[0] <= prev_close <= ks[-1] else None
        med = float(np.interp(0.5, ps[::-1], ks[::-1])) if ps.min() < 0.5 < ps.max() else None
        return {"p": R(p_up, 3), "median": R(med, 1), "prev": R(prev_close, 2), "vol": int(vol), "n": len(pts), "hour": hour,
                "levels": [[R(k, 1), R(p, 3)] for k, p in pts][:: max(1, len(pts) // 14)],
                "title": e.get("title"), "url": f"https://kalshi.com/markets/{series.lower()}", "src": "Kalshi"}
    errors[f"kalshi {series}"] = f"no open market for {target_date}"
    return None


def polymarket_updown(target_date, errors):
    """Polymarket daily 'S&P 500 / Nasdaq Up or Down on <date>' markets."""
    d = dt.date.fromisoformat(target_date)
    label = f"{d.strftime('%B')} {d.day}".lower()
    out = {}
    for key, q, rx in (("SPY", "S&P 500 Up or Down", r"(s&p|spx)"), ("QQQ", "Nasdaq 100 Up or Down", r"(nasdaq|ndx|qqq)")):
        try:
            j = get("https://gamma-api.polymarket.com/public-search", params={"q": q, "events_status": "active", "limit_per_type": 30},
                    headers={"User-Agent": BROWSER_UA}, host_gap=0.8, tries=2)
            for e in (j or {}).get("events") or []:
                t = (e.get("title") or "")
                if not re.search(rx, t, re.I) or "up or down" not in t.lower() or label not in t.lower():
                    continue
                for mk in e.get("markets") or []:
                    outs = json.loads(mk.get("outcomes") or "[]")
                    prices = [float(x) for x in json.loads(mk.get("outcomePrices") or "[]")]
                    if "Up" in outs and prices:
                        out[key] = {"p": R(prices[outs.index("Up")], 3), "title": t, "vol": int(float(e.get("volume") or 0)),
                                    "url": f"https://polymarket.com/event/{e.get('slug')}", "src": "Polymarket"}
                        break
                if key in out:
                    break
        except Exception as e:
            errors[f"polymarket {key}"] = str(e)[:80]
    return out


# ---------------------------------------------------------------- calendar
def _hol():
    try:
        from feed import HOLIDAYS
        return HOLIDAYS
    except Exception:
        return {}


def next_trading_day(d):
    hol, x = _hol(), dt.date.fromisoformat(d)
    while True:
        x += dt.timedelta(days=1)
        if x.weekday() < 5 and hol.get(x.isoformat()) != "closed":
            return x.isoformat()


def fomc_days():
    try:
        from feed import FOMC_PAST
        return set(FOMC_OLD) | set(FOMC_PAST)
    except Exception:
        from config import FOMC_DAYS
        return set(FOMC_OLD) | set(FOMC_DAYS)


def effects(sd, j, ev):
    """Calendar effects that apply to session sd[j] (sd = all session dates + the next one)."""
    d = dt.date.fromisoformat(sd[j])
    prev = dt.date.fromisoformat(sd[j - 1]) if j > 0 else d - dt.timedelta(days=1)
    nx = dt.date.fromisoformat(sd[j + 1] if j + 1 < len(sd) else next_trading_day(sd[j]))
    k = 1
    while j - k >= 0 and sd[j - k][:7] == sd[j][:7]:
        k += 1
    out = [f"dow{d.weekday()}", f"m{d.month}"]
    if nx.month != d.month:
        out.append("tom_last")
    if k <= 3:
        out.append("tom_first")
    if (nx - d).days > (3 if d.weekday() == 4 else 1):
        out.append("preh")
    if (d - prev).days > (3 if d.weekday() == 0 else 1):
        out.append("posth")
    s, ps = d.isoformat(), prev.isoformat()
    if s in ev["fomc"]:
        out.append("fomc")
    if ps in ev["fomc"]:
        out.append("fomc1")
    if s in ev["cpi"]:
        out.append("cpi")
    if s in ev["jobs"]:
        out.append("jobs")
    if d.weekday() == 4 and 15 <= d.day <= 21:
        out.append("opex")
    if d.weekday() == 0 and 18 <= d.day <= 24:
        out.append("opex_mon")
    if (d.month == 12 and d.day >= 24) or (d.month == 1 and k <= 2):
        out.append("santa")
    if 9 <= d.day <= 15:
        out.append("mid")
    earn = ev.get("earn")
    if earn:   # stocks only: the session that reacts to an earnings report, and the one before it
        if s in earn:
            out.append("earn")
        if nx.isoformat() in earn:
            out.append("earn_pre")
    return out


# ---------------------------------------------------------------- the models
class Ctx:
    def __init__(self, idx, F, T, news, ev):
        self.idx, self.F, self.T, self.news, self.ev = idx, F, T, news, ev
        f = F[T]
        self.o, self.h, self.l, self.c, self.v = f["o"], f["h"], f["l"], f["c"], f["v"].replace(0, np.nan)
        self.lr = np.log(self.c).diff()
        self.vol20 = self.lr.rolling(20).std()
        self.sess = self.c / self.o - 1
        self.yn = (self.sess.shift(-1) > 0).astype(float).where(self.sess.shift(-1).notna())
        self.sn = self.sess.shift(-1)
        self.sd = list(idx) + [next_trading_day(idx[-1])]
        # every horizon: next session (open to close), next week (5 sessions) and next month (21 sessions), close to close
        self.Y, self.Rn, self.G = {"next": self.yn.values}, {"next": self.sn.values}, {"next": 1}
        for h, g in HZ[1:]:
            r = self.c.shift(-g) / self.c - 1
            self.Y[h], self.Rn[h], self.G[h] = (r > 0).astype(float).where(r.notna()).values, r.values, g
        self.bases = {h: pd.Series(self.Y[h]).shift(g).rolling(750, min_periods=250).mean().values for h, g in HZ}
        self.base = self.bases["next"]
        self.effs = [effects(self.sd, t + 1, ev) for t in range(len(idx))]
        self.macro = {}
        self.stock = False   # set by outlook_stocks for single stocks (earnings features, 10% drop, big-move forecast)

    def cc(self, s):
        f = self.F.get(s)
        return f["c"].ffill(limit=3) if f is not None else pd.Series(np.nan, index=self.idx)


def m_band(X):
    c, vol = X.c, X.vol20
    z3 = np.log(c / c.shift(3)) / (vol * np.sqrt(3))
    r2, stretch, stk = rsi(c, 2), np.log(c / c.rolling(5).mean()) / vol, streak(c)
    s = -(0.4 * z3.clip(-4, 4) + 0.3 * (r2 - 50) / 30 + 0.2 * stretch.clip(-4, 4) / 1.5 + 0.1 * stk.clip(-5, 5) / 2)
    k = int(stk.iloc[-1])
    why = [f"Last 3 sessions: {pc(c.iloc[-1] / c.iloc[-4] - 1)}, which is {z3.iloc[-1]:+.1f}× a normal 3-day move",
           f"2-day RSI: {r2.iloc[-1]:.0f} (under 10 = sold hard, over 90 = bought hard)",
           f"{abs(stretch.iloc[-1]):.1f}× a normal day's move {'above' if stretch.iloc[-1] > 0 else 'below'} its 5-day average",
           f"{abs(k)} {'up' if k > 0 else 'down'} day{'s' if abs(k) != 1 else ''} in a row" if k else "No streak"]
    return s, why, None


def m_tide(X):
    c = X.c
    s50, s100, s200 = c.rolling(50).mean(), c.rolling(100).mean(), c.rolling(200).mean()
    d200, cross = c / s200 - 1, np.sign(s50 - s200)
    m6, m12, sl = c / c.shift(126) - 1, c.shift(21) / c.shift(252) - 1, s100 / s100.shift(20) - 1
    s = 2 * (0.3 * np.tanh(d200 / 0.05) + 0.2 * cross + 0.2 * np.tanh(m6 / 0.10) + 0.15 * np.tanh(m12 / 0.15) + 0.15 * np.tanh(sl / 0.02))
    why = [f"{pc(d200.iloc[-1], 1)} vs its 200-day average", f"50-day average is {'above' if cross.iloc[-1] > 0 else 'below'} the 200-day ({'uptrend' if cross.iloc[-1] > 0 else 'downtrend'} signal)",
           f"6 months: {pc(m6.iloc[-1], 1)} · 12 months (skipping the last one): {pc(m12.iloc[-1], 1)}", f"100-day average is {'rising' if sl.iloc[-1] > 0 else 'falling'} ({pc(sl.iloc[-1], 1)} in a month)"]
    return s, why, None


def m_flow(X):
    c, v = X.c, X.v
    r = c.pct_change()
    upv, dnv = v.where(r > 0, 0).rolling(10).sum(), v.where(r < 0, 0).rolling(10).sum()
    updn = np.log((upv + 1) / (dnv + 1))
    higher = v > v.shift(1)
    dist = ((r < -0.002) & higher).astype(float).rolling(25).sum()
    acc = ((r > 0.002) & higher).astype(float).rolling(25).sum()
    v50 = v.rolling(50).mean()
    climax = ((r < -1.5 * X.vol20) & (v > 1.8 * v50)).astype(float).rolling(3).max()
    obv = (np.sign(r).fillna(0) * v.fillna(0)).cumsum()
    div = zr((obv - obv.shift(20)) / v.rolling(20).sum()) - (np.log(c / c.shift(20)) / (X.vol20 * np.sqrt(20))).clip(-3, 3) / 1.5
    s = 0.35 * zr(updn).clip(-3, 3) + 0.25 * ((acc - dist) / 4).clip(-2, 2) + 0.375 * climax + 0.15 * div.clip(-3, 3)
    why = [f"Volume on up days vs down days (10 days): {math.exp(updn.iloc[-1]):.2f}×", f"Accumulation days {acc.iloc[-1]:.0f} vs distribution days {dist.iloc[-1]:.0f} (last 25 sessions)",
           "Selling climax in the last 3 sessions (big drop on heavy volume)" if climax.iloc[-1] > 0 else "No selling climax",
           f"Money flow vs price (20 days): {'flow stronger than price' if div.iloc[-1] > 0.5 else 'flow weaker than price' if div.iloc[-1] < -0.5 else 'in line'}"]
    return s, why, None


def m_fear(X):
    vix, v3, v9 = X.cc("^VIX"), X.cc("^VIX3M"), X.cc("^VIX9D")
    rv = X.lr.rolling(20).std() * np.sqrt(252) * 100
    F = pd.DataFrame({"curve": vix / v3 - 1, "spike": (vix - vix.rolling(60).mean()) / vix.rolling(60).std(), "chg5": np.log(vix / vix.shift(5)),
                      "vrp": (vix - rv) / 10, "front": v9 / vix - 1, "level": np.log(vix)}, index=X.idx)
    if F["front"].iloc[-300:].isna().mean() > 0.05:
        F = F.drop(columns="front")
    out, W = {}, None
    for h, g in HZ:   # weights learned separately for each horizon
        p, Wh = wf_logit(F, X.Y[h], X.bases[h], refit=21, minn=WARM, l2=5.0 * g, gap=g)   # longer horizon = fewer independent days = more caution
        out[h] = pd.Series(logit(p) - logit(np.nan_to_num(X.bases[h], nan=0.53)), index=X.idx)
        W = Wh if h == "next" else W
    why = [f"VIX {vix.iloc[-1]:.1f} vs 3-month VIX {v3.iloc[-1]:.1f}: {'inverted curve (panic)' if F['curve'].iloc[-1] > 0 else 'normal curve (no panic)'}",
           f"VIX is {F['spike'].iloc[-1]:+.1f} standard deviations from its 60-day average", f"VIX 5-day change: {pc(math.exp(F['chg5'].iloc[-1]) - 1, 0)}",
           f"Fear premium: VIX {vix.iloc[-1] - rv.iloc[-1]:+.1f} points vs volatility actually seen (20 days)"]
    extra = None
    if W is not None:
        w, mu, sd = W
        z = (F.iloc[-1].values - mu) / sd
        extra = {"weights": {k: R(w[i + 1], 3) for i, k in enumerate(F.columns)}, "push": {k: R(w[i + 1] * z[i], 3) for i, k in enumerate(F.columns)}}
    return out, why, extra


def m_rotation(X):
    pairs = [("XLY", "XLP", "Discretionary vs staples"), ("IWM", "SPY", "Small vs large caps"), ("HYG", "IEF", "Junk bonds vs Treasuries"),
             ("SPHB", "SPLV", "High-beta vs low-volatility"), ("CPER", "GLD", "Copper vs gold"), ("SMH", "SPY", "Chips vs market")]
    zs, why = [], []
    for a, b, name in pairs:
        ratio = X.cc(a) / X.cc(b)
        r10 = np.log(ratio / ratio.shift(10))
        z = zr(r10).clip(-3, 3)
        if z.notna().sum() < 300:
            continue
        zs.append(z)
        if not np.isnan(z.iloc[-1]):
            why.append((abs(z.iloc[-1]), f"{name}: {pc(math.exp(r10.iloc[-1]) - 1, 1)} in 10 days ({'risk-on' if z.iloc[-1] > 0 else 'risk-off'}, {z.iloc[-1]:+.1f} vs normal)"))
    br = pd.concat([(X.cc(s) > X.cc(s).rolling(20).mean()).astype(float).where(X.cc(s).notna()) for s in SECTORS], axis=1).mean(1)
    zs.append(3 * (br - 0.5))
    s = pd.concat(zs, axis=1).mean(1, skipna=True)
    why = [w for _, w in sorted(why, reverse=True)[:4]]
    if not np.isnan(br.iloc[-1]):
        why.append(f"{br.iloc[-1] * 9:.0f} of 9 sector funds above their 20-day average")
    return s, why, None


def m_almanac(X):
    sd, ev, sess = X.sd, X.ev, X.sess.values
    n = len(X.idx)
    S, N, U = {}, {}, {}
    tot, tot2, cnt = 0.0, 0.0, 0
    score = np.full(n, np.nan)

    def add(j):
        nonlocal tot, tot2, cnt
        x = sess[j]
        if np.isnan(x):
            return
        for e in effects(sd, j, ev):
            S[e] = S.get(e, 0.0) + x
            N[e] = N.get(e, 0) + 1
            U[e] = U.get(e, 0) + (x > 0)
        tot, tot2, cnt = tot + x, tot2 + x * x, cnt + 1

    add(0)
    last = None
    for t in range(n):
        if cnt >= 250:
            m = tot / cnt
            sdv = math.sqrt(max(tot2 / cnt - m * m, 1e-12))
            act = effects(sd, t + 1, ev)
            est = {e: (S.get(e, 0.0) - N.get(e, 0) * m) / (N.get(e, 0) + 30) for e in act}
            score[t] = sum(est.values()) / sdv
            if t == n - 1:
                last = [(e, est[e], N.get(e, 0), (S.get(e, 0.0) / N[e]) if N.get(e) else None, (U.get(e, 0) / N[e]) if N.get(e) else None) for e in act]
        if t + 1 < n:
            add(t + 1)
    why = []
    for e, est, nn, avg, up in sorted(last or [], key=lambda x: -abs(x[1])):
        if nn:
            why.append(f"{EFF_NAME.get(e, e)}: avg session {pc(avg, 2)}, up {up * 100:.0f}% of {nn} times")
    why = why[:5]
    out = {"next": pd.Series(score, index=X.idx)}
    # week and month: the same stretch of the year in past years (±7 days), shrunk toward the normal move
    doy = np.array([dt.date.fromisoformat(d).timetuple().tm_yday for d in X.idx])
    yr = np.array([int(d[:4]) for d in X.idx])
    for h, g in HZ[1:]:
        fr = X.Rn[h]
        sc = np.full(n, np.nan)
        for t in range(n):
            k = t - 30
            if k < 250:
                continue
            known = ~np.isnan(fr[:k])
            dd = np.abs(doy[:k] - doy[t])
            near = known & (np.minimum(dd, 365 - dd) <= 7)
            if near.sum() < 20:
                continue
            m_all, s_all = fr[:k][known].mean(), fr[:k][known].std() or 1.0
            sc[t] = (fr[:k][near].sum() - near.sum() * m_all) / (near.sum() + 30) / s_all
            if t == n - 1:
                ys = {}
                for i in np.where(near)[0]:
                    ys.setdefault(yr[i], []).append(fr[i])
                ups = sum(1 for v in ys.values() if np.mean(v) > 0)
                avg = float(np.mean([np.mean(v) for v in ys.values()]))
                why.append(f"{'Next week' if h == 'week' else 'Next month'} from this time of year: avg {pc(avg, 2)}, up in {ups} of {len(ys)} past years")
        out[h] = pd.Series(sc, index=X.idx)
    return out, why, {"effects": [e for e, *_ in (last or [])]}


def m_news(X):
    st = X.news or {}
    if not st.get("mkt"):
        return pd.Series(np.nan, index=X.idx), ["No news data yet"], None

    def daily(key):
        s = pd.Series(st.get(key) or {}, dtype=float)
        s.index = pd.to_datetime(s.index)
        return s.asfreq("D")
    mkt, eco, vol = daily("mkt"), daily("eco"), daily("vol")

    def change(ser):
        base = ser.shift(1).rolling(20, min_periods=10).mean()
        wob = ser.shift(1).rolling(60, min_periods=15).std()
        return base, wob
    out = {}
    for key, ser in (("mkt", mkt), ("eco", eco)):
        if ser.notna().sum() < 30:
            continue
        base, wob = change(ser)
        vals = []
        for t in range(len(X.idx)):
            a, b = pd.Timestamp(X.sd[t]), pd.Timestamp(X.sd[t + 1]) - pd.Timedelta(days=1)
            w = ser.loc[a:b]
            if not w.notna().any() or a not in base.index or np.isnan(base.loc[a]) or not wob.loc[a]:
                vals.append(np.nan)
                continue
            vals.append((w.mean() - base.loc[a]) / wob.loc[a])
        out[key] = pd.Series(vals, index=X.idx)
    if "mkt" not in out:
        return pd.Series(np.nan, index=X.idx), ["Not enough news history yet"], None
    s = 0.65 * out["mkt"] + 0.35 * out.get("eco", pd.Series(0.0, index=X.idx)).fillna(0)
    a = pd.Timestamp(X.sd[-2])
    why = [f"Stock-market news tone since the last session: {mkt.loc[a:].mean():+.2f} (normal: {mkt.shift(1).rolling(20, min_periods=10).mean().get(a, np.nan):+.2f}), change {out['mkt'].iloc[-1]:+.1f}σ"
           if not np.isnan(out["mkt"].iloc[-1]) else "Stock-market news: no new data"]
    if "eco" in out and not np.isnan(out["eco"].iloc[-1]):
        why.append(f"Economy news tone change: {out['eco'].iloc[-1]:+.1f}σ")
    if st.get("mkt_today") is not None:
        why.append(f"Today so far (UTC): tone {st['mkt_today']:+.2f}")
    return s, why, None


def m_historian(X):
    c, lr, vol = X.c, X.lr, X.vol20
    vix = X.cc("^VIX")
    sma50, sma200 = c.rolling(50).mean(), c.rolling(200).mean()
    F = pd.DataFrame({"r1": lr / vol, "r5": np.log(c / c.shift(5)) / (vol * np.sqrt(5)), "r20": np.log(c / c.shift(20)) / (vol * np.sqrt(20)),
                      "d50": np.log(c / sma50) / (vol * np.sqrt(50)), "d200": np.log(c / sma200) / (vol * np.sqrt(200)),
                      "volr": np.log(lr.rolling(5).std() / lr.rolling(60).std()), "vixr": vix.rolling(252, min_periods=60).rank(pct=True),
                      "vixc": np.log(vix / vix.shift(5)), "volu": np.log(X.v / X.v.rolling(50).mean())}, index=X.idx)
    for col in ("volu", "vixr", "vixc"):
        if F[col].iloc[-300:].isna().mean() > 0.2:
            F = F.drop(columns=col)
    Z = ((F - F.expanding(100).mean()) / F.expanding(100).std()).clip(-4, 4).values
    yn, sn = X.yn.values, X.sn.values
    n, K = len(Z), 50
    ok = ~np.isnan(Z).any(1)
    score = {h: np.full(n, np.nan) for h, _ in HZ}
    last, lasth = None, {}
    for t in range(WARM, n):
        if not ok[t]:
            continue
        cand = np.where(ok[:t])[0]
        if len(cand) < 300:
            continue
        dall = np.sqrt(((Z[cand] - Z[t]) ** 2).sum(1))
        for h, g in HZ:   # only past days whose outcome for this horizon was already known that evening
            y = X.Y[h]
            sel = (cand <= t - g) & ~np.isnan(y[cand])
            if sel.sum() < 300:
                continue
            c2, d = cand[sel], dall[sel]
            j = np.argpartition(d, K)[:K]
            nn, w = c2[j], 1 / (1 + d[j])
            p = (float((w * y[nn]).sum()) + 1) / (float(w.sum()) + 2)
            b = X.bases[h][t]
            score[h][t] = logit(p) - logit(b if not np.isnan(b) else 0.53)
            if t == n - 1:
                lasth[h] = {"up": int(y[nn].sum()), "avg": float(np.nanmean(X.Rn[h][nn]))}
                if h == "next":
                    order = nn[np.argsort(d[j])]
                    last = {"p": p, "n": K, "up": int(yn[nn].sum()), "avg": float(np.nanmean(sn[nn])),
                            "analogs": [[X.idx[i], X.sd[i + 1], R(sn[i], 4)] for i in order[:6]]}
    why = []
    if last:
        why = [f"The {K} past days most like today: the next session was up {last['up']} times ({last['up'] / K * 100:.0f}%)",
               f"Average next session after them: {pc(last['avg'], 2)}"]
        for h, lab in (("week", "next week"), ("month", "next month")):
            if h in lasth:
                why.append(f"The {lab} after them: up {lasth[h]['up']} of {K}, average {pc(lasth[h]['avg'], 2)}")
        why.append("Closest matches: " + ", ".join(f"{dt.date.fromisoformat(a).strftime('%-d %b %Y')} (next session {pc(r, 1)})" for a, b, r in last["analogs"][:3]))
    return {h: pd.Series(v, index=X.idx) for h, v in score.items()}, why, last


def _hmm_emis(Y, mu, var):
    lp = -0.5 * (np.log(2 * np.pi * var[None, :, :]) + (Y[:, None, :] - mu[None, :, :]) ** 2 / var[None, :, :]).sum(2)
    lp -= lp.max(1, keepdims=True)
    return np.exp(lp)


def _hmm_fb(pi, A, B):
    n = len(B)
    a00, a01, a10, a11 = A[0, 0], A[0, 1], A[1, 0], A[1, 1]
    B0, B1 = B[:, 0].tolist(), B[:, 1].tolist()
    x0, x1 = pi[0] * B0[0], pi[1] * B1[0]
    s = x0 + x1
    x0, x1 = x0 / s, x1 / s
    al0, al1, cs = [x0], [x1], [s]
    for t in range(1, n):
        y0, y1 = (x0 * a00 + x1 * a10) * B0[t], (x0 * a01 + x1 * a11) * B1[t]
        s = y0 + y1 or 1e-300
        x0, x1 = y0 / s, y1 / s
        al0.append(x0)
        al1.append(x1)
        cs.append(s)
    b0 = b1 = 1.0
    be0, be1 = [1.0] * n, [1.0] * n
    for t in range(n - 2, -1, -1):
        e0, e1 = B0[t + 1] * b0, B1[t + 1] * b1
        b0, b1 = (a00 * e0 + a01 * e1) / cs[t + 1], (a10 * e0 + a11 * e1) / cs[t + 1]
        be0[t], be1[t] = b0, b1
    al, be, c = np.array([al0, al1]).T, np.array([be0, be1]).T, np.array(cs)
    return al, be, c


def hmm_fit(Y, init=None, iters=15):
    if init is None:
        lab = (Y[:, 1] > np.median(Y[:, 1])).astype(int)
        mu = np.array([Y[lab == k].mean(0) for k in (0, 1)])
        var = np.array([Y[lab == k].var(0) + 1e-10 for k in (0, 1)])
        A, pi = np.array([[0.97, 0.03], [0.06, 0.94]]), np.array([0.5, 0.5])
        iters = 40
    else:
        pi, A, mu, var = init
    for _ in range(iters):
        B = _hmm_emis(Y, mu, var)
        al, be, c = _hmm_fb(pi, A, B)
        g = al * be
        g /= g.sum(1, keepdims=True)
        xi = (al[:-1, :, None] * A[None] * (B[1:] * be[1:])[:, None, :]) / c[1:, None, None]
        A = xi.sum(0)
        A /= A.sum(1, keepdims=True)
        pi = g[0]
        w = g.sum(0)
        mu = (g.T @ Y) / w[:, None]
        var = (g.T @ (Y ** 2)) / w[:, None] - mu ** 2 + 1e-10
    if var[0, 1] > var[1, 1]:   # state 0 = calm (smaller ranges)
        pi, A, mu, var, g = pi[::-1], A[::-1, ::-1], mu[::-1], var[::-1], g[:, ::-1]
    return (pi, A, mu, var), g


def m_regime(X):
    Y = pd.DataFrame({"r": X.lr, "g": np.log(X.h / X.l)}, index=X.idx)
    ok = Y.notna().all(1).values
    Yv, yn = Y.values, X.yn.values
    n = len(Yv)
    score = {h: np.full(n, np.nan) for h, _ in HZ}
    params, alpha, pu, last = None, None, None, None
    storm = np.full(n, np.nan)
    t0 = 750
    for t in range(t0, n):
        if not ok[t]:
            continue
        if params is None or (t - t0) % 63 == 0:
            lo = max(0, t - 2000)
            rows = np.where(ok[lo:t + 1])[0] + lo
            if len(rows) < 300:
                continue
            params, g = hmm_fit(Yv[rows], init=params)
            al, _, _ = _hmm_fb(params[0], params[1], _hmm_emis(Yv[rows], params[2], params[3]))
            alpha = al[-1]
            pu = {}
            for h, gp in HZ:   # up-rate of each horizon in each state, from days whose outcome was known
                yh = X.Y[h][rows]
                known = ~np.isnan(yh) & (rows <= t - gp)
                gg, yy = g[known], yh[known]
                pu[h] = (gg * yy[:, None]).sum(0) / np.maximum(gg.sum(0), 1e-9)
        else:
            B = _hmm_emis(Yv[t:t + 1], params[2], params[3])[0]
            a = (alpha @ params[1]) * B
            alpha = a / a.sum()
        if params is None:
            continue
        for h, _ in HZ:
            p = float(alpha @ pu[h])
            b = X.bases[h][t]
            score[h][t] = logit(p) - logit(b if not np.isnan(b) else 0.53)
        storm[t] = float((alpha @ np.linalg.matrix_power(params[1], 10))[1])
        if t == n - 1:
            A, mu, var = params[1], params[2], params[3]
            last = {"pStorm": R(alpha[1], 3), "stay": [R(1 / max(1e-6, 1 - A[0, 0]), 0), R(1 / max(1e-6, 1 - A[1, 1]), 0)],
                    "upRate": [R(pu["next"][0], 3), R(pu["next"][1], 3)], "dailyVol": [R(math.sqrt(var[0, 0]) * 100, 2), R(math.sqrt(var[1, 0]) * 100, 2)],
                    "upWeek": [R(pu["week"][0], 3), R(pu["week"][1], 3)], "upMonth": [R(pu["month"][0], 3), R(pu["month"][1], 3)],
                    "storm10": R(storm[t], 3)}
    why = []
    if last:
        st = "stormy" if last["pStorm"] > 0.5 else "calm"
        why = [f"Chance we are in the stormy state: {last['pStorm'] * 100:.0f}% → {st}",
               f"Calm state: daily moves ±{last['dailyVol'][0]:.2f}%, next session up {last['upRate'][0] * 100:.0f}% of the time, lasts ~{last['stay'][0]:.0f} days",
               f"Stormy state: daily moves ±{last['dailyVol'][1]:.2f}%, next session up {last['upRate'][1] * 100:.0f}% of the time, lasts ~{last['stay'][1]:.0f} days",
               f"Next month was up {last['upMonth'][0] * 100:.0f}% of the time from calm days vs {last['upMonth'][1] * 100:.0f}% from stormy days"]
    X.storm = storm
    return {h: pd.Series(v, index=X.idx) for h, v in score.items()}, why, last


def range_model(X):
    """Size of the next session: GARCH(1,1) volatility + VIX, scaled to the session's high-low range."""
    r = X.lr.fillna(0).values
    n = len(r)
    r2 = r ** 2
    grid = np.array([(a, b) for a in np.arange(0.02, 0.21, 0.01) for b in np.arange(0.70, 0.98, 0.01) if a + b < 0.995])
    ga, gb = grid[:, 0], grid[:, 1]
    h = np.full(n, np.nan)
    par = None
    for t0 in range(500, n, 250):
        var = r2[:t0].mean()
        w = var * (1 - ga - gb)
        hh, ll = np.full(len(grid), var), np.zeros(len(grid))
        for t in range(1, t0):
            hh = w + ga * r2[t - 1] + gb * hh
            ll -= 0.5 * (np.log(hh) + r2[t] / hh)
        k = int(np.argmax(ll))
        par = (float(var * (1 - ga[k] - gb[k])), float(ga[k]), float(gb[k]))
        hv = var
        for t in range(1, min(n, t0 + 250) + 1):
            hv = par[0] + par[1] * r2[t - 1] + par[2] * hv  # forecast for day t made after day t-1
            if t - 1 >= t0 and t - 1 < n:
                h[t - 1] = hv  # row t-1 predicts session t
    g = np.sqrt(h)
    vx = (X.cc("^VIX") / 100 / np.sqrt(252)).values
    if np.isnan(vx[-300:]).mean() > 0.2:   # no VIX: GARCH alone
        vx = np.zeros(n)
    rng = ((X.h - X.l) / X.o).values
    rn = np.append(rng[1:], np.nan)                    # next session's range
    an = np.abs(X.sn.values)
    ern = np.array(["earn" in X.effs[t] for t in range(n)])   # stocks: next session reacts to an earnings report
    evd = np.array([any(e in ("fomc", "cpi", "jobs") for e in X.effs[t]) for t in range(n)]) & ~ern
    thr = 0.03 if X.stock else 0.01   # a "big" session: 1% for the index funds, 3% for a single stock
    pred, coef = np.full(n, np.nan), None
    for t in range(WARM, n):
        if np.isnan(g[t]) or np.isnan(vx[t]):
            continue
        if coef is None or t % 21 == 0:
            m = ~np.isnan(g[:t]) & ~np.isnan(vx[:t]) & ~np.isnan(rn[:t])
            m[max(0, t - 1):] = False
            if m.sum() < 250:
                continue
            idx = np.where(m)[0][-750:]
            A = np.vstack([g[idx], vx[idx]]).T
            cf, *_ = np.linalg.lstsq(A, rn[idx], rcond=None)
            cf = np.clip(cf, 0, None)
            if cf.sum() <= 0:
                cf = np.array([1.5, 0.0])
            base = A @ cf
            ratio = rn[idx] / np.where(base > 0, base, np.nan)
            plain = ~evd[idx] & ~ern[idx]
            mult = float(np.nanmedian(ratio[evd[idx]]) / np.nanmedian(ratio[plain])) if evd[idx].sum() > 20 else 1.0
            ei = np.where(m & ern[:t])[0][-16:]   # the last 16 earnings sessions (about 4 years), measured the same way
            if len(ei) >= 6:
                be = np.vstack([g[ei], vx[ei]]).T @ cf
                multE = float(np.nanmedian(rn[ei] / np.where(be > 0, be, np.nan)) / np.nanmedian(ratio[plain]))
            else:
                multE = 1.0
            cf = cf * float(np.nanmedian(ratio[plain]))   # aim at the typical (median) session, not the average
            kap = float(np.nanmedian(an[idx]) / np.nanmedian(rn[idx]))
            coef = (cf, max(1.0, mult), kap, max(1.0, multE))
        cf, mult, kap, multE = coef
        pred[t] = (cf[0] * g[t] + cf[1] * vx[t]) * (mult if evd[t] else 1.0) * (multE if ern[t] else 1.0)
    # how good: correlation and share of sessions inside 0.67x-1.5x of the forecast
    m = ~np.isnan(pred) & ~np.isnan(rn)
    corr = float(np.corrcoef(pred[m], rn[m])[0, 1]) if m.sum() > 50 else None
    inside = float(((rn[m] >= 0.67 * pred[m]) & (rn[m] <= 1.5 * pred[m])).mean()) if m.sum() > 50 else None
    hist = pred[~np.isnan(pred)]
    last = pred[-1]
    pctile = float((hist < last).mean()) if len(hist) and not np.isnan(last) else None
    big = None
    if m.sum() > 250 and not np.isnan(last):
        q = np.quantile(pred[m], [0.2, 0.4, 0.6, 0.8])
        b = np.searchsorted(q, last)
        sel = np.searchsorted(q, pred[m]) == b
        big = float((an[m][sel] > thr).mean())
    word = None if pctile is None else "calm" if pctile < 0.3 else "normal" if pctile < 0.7 else "lively" if pctile < 0.9 else "wild"
    vix_last = X.cc("^VIX").iloc[-1]
    v1d = X.cc("^VIX1D").iloc[-1] if "^VIX1D" in X.F else np.nan
    return {"range": R(last, 5), "move": R(last * coef[2], 5) if coef and not np.isnan(last) else None, "pctile": R(pctile, 3), "word": word,
            "bigDay": R(big, 3), "bigThr": thr, "event": bool(evd[-1]), "eventMult": R(coef[1], 2) if coef else None,
            "earn": bool(ern[-1]), "earnMult": R(coef[3], 2) if coef and ern.any() else None,
            "garch": {"omega": R(par[0], 8), "alpha": R(par[1], 3), "beta": R(par[2], 3)} if par else None,
            "vixMove": R(vix_last / 100 / math.sqrt(252), 5) if not np.isnan(vix_last) else None,
            "vix1dMove": R(v1d / 100 / math.sqrt(252), 5) if not np.isnan(v1d) else None,
            "corr": R(corr, 3), "inside": R(inside, 3), "prevClose": R(X.c.iloc[-1], 2),
            "recent": [[X.sd[i + 1], R(pred[i], 5), R(rn[i], 5)] for i in range(max(0, n - 60), n)]}


# ---------------------------------------------------------------- scoring every model
def opinion(s, mp=100):
    """A model's raw score on a common scale: score ÷ its typical size so far (only past days). 0 = no view."""
    s = pd.Series(np.asarray(s, float))
    rms = np.sqrt((s ** 2).expanding(min_periods=mp).mean())
    return (s / rms.replace(0, np.nan)).clip(-4, 4).values


def evaluate(p, op, base, yn, sn, dates, g=1):
    """Track record of one model on the test days: its opinion calls (up when opinion >= +OP, down when <= -OP)
    and how good its calibrated chance was (Brier skill vs the usual up-rate).
    g = sessions in the horizon: a week or a month forecast made every day overlaps the next day's, so the luck test
    counts only one independent forecast per g days (z divided by the square root of g)."""
    m = ~np.isnan(p) & ~np.isnan(op) & ~np.isnan(yn) & ~np.isnan(base)
    if m.sum() < 50:
        return None
    pp, oo, bb, yy, ss = p[m], op[m], base[m], yn[m], sn[m]
    up, dn = oo >= OP, oo <= -OP
    calls = up | dn
    hits = (up & (yy == 1)) | (dn & (yy == 0))
    exp_hits = np.where(up, bb, 1 - bb)[calls]
    nc = int(calls.sum())
    z = float((hits[calls].sum() - exp_hits.sum()) / math.sqrt(max(1e-9, (exp_hits * (1 - exp_hits)).sum()))) / math.sqrt(g) if nc else 0.0
    brier, brier0 = float(((pp - yy) ** 2).mean()), float(((bb - yy) ** 2).mean())
    follow = np.where(up, ss, np.where(dn, -ss, 0.0))
    rc = np.where(calls)[0][-60:]
    dd = np.array(dates)[m]
    yrs = max(0.5, (dt.date.fromisoformat(dd[-1]) - dt.date.fromisoformat(dd[0])).days / 365.25)
    return {"days": int(m.sum()), "calls": nc, "coverage": R(nc / m.sum(), 3), "hit": R(hits[calls].mean() if nc else None, 4),
            "hitUp": R((yy[up] == 1).mean() if up.any() else None, 4), "hitDown": R((yy[dn] == 0).mean() if dn.any() else None, 4),
            "nUp": int(up.sum()), "nDown": int(dn.sum()), "expected": R(exp_hits.mean() if nc else None, 4), "z": R(z, 2),
            "skill": R(1 - brier / brier0 if brier0 else None, 4), "edgeBp": R(follow[calls].mean() * 1e4 if nc else None, 1), "driftBp": R(ss.mean() * 1e4, 1),
            "followYr": R(follow.sum() / yrs, 4) if g == 1 else None, "recentHit": R(hits[rc].mean() if len(rc) else None, 3), "recentN": int(len(rc)),
            "from": dd[0], "to": dd[-1], "neff": int(m.sum() / g), "rel": reliability(pp, yy)}


def reliability(pp, yy, bins=5):
    """Calibration check: test days split into 5 equal groups by the forecast chance; average forecast vs what happened."""
    if len(pp) < 100 or np.ptp(pp) < 1e-6:
        return None
    q = np.quantile(pp, np.linspace(0, 1, bins + 1))
    k = np.clip(np.searchsorted(q[1:-1], pp, side="right"), 0, bins - 1)
    return [[R(pp[k == i].mean(), 4), R(yy[k == i].mean(), 4), int((k == i).sum())] for i in range(bins) if (k == i).sum()]


def _agree(S, ids, y, r, base, n):
    """Agreement of opinions among ids: tallies per day, a group name per day, and what happened in each group."""
    ups = sum((np.nan_to_num(S[k]) >= OP).astype(int) for k in ids)
    dns = sum((np.nan_to_num(S[k]) <= -OP).astype(int) for k in ids)
    have = sum((~np.isnan(S[k])).astype(int) for k in ids)

    def bucket(u, d, hv):
        if hv < 5:
            return None
        if u >= 5 and d == 0:
            return "allUp"
        if d >= 5 and u == 0:
            return "allDown"
        if u >= 4 and u >= 2 * d:
            return "mostUp"
        if d >= 4 and d >= 2 * u:
            return "mostDown"
        return "split"
    bk = [bucket(int(ups[i]), int(dns[i]), int(have[i])) for i in range(n)]
    buckets, known = {}, sum(1 for i, b in enumerate(bk) if b is not None and not np.isnan(y[i]))
    for name in ("allUp", "mostUp", "split", "mostDown", "allDown"):
        sel = np.array([b == name for b in bk]) & ~np.isnan(y)
        if sel.sum():
            buckets[name] = {"n": int(sel.sum()), "upRate": R(y[sel].mean(), 4), "avg": R(np.nanmean(r[sel]), 5),
                             "share": R(sel.sum() / max(1, known), 4), "base": R(np.nanmean(base[sel]), 4)}
    return ups, dns, have, bk, buckets


def run_target(T, idx, F, news, ev, macro, errors, opts=None):
    """All models for one market (SPY, QQQ or, with opts["stock"], one watchlist stock)."""
    import outlook_more as OM
    opts = opts or {}
    X = Ctx(idx, F, T, news, ev)
    X.T, X.macro = T, macro or {}
    X.stock = bool(opts.get("stock"))
    for k in ("chronos_cache", "chronos_from", "chronos_deadline", "earn_info", "drop_pool"):
        if k in opts:
            setattr(X, k, opts[k])
    n = len(idx)
    yn, sn = X.yn.values, X.sn.values
    base = X.base
    fns = {"band": m_band, "tide": m_tide, "flow": m_flow, "fear": m_fear, "rotation": m_rotation, "almanac": m_almanac,
           "news": m_news, "historian": m_historian, "regime": m_regime, **OM.PUB_FNS}
    ALL = MODELS + OM.PUBLISHED
    P, S, out = {h: {} for h, _ in HZ}, {h: {} for h, _ in HZ}, {}
    for mid, fn in fns.items():
        t0 = time.time()
        try:
            sc, why, extra = fn(X)
            scd = sc if isinstance(sc, dict) else {h: sc for h, _ in HZ}
            cals = {}
            for h, g in HZ:
                s = pd.Series(np.asarray(scd[h], float), index=idx).replace([np.inf, -np.inf], np.nan)
                s.iloc[:WARM] = np.nan
                b = X.bases[h]
                if mid == "fear":   # already a learned chance (log-odds vs the usual rate)
                    p, cal = sig(s.values + logit(np.nan_to_num(b, nan=0.53))), None
                else:
                    p, cal = calibrate(s.values, X.Y[h], b, gap=g)
                P[h][mid], S[h][mid], cals[h] = p, opinion(s.values, 20 if mid == "news" else 100), cal
            out[mid] = {"why": why, "extra": extra, "cal": cals.get("next"), "secs": round(time.time() - t0, 1)}
        except Exception as e:
            import traceback
            traceback.print_exc()
            errors[f"{T} {mid}"] = f"{type(e).__name__}: {str(e)[:120]}"
            for h, _ in HZ:
                P[h][mid] = S[h][mid] = np.full(n, np.nan)
            out[mid] = {"why": [], "extra": None, "cal": None}
    # Quant: learns how much to trust each of the others, separately for each horizon
    nm = {m["id"]: m["name"] for m in ALL}
    others = [m["id"] for m in ALL if m["id"] != "quant"]
    out["quant"] = {"why": [], "extra": None, "cal": None}
    for h, g in HZ:
        b = np.nan_to_num(X.bases[h], nan=0.53)
        try:
            Z = pd.DataFrame({k: logit(P[h][k]) - logit(b) for k in others}, index=idx)
            have = Z.notna().sum(1)
            Z = Z.fillna(0.0).where(have >= 5)
            pq, W = wf_logit(Z, X.Y[h], X.bases[h], refit=21, minn=250, l2=25.0 * g, window=1250, gap=g)
            P[h]["quant"], S[h]["quant"] = pq, opinion(logit(pq) - logit(b))
            if h == "next" and W is not None:
                w, mu, sd = W
                zl = (Z.iloc[-1].values - mu) / sd
                ex = {"weights": {k: R(w[i + 1], 3) for i, k in enumerate(Z.columns)}, "push": {k: R(w[i + 1] * zl[i], 3) for i, k in enumerate(Z.columns)}}
                trust = sorted(((v, k) for k, v in ex["weights"].items() if v is not None), reverse=True)
                top = [f"{nm[k]} ({v:+.2f})" for v, k in trust[:3] if v >= 0.02]
                why = ["Trusts most: " + (", ".join(top) if top else "nobody much right now")]
                low = [nm[k] for v, k in trust if abs(v) < 0.02]
                if low:
                    why.append(f"Mostly ignores {len(low)} of {len(trust)}: " + ", ".join(low[:6]) + ("…" if len(low) > 6 else ""))
                push = [(v, k) for v, k in sorted(((v, k) for k, v in ex["push"].items() if v), key=lambda x: -abs(x[0]))[:3] if abs(v) >= 0.005]
                if push:
                    why.append("Today's biggest pushes: " + ", ".join(f"{nm[k]} {'up' if v > 0 else 'down'}" for v, k in push))
                out["quant"] = {"why": why, "extra": ex, "cal": None}
        except Exception as e:
            errors[f"{T} quant {h}"] = f"{type(e).__name__}: {str(e)[:120]}"
            P[h]["quant"] = S[h]["quant"] = np.full(n, np.nan)

    dates = X.sd[1:]   # row t is about session t+1
    models = {}
    for m in ALL:
        k = m["id"]
        hz = {}
        for h, g in HZ:
            p, op = P[h][k], S[h][k]
            b_now = float(X.bases[h][-1])
            pn, on = p[-1], op[-1]
            hz[h] = {"p": R(pn, 4), "edge": R(None if np.isnan(pn) else pn - b_now, 4), "op": R(on, 2),
                     "view": 0 if np.isnan(on) or abs(on) < OP else (1 if on > 0 else -1),
                     "stats": evaluate(p, op, X.bases[h], X.Y[h], X.Rn[h], dates, g)}
        p, op = P["next"][k], S["next"][k]
        mm = ~np.isnan(op) & ~np.isnan(yn) & (np.abs(np.nan_to_num(op)) >= OP)
        dots = [[dates[i], int(np.sign(op[i])), R(sn[i], 4)] for i in np.where(mm)[0][-20:]]
        fol = np.where(op >= OP, sn, np.where(op <= -OP, -sn, 0.0))
        fol[np.isnan(fol)] = 0
        cum = np.cumsum(fol)
        first = np.where(~np.isnan(op) & ~np.isnan(yn))[0]
        curve = [[dates[i], R(cum[i] * 100, 2)] for i in range(first[0], len(cum), 5)] if len(first) else []
        models[k] = {**hz["next"], "lean": hz["next"]["view"], "why": out[k]["why"], "extra": out[k]["extra"], "dots": dots, "curve": curve,
                     "cal": out[k].get("cal"), "hz": {"week": hz["week"], "month": hz["month"]},
                     "spark": [R(x, 2) for x in op[-60:]]}
    # agreement: our nine (with history of what happened) and the imported ones, for each horizon
    imp = [m["id"] for m in OM.PUBLISHED]
    hzv, hzb = {}, {}
    for h, g in HZ:
        u, d, hv, bk, bks = _agree(S[h], VOTERS, X.Y[h], X.Rn[h], X.bases[h], n)
        iu = sum((np.nan_to_num(S[h][k]) >= OP).astype(int) for k in imp)
        idn = sum((np.nan_to_num(S[h][k]) <= -OP).astype(int) for k in imp)
        ih = sum((~np.isnan(S[h][k])).astype(int) for k in imp)
        hzv[h] = {"up": int(u[-1]), "down": int(d[-1]), "have": int(hv[-1]), "bucket": bk[-1], "quant": R(P[h]["quant"][-1], 4),
                  "imported": {"up": int(iu[-1]), "down": int(idn[-1]), "have": int(ih[-1])}, "base": R(X.bases[h][-1], 4)}
        hzb[h] = bks
        if h == "next":
            ups, dns, bk_next = u, d, bk
    hist = [[dates[i], int(ups[i]), int(dns[i]), R(P["next"]["quant"][i], 4), R(sn[i], 4), bk_next[i]] for i in range(max(0, n - 60), n)]
    longcum = np.cumsum(np.nan_to_num(sn))
    firstq = np.where(~np.isnan(S["next"]["band"]) & ~np.isnan(yn))[0]
    always = [[dates[i], R((longcum[i] - longcum[firstq[0] - 1]) * 100, 2)] for i in range(firstq[0], len(longcum), 5)] if len(firstq) else []
    rng = range_model(X)
    evs = OM.events(X, errors)
    try:
        mp = OM.model_map({k: S["next"][k] for k in [m["id"] for m in ALL]}, ALL)
    except Exception as e:
        errors[f"{T} map"] = f"{type(e).__name__}: {str(e)[:120]}"
        mp = None
    res = {"base": R(base[-1], 4), "models": models, "votes": {k: v for k, v in hzv["next"].items() if k != "imported"},
           "hz": hzv, "buckets": hzb["next"], "hzBuckets": {"week": hzb["week"], "month": hzb["month"]},
           "history": hist, "always": always, "range": rng, "events": evs, "map": mp, "lastBar": idx[-1], "prevClose": R(X.c.iloc[-1], 2),
           "closes": [[idx[i], R(X.c.iloc[i], 2)] for i in range(max(0, n - 60), n)]}
    if X.stock:   # single stocks: smaller file (no "if followed" curves)
        for k in models:
            models[k].pop("curve", None)
        res.pop("always", None)
    else:
        res["spot"] = {"vix": R(X.cc("^VIX").iloc[-1], 2), "spx": R(spot_close(X, "^GSPC", "SPY"), 2), "ndx": R(spot_close(X, "^NDX", "QQQ"), 2)}
    return res


def spot_close(X, sym, etf):
    """Latest index close; if the index source lags (FRED publishes a day late), roll it forward with the ETF's move."""
    f = X.F.get(sym)
    if f is None or not f["c"].notna().any():
        return None
    c = f["c"]
    ld = c.last_valid_index()
    e = X.F[etf]["c"]
    if ld != X.idx[-1] and not np.isnan(e.loc[ld]) and not np.isnan(e.iloc[-1]):
        return float(c.loc[ld] * e.iloc[-1] / e.loc[ld])
    return float(c.loc[ld])


# ---------------------------------------------------------------- live log (frozen before the open, graded after the close)
def session_open_utc(d):
    return dt.datetime.combine(dt.date.fromisoformat(d), dt.time(9, 30), NY).astimezone(dt.timezone.utc)


def update_log(out, sess_by_t):
    log = cache_get("oh_log", {}) or {}
    s = out.get("session")
    now = dt.datetime.now(dt.timezone.utc)
    if s and now < session_open_utc(s):
        e = {"at": iso()}
        for T, tg in (out.get("targets") or {}).items():
            e[T] = {"p": {k: m["p"] for k, m in tg["models"].items()}, "lean": {k: m["lean"] for k, m in tg["models"].items()},
                    "base": tg["base"], "votes": tg["votes"], "range": (tg.get("range") or {}).get("range"),
                    "crowd": {k: (v or {}).get("p") for k, v in ((out.get("crowd") or {}).get(T) or {}).items()}}
        log[s] = {**log.get(s, {}), **e}
    for d, e in log.items():   # grade
        for T in TARGETS:
            if T in e and "out" not in e[T] and d in sess_by_t.get(T, {}):
                e[T]["out"] = sess_by_t[T][d]
    log = dict(sorted(log.items())[-400:])
    cache_put("oh_log", log)
    live = {}
    for T in TARGETS:
        rows = [(d, e[T]) for d, e in log.items() if T in e and e[T].get("out") is not None]
        st = {}
        import outlook_more as OM
        for m in MODELS + OM.PUBLISHED:
            k = m["id"]
            calls = [(x["lean"].get(k), x["out"]) for _, x in rows if x["lean"].get(k)]
            st[k] = {"calls": len(calls), "hits": sum(1 for l, o in calls if (l > 0) == (o > 0))}
        for src in ("kalshi", "polymarket"):
            calls = [(x["crowd"].get(src), x["out"]) for _, x in rows if x.get("crowd", {}).get(src) is not None]
            st[src] = {"calls": len(calls), "hits": sum(1 for p, o in calls if (p > 0.5) == (o > 0))}
        live[T] = {"days": len(rows), "models": st,
                   "recent": [[d, x["votes"]["up"], x["votes"]["down"], x["out"]] for d, x in rows[-30:]]}
    return live


# ---------------------------------------------------------------- run
def crowd(target, spot, errors):
    c = {T: {} for T in TARGETS}
    for T, ser, key in (("SPY", "KXINXU", "spx"), ("QQQ", "KXNASDAQ100U", "ndx")):
        try:
            if spot.get(key):
                k = kalshi(ser, target, spot[key], errors)
                if k:
                    c[T]["kalshi"] = k
        except Exception as e:
            errors[f"kalshi {T}"] = str(e)[:80]
    for T, v in polymarket_updown(target, errors).items():
        c[T]["polymarket"] = v
    fg = (read_json(DATA / "intl.json", {}) or {}).get("fearGreed") or {}
    if fg.get("score") is not None:
        c["fearGreed"] = {"score": fg.get("score"), "rating": fg.get("rating"), "asOf": fg.get("asOf")}
    return c


def run(mode="daily"):
    errors = {}
    t0 = time.time()
    prev = read_json(DATA / "outlook.json", {}) or {}
    if mode == "intraday":   # during the day only the betting markets move: refresh them, keep the models
        if prev.get("session"):
            spot = (prev.get("targets") or {}).get("SPY", {}).get("spot") or {}
            spot = {"spx": spot.get("spx"), "ndx": spot.get("ndx")}
            prev["crowd"] = crowd(prev["session"], spot, errors)
            prev["crowdAt"] = iso()
            prev["live"] = update_log(prev, {})
            write_json(DATA / "outlook.json", prev)
        return errors
    H = history(errors)
    if "SPY" not in H or len(H["SPY"]) < WARM + 300:
        errors["_all"] = "not enough SPY history"
        return errors
    idx_all = sorted({r[0] for r in H["SPY"]})
    now_ny = dt.datetime.now(NY)
    if idx_all[-1] == now_ny.date().isoformat() and now_ny.time() < dt.time(16, 15):
        idx_all = idx_all[:-1]   # today's bar is not final yet
    idx = pd.Index(idx_all, name="d")
    F = {}
    for s, rows in H.items():
        df = pd.DataFrame(rows, columns=["d", "o", "h", "l", "c", "v"]).drop_duplicates("d", keep="last").set_index("d")
        F[s] = df.reindex(idx).astype(float)
    rel = release_days(errors)
    ev = {"fomc": fomc_days(), "cpi": set(rel.get("cpi") or []), "jobs": set(rel.get("jobs") or [])}
    news = news_tone(errors)
    import outlook_more as OM
    try:
        mser, mshow = OM.macro(errors)
    except Exception as e:
        errors["macro"] = f"{type(e).__name__}: {str(e)[:100]}"
        mser, mshow = {}, {}
    sk = OM.skew_show(F)
    if sk:
        mshow["skew"] = sk
    target = next_trading_day(idx[-1])
    targets, sess_by_t = {}, {}
    for T in TARGETS:
        if T not in F:
            continue
        try:
            targets[T] = run_target(T, list(idx), F, news, ev, mser, errors)
            f = F[T]
            ss = (f["c"] / f["o"] - 1).dropna()
            sess_by_t[T] = {d: round(float(v), 5) for d, v in ss.iloc[-30:].items()}
        except Exception as e:
            import traceback
            traceback.print_exc()
            errors[f"{T}"] = f"{type(e).__name__}: {str(e)[:150]}"
    if not targets:
        return errors
    spot = targets.get("SPY", {}).get("spot") or {}
    out = {"generated": iso(), "mode": mode, "session": target, "lastBar": idx[-1], "lean": LEAN, "models": MODELS, "rangeInfo": RANGE_INFO,
           "published": OM.PUBLISHED, "eventsInfo": OM.EVENTS, "macro": mshow, "macroInfo": OM.MACRO_INFO,
           "horizons": [{"id": h, "sessions": g, "name": {"next": "Next session", "week": "Next week", "month": "Next month"}[h],
                         "what": {"next": "open to close", "week": "5 sessions, close to close", "month": "21 sessions, close to close"}[h]} for h, g in HZ],
           "targets": targets, "crowd": crowd(target, spot, errors), "crowdAt": iso(),
           "effects": EFF_NAME, "secs": round(time.time() - t0), "errors": errors,
           "history": {"from": idx[0], "sessions": len(idx), "news": len((news or {}).get("mkt") or {})}}
    out["live"] = update_log(out, sess_by_t)
    write_json(DATA / "outlook.json", out)
    v = targets.get("SPY", {}).get("votes") or {}
    print(f"  outlook: next session {target}, SPY votes up {v.get('up')} down {v.get('down')} of {v.get('have')}, "
          f"{len(idx)} sessions, {round(time.time() - t0)}s, errors: {list(errors)[:10]}", flush=True)
    try:   # the same models on each of the 40 watchlist stocks (only when there is a new closing bar)
        import outlook_stocks
        outlook_stocks.run(F, list(idx), news, ev, mser, mode, errors)
    except Exception as e:
        import traceback
        traceback.print_exc()
        errors["stocks"] = f"{type(e).__name__}: {str(e)[:150]}"
    return errors


if __name__ == "__main__":
    import sys
    print(run(sys.argv[1] if len(sys.argv) > 1 else "daily"))
