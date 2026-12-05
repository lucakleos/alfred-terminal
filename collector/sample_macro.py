"""SAMPLE macro data for previews. Runs the real universe.py and world.py code, but every outside
request (except the public Nasdaq screener mirror, if reachable) is answered with made-up numbers."""
import datetime as dt
import random

import universe
import world
from common import today

rnd = random.Random(11)
DRIFT = [1.0]


def _bars(sym, n=500):
    r = random.Random(sym)
    v = {"^VIX": 17, "^VIX9D": 15.5, "^VIX3M": 19, "^TNX": 4.2, "EURUSD=X": 1.16, "USDJPY=X": 152}.get(sym, r.uniform(20, 400))
    drift, vol = r.uniform(-0.0004, 0.0012), r.uniform(0.006, 0.02)
    d, out = today() - dt.timedelta(days=int(n * 1.45)), []
    while d <= today():
        if d.weekday() < 5:
            v *= 1 + r.gauss(drift, vol)
            out.append([d.isoformat(), v, v * 1.01, v * 0.99, round(v, 4), 1000000])
        d += dt.timedelta(days=1)
    return out


def _get(url, **kw):
    if "imf.org" in url:
        ind = url.split("/api/v1/")[1].split("/")[0]
        base = {"NGDP_RPCH": (2.5, 2), "PCPIPCH": (3, 2), "LUR": (6, 3), "GGXWDG_NGDP": (80, 40), "GGXCNL_NGDP": (-3, 2),
                "BCA_NGDPD": (0, 4), "NGDPDPC": (35000, 25000), "NGDPD": (2500, 2000)}[ind]
        vals = {}
        for code, _, _ in world.COUNTRIES:
            r = random.Random(code + ind)
            lvl = base[0] + r.uniform(-1, 1) * base[1]
            vals[code] = {str(y): round(lvl + r.gauss(0, base[1] * 0.08), 2) for y in range(today().year - 12, today().year + 5)}
        return {"values": {ind: vals}}
    if "apewisdom" in url:
        names = ["NVDA", "TSLA", "PLTR", "AMD", "SOFI", "RKLB", "ASTS", "HOOD", "MSTR", "IONQ", "AAPL", "META", "SMCI", "GME", "HIMS"]
        return {"results": [{"ticker": t, "name": t, "rank": i + 1, "rank_24h_ago": max(1, i + 1 + rnd.randint(-4, 4)),
                             "mentions": 900 - i * 50, "mentions_24h_ago": 900 - i * 50 + rnd.randint(-200, 200), "upvotes": 3000 - i * 150}
                            for i, t in enumerate(names)]}
    if "finra.org" in url:
        lines = ["Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market"]
        for t, _, _ in world.WATCHLIST:
            tot = rnd.randint(2, 60) * 1e6
            lines.append(f"x|{t.replace('.', '')}|{tot * rnd.uniform(0.3, 0.65):.0f}|0|{tot:.0f}|B,Q,N")
        return "\n".join(lines)
    raise RuntimeError("sample: no network")


def _fred(sid, start_years=6):
    r = random.Random(sid)
    curve = {"DGS1MO": 3.9, "DGS3MO": 3.85, "DGS6MO": 3.75, "DGS1": 3.6, "DGS2": 3.5, "DGS5": 3.7, "DGS7": 3.9, "DGS10": 4.15,
             "DGS20": 4.6, "DGS30": 4.7, "BAMLH0A0HYM2": 3.0, "BAMLC0A0CM": 0.8, "NFCI": -0.5, "T5YIE": 2.4, "DFII10": 1.8,
             "WALCL": 6.6e6, "M2SL": 22000, "RRPONTSYD": 40, "UMCSENT": 55, "INDPRO": 103, "RSAFS": 730000, "HOUST": 1300,
             "PCEPILFE": 127, "SAHMREALTIME": 0.3, "MORTGAGE30US": 6.2, "ECBDFR": 2.0}
    v = curve.get(sid, r.uniform(1, 5))
    obs, d = [], today() - dt.timedelta(days=365 * start_years)
    while d <= today():
        v *= 1 + r.gauss(0, 0.01)
        obs.append([d.isoformat(), round(v, 3)])
        d += dt.timedelta(days=7)
    return obs


def _fundamentals():
    out, loc = {}, {}
    states = ["CA", "TX", "NY", "MA", "WA", "FL", "IL", "NJ", "GA", "CO", "PA", "OH", "NC", "MN", "VA"]
    for cik in range(1, 6001):
        r = random.Random(cik)
        rev = 10 ** r.uniform(7, 10.8) * DRIFT[0]
        gm, om = r.uniform(0.15, 0.8), r.uniform(-0.2, 0.35) * DRIFT[0] ** 3
        out[cik] = {"revenue": rev, "revenuePrev": rev / r.uniform(0.85, 1.35), "grossProfit": rev * gm, "opIncome": rev * om,
                    "netIncome": rev * om * 0.78, "netIncomePrev": rev * om * 0.7, "ocf": rev * (om + 0.05), "capex": rev * r.uniform(0.02, 0.12),
                    "rnd": rev * r.uniform(0, 0.2), "sbc": rev * r.uniform(0, 0.08), "dividends": rev * r.uniform(0, 0.06),
                    "buybacks": rev * r.uniform(0, 0.08), "interest": rev * r.uniform(0.002, 0.04), "dna": rev * 0.04,
                    "assets": rev * r.uniform(0.8, 3), "liabilities": rev * r.uniform(0.3, 2), "equity": rev * r.uniform(0.3, 1.5),
                    "cash": rev * r.uniform(0.05, 0.6), "ltDebt": rev * r.uniform(0, 1), "curAssets": rev * 0.6, "curLiab": rev * 0.4}
        loc[cik] = "US-" + r.choice(states)
    return out, loc, today().year - 1


def _fake_screener():
    sectors = ["Technology", "Health Care", "Finance", "Consumer Discretionary", "Industrials", "Energy", "Utilities",
               "Real Estate", "Basic Materials", "Consumer Staples", "Telecommunications"]
    rows = {}
    for i in range(1500):
        r = random.Random(i)
        t = "S" + "".join(chr(65 + (i // 26 ** k) % 26) for k in range(3))
        s = r.choice(sectors)
        rows[t] = {"t": t, "name": f"Sample Co {i}", "ex": "NYSE", "sector": s, "industry": f"{s} industry {r.randint(1, 4)}",
                   "country": "United States" if r.random() < 0.85 else r.choice(["Canada", "Israel", "China", "United Kingdom"]),
                   "mcap": 10 ** r.uniform(8, 12.3), "price": round(r.uniform(5, 400), 2), "chg": round(r.gauss(0.1, 1.8), 2), "vol": 1e6, "ipo": None}
    return rows


def make():
    real_screener = universe.screener
    try:
        rows = real_screener()
    except Exception:
        rows = _fake_screener()
    for c in rows.values():  # sample day: invent the daily move, keep real names/sectors/caps
        c["chg"] = round(rnd.gauss(0.15, 1.8), 2)
    universe.screener = lambda: rows
    tick = {t: i + 1 for i, t in enumerate(rows)}
    universe.cache_get = lambda k: {t.replace(".", "-").upper(): str(i).zfill(10) for t, i in tick.items()} if k == "cik_map" else None
    universe.cache_put = lambda *a, **k: None
    universe.fundamentals = _fundamentals
    # a few weeks of sector history so the "over time" charts have something to draw
    hist_days = [today() - dt.timedelta(days=d) for d in range(120, 0, -7)]
    real_today = universe.today
    for d in hist_days + [real_today()]:
        universe.today = lambda d=d: d
        DRIFT[0] *= 1 + rnd.gauss(0.002, 0.01)
        for c in rows.values():
            c["mcap"] *= 1 + rnd.gauss(0.002, 0.02)
        universe.run()
    universe.today = real_today
    world.get = _get
    world.yahoo_daily = _bars
    world.fred = _fred
    world.FRED_KEY = "sample"
    return world.run()
