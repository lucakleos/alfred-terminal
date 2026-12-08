"""Made-up SAMPLE data so the site can be previewed before the real data robots run.
Nothing here is real market data. The site shows a SAMPLE banner while it is in use."""
import datetime as dt
import random

import numpy as np

from common import cache_put, today
from config import BENCHMARKS, FOMC_DAYS, FRED_SERIES, WATCHLIST

START = {"NVDA": 180, "MSFT": 480, "AAPL": 250, "GOOGL": 260, "META": 640, "AMZN": 230, "TSLA": 400, "PLTR": 170,
         "AMD": 220, "AVGO": 350, "ORCL": 230, "MU": 200, "SMCI": 40, "IONQ": 50, "SOUN": 14, "CEG": 330, "VST": 180,
         "SMR": 35, "XOM": 115, "LLY": 900, "AMGN": 300, "VRTX": 450, "REGN": 600, "MRNA": 28, "BEAM": 25, "VKTX": 33,
         "HIMS": 50, "LMT": 470, "RKLB": 50, "ASTS": 60, "JPM": 300, "BRK.B": 490, "PGR": 240, "WMT": 100, "KO": 70,
         "PG": 150, "MCD": 300, "UNH": 320, "NEM": 90, "UNP": 230, "USAR": 15, "WRBY": 24, "UMAC": 10, "FLY": 21, "SPY": 670, "QQQ": 600, "IWM": 240, "^VIX": 17}
GROUP_VOL = {"AI": 0.018, "HW": 0.035, "EN": 0.022, "BIO": 0.025, "DEF": 0.03, "MAT": 0.05, "DIV": 0.01}
FIRST = ["Alex", "Sam", "Jordan", "Taylor", "Morgan", "Casey", "Riley", "Jamie", "Avery", "Quinn"]


def bdays(n):
    d, out = today(), []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= dt.timedelta(days=1)
    return out[::-1]


def make():
    rnd = random.Random(7)
    np.random.seed(7)
    days = bdays(1260)
    n = len(days)
    mkt = np.random.normal(0.0004, 0.010, n)
    grp = {g: np.random.normal(0.0003, 0.009, n) for g in GROUP_VOL}
    bars = {}
    syms = [(t, g) for t, _, g in WATCHLIST] + [(b[0], "B") for b in BENCHMARKS]
    for t, g in syms:
        if t == "^VIX":
            lvl = np.clip(17 - np.cumsum(mkt) * 40 + np.random.normal(0, 1.2, n), 11, 45)
            closes = lvl
        else:
            beta = {"AI": 1.2, "HW": 1.8, "EN": 0.8, "BIO": 0.6, "DEF": 1.1, "MAT": 1.6, "DIV": 0.45}.get(g, 1.0)
            r = beta * mkt + (grp[g] * (0.9 if g != "DIV" else 0.4) if g in grp else 0) + \
                np.random.normal(0.0002, GROUP_VOL.get(g, 0.004), n)
            closes = START[t] * np.exp(np.cumsum(r) - np.cumsum(r)[-1])
        rows, prev = [], closes[0]
        base_v = rnd.randint(5, 60) * 1_000_000
        for i, d in enumerate(days):
            c = float(closes[i])
            o = prev * (1 + np.random.normal(0, 0.006))
            h = max(o, c) * (1 + abs(np.random.normal(0, 0.006)))
            l = min(o, c) * (1 - abs(np.random.normal(0, 0.006)))
            v = int(base_v * np.exp(np.random.normal(0, 0.3)))
            rows.append([d.isoformat(), round(o, 2), round(h, 2), round(l, 2), round(c, 2), v])
            prev = c
        bars[t] = rows
    # a few eye-catching days to demo the alerts
    for t, gap, vm in (("NVDA", 3.4, 2.6), ("IONQ", -5.1, 3.4), ("LLY", 1.8, 2.1), ("RKLB", 4.2, 2.9)):
        b = bars[t][-1]
        pc = bars[t][-2][4]
        o = round(pc * (1 + gap / 100), 2)
        c = round(o * (1 + (0.01 if gap > 0 else -0.012)), 2)
        bars[t][-1] = [b[0], o, round(max(o, c) * 1.01, 2), round(min(o, c) * 0.99, 2), c, int(b[5] * vm)]
    cache_put("bars", bars)

    profiles, filings, insiders, fins, news, fhp, peers, recs, politics = {}, {}, {}, {}, {}, {}, {}, {}, {}
    shared_person = {"cik": "0009999001", "name": "SAMPLE Shared Director", "director": True, "officer": False,
                     "tenPct": False, "title": None}
    for k, (t, name, g) in enumerate(WATCHLIST):
        cik = str(1000000 + k).zfill(10)
        profiles[t] = {"cik": cik, "name": f"{name} (SAMPLE)", "sicDescription": "Sample industry", "fiscalYearEnd": "1231",
                       "address": "1 Sample Street, Sample City, US", "exchanges": ["Nasdaq"], "website": "",
                       "stateOfIncorporation": "DE", "formerNames": []}
        fl = []
        for j in range(30):
            d = (today() - dt.timedelta(days=j * 9 + (k % 5))).isoformat()
            form = rnd.choice(["8-K", "4", "4", "10-Q", "4", "8-K", "SC 13G/A", "424B2"])
            items = rnd.choice(["2.02,9.01", "8.01", "5.02", "1.01,9.01", "7.01"]) if form == "8-K" else ""
            fl.append({"acc": f"0000{cik}-{j:02d}-{k:06d}", "form": form, "date": d, "accepted": d + "T12:00:00.000Z",
                       "period": d, "doc": "sample.htm", "desc": f"SAMPLE {form}", "items": items,
                       "url": "https://www.sec.gov/edgar/search/"})
        filings[t] = fl
        ppl = [{"cik": f"00080{k:03d}{i:02d}", "name": f"SAMPLE {FIRST[(k + i) % 10]} {name.split()[0]}-{i}",
                "director": i >= 3, "officer": i < 3, "tenPct": False,
                "title": ["Chief Executive Officer", "Chief Financial Officer", "General Counsel"][i] if i < 3 else None}
               for i in range(7)]
        if t in ("AAPL", "NVDA", "KO"):
            ppl.append(shared_person)
        par = {}
        for j in range(18):
            who = ppl[j % len(ppl)]
            code = "P" if (t in ("VKTX", "SMR", "UNH") and j < 3) else rnd.choice(["S", "S", "M", "A", "F"])
            d = (today() - dt.timedelta(days=j * 12 + 1)).isoformat()
            par[f"s{k}-{j}"] = {"form": "4", "filed": d, "url": "https://www.sec.gov/edgar/search/", "plan10b51": rnd.random() < 0.6,
                                "owners": [who], "txns": [{"date": d, "code": code, "ad": "A" if code == "P" else "D",
                                                            "shares": rnd.randint(1, 80) * 1000, "price": START[t],
                                                            "after": rnd.randint(50, 900) * 1000}]}
        par[f"s{k}-f3"] = {"form": "3", "filed": (today() - dt.timedelta(days=20)).isoformat(), "owners": [ppl[-1]], "txns": [], "url": ""}
        insiders[t] = par
        q = []
        rev = START[t] * 1e7 * (1 + k % 7)
        for i in range(12):
            end = (today() - dt.timedelta(days=91 * (12 - i) + 30)).isoformat()
            rv = rev * (1 + 0.04 * i + rnd.uniform(-0.03, 0.03))
            q.append({"end": end, "revenue": rv, "grossProfit": rv * 0.55, "operatingIncome": rv * 0.25, "netIncome": rv * 0.2,
                      "eps": round(rv * 0.2 / 2e9, 2), "opCashFlow": rv * 0.3, "capex": rv * 0.08, "cash": rv * 2,
                      "assets": rv * 12, "liabilities": rv * 6, "equity": rv * 6})
        fins[t] = {"quarterly": q, "annual": [{"end": q[i]["end"], "revenue": sum(x["revenue"] for x in q[i - 3:i + 1]),
                                                "netIncome": sum(x["netIncome"] for x in q[i - 3:i + 1])} for i in (3, 7, 11)],
                   "sharesOutstanding": 2e9}
        now = dt.datetime.now(dt.timezone.utc).timestamp()
        heads = [f"SAMPLE: {name} shares rally after upbeat outlook", f"SAMPLE: analysts upgrade {name}",
                 f"SAMPLE: {name} faces probe over pricing", f"SAMPLE: {name} announces partnership",
                 f"SAMPLE: {name} misses estimates, cuts guidance", f"SAMPLE: what to watch in {name} this week"]
        nn = 12 if t in ("NVDA", "TSLA", "IONQ") else 5
        news[t] = []
        for j in range(nn):
            h = rnd.choice(heads)
            from news import sentiment
            news[t].append({"ts": int(now - j * (3600 * (2 if nn > 6 else 20))), "headline": h, "source": "Sample",
                            "url": "https://example.com", "summary": "Sample story text.", "sent": sentiment(h)})
        fhp[t] = {"marketCapitalization": START[t] * 2e3 * (1 + k % 5), "finnhubIndustry": "Sample industry",
                  "shareOutstanding": 2e3 * (1.2 if t == "BRK.B" else 1.0), "weburl": "https://example.com", "ipo": "2000-01-01"}
        same = [x for x, _, gg in WATCHLIST if gg == g and x != t]
        peers[t] = [t] + same[:4]
        recs[t] = [{"period": (today().replace(day=1) - dt.timedelta(days=30 * i)).isoformat(), "strongBuy": 10 - i,
                    "buy": 15, "hold": 8 + i, "sell": 1, "strongSell": 0} for i in range(4)]
        politics[t] = {"searchName": name, "lobbying": {"total_recent": rnd.randint(1, 40) * 100000, "filings": [
            {"period": "2026 Q3", "registrant": "Sample Lobbying LLC", "client": name, "amount": 250000,
             "issues": ["Taxation", "Trade", "Science/Technology"], "url": "https://lda.senate.gov/", "posted": "2026-10-20"}]},
                       "contracts": {"top_total": rnd.randint(0, 500) * 1e6 if g in ("DEF", "AI") else 0, "awards": []}}
    cache_put("sec_profiles", profiles)
    cache_put("sec_filings", filings)
    cache_put("sec_insiders", insiders)
    cache_put("sec_financials", fins)
    cache_put("news", news)
    cache_put("market_news", [{"ts": int(dt.datetime.now().timestamp()) - i * 1800, "headline": f"SAMPLE market headline {i + 1}",
                               "source": "Sample", "url": "https://example.com", "sent": [0.5, -0.3, 0, 0.2][i % 4]} for i in range(12)])
    tk = [t for t, _, _ in WATCHLIST]
    cache_put("earnings", [{"symbol": t, "date": (today() + dt.timedelta(days=d)).isoformat(), "hour": h, "epsEstimate": 1.23,
                            "revenueEstimate": 1e9} for t, d, h in (("ORCL", 1, "amc"), ("AVGO", 3, "amc"), ("MU", 12, "amc"),
                                                                    ("NKE", 2, "amc"))] +
              [{"symbol": "COST", "date": today().isoformat()}] + [{"symbol": tk[0], "date": (today() - dt.timedelta(days=5)).isoformat(),
                                                                    "epsActual": 1.3, "epsEstimate": 1.2}])
    cache_put("fh_profiles", fhp)
    cache_put("fh_peers", peers)
    cache_put("fh_recs", recs)
    cache_put("politics", politics)
    series = []
    for sid, label, unit in FRED_SERIES:
        base = {"DFF": 3.9, "DGS2": 3.6, "DGS10": 4.2, "T10Y2Y": 0.6, "VIXCLS": 17, "CPIAUCSL": 325, "UNRATE": 4.4,
                "PAYEMS": 160000, "ICSA": 225000, "DCOILWTICO": 62, "DTWEXBGS": 121, "GDPC1": 24000}[sid]
        obs, v = [], base
        for i in range(60):
            d = (today() - dt.timedelta(days=30 * (60 - i))).isoformat()
            v = v * (1 + rnd.uniform(-0.02, 0.021))
            obs.append([d, round(v, 2)])
        series.append({"id": sid, "label": label, "unit": unit, "obs": obs})
    ev = [{"date": (today() + dt.timedelta(days=d)).isoformat(), "nyTime": tm, "name": nm, "kind": "macro"}
          for d, tm, nm in ((0, "10:00", "JOLTS job openings"), (1, "08:30", "Initial jobless claims"), (5, "08:30", "CPI (inflation)"),
                            (7, "08:30", "Retail sales"), (11, "08:30", "PCE / personal income"))]
    ev += [{"date": d, "nyTime": "14:00", "name": "FOMC rate decision", "kind": "fomc"} for d in FOMC_DAYS if d >= today().isoformat()]
    cache_put("macro", {"series": series, "events": sorted(ev, key=lambda e: e["date"])})
