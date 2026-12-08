"""Session outlook, part 2: models imported from published research, the pretrained Chronos forecaster,
event forecasts (volume spike, trend change, 5% drop, Bollinger breakout), the economy backdrop
(NY Fed recession model, Sahm rule, Fed stress indexes, GDPNow, Cboe SKEW) and the "who thinks alike" map.

Called from outlook.py (run_target and run). Same rules as there: every number is walk-forward, no AI reasoning.
"""
import datetime as dt
import math
import os
import time

import numpy as np
import pandas as pd

from common import FRED_KEY, cache_get, cache_put, get
from outlook import HZ, WARM, R, logit, next_trading_day, pc, reliability, rsi, wf_logit, zr

# ---------------------------------------------------------------- what each imported model is (shown on the site as is)
PUBLISHED = [
    {"id": "faber", "name": "Faber 10-Month", "style": "Trend rule", "method": "Published rule", "origin": "published",
     "family": "Trend", "inputs": ["Price"], "built": "month", "kind": "Rule",
     "author": "Mebane Faber", "year": 2007, "source": "A Quantitative Approach to Tactical Asset Allocation (Journal of Wealth Management)",
     "url": "https://papers.ssrn.com/sol3/papers.cfm?abstract_id=962461",
     "idea": "One of the most downloaded finance papers ever. Be in stocks when the index closed the month above its 10-month average, in cash when below. It only changes its mind at the end of a month.",
     "formula": ["at each month end: SMA10 = average of the last 10 month-end closes", "score = +1 if month-end close > SMA10 (stay in), −1 if below (go to cash)"],
     "data": "SPY / QQQ month-end closes"},
    {"id": "gem", "name": "Dual Momentum", "style": "Momentum rule", "method": "Published rule", "origin": "published",
     "family": "Momentum", "inputs": ["Price", "T-bill rate", "International stocks"], "built": "month", "kind": "Rule",
     "author": "Gary Antonacci", "year": 2014, "source": "Dual Momentum Investing (book); Risk Premia Harvesting Through Dual Momentum (2012 paper)",
     "url": "https://alphaarchitect.com/2012/07/risk-premia-harvesting-through-momentum/",
     "idea": "Absolute momentum: only own stocks if they beat cash (T-bills) over the last 12 months, otherwise hold bonds. Relative momentum then picks US or international stocks. Here we use the absolute part as the up/down view.",
     "formula": ["at each month end: r12 = 12-month return of the index, tb12 = 12-month return of 3-month T-bills",
                 "score = +1 if r12 > tb12 (stocks), −1 if not (bonds)", "it would hold: US stocks if SPY's r12 > EFA's r12, else international (EFA)"],
     "data": "SPY / QQQ, EFA (Nasdaq), 3-month T-bill rate (FRED DTB3)"},
    {"id": "coppock", "name": "Coppock Curve", "style": "Long-term momentum", "method": "Published rule", "origin": "published",
     "family": "Momentum", "inputs": ["Price"], "built": "month", "kind": "Rule",
     "author": "Edwin Coppock", "year": 1962, "source": "Barron's", "url": "https://en.wikipedia.org/wiki/Coppock_curve",
     "idea": "Designed to catch the start of big bull markets after a bear market. The classic buy signal is the curve turning up while still below zero.",
     "formula": ["monthly: C = 10-month weighted average of (14-month % change + 11-month % change)",
                 "score = +2 if C < 0 and rising (classic buy), +1 if rising above 0, −1 if falling"],
     "data": "SPY / QQQ month-end closes"},
    {"id": "demark", "name": "TD Sequential", "style": "Exhaustion count", "method": "Published rule", "origin": "published",
     "family": "Exhaustion", "inputs": ["Price"], "built": "next", "kind": "Rule",
     "author": "Tom DeMark", "year": 1994, "source": "The New Science of Technical Analysis", "url": "https://trendspider.com/learning-center/td-sequential-a-comprehensive-guide-for-traders/",
     "idea": "Counts sessions in a row that closed below (or above) the close 4 sessions earlier. A completed count of 9 means the move is tired and a pause or bounce is due.",
     "formula": ["buy count +1 when close < close 4 sessions ago (reset otherwise); sell count the opposite",
                 "score = +1 if a buy 9 completed in the last 4 sessions, −1 for a sell 9", "± 0.4 × count/9 while a count of 6 to 8 is building"],
     "data": "SPY / QQQ daily closes"},
    {"id": "connors", "name": "Connors RSI-2", "style": "Short-term pullback", "method": "Published rule", "origin": "published",
     "family": "Mean reversion", "inputs": ["Price"], "built": "next", "kind": "Rule",
     "author": "Larry Connors & Cesar Alvarez", "year": 2008, "source": "Short Term Trading Strategies That Work",
     "url": "https://chartschool.stockcharts.com/table-of-contents/trading-strategies-and-models/trading-strategies/rsi-2",
     "idea": "Buy sharp dips in an uptrend, short sharp pops in a downtrend, and get out as soon as price snaps back.",
     "formula": ["long when close > 200-day average and 2-day RSI ≤ 5; exit when close > 5-day average",
                 "short when close < 200-day average and 2-day RSI ≥ 95; exit when close < 5-day average", "score = +1 long, −1 short, 0 flat"],
     "data": "SPY / QQQ daily closes"},
    {"id": "halloween", "name": "Halloween Effect", "style": "Seasonal rule", "method": "Published rule", "origin": "published",
     "family": "Calendar", "inputs": ["Calendar"], "built": "month", "kind": "Rule",
     "author": "Sven Bouman & Ben Jacobsen", "year": 2002, "source": "The Halloween Indicator, \"Sell in May and Go Away\": Another Puzzle (American Economic Review)",
     "url": "https://ideas.repec.org/a/aea/aecrev/v92y2002i5p1618-1635.html",
     "idea": "Stocks have done much better from November to April than from May to October, in most countries and for centuries of data.",
     "formula": ["score = +1 if the forecast date is in November to April, −1 if in May to October"],
     "data": "Calendar"},
    {"id": "chronos", "name": "Chronos", "style": "Pretrained forecaster", "method": "Neural network (Amazon Chronos-Bolt)", "origin": "pretrained",
     "family": "Deep learning", "inputs": ["Price"], "built": "month", "kind": "Neural network",
     "author": "Amazon (Ansari et al.)", "year": 2024, "source": "Chronos: Learning the Language of Time Series; Chronos-Bolt (amazon/chronos-bolt-small)",
     "url": "https://github.com/amazon-science/chronos-forecasting",
     "idea": "A ready-made forecasting network trained by Amazon on about 100,000 public time series (energy, weather, traffic, sales, finance). It does not reason or read news: it only sees the last 2 years of closes and draws the likely paths for the next 21 sessions, with a range.",
     "formula": ["input = last 512 daily closes; output = 9 quantiles (10% … 90%) for each of the next 21 sessions",
                 "chance up at a horizon = share of its forecast distribution above today's close",
                 "re-run every evening; each past day only saw closes up to that day"],
     "data": "SPY / QQQ daily closes; model weights from Hugging Face (free, runs on the GitHub robot's CPU)"},
]

EVENTS = {
    "volSpike": {"name": "Volume spike", "horizon": "next session", "method": "Logistic regression (learns weights)", "origin": "ours",
                 "idea": "Will the next session trade much more than usual? Data days (CPI, jobs, Fed), options expiry, a big move or a VIX jump today all tend to bring heavy volume.",
                 "formula": ["event = next session volume > 1.5 × the 20-day average", "inputs: today's volume vs normal, today's move, VIX change and level, Fed/CPI/jobs day, options expiry, quarterly expiry, month end, holiday",
                             "chance = 1 ÷ (1 + e^−(usual + Σ wᵢ·inputᵢ)), weights re-learned monthly from past days"]},
    "trendFlip": {"name": "Trend change", "horizon": "next 10 sessions", "method": "Logistic regression (learns weights)", "origin": "ours",
                  "idea": "Will price cross to the other side of its 50-day average and stay there? Close to the line, a flattening average and fading momentum make a flip more likely.",
                  "formula": ["event = within the next 10 sessions, 3 closes in a row on the other side of the 50-day average",
                              "inputs: distance from the 50-day (in normal daily moves), slope of the 50-day, 10-day momentum, 14-day RSI, VIX, days on this side, short vs long volatility"]},
    "drop5": {"name": "5% drop", "horizon": "next 21 sessions", "method": "Logistic regression (learns weights)", "origin": "ours",
              "idea": "Will the index close at least 5% below today's close at some point in the next month? High fear, an inverted VIX curve, wide credit spreads and tight financial conditions raise the odds.",
              "formula": ["event = lowest close of the next 21 sessions ≤ 0.95 × today's close",
                          "inputs: VIX level, VIX curve, distance from the 200-day, recent volatility, junk vs Treasury bonds (20 days), SKEW, Chicago Fed NFCI (1 week late), 10y−3m yield spread"]},
    "drop10": {"name": "10% drop", "horizon": "next 21 sessions", "method": "Logistic regression (learns weights)", "origin": "ours", "stock": True,
               "idea": "Single stocks swing more than the index, so the bar is 10%: will the stock close at least 10% below today's close at some point in the next month? One stock alone has too few such drops to learn from, so this model learns from all 41 stocks together: when a stock is swinging more than it usually does, a 10% drop becomes more likely than its usual rate.",
               "formula": ["event = lowest close of the next 21 sessions ≤ 0.90 × today's close",
                           "swing = chance of touching −10% in 21 sessions for a random walk with the stock's 20-day volatility σ: 2·Φ(ln 0.9 ÷ (σ·√21))",
                           "chance = σ(logit(usual rate of this stock) + a + b × (logit(swing) − logit(usual rate)))",
                           "a and b learned on all 41 stocks together, only from months that were already over (refit every 21 sessions)"]},
    "bigMove": {"name": "Big move", "horizon": "next session", "method": "Logistic regression (learns weights)", "origin": "ours", "stock": True,
                "idea": "Will the next session be unusually big for this stock, up or down? Earnings reports dominate, then market events (Fed, CPI, jobs), options expiry, a jump in the VIX and the stock's own recent swings.",
                "formula": ["event = |next close ÷ today's close − 1| ≥ 3 × the stock's typical daily move (average of the last 20)",
                            "inputs: earnings reaction next session, earnings reaction today, today's move and volume vs normal, VIX change and level, Fed/CPI/jobs day, options expiry, short vs long volatility"]},
    "squeeze": {"name": "Bollinger squeeze breakout", "horizon": "next 10 sessions", "method": "Published rule, measured on history", "origin": "published",
                "author": "John Bollinger", "year": 2001, "source": "Bollinger on Bollinger Bands", "url": "https://chartschool.stockcharts.com/table-of-contents/trading-strategies-and-models/trading-strategies/bollinger-band-squeeze",
                "idea": "When the bands get unusually narrow (a squeeze), a big move usually follows. It does not say which way.",
                "formula": ["bands = 20-day average ± 2 standard deviations; bandwidth = (upper − lower) ÷ average",
                            "squeeze = bandwidth within 5% of its 6-month low", "event = a close outside today's bands within 10 sessions; chance = how often that happened from similar bandwidth"]},
    "storm": {"name": "Stormy market", "horizon": "in 10 sessions", "method": "Hidden Markov model (Regime Detective)", "origin": "ours",
              "idea": "The Regime Detective's two hidden states (calm and stormy) and how often they switch, projected 10 sessions ahead.",
              "formula": ["chance = P(stormy in 10 sessions) = (today's state chances × switching table¹⁰), stormy part"]},
}

MACRO_INFO = {
    "recession": {"name": "Recession within 12 months", "author": "New York Fed (Estrella & Mishkin)", "year": 1996,
                  "url": "https://www.newyorkfed.org/medialibrary/media/research/capital_markets/ycfaq.pdf", "formula": "P = Φ(−0.5333 − 0.6330 × spread), spread = 10-year minus 3-month Treasury yield, monthly average"},
    "sahm": {"name": "Sahm rule", "author": "Claudia Sahm", "year": 2019, "url": "https://fred.stlouisfed.org/series/SAHMREALTIME",
             "formula": "3-month average unemployment rate minus its lowest 3-month average of the past 12 months; 0.50 or more has signalled every US recession since 1970"},
    "nfci": {"name": "Financial conditions (NFCI)", "author": "Chicago Fed", "year": 2011, "url": "https://www.chicagofed.org/research/data/nfci/current-data",
             "formula": "105 measures of money markets, debt, equity and banking; 0 = average, above 0 = tighter than average"},
    "stlfsi": {"name": "Financial stress (STLFSI)", "author": "St. Louis Fed", "year": 2010, "url": "https://fred.stlouisfed.org/series/STLFSI4",
               "formula": "18 weekly series (rates, spreads, volatility); 0 = normal stress, above 0 = more stress than usual"},
    "gdpnow": {"name": "GDPNow", "author": "Atlanta Fed", "year": 2014, "url": "https://www.atlantafed.org/cqer/research/gdpnow",
               "formula": "Running estimate of this quarter's US growth (annual rate) from the data released so far"},
    "skew": {"name": "Cboe SKEW", "author": "Cboe", "year": 2011, "url": "https://www.cboe.com/us/indices/dashboard/skew/",
             "formula": "Price of far out-of-the-money S&P 500 puts; 100 = no extra crash insurance, 150 = very expensive crash insurance"},
}


# ---------------------------------------------------------------- small helpers
def _month_end_rows(X):
    """True on the last session of each month (the next session is in another month)."""
    sd = X.sd
    return np.array([sd[t][:7] != sd[t + 1][:7] for t in range(len(X.idx))])


def _monthly_rule(X, fn):
    """Evaluate fn(month-end closes series) at month ends only and hold the value until the next month end."""
    me = _month_end_rows(X)
    mc = X.c[me]
    val = pd.Series(fn(mc), index=mc.index)
    return val.reindex(X.idx).ffill(), mc


def _daily(series, idx, lag_days=0):
    """A FRED series (date -> value) laid on the session dates, only using values published lag_days before."""
    if series is None or not len(series):
        return pd.Series(np.nan, index=idx)
    s = pd.Series(series, dtype=float)
    s.index = pd.to_datetime(s.index) + pd.Timedelta(days=lag_days)
    s = s[~s.index.duplicated()].sort_index()
    di = pd.to_datetime(pd.Index(idx))
    return pd.Series(s.reindex(s.index.union(di)).ffill().reindex(di).values, index=idx)


# ---------------------------------------------------------------- published direction models
def m_faber(X):
    val, mc = _monthly_rule(X, lambda m: np.sign(m - m.rolling(10).mean()))
    sma = mc.rolling(10).mean()
    why = []
    if len(mc) and not np.isnan(sma.iloc[-1]):
        d = mc.iloc[-1] / sma.iloc[-1] - 1
        why = [f"Last month-end close {mc.iloc[-1]:.2f} ({mc.index[-1]}) vs 10-month average {sma.iloc[-1]:.2f}: {pc(d, 1)}",
               f"Rule says: {'stay invested' if d > 0 else 'move to cash'} until the next month end",
               f"Today's close is {pc(X.c.iloc[-1] / sma.iloc[-1] - 1, 1)} vs that average"]
    return val, why, None


def m_gem(X):
    tb = _daily(X.macro.get("DTB3"), X.idx, 1)
    tb12 = (tb.rolling(252, min_periods=150).mean() / 100).fillna(0.0)
    efa = X.cc("EFA")
    r12, e12 = X.c / X.c.shift(252) - 1, efa / efa.shift(252) - 1
    me = _month_end_rows(X)
    raw = np.sign(r12 - tb12).where(r12.notna())
    val = raw.where(pd.Series(me, index=X.idx)).ffill()
    why = []
    j = np.where(me)[0]
    if len(j) and not np.isnan(r12.iloc[j[-1]]):
        k = j[-1]
        hold = "bonds" if r12.iloc[k] <= tb12.iloc[k] else ("US stocks" if np.isnan(e12.iloc[k]) or X.cc("SPY").iloc[k] / X.cc("SPY").iloc[k - 252] - 1 >= e12.iloc[k] else "international stocks")
        why = [f"12-month return at the last month end ({X.idx[k]}): {pc(r12.iloc[k], 1)} vs T-bills {pc(tb12.iloc[k], 1)}",
               f"International stocks (EFA) 12 months: {pc(e12.iloc[k], 1)}" if not np.isnan(e12.iloc[k]) else "International stocks: no data",
               f"Dual Momentum would hold: {hold}"]
    return val, why, None


def m_coppock(X):
    def cop(m):
        roc = (m / m.shift(14) - 1 + m / m.shift(11) - 1) * 100
        w = np.arange(1, 11, dtype=float)
        cc = roc.rolling(10).apply(lambda a: float((a * w).sum() / w.sum()), raw=True)
        sl = cc.diff()
        return np.where(sl > 0, np.where(cc < 0, 2.0, 1.0), np.where(sl < 0, -1.0, 0.0)) * np.where(cc.notna() & sl.notna(), 1, np.nan)
    val, mc = _monthly_rule(X, cop)
    roc = (mc / mc.shift(14) - 1 + mc / mc.shift(11) - 1) * 100
    w = np.arange(1, 11, dtype=float)
    cc = roc.rolling(10).apply(lambda a: float((a * w).sum() / w.sum()), raw=True)
    why = []
    if len(cc) > 1 and not np.isnan(cc.iloc[-1]):
        why = [f"Coppock curve at {cc.iloc[-1]:.1f} ({'above' if cc.iloc[-1] > 0 else 'below'} zero), {'rising' if cc.iloc[-1] > cc.iloc[-2] else 'falling'} (was {cc.iloc[-2]:.1f} a month earlier)"]
        if cc.iloc[-1] < 0 and cc.iloc[-1] > cc.iloc[-2]:
            why.append("Classic buy signal: turning up from below zero")
    return val, why, None


def m_demark(X):
    c = X.c.values
    n = len(c)
    buy, sell = np.zeros(n), np.zeros(n)
    for t in range(4, n):
        if np.isnan(c[t]) or np.isnan(c[t - 4]):
            continue
        buy[t] = buy[t - 1] + 1 if c[t] < c[t - 4] else 0
        sell[t] = sell[t - 1] + 1 if c[t] > c[t - 4] else 0
    b9 = pd.Series(buy >= 9, index=X.idx).astype(float).rolling(4).max()
    s9 = pd.Series(sell >= 9, index=X.idx).astype(float).rolling(4).max()
    bb, ss = pd.Series(buy, index=X.idx), pd.Series(sell, index=X.idx)
    build = 0.4 * (bb / 9).where((bb >= 6) & (bb < 9), 0) - 0.4 * (ss / 9).where((ss >= 6) & (ss < 9), 0)
    s = b9 - s9 + build
    k = int(buy[-1]) if buy[-1] else -int(sell[-1])
    why = [f"{'Buy' if k > 0 else 'Sell'} count: {abs(k)} of 9 ({abs(k)} closes in a row {'below' if k > 0 else 'above'} the close 4 sessions earlier)" if k else "No count running",
           "A completed 9 in the last 4 sessions: " + ("buy 9 (expect a bounce)" if b9.iloc[-1] > 0 else "sell 9 (expect a pause)" if s9.iloc[-1] > 0 else "none")]
    return s, why, None


def m_connors(X):
    c = X.c
    s200, s5, r2 = c.rolling(200).mean(), c.rolling(5).mean(), rsi(c, 2)
    pos, out, since = 0, [], 0
    for t in range(len(c)):
        ct, a, b, r = c.iloc[t], s200.iloc[t], s5.iloc[t], r2.iloc[t]
        if np.isnan(a) or np.isnan(r):
            out.append(np.nan)
            continue
        if pos == 0:
            if ct > a and r <= 5:
                pos, since = 1, t
            elif ct < a and r >= 95:
                pos, since = -1, t
        elif pos == 1 and ct > b:
            pos = 0
        elif pos == -1 and ct < b:
            pos = 0
        out.append(float(pos))
    s = pd.Series(out, index=X.idx)
    why = [f"Price is {'above' if c.iloc[-1] > s200.iloc[-1] else 'below'} its 200-day average; 2-day RSI {r2.iloc[-1]:.0f}",
           "Position: " + ("long since " + X.idx[since] if pos > 0 else "short since " + X.idx[since] if pos < 0 else "flat (waiting for RSI ≤ 5 in an uptrend or ≥ 95 in a downtrend)")]
    return s, why, None


def m_halloween(X):
    s = pd.Series([1.0 if dt.date.fromisoformat(X.sd[t + 1]).month in (11, 12, 1, 2, 3, 4) else -1.0 for t in range(len(X.idx))], index=X.idx)
    m = dt.date.fromisoformat(X.sd[-1]).month
    win = m in (11, 12, 1, 2, 3, 4)
    why = [f"{dt.date(2000, m, 1).strftime('%B')} is in the {'strong (November to April)' if win else 'weak (May to October)'} half of the year"]
    mon = np.array([int(d[5:7]) for d in X.idx])
    good = np.isin(mon, [11, 12, 1, 2, 3, 4])
    r = np.log(X.c).diff().values
    if np.isfinite(r).sum() > 500:
        why.append(f"Since {X.idx[0][:4]}: average day {pc(np.nanmean(r[good]), 3)} in Nov-Apr vs {pc(np.nanmean(r[~good]), 3)} in May-Oct (close to close)")
    return s, why, None


# ---------------------------------------------------------------- Chronos (pretrained neural forecaster)
CHRONOS_MODEL = "amazon/chronos-bolt-small"
QL = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
CTX = 512
_PIPE = [None, None]


def _pipe():
    if _PIPE[0] is None and _PIPE[1] is None:
        try:
            import torch
            from chronos import BaseChronosPipeline
            torch.set_num_threads(max(1, os.cpu_count() or 1))
            _PIPE[0] = BaseChronosPipeline.from_pretrained(CHRONOS_MODEL, device_map="cpu")
        except Exception as e:   # not installed (intraday runs) or download failed
            _PIPE[1] = f"{type(e).__name__}: {str(e)[:100]}"
    return _PIPE[0]


def _summ(q, c0):
    """From the 21x9 quantile table: chance up after 1, 5, 21 sessions, median moves, chance of a 5% lower close at some step."""
    q = np.maximum.accumulate(np.asarray(q, float), axis=1)
    out = []
    for k in (0, 4, 20):
        out.append(1 - float(np.interp(c0, q[k], QL, left=0.05, right=0.95)))
    for k in (0, 4, 20):
        out.append(float(q[k][4] / c0 - 1))
    out.append(max(float(np.interp(0.95 * c0, q[k], QL, left=0.02, right=0.98)) for k in range(21)))
    return [round(x, 4) for x in out]


def m_chronos(X):
    cname = getattr(X, "chronos_cache", "oh_chronos")   # stocks keep their own file
    cache = cache_get(cname, {}) or {}
    if cache.get("model") != CHRONOS_MODEL:
        cache = {"model": CHRONOS_MODEL}
    mine = cache.setdefault(X.T, {})
    c = X.c.values.astype(float)
    n = len(c)
    start = max(WARM, int(getattr(X, "chronos_from", WARM)))   # stocks: only the last ~3 years are replayed (CPU time)
    need = [t for t in range(start, n) if X.idx[t] not in mine and not np.isnan(c[t])][::-1]   # newest first
    err = None
    if need or ((cache.get("fan") or {}).get(X.T) or {}).get("d") != X.idx[-1]:
        pipe = _pipe()
        if pipe is not None:
            import torch
            t0 = time.time()
            deadline = getattr(X, "chronos_deadline", None) or t0 + 600   # never block the robot for long; the rest next run
            for i in range(0, len(need), 64):
                if time.time() > deadline:
                    err = "time limit, continues next run"
                    break
                rows = need[i:i + 64]
                ctx = [torch.tensor(c[max(0, t - CTX + 1):t + 1][~np.isnan(c[max(0, t - CTX + 1):t + 1])], dtype=torch.float32) for t in rows]
                q, _ = pipe.predict_quantiles(ctx, prediction_length=21, quantile_levels=QL)
                q = q.numpy()
                for j, t in enumerate(rows):
                    mine[X.idx[t]] = _summ(q[j], c[t])
            ctx = torch.tensor(c[max(0, n - CTX):][~np.isnan(c[max(0, n - CTX):])], dtype=torch.float32)
            q, _ = pipe.predict_quantiles([ctx], prediction_length=21, quantile_levels=QL)
            q = np.maximum.accumulate(q.numpy()[0], axis=1)
            cache.setdefault("fan", {})[X.T] = {"d": X.idx[-1], "c0": round(float(c[-1]), 4),
                                                "q": {str(int(l * 100)): [round(float(v), 3) for v in q[:, i]] for i, l in enumerate(QL)}}
            cache_put(cname, cache)
        elif _PIPE[1]:
            err = _PIPE[1]
    fan = (cache.get("fan") or {}).get(X.T)
    S = {h: np.full(n, np.nan) for h, _ in HZ}
    for t in range(n):
        v = mine.get(X.idx[t])
        if v:
            for i, (h, _) in enumerate(HZ):
                S[h][t] = logit(v[i])
    why = []
    v = mine.get(X.idx[-1])
    if v:
        why = [f"Median path: next session {pc(v[3], 2)}, next week {pc(v[4], 2)}, next month {pc(v[5], 2)}",
               f"Chance of being higher: {v[0] * 100:.0f}% tomorrow, {v[1] * 100:.0f}% in a week, {v[2] * 100:.0f}% in a month",
               f"Chance of a close 5%+ below today's at some point in the month: {v[6] * 100:.0f}%"]
        if fan and fan.get("d") == X.idx[-1]:
            lo, hi = fan["q"]["10"][-1], fan["q"]["90"][-1]
            why.append(f"80% range in 21 sessions: {lo:.2f} to {hi:.2f} (today {fan['c0']:.2f})")
    else:
        why = ["Waiting for the next daily robot run (the forecaster only runs then)" + (f": {err}" if err else "")]
    if fan:
        d, dates = fan["d"], []
        for _ in range(21):
            d = next_trading_day(d)
            dates.append(d)
        fan = {**fan, "dates": dates}
    return {h: pd.Series(S[h], index=X.idx) for h, _ in HZ}, why, {"fan": fan, "err": err, "done": len(mine)}


PUB_FNS = {"faber": m_faber, "gem": m_gem, "coppock": m_coppock, "demark": m_demark, "connors": m_connors,
           "halloween": m_halloween, "chronos": m_chronos}


# ---------------------------------------------------------------- event forecasts
def eval_event(p, y, base, g, dates):
    p, y, base = np.asarray(p, float), np.asarray(y, float), np.asarray(base, float)
    m = ~np.isnan(p) & ~np.isnan(y) & ~np.isnan(base)
    if m.sum() < 100:
        return None
    pp, yy, bb = p[m], y[m], base[m]
    b, b0 = float(((pp - yy) ** 2).mean()), float(((bb - yy) ** 2).mean())
    npos, nneg = yy.sum(), len(yy) - yy.sum()
    auc = None
    if npos and nneg:
        rk = pd.Series(pp).rank().values
        auc = float((rk[yy == 1].sum() - npos * (npos + 1) / 2) / (npos * nneg))
    hi, lo = np.quantile(pp, 0.8), np.quantile(pp, 0.2)
    dd = np.array(dates)[m]
    return {"n": int(m.sum()), "neff": int(m.sum() / g), "auc": R(auc, 3), "skill": R(1 - b / b0 if b0 else None, 4), "rate": R(yy.mean(), 4),
            "top": R(yy[pp >= hi].mean(), 4), "bottom": R(yy[pp <= lo].mean(), 4), "rel": reliability(pp, yy), "from": dd[0], "to": dd[-1]}


def _event(X, key, F, y, g, names, facts, l2=5.0):
    F = F.copy()
    for col in list(F.columns):   # drop inputs that are missing for this market (e.g. no SKEW history)
        if F[col].iloc[-300:].isna().mean() > 0.2 or F[col].iloc[WARM:].isna().mean() > 0.3:
            F = F.drop(columns=col)
    y = np.asarray(y, float)
    base = pd.Series(y).shift(g).rolling(750, min_periods=250).mean().values
    p, W = wf_logit(F, y, base, refit=21, minn=WARM, l2=l2 * g, gap=g)   # longer window = fewer independent days = more caution
    st = eval_event(p, y, base, g, X.sd[1:])
    why, push = list(facts), []
    if W is not None:
        w, mu, sd = W
        z = (F.iloc[-1].values - mu) / sd
        push = sorted(((float(w[i + 1] * z[i]), c) for i, c in enumerate(F.columns) if np.isfinite(z[i])), key=lambda x: -abs(x[0]))
        top = [f"{names.get(c, c)} ({'raises' if v > 0 else 'lowers'} it)" for v, c in push[:3] if abs(v) >= 0.05]
        if top:
            why.append("Biggest pushes today: " + ", ".join(top))
    recent = [[X.sd[t + 1], R(p[t], 3), None if np.isnan(y[t]) else int(y[t])] for t in range(max(0, len(p) - 60), len(p))]
    return {**{k: v for k, v in EVENTS[key].items() if k in ("name", "horizon")}, "p": R(p[-1], 4), "base": R(base[-1], 4),
            "why": why, "stats": st, "recent": recent, "push": {c: R(v, 3) for v, c in push[:6]}}


def _earn(X):
    """Stocks: e1[t] = the session after row t reacts to an earnings report; soon(g)[t] = a reaction within the next g sessions.
    Past reaction days come from SEC filings; the upcoming one from the earnings calendar (X.earn_info["k"] sessions ahead)."""
    n = len(X.idx)
    e1 = np.array([float("earn" in x) for x in X.effs])
    ext = np.concatenate([e1, np.zeros(30)])
    k = (getattr(X, "earn_info", None) or {}).get("k")
    if k and 1 <= k <= 30:
        ext[n - 2 + k] = 1.0
    e0 = np.concatenate([[0.0], e1[:-1]])

    def soon(g):
        return np.array([ext[t:t + g].max() for t in range(n)])
    return e1, e0, soon


def _earn_fact(X):
    ei = getattr(X, "earn_info", None) or {}
    if not ei.get("date"):
        return "Next earnings report: date not known yet"
    return f"Next earnings report: {ei['date']}{' (' + ei['when'] + ')' if ei.get('when') else ''}{' · estimated from past dates' if ei.get('est') else ''}" + \
        (f", reaction in {ei['k']} session{'s' if ei['k'] != 1 else ''}" if ei.get("k") else "")


def ev_volume(X):
    v, vix = X.v, X.cc("^VIX")
    v20 = v.rolling(20).mean()
    y = (v.shift(-1) > 1.5 * v20).astype(float).where(v.shift(-1).notna() & v20.notna())
    E = X.effs
    nd = [dt.date.fromisoformat(X.sd[t + 1]) for t in range(len(X.idx))]
    F = pd.DataFrame({"volnow": np.log(v / v20), "volprev": np.log(v.shift(1) / v20), "move": (X.lr.abs() / X.vol20).clip(0, 6),
                      "vixjump": np.log(vix / vix.shift(1)).clip(-0.5, 0.5), "vixz": zr(vix).clip(-4, 4),
                      "event": [float(any(e in ("fomc", "cpi", "jobs") for e in x)) for x in E], "opex": [float("opex" in x) for x in E],
                      "quad": [float("opex" in x and nd[t].month in (3, 6, 9, 12)) for t, x in enumerate(E)],
                      "monthend": [float("tom_last" in x) for x in E], "preh": [float("preh" in x) for x in E]}, index=X.idx)
    nm = {"volnow": "today's volume", "volprev": "yesterday's volume", "move": "today's move", "vixjump": "VIX jump", "vixz": "VIX level",
          "event": "Fed/CPI/jobs day", "opex": "options expiry", "quad": "quarterly expiry", "monthend": "month end", "preh": "day before a holiday"}
    if X.stock:
        e1, e0, _ = _earn(X)
        F["earn"], F["earn0"] = e1, e0
        nm.update({"earn": "earnings reaction", "earn0": "the day after earnings"})
    ev = [EFF for EFF in X.effs[-1] if EFF in ("earn", "fomc", "cpi", "jobs", "opex", "tom_last", "preh")]
    lab = {"fomc": "Fed decision", "cpi": "CPI report", "jobs": "jobs report", "opex": "monthly options expiry", "tom_last": "last session of the month",
           "preh": "day before a holiday", "earn": "earnings reaction"}
    facts = [f"Today's volume: {math.exp(F['volnow'].iloc[-1]):.2f}× its 20-day average" if np.isfinite(F["volnow"].iloc[-1]) else "Today's volume: not available",
             "Next session: " + (", ".join(lab[e] for e in ev) if ev else "no scheduled event")]
    return _event(X, "volSpike", F, y.values, 1, nm, facts)


def ev_trend(X):
    c, vol = X.c, X.vol20
    s50 = c.rolling(50).mean()
    side = np.sign(c - s50)
    sv, n = side.values, len(c)
    y = np.full(n, np.nan)
    for t in range(n - 10):
        if np.isnan(sv[t]) or sv[t] == 0:
            continue
        f = sv[t + 1:t + 11] == -sv[t]
        y[t] = float(any(f[i] and f[i + 1] and f[i + 2] for i in range(8)))
    age = np.zeros(n)
    for t in range(1, n):
        age[t] = age[t - 1] + 1 if sv[t] == sv[t - 1] else 0
    vix = X.cc("^VIX")
    F = pd.DataFrame({"dist": (np.log(c / s50).abs() / vol).clip(0, 8), "slope": side * (s50 / s50.shift(10) - 1) / vol,
                      "mom": side * np.log(c / c.shift(10)) / (vol * np.sqrt(10)), "rsi": side * (rsi(c, 14) - 50) / 10,
                      "vixz": zr(vix).clip(-4, 4), "age": np.log1p(age), "volr": np.log(X.lr.rolling(5).std() / X.lr.rolling(60).std())}, index=X.idx)
    nm = {"dist": "distance from the 50-day", "slope": "slope of the 50-day", "mom": "10-day momentum", "rsi": "14-day RSI", "vixz": "VIX level",
          "age": "time on this side", "volr": "recent volatility"}
    if X.stock:
        F["earn"] = _earn(X)[2](10)
        nm["earn"] = "earnings inside the window"
    up = sv[-1] > 0
    facts = [f"{X.T} is {pc(c.iloc[-1] / s50.iloc[-1] - 1, 1)} vs its 50-day average ({F['dist'].iloc[-1]:.1f} normal daily moves {'above' if up else 'below'})",
             f"The 50-day average is {'rising' if s50.iloc[-1] > s50.iloc[-11] else 'falling'}; {'above' if up else 'below'} it for {int(age[-1]) + 1} sessions",
             f"A flip would mean: {'falling below' if up else 'climbing above'} the 50-day and staying there 3 sessions"]
    return _event(X, "trendFlip", F, y, 10, nm, facts)


def ev_drop(X):
    c = X.c
    lim = 0.10 if X.stock else 0.05   # single stocks swing more: 10%
    fmin = c[::-1].rolling(21, min_periods=21).min()[::-1].shift(-1)
    y = ((fmin / c - 1) <= -lim).astype(float).where(fmin.notna())
    vix, v3, skew = X.cc("^VIX"), X.cc("^VIX3M"), X.cc("^SKEW")
    hyg, ief = X.cc("HYG"), X.cc("IEF")
    F = pd.DataFrame({"vix": np.log(vix), "curve": vix / v3 - 1, "d200": np.log(c / c.rolling(200).mean()),
                      "rv": X.lr.rolling(20).std() * np.sqrt(252), "credit": np.log((hyg / ief) / (hyg / ief).shift(20)),
                      "skew": zr(skew).clip(-4, 4), "nfci": _daily(X.macro.get("NFCI"), X.idx, 7),
                      "spread": _daily(X.macro.get("T10Y3M"), X.idx, 1)}, index=X.idx)
    nm = {"vix": "VIX level", "curve": "VIX curve", "d200": "distance from the 200-day", "rv": "recent volatility", "credit": "junk vs Treasury bonds",
          "skew": "SKEW (crash insurance)", "nfci": "financial conditions", "spread": "yield curve"}
    if X.stock:   # single stocks: fewer, sturdier inputs (only ~12 independent months a year to learn from)
        sig = X.lr.rolling(20).std()
        refl = (2 * pd.Series([_phi(v) for v in (math.log(1 - lim) / (sig * math.sqrt(21))).fillna(0).values], index=X.idx)).clip(1e-4, 0.9999)
        F = pd.DataFrame({"swing": np.log(refl / (1 - refl)).where(sig.notna()), "vix": F["vix"], "curve": F["curve"], "d200": F["d200"],
                          "credit": F["credit"], "earn": _earn(X)[2](21)}, index=X.idx)
        nm.update({"swing": "the stock's own recent swings", "earn": "earnings inside the month"})
    r = y.values
    past = r[~np.isnan(r)]
    facts = [f"VIX {vix.iloc[-1]:.1f}, {'inverted' if F['curve'].iloc[-1] > 0 else 'normal'} curve; {X.T} {pc(math.exp(F['d200'].iloc[-1]) - 1, 1)} vs its 200-day average"
             if np.isfinite(F["d200"].iloc[-1]) and np.isfinite(vix.iloc[-1]) else f"{X.T} vs its 200-day: {pc(math.exp(F['d200'].iloc[-1]) - 1, 1)}",
             f"Since {X.idx[0][:4]}, a {lim * 100:.0f}% drop came within a month after {past.mean() * 100:.0f}% of days" if len(past) else ""]
    if X.stock:
        facts.append(_earn_fact(X))
        dp = getattr(X, "drop_pool", None)
        if dp:
            return _drop_pooled(X, dp, r, [f for f in facts if f])
    return _event(X, "drop10" if X.stock else "drop5", F, r, 21, nm, [f for f in facts if f], l2=15.0)


DROP_LIM, DROP_G = 0.10, 21


def _drop_inputs(c):
    """Per stock: event (10% lower close within 21 sessions), random-walk 'swing' chance, and the stock's usual rate so far."""
    r = np.log(c).diff()
    sig = r.rolling(20).std()
    z = (math.log(1 - DROP_LIM) / (sig * math.sqrt(DROP_G))).fillna(0).values
    refl = np.clip(2 * np.array([_phi(v) for v in z]), 1e-4, 0.9999)
    refl = np.where(sig.notna().values, refl, np.nan)
    fmin = c[::-1].rolling(DROP_G, min_periods=DROP_G).min()[::-1].shift(-1)
    y = ((fmin / c - 1) <= -DROP_LIM).astype(float).where(fmin.notna()).values
    base = pd.Series(y).shift(DROP_G).expanding(250).mean().values   # everything known so far (a rolling rate turned out to point the wrong way)
    off = logit(np.clip(base, 0.005, 0.99))
    return y, refl, base, off, logit(refl) - off


def drop_pool(frames, idx):
    """10% drop for single stocks, learned on all stocks together (one stock has only ~12 independent months a year).
    Walk-forward by date: refit every 21 sessions on rows whose outcome was already known. Returns per stock p, base, refl, weights."""
    from outlook import fit_logit, sig as _sig
    pos = {d: k for k, d in enumerate(idx)}
    per, rows = {}, []
    for sym, f in frames.items():
        y, refl, base, off, x = _drop_inputs(f["c"])
        K = np.array([pos.get(d, -1) for d in f.index])
        per[sym] = (y, refl, base, off, x, K)
        rows.append(np.column_stack([y, off, x, K]))
    A = np.vstack(rows)
    Y, OFF, XX, KK = A[:, 0], A[:, 1], A[:, 2], A[:, 3]
    ok = ~np.isnan(OFF) & ~np.isnan(XX) & (KK >= 0)
    n = len(idx)
    W = {}
    w = None
    for t0 in range(500, n + DROP_G, DROP_G):
        tr = ok & ~np.isnan(Y) & (KK <= t0 - DROP_G)
        if tr.sum() >= 2000:
            mu, sd = XX[tr].mean(), XX[tr].std() + 1e-9
            ww = fit_logit(((XX[tr] - mu) / sd)[:, None], Y[tr], l2=1.0, off=OFF[tr])
            w = (float(ww[0]), float(ww[1]), float(mu), float(sd), int(tr.sum()))
        if w:
            W[t0] = w
    out = {}
    for sym, (y, refl, base, off, x, K) in per.items():
        p = np.full(len(y), np.nan)
        for t in range(len(y)):
            if K[t] < 0 or np.isnan(x[t]) or np.isnan(off[t]):
                continue
            t0 = 500 + ((K[t] - 500) // DROP_G) * DROP_G if K[t] >= 500 else None
            ww = W.get(t0) if t0 is not None else None
            if ww:
                p[t] = _sig(off[t] + ww[0] + ww[1] * (x[t] - ww[2]) / ww[3])
        out[sym] = {"p": p, "base": base, "refl": refl, "w": w}
    return out


def _drop_pooled(X, dp, y, facts):
    p, base, refl, w = np.array(dp["p"], float), np.array(dp["base"], float), np.array(dp["refl"], float), dp.get("w")
    p[:WARM] = np.nan
    st = eval_event(p, y, base, DROP_G, X.sd[1:])
    why = list(facts)
    if np.isfinite(refl[-1]) and np.isfinite(base[-1]):
        why.append(f"Its recent swings alone (random-walk math) give {refl[-1] * 100:.0f}%; its usual rate is {base[-1] * 100:.0f}%")
    push = {}
    if w and np.isfinite(refl[-1]) and np.isfinite(base[-1]):
        v = w[1] * ((logit(np.clip(refl[-1], 1e-4, 0.9999)) - logit(np.clip(base[-1], 0.005, 0.99))) - w[2]) / w[3]
        push = {"swing": R(v, 3)}
        if abs(v) >= 0.05:
            why.append(f"Biggest push today: the stock's own recent swings ({'raises' if v > 0 else 'lowers'} it)")
    if w:
        why.append(f"Learned on all 41 stocks together ({w[4]:,} stock-days with a known outcome)")
    recent = [[X.sd[t + 1], R(p[t], 3), None if np.isnan(y[t]) else int(y[t])] for t in range(max(0, len(p) - 60), len(p))]
    return {**{k: v for k, v in EVENTS["drop10"].items() if k in ("name", "horizon")}, "p": R(p[-1], 4), "base": R(base[-1], 4),
            "why": why, "stats": st, "recent": recent, "push": push}


def ev_bigmove(X):
    """Stocks only: an unusually big next session (3x the typical daily move), mostly driven by earnings."""
    c, v, vix = X.c, X.v, X.cc("^VIX")
    r = np.log(c).diff()
    typ = r.abs().rolling(20).mean()
    nxt = r.shift(-1).abs()
    y = (nxt >= 3 * typ).astype(float).where(nxt.notna() & typ.notna())
    e1, e0, _ = _earn(X)
    E = X.effs
    F = pd.DataFrame({"earn": e1, "earn0": e0, "move": (r.abs() / typ).clip(0, 8), "volnow": np.log(v / v.rolling(20).mean()),
                      "vixjump": np.log(vix / vix.shift(1)).clip(-0.5, 0.5), "vixz": zr(vix).clip(-4, 4),
                      "event": [float(any(e in ("fomc", "cpi", "jobs") for e in x)) for x in E], "opex": [float("opex" in x) for x in E],
                      "volr": np.log(r.rolling(5).std() / r.rolling(60).std())}, index=X.idx)
    nm = {"earn": "earnings reaction next session", "earn0": "the day after earnings", "move": "today's move", "volnow": "today's volume", "vixjump": "VIX jump",
          "vixz": "VIX level", "event": "Fed/CPI/jobs day", "opex": "options expiry", "volr": "recent volatility"}
    yy = y.values
    ern = e1.astype(bool) & ~np.isnan(yy)
    facts = [f"A big move here = {pc(3 * typ.iloc[-1], 1).lstrip('+')} or more (3 × its typical day of {pc(typ.iloc[-1], 2).lstrip('+')})" if np.isfinite(typ.iloc[-1]) else "",
             f"On past earnings reactions it moved that much {yy[ern].mean() * 100:.0f}% of the time ({int(ern.sum())} reports); on other days {np.nanmean(yy[~e1.astype(bool)]) * 100:.0f}%" if ern.sum() >= 4 else "",
             _earn_fact(X)]
    return _event(X, "bigMove", F, yy, 1, nm, [f for f in facts if f])


def ev_squeeze(X):
    c = X.c
    m20, s20 = c.rolling(20).mean(), c.rolling(20).std()
    up, lo = m20 + 2 * s20, m20 - 2 * s20
    bw = (4 * s20 / m20)
    sq = bw <= bw.rolling(125, min_periods=100).min() * 1.05
    cv, uv, lv, n = c.values, up.values, lo.values, len(c)
    y, dirn = np.full(n, np.nan), np.full(n, np.nan)
    for t in range(n - 10):
        if np.isnan(uv[t]):
            continue
        fut = cv[t + 1:t + 11]
        hit_u, hit_l = np.where(fut > uv[t])[0], np.where(fut < lv[t])[0]
        y[t] = float(len(hit_u) > 0 or len(hit_l) > 0)
        if y[t]:
            dirn[t] = 1.0 if (len(hit_u) and (not len(hit_l) or hit_u[0] < hit_l[0])) else 0.0
    pct = bw.rolling(252, min_periods=100).rank(pct=True)
    ok = ~np.isnan(y) & pct.notna().values
    q = np.clip((pct.values * 5).astype(float), 0, 4.999)
    qb = np.floor(np.nan_to_num(q, nan=-1))
    cur = int(qb[-1]) if qb[-1] >= 0 else None
    sel = ok & (qb == cur) if cur is not None else ok
    sqv = sq.values.astype(bool)
    rate_sq = float(np.nanmean(y[ok & sqv])) if (ok & sqv).sum() > 20 else None
    up_sq = float(np.nanmean(dirn[ok & sqv & (y == 1)])) if (ok & sqv & (y == 1)).sum() > 10 else None
    days = 0
    for v in sqv[::-1]:
        if not v:
            break
        days += 1
    p = float(np.nanmean(y[sel])) if sel.sum() > 30 else None
    why = [f"Bandwidth {bw.iloc[-1] * 100:.1f}% of the price, narrower than {100 - pct.iloc[-1] * 100:.0f}% of the last year" if np.isfinite(bw.iloc[-1]) and np.isfinite(pct.iloc[-1]) else "",
           (f"Squeeze ON for {days} session{'s' if days != 1 else ''}" if days else "No squeeze right now"),
           f"After past squeezes: a close outside the bands within 10 sessions {rate_sq * 100:.0f}% of the time (all days {np.nanmean(y[ok]) * 100:.0f}%)" if rate_sq is not None else "",
           f"When a squeeze broke out, it broke up {up_sq * 100:.0f}% of the time" if up_sq is not None else ""]
    return {"name": EVENTS["squeeze"]["name"], "horizon": EVENTS["squeeze"]["horizon"], "p": R(p, 4), "base": R(float(np.nanmean(y[ok])) if ok.any() else None, 4),
            "on": bool(days), "days": days, "rateSqueeze": R(rate_sq, 4), "upShare": R(up_sq, 4), "why": [w for w in why if w],
            "stats": {"n": int(ok.sum()), "neff": int(ok.sum() / 10)},
            "bands": {"upper": R(up.iloc[-1], 2), "lower": R(lo.iloc[-1], 2), "mid": R(m20.iloc[-1], 2)}}


def events(X, errors):
    out = {}
    todo = (("volSpike", ev_volume), ("bigMove", ev_bigmove), ("trendFlip", ev_trend), ("drop10", ev_drop), ("squeeze", ev_squeeze)) if X.stock else \
        (("volSpike", ev_volume), ("trendFlip", ev_trend), ("drop5", ev_drop), ("squeeze", ev_squeeze))
    for k, fn in todo:
        try:
            out[k] = fn(X)
        except Exception as e:
            errors[f"{X.T} event {k}"] = f"{type(e).__name__}: {str(e)[:120]}"
    st = getattr(X, "storm", None)
    if st is not None and np.isfinite(st[-1]):
        hist = st[~np.isnan(st)]
        out["storm"] = {"name": EVENTS["storm"]["name"], "horizon": EVENTS["storm"]["horizon"], "p": R(st[-1], 4), "base": R(float(hist.mean()), 4),
                        "why": [f"Average over the test years: {hist.mean() * 100:.0f}%"], "stats": None}
    return out


# ---------------------------------------------------------------- economy backdrop (FRED + Cboe)
FRED_SERIES = {"T10Y3M": "2014-01-01", "DTB3": "2014-01-01", "NFCI": "2014-01-01", "STLFSI4": "2014-01-01",
               "SAHMREALTIME": "2010-01-01", "GDPNOW": "2020-01-01"}


def _phi(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def macro(errors):
    """Daily refresh of the FRED series used by the imported models. Returns (series for the models, numbers for the site)."""
    st = cache_get("oh_macro", {}) or {}
    for sid, start in FRED_SERIES.items():
        e = st.get(sid) or {}
        if e.get("obs") and time.time() - e.get("at", 0) < 18 * 3600:
            continue
        try:
            if not FRED_KEY:
                raise RuntimeError("no FRED key")
            j = get("https://api.stlouisfed.org/fred/series/observations",
                    params={"series_id": sid, "api_key": FRED_KEY, "file_type": "json", "observation_start": start}, host_gap=0.55)
            obs = [[o["date"], round(float(o["value"]), 4)] for o in j.get("observations") or [] if o.get("value") not in (".", "", None)]
            if obs:
                st[sid] = {"at": time.time(), "obs": obs}
        except Exception as ex:
            errors[f"fred {sid}"] = str(ex)[:80]
    cache_put("oh_macro", st)
    ser = {sid: {d: v for d, v in (st.get(sid) or {}).get("obs") or []} for sid in FRED_SERIES}
    show = {}
    sp = ser.get("T10Y3M") or {}
    if sp:
        mon = {}
        for d, v in sp.items():
            mon.setdefault(d[:7], []).append(v)
        rows = [[m, round(sum(v) / len(v), 3)] for m, v in sorted(mon.items())]
        hist = [[m, s, round(_phi(-0.5333 - 0.6330 * s), 4)] for m, s in rows]
        last = hist[-1]
        show["recession"] = {"p": last[2], "spread": last[1], "month": last[0], "partial": True, "hist": hist[-150:],
                             "prevP": hist[-2][2] if len(hist) > 1 else None}
    sh = ser.get("SAHMREALTIME") or {}
    if sh:
        items = sorted(sh.items())
        show["sahm"] = {"v": items[-1][1], "d": items[-1][0], "trigger": 0.5, "hist": [[d[:7], v] for d, v in items[-120:]]}
    for key, sid in (("nfci", "NFCI"), ("stlfsi", "STLFSI4")):
        x = ser.get(sid) or {}
        if x:
            items = sorted(x.items())
            vals = np.array([v for _, v in items])
            show[key] = {"v": items[-1][1], "d": items[-1][0], "prev": items[-5][1] if len(items) > 5 else None,
                         "pct": R(float((vals[-520:] < vals[-1]).mean()), 3), "hist": [[d, v] for d, v in items[-156:]]}
    gd = ser.get("GDPNOW") or {}
    if gd:
        items = sorted(gd.items())
        d = dt.date.fromisoformat(items[-1][0])
        show["gdpnow"] = {"v": items[-1][1], "quarter": f"Q{(d.month - 1) // 3 + 1} {d.year}", "d": items[-1][0],
                          "hist": [[a, b] for a, b in items[-12:]]}
    return ser, show


def skew_show(F):
    f = F.get("^SKEW")
    if f is None or not f["c"].notna().any():
        return None
    c = f["c"].dropna()
    return {"v": R(c.iloc[-1], 1), "d": c.index[-1], "pct": R(float((c.iloc[-252:] < c.iloc[-1]).mean()), 3),
            "hist": [[d, R(v, 1)] for d, v in c.iloc[-260::5].items()]}


# ---------------------------------------------------------------- who thinks alike
def _order(D):
    """Average-linkage clustering; returns the leaf order (similar models next to each other)."""
    cl = {i: [i] for i in range(len(D))}
    while len(cl) > 1:
        best = None
        ks = list(cl)
        for a in range(len(ks)):
            for b in range(a + 1, len(ks)):
                d = float(np.mean([D[i][j] for i in cl[ks[a]] for j in cl[ks[b]]]))
                if best is None or d < best[0]:
                    best = (d, ks[a], ks[b])
        _, a, b = best
        cl[a] = cl[a] + cl.pop(b)
    return next(iter(cl.values()))


def model_map(S, meta):
    ids = [m["id"] for m in meta if m["id"] in S]
    M = pd.DataFrame({k: S[k] for k in ids}).iloc[WARM:]
    C = M.corr(min_periods=120)
    ok = [k for k in ids if C[k].drop(k).notna().sum() >= 2]
    miss = [k for k in ids if k not in ok]
    if len(ok) < 3:
        return None
    Cv = C.loc[ok, ok].fillna(0.0).to_numpy(copy=True)
    np.fill_diagonal(Cv, 1.0)
    vals, vecs = np.linalg.eigh(Cv)
    o = np.argsort(vals)[::-1]
    vals, vecs = vals[o], vecs[:, o]
    xy = vecs[:, :2] * np.sqrt(np.clip(vals[:2], 0, None))
    for j in range(2):   # fixed orientation: trend models on the right, then most models up
        ref = ok.index("tide") if "tide" in ok else 0
        if j == 0 and xy[ref, 0] < 0:
            xy[:, 0] *= -1
        if j == 1 and xy[:, 1].sum() < 0:
            xy[:, 1] *= -1
    order = [ok[i] for i in _order((1 - Cv).tolist())]
    groups, seen = [], set()
    for k in order:   # models that agree with each other (correlation >= 0.4)
        if k in seen:
            continue
        g, stack = [], [k]
        while stack:
            x = stack.pop()
            if x in seen:
                continue
            seen.add(x)
            g.append(x)
            stack += [y for y in ok if y not in seen and C.loc[x, y] >= 0.4]
        groups.append(g)
    indep = {k: R(1 - float(np.nanmean(np.abs(C.loc[k, [x for x in ok if x != k]].values))), 3) for k in ok}
    sim = sorted(((C.loc[a, b], a, b) for i, a in enumerate(ok) for b in ok[i + 1:]), key=lambda x: -x[0])
    agree = (np.sign(M[ok].where(M[ok].abs() >= 0.5)).fillna(0))
    return {"ids": order, "corr": [[R(C.loc[a, b], 2) for b in order] for a in order], "xy": {k: [R(xy[i, 0], 3), R(xy[i, 1], 3)] for i, k in enumerate(ok)},
            "explained": [R(vals[0] / vals.sum(), 3), R(vals[1] / vals.sum(), 3)], "groups": groups, "indep": indep, "missing": miss,
            "n": int(len(M)), "closest": [[a, b, R(c, 2)] for c, a, b in sim[:3]], "opposite": [[a, b, R(c, 2)] for c, a, b in sim[-3:][::-1]],
            "viewShare": {k: R(float((agree[k] != 0).mean()), 3) for k in ok}}
