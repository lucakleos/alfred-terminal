"""The whole US-listed market (~5,000 operating companies), for the macro and sector views.

- Prices, market caps, sector, industry, country: Nasdaq's public screener, mirrored daily on GitHub
  (rreichel3/US-Stock-Symbols). Free, no key.
- Fundamentals for every company at once: SEC XBRL "frames" API (one request returns one line item
  for every filer). Free, no key.

Output: sector / industry / size / country / US-state aggregates with dozens of ratios, plus a
compact per-company table for screens. A small daily snapshot is appended so trends build up over time.
"""
import datetime as dt
import re
import statistics as st

from common import DATA, cache_get, cache_put, get, iso, read_json, sec_get, today, write_json

SCREENER = "https://raw.githubusercontent.com/rreichel3/US-Stock-Symbols/main/{ex}/{ex}_full_tickers.json"
SKIP = re.compile(r"\b(ETF|ETN|Fund|Trust Units?|Warrant|Rights?|Units?|Preferred|Depositary Shares? Representing|Notes due|"
                  r"Debentures|Acquisition Corp|Index|Bond|Income Shares)\b", re.I)

CLEAN = re.compile(r"\s+(Class [A-C] )?(Common Stock|Ordinary Shares?|Capital Stock|American Depositary Shares?|ADS|"
                   r"Common Shares?|Subordinate Voting Shares)\b.*$", re.I)
SIZE = [(200e9, "Mega (>$200B)"), (10e9, "Large ($10-200B)"), (2e9, "Mid ($2-10B)"), (300e6, "Small ($0.3-2B)"), (0, "Micro (<$300M)")]

# line item -> SEC concepts to try, in order
FLOW = {
    "revenue": ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenuesNetOfInterestExpense"],
    "grossProfit": ["GrossProfit"], "opIncome": ["OperatingIncomeLoss"], "netIncome": ["NetIncomeLoss"],
    "ocf": ["NetCashProvidedByUsedInOperatingActivities"], "capex": ["PaymentsToAcquirePropertyPlantAndEquipment"],
    "rnd": ["ResearchAndDevelopmentExpense"], "sbc": ["ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"],
    "dividends": ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"], "buybacks": ["PaymentsForRepurchaseOfCommonStock"],
    "interest": ["InterestExpense", "InterestExpenseNonoperating"], "dna": ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization"],
}
INSTANT = {
    "assets": ["Assets"], "liabilities": ["Liabilities"], "equity": ["StockholdersEquity"],
    "cash": ["CashAndCashEquivalentsAtCarryingValue"], "ltDebt": ["LongTermDebtNoncurrent", "LongTermDebt"],
    "curAssets": ["AssetsCurrent"], "curLiab": ["LiabilitiesCurrent"], "inventory": ["InventoryNet"],
}


def _num(s):
    try:
        return float(str(s).replace("$", "").replace(",", "").replace("%", ""))
    except (TypeError, ValueError):
        return None


def screener():
    rows = {}
    for ex in ("nasdaq", "nyse", "amex"):
        for r in get(SCREENER.format(ex=ex), host_gap=0.3):
            name = r.get("name") or ""
            mc = _num(r.get("marketCap"))
            if not mc or mc <= 0 or SKIP.search(name):
                continue
            sym = r["symbol"].strip().replace("/", ".")
            if "^" in sym or len(sym) > 6:
                continue
            name = CLEAN.sub("", name).strip(" ,.")
            rows[sym] = {"t": sym, "name": name[:60], "ex": ex.upper(), "sector": r.get("sector") or "Unclassified", "industry": r.get("industry") or "Unclassified",
                         "country": r.get("country") or "Unknown", "mcap": mc, "price": _num(r.get("lastsale")),
                         "chg": _num(r.get("pctchange")), "vol": _num(r.get("volume")), "ipo": r.get("ipoyear")}
    return rows


def _frame(concept, period, unit="USD"):
    try:
        j = sec_get(f"https://data.sec.gov/api/xbrl/frames/us-gaap/{concept}/{unit}/{period}.json")
        return {d["cik"]: (d["val"], d.get("loc")) for d in j.get("data", [])}
    except Exception:
        return {}


def fundamentals():
    """Annual line items for every SEC filer (last full calendar year + the one before for growth)."""
    year = today().year - 1 if today().month >= 4 else today().year - 2
    out, loc = {}, {}
    for key, names in FLOW.items():
        for prev, yr in ((False, year), (True, year - 1)):
            if prev and key not in ("revenue", "netIncome", "opIncome"):
                continue
            k = key + ("Prev" if prev else "")
            for n in names:
                for cik, (v, l) in _frame(n, f"CY{yr}").items():
                    out.setdefault(cik, {}).setdefault(k, v)
                    if l:
                        loc.setdefault(cik, l)
    # latest balance sheet: the most recent quarter-end that enough companies have already reported
    periods, y, q = [], today().year, (today().month - 1) // 3
    for _ in range(6):
        if q == 0:
            y, q = y - 1, 4
        periods.append(f"CY{y}Q{q}I")
        q -= 1
    period = next((p for p in periods if len(_frame("Assets", p)) >= 1500), periods[-1])
    for key, names in INSTANT.items():
        for n in names:
            for cik, (v, l) in _frame(n, period).items():
                out.setdefault(cik, {}).setdefault(key, v)
                if l:
                    loc.setdefault(cik, l)
    return out, loc, year


def ratios(c):
    f = c.get("f") or {}
    mc = c["mcap"]
    rev, ni, eq = f.get("revenue"), f.get("netIncome"), f.get("equity")
    div = lambda a, b: (a / b) if a is not None and b not in (None, 0) else None
    ev = mc + (f.get("ltDebt") or 0) - (f.get("cash") or 0) if f else None
    ebitda = (f.get("opIncome") or 0) + (f.get("dna") or 0) if f.get("opIncome") is not None else None
    fcf = (f.get("ocf") - (f.get("capex") or 0)) if f.get("ocf") is not None else None
    r = {
        "pe": div(mc, ni) if ni and ni > 0 else None, "ps": div(mc, rev), "pb": div(mc, eq) if eq and eq > 0 else None,
        "evSales": div(ev, rev), "evEbitda": div(ev, ebitda) if ebitda and ebitda > 0 else None,
        "fcfYield": div(fcf, mc), "earnYield": div(ni, mc), "divYield": div(f.get("dividends"), mc),
        "buybackYield": div(f.get("buybacks"), mc),
        "grossMargin": div(f.get("grossProfit"), rev), "opMargin": div(f.get("opIncome"), rev), "netMargin": div(ni, rev),
        "fcfMargin": div(fcf, rev), "roe": div(ni, eq) if eq and eq > 0 else None, "roa": div(ni, f.get("assets")),
        "debtEquity": div(f.get("ltDebt"), eq) if eq and eq > 0 else None, "currentRatio": div(f.get("curAssets"), f.get("curLiab")),
        "intCover": div(f.get("opIncome"), f.get("interest")), "assetTurn": div(rev, f.get("assets")),
        "rndSales": div(f.get("rnd"), rev), "sbcSales": div(f.get("sbc"), rev), "capexSales": div(f.get("capex"), rev),
        "cashAssets": div(f.get("cash"), f.get("assets")),
        "revGrowth": div(rev - f["revenuePrev"], abs(f["revenuePrev"])) if rev is not None and f.get("revenuePrev") else None,
        "niGrowth": div(ni - f["netIncomePrev"], abs(f["netIncomePrev"])) if ni is not None and f.get("netIncomePrev") and f["netIncomePrev"] > 0 else None,
    }
    return {k: (round(v, 4) if isinstance(v, float) else v) for k, v in r.items()}


# which ratios to aggregate, how to show them, and whether to use the "index" (sum/sum) method
METRICS = [
    ("pe", "P/E", "x", "agg"), ("ps", "Price / sales", "x", "agg"), ("pb", "Price / book", "x", "agg"),
    ("evEbitda", "EV / EBITDA", "x", "med"), ("evSales", "EV / sales", "x", "med"), ("earnYield", "Earnings yield", "%", "agg"),
    ("fcfYield", "FCF yield", "%", "agg"), ("divYield", "Dividend yield", "%", "agg"), ("buybackYield", "Buyback yield", "%", "agg"),
    ("grossMargin", "Gross margin", "%", "agg"), ("opMargin", "Operating margin", "%", "agg"), ("netMargin", "Net margin", "%", "agg"),
    ("fcfMargin", "FCF margin", "%", "agg"), ("roe", "Return on equity", "%", "agg"), ("roa", "Return on assets", "%", "agg"),
    ("revGrowth", "Revenue growth (1y)", "%", "agg"), ("niGrowth", "Earnings growth (1y)", "%", "med"),
    ("debtEquity", "Debt / equity", "x", "agg"), ("currentRatio", "Current ratio", "x", "med"), ("intCover", "Interest cover", "x", "med"),
    ("assetTurn", "Asset turnover", "x", "agg"), ("rndSales", "R&D / sales", "%", "agg"), ("sbcSales", "Stock comp / sales", "%", "agg"),
    ("capexSales", "Capex / sales", "%", "agg"), ("cashAssets", "Cash / assets", "%", "agg"),
]
# numerator/denominator for the cap-weighted "index" version (like how an index P/E is computed)
AGG = {"pe": ("mcap", "netIncome"), "ps": ("mcap", "revenue"), "pb": ("mcap", "equity"), "earnYield": ("netIncome", "mcap"),
       "fcfYield": ("fcf", "mcap"), "divYield": ("dividends", "mcap"), "buybackYield": ("buybacks", "mcap"),
       "grossMargin": ("grossProfit", "revenue"), "opMargin": ("opIncome", "revenue"), "netMargin": ("netIncome", "revenue"),
       "fcfMargin": ("fcf", "revenue"), "roe": ("netIncome", "equity"), "roa": ("netIncome", "assets"),
       "revGrowth": ("revDelta", "revenuePrev"), "debtEquity": ("ltDebt", "equity"), "assetTurn": ("revenue", "assets"),
       "rndSales": ("rnd", "revenue"), "sbcSales": ("sbc", "revenue"), "capexSales": ("capex", "revenue"), "cashAssets": ("cash", "assets")}


# equity-based ratios ignore companies with negative equity (they would flip the sign of the whole group)
POS_DEN = {"pb", "roe", "debtEquity", "revGrowth"}


def aggregate(cos):
    n = len(cos)
    mc = sum(c["mcap"] for c in cos)
    out = {"n": n, "mcap": mc, "withFin": sum(1 for c in cos if c.get("f")),
           "chg": round(sum((c.get("chg") or 0) * c["mcap"] for c in cos) / mc, 3) if mc else None,
           "upPct": round(100 * sum(1 for c in cos if (c.get("chg") or 0) > 0) / n, 1) if n else None,
           "top": [c["t"] for c in sorted(cos, key=lambda c: -c["mcap"])[:8]]}
    sums = {}
    for c in cos:
        f = c.get("f")
        if not f:
            continue
        vals = dict(f, mcap=c["mcap"])
        if f.get("ocf") is not None:
            vals["fcf"] = f["ocf"] - (f.get("capex") or 0)
        if f.get("revenue") is not None and f.get("revenuePrev"):
            vals["revDelta"] = f["revenue"] - f["revenuePrev"]
        for k, (a, b) in AGG.items():
            if vals.get(a) is not None and vals.get(b) is not None and not (k in POS_DEN and vals[b] <= 0):
                s = sums.setdefault(k, [0.0, 0.0])
                s[0] += vals[a]
                s[1] += vals[b]
    for key, _, _, how in METRICS:
        vals = [c["r"][key] for c in cos if c.get("r") and c["r"].get(key) is not None]
        med = st.median(vals) if len(vals) >= 3 else None
        agg = None
        if key in sums and sums[key][1] > 0:
            agg = sums[key][0] / sums[key][1]
            if key == "pe" and sums[key][1] <= 0:
                agg = None
        out[key] = {"agg": round(agg, 4) if agg is not None else None, "med": round(med, 4) if med is not None else None, "n": len(vals)}
    return out


def run():
    rows = screener()
    cmap = cache_get("cik_map") or {}
    if not cmap:
        raw = sec_get("https://www.sec.gov/files/company_tickers.json")
        cmap = {v["ticker"].upper(): str(v["cik_str"]).zfill(10) for v in raw.values()}
    fin, loc, year = fundamentals()
    for t, c in rows.items():
        cik = cmap.get(t.replace(".", "-").upper())
        if cik:
            c["cik"] = cik
            f = fin.get(int(cik))
            if f:  # drop impossible values (filer unit mistakes), e.g. a "$5 quadrillion" loss
                f = {k: v for k, v in f.items() if abs(v) < (8e12 if k in INSTANT else 1.5e12)}
                # a profit or cash flow bigger than 1.5x sales or 3x the company's market value is a filing error
                # (e.g. Medline: $1.16T "net income" gave Health Care a P/E of 7.5x)
                rev, mc = abs(f.get("revenue") or 0), c.get("mcap") or 0
                for k in ("netIncome", "opIncome", "grossProfit", "ocf", "capex", "dividends", "buybacks", "dna"):
                    v = f.get(k)
                    if v is not None and ((rev and abs(v) > 1.5 * rev) or (mc and abs(v) > 3 * mc and abs(v) > 5e8)):
                        f.pop(k)
                c["f"] = f
                c["loc"] = loc.get(int(cik))
        c["size"] = next(label for lim, label in SIZE if c["mcap"] >= lim)
        c["r"] = ratios(c) if c.get("f") else {}
    cos = list(rows.values())
    group = lambda key: {k: aggregate([c for c in cos if c.get(key) == k]) for k in sorted({c.get(key) for c in cos if c.get(key)})}
    states = {}
    for c in cos:
        l = c.get("loc") or ""
        if l.startswith("US-"):
            states.setdefault(l[3:], []).append(c)
    by_sector = group("sector")
    by_size = group("size")
    by_country = {k: v for k, v in group("country").items() if v["n"] >= 5}
    by_industry = {k: v for k, v in group("industry").items() if v["n"] >= 4}
    cross = {}
    for s in by_sector:
        for z in [l for _, l in SIZE]:
            lst = [c for c in cos if c["sector"] == s and c["size"] == z]
            if len(lst) >= 3:
                a = aggregate(lst)
                cross.setdefault(s, {})[z] = {k: a[k] for k in ("n", "mcap", "chg", "pe", "ps", "opMargin", "revGrowth", "roe")}
    total = aggregate(cos)
    result = {"generated": iso(), "fiscalYear": year, "metrics": [{"k": k, "label": l, "unit": u, "how": h} for k, l, u, h in METRICS],
              "total": total, "sector": by_sector, "size": by_size, "country": by_country, "industry": by_industry,
              "state": {k: aggregate(v) for k, v in states.items() if len(v) >= 5}, "sectorSize": cross,
              "sizes": [l for _, l in SIZE]}
    write_json(DATA / "macro" / "universe.json", result)
    # compact company table for screens (top 3,000 by size)
    keep = ["pe", "ps", "pb", "evEbitda", "fcfYield", "divYield", "grossMargin", "opMargin", "netMargin", "roe", "revGrowth", "debtEquity"]
    table = [[c["t"], c["name"], c["sector"], c["industry"], c["country"], c["size"][:5], round(c["mcap"] / 1e6), c.get("price"), c.get("chg"),
              *[c["r"].get(k) for k in keep]] for c in sorted(cos, key=lambda c: -c["mcap"])[:3000]]
    write_json(DATA / "macro" / "companies.json", {"cols": ["t", "name", "sector", "industry", "country", "size", "mcapM", "price", "chg", *keep],
                                                   "rows": table})
    # daily history of the main sector numbers, so changes over time build up
    hist = read_json(DATA / "macro" / "sector_history.json", {}) or {}
    d = today().isoformat()
    for s, a in list(by_sector.items()) + [("ALL", total)]:
        h = hist.setdefault(s, [])
        h[:] = [x for x in h if x[0] != d][-750:]
        h.append([d, round(a["mcap"] / 1e9), a["chg"], (a.get("pe") or {}).get("agg"), (a.get("ps") or {}).get("agg"),
                  (a.get("opMargin") or {}).get("agg"), (a.get("revGrowth") or {}).get("agg")])
    write_json(DATA / "macro" / "sector_history.json", hist)
    cache_put("universe_ok", {"at": iso(), "n": len(cos), "withFin": total["withFin"]})
    return {} if total["withFin"] > 500 else {"_fundamentals": f"only {total['withFin']} companies with SEC data"}
