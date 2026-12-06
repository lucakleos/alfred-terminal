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
    companies_extra()
    world.short_history = lambda *a, **k: None
    return world.run()


def _statement(rv, r, end):
    cogs = rv * r.uniform(0.3, 0.6)
    rnd_, sga = rv * r.uniform(0.05, 0.2), rv * r.uniform(0.08, 0.18)
    op = rv - cogs - rnd_ - sga
    intr, oth = rv * 0.01, rv * r.uniform(-0.01, 0.02)
    pre = op - intr + oth
    tax = pre * 0.18
    ni = pre - tax
    sh = 2.4e9
    cash, sti, rec, inv = rv * 1.2, rv * 0.8, rv * 0.5, rv * 0.3
    ca = cash + sti + rec + inv + rv * 0.1
    ppe, gw, intang = rv * 1.5, rv * 0.9, rv * 0.3
    assets = ca + ppe + gw + intang + rv * 0.4
    pay, dr, sd = rv * 0.3, rv * 0.15, rv * 0.1
    cl = pay + dr + sd + rv * 0.2
    ltd = rv * 1.1
    liab = cl + ltd + rv * 0.4
    eq = assets - liab
    ocf = ni + rv * 0.06 + rv * 0.05
    capex = rv * 0.09
    return {"end": end, "revenue": rv, "costOfRevenue": cogs, "grossProfit": rv - cogs, "rnd": rnd_, "sga": sga, "opex": rnd_ + sga,
            "operatingIncome": op, "interestExpense": intr, "otherIncome": oth, "pretaxIncome": pre, "incomeTax": tax, "netIncome": ni,
            "eps": round(ni / sh, 2), "epsBasic": round(ni / sh * 1.01, 2), "sharesDiluted": sh, "dna": rv * 0.06, "sbc": rv * 0.05,
            "opCashFlow": ocf, "capex": capex, "acquisitions": rv * 0.02, "investCashFlow": -(capex + rv * 0.05), "buybacks": rv * 0.1,
            "dividendsPaid": rv * 0.03, "debtIssued": rv * 0.05, "debtRepaid": rv * 0.04, "finCashFlow": -(rv * 0.12),
            "cash": cash, "shortInvest": sti, "receivables": rec, "inventory": inv, "curAssets": ca, "ppe": ppe, "goodwill": gw,
            "intangibles": intang, "assets": assets, "payables": pay, "deferredRev": dr, "shortDebt": sd, "curLiab": cl,
            "longTermDebt": ltd, "liabilities": liab, "retained": eq * 0.7, "equity": eq, "liabEquity": assets, "sharesOut": sh}


def companies_extra():
    """Full financial statements, key stats, earnings history, short-volume history, market-wide insiders and Congress trades."""
    from common import cache_get, cache_put
    from config import WATCHLIST
    fins, metrics, ehist, shorth = {}, {}, {}, {}
    days = [today() - dt.timedelta(days=i) for i in range(60, 0, -1) if (today() - dt.timedelta(days=i)).weekday() < 5]
    for t, _, _ in WATCHLIST:
        r = random.Random(t + "fin")
        base = 10 ** r.uniform(9.3, 10.6)
        q = []
        for i in range(20):
            end = (today() - dt.timedelta(days=91 * (20 - i))).isoformat()
            q.append(_statement(base * (1 + 0.035 * i + r.uniform(-0.04, 0.04)), r, end))
        ann = []
        for i in range(3, 20, 4):
            a = {k: sum(x[k] for x in q[i - 3:i + 1]) for k in q[i] if k != "end"}
            for k in ("cash", "shortInvest", "receivables", "inventory", "curAssets", "ppe", "goodwill", "intangibles", "assets", "payables",
                      "deferredRev", "shortDebt", "curLiab", "longTermDebt", "liabilities", "retained", "equity", "liabEquity", "sharesOut", "sharesDiluted"):
                a[k] = q[i][k]
            a["eps"] = round(sum(x["eps"] for x in q[i - 3:i + 1]), 2)
            a["epsBasic"] = round(sum(x["epsBasic"] for x in q[i - 3:i + 1]), 2)
            ann.append({"end": q[i]["end"], **a})
        fins[t] = {"quarterly": q, "annual": ann, "sharesOutstanding": 2.4e9}
        metrics[t] = {"peTTM": r.uniform(12, 60), "psTTM": r.uniform(1, 20), "pbAnnual": r.uniform(1, 25), "evEbitdaTTM": r.uniform(8, 45),
                      "dividendYieldIndicatedAnnual": r.uniform(0, 3), "beta": r.uniform(0.5, 2.2), "52WeekHigh": 300, "52WeekLow": 150,
                      "10DayAverageTradingVolume": r.uniform(5, 80), "3MonthAverageTradingVolume": r.uniform(5, 80),
                      "grossMarginTTM": r.uniform(30, 75), "operatingMarginTTM": r.uniform(5, 45), "netProfitMarginTTM": r.uniform(3, 40),
                      "roeTTM": r.uniform(5, 60), "roaTTM": r.uniform(2, 25), "revenueGrowthTTMYoy": r.uniform(-5, 60),
                      "epsGrowthTTMYoy": r.uniform(-20, 90), "currentRatioQuarterly": r.uniform(0.8, 4), "totalDebt/totalEquityQuarterly": r.uniform(0, 2),
                      "netInterestCoverageTTM": r.uniform(5, 80), "payoutRatioTTM": r.uniform(0, 60), "revenueGrowth5Y": r.uniform(0, 40),
                      "epsGrowth5Y": r.uniform(0, 50), "marketCapitalization": r.uniform(5e4, 4e6), "enterpriseValue": r.uniform(5e4, 4e6),
                      "13WeekPriceReturnDaily": r.uniform(-20, 30), "26WeekPriceReturnDaily": r.uniform(-20, 50), "52WeekPriceReturnDaily": r.uniform(-30, 90),
                      "ytdPriceReturnDaily": r.uniform(-20, 70), "priceRelativeToS&P50052Week": r.uniform(-30, 60)}
        ehist[t] = [{"period": q[-1 - i]["end"], "actual": round(q[-1 - i]["eps"], 2), "estimate": round(q[-1 - i]["eps"] * r.uniform(0.9, 1.05), 2),
                     "surprisePercent": round(r.uniform(-8, 15), 2), "year": 2026, "quarter": 4 - i} for i in range(4)]
        shorth[t.replace(".", "")] = [[d.isoformat(), round(r.uniform(35, 62), 1), 0, 0] for d in days]
    cache_put("sec_financials", fins)
    cache_put("fh_metrics", metrics)
    cache_put("fh_earnhist", ehist)
    cache_put("short_hist", shorth)
    tk = [t for t, _, _ in WATCHLIST]
    names = ["Sample Senator A", "Sample Rep. B", "Sample Rep. C", "Sample Senator D", "Sample Rep. E", "Sample Rep. F"]
    trades = []
    for i in range(160):
        t = rnd.choice(tk + ["COST", "V", "MA", "HD", "DIS"])
        d = today() - dt.timedelta(days=rnd.randint(5, 110))
        amt = rnd.choice(["$1,001 - $15,000", "$15,001 - $50,000", "$50,001 - $100,000", "$100,001 - $250,000", "$250,001 - $500,000"])
        w = rnd.choice(names)
        trades.append({"chamber": "Senate" if "Senator" in w else "House", "who": w, "party": "", "state": "", "t": t, "asset": f"{t} common stock (SAMPLE)",
                       "type": rnd.choice(["Buy", "Buy", "Sell", "Sell (partial)"]), "date": d.isoformat(),
                       "filed": (d + dt.timedelta(days=rnd.randint(3, 40))).isoformat(), "amount": amt,
                       "mid": sum(float(x.replace(",", "")) for x in amt.replace("$", "").split(" - ")) / 2, "owner": rnd.choice(["Self", "Spouse", "Joint"]),
                       "url": "https://efdsearch.senate.gov/"})
    trades.sort(key=lambda x: x["filed"], reverse=True)
    cache_put("congress", {"generated": "sample", "done": {}, "trades": trades, "notes": "SAMPLE data. Real data: official STOCK Act disclosures."})
    ins = []
    cos = ["Sample Bancorp", "Sample Biotech", "Sample Energy", "Sample Retail", "Sample Software"] + tk[:8]
    for i in range(140):
        c = rnd.choice(cos)
        t = c if c in tk else "S" + c.split()[1][:3].upper()
        code = rnd.choice(["P", "P", "S"])
        sh, pr = rnd.randint(1000, 90000), rnd.uniform(8, 300)
        d = today() - dt.timedelta(days=rnd.randint(1, 25))
        ins.append({"t": t, "co": c, "who": f"Insider {rnd.randint(1, 40)}", "cik": str(rnd.randint(1, 40) + (0 if code == "P" else 100)),
                    "role": rnd.choice(["CEO", "CFO", "Director", "10% owner", "President"]), "dir": False, "off": True, "code": code,
                    "date": d.isoformat(), "filed": (d + dt.timedelta(days=2)).isoformat(), "shares": sh, "price": round(pr, 2),
                    "value": round(sh * pr), "after": sh * 5, "plan": code == "S" and rnd.random() < 0.6, "url": "https://www.sec.gov/"})
    ins.sort(key=lambda x: x["filed"], reverse=True)
    buyers = {}
    for x in ins:
        if x["code"] == "P":
            buyers.setdefault(x["t"], set()).add(x["cik"])
    clusters = [{"t": t, "buyers": len(c), "value": sum(x["value"] for x in ins if x["t"] == t and x["code"] == "P"), "co": next(x["co"] for x in ins if x["t"] == t)}
                for t, c in buyers.items() if len(c) >= 3]
    cache_put("market_insiders", {"generated": "sample", "done": [], "txns": ins, "clusters": sorted(clusters, key=lambda x: -x["value"])})


def sample_intraday():
    from zoneinfo import ZoneInfo
    from common import DATA, cache_get, safe_name, write_json
    from config import WATCHLIST
    ny = ZoneInfo("America/New_York")
    allb = cache_get("bars", {}) or {}
    for t in [x for x, _, _ in WATCHLIST] + ["SPY", "QQQ", "IWM"]:
        b = allb.get(t) or []
        if not b:
            continue
        r = random.Random(t + "intra")
        rows, sessions = [], [x[0] for x in b[-10:]]
        for d, (_, o, h, l, c, v) in zip(sessions, [x for x in b[-10:]]):
            day = dt.date.fromisoformat(d)
            start = dt.datetime(day.year, day.month, day.day, 9, 30, tzinfo=ny)
            px = o
            for i in range(78):
                target = o + (c - o) * (i + 1) / 78
                nxt = target + r.gauss(0, (h - l) * 0.04)
                nxt = min(h, max(l, nxt)) if i < 77 else c
                hi, lo = max(px, nxt) + abs(r.gauss(0, (h - l) * 0.01)), min(px, nxt) - abs(r.gauss(0, (h - l) * 0.01))
                vol = int(v / 78 * (2.2 if i < 6 or i > 70 else 0.8) * r.uniform(0.6, 1.4))
                rows.append([int((start + dt.timedelta(minutes=5 * i)).timestamp()), round(px, 2), round(min(h, hi), 2), round(max(l, lo), 2), round(nxt, 2), vol])
                px = nxt
        write_json(DATA / "intraday" / f"{safe_name(t)}.json", rows)
