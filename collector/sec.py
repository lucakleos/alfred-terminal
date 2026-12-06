"""SEC EDGAR: company facts, filings archive, insiders (Forms 3/4/5) and financial statements.

All free, no key. SEC only asks for a contact in the User-Agent and <10 requests/second.
"""
import re
import datetime as dt
import xml.etree.ElementTree as ET

from common import cache_get, cache_put, sec_get, today
from config import WATCHLIST, sec_symbol

INSIDER_FORMS = {"3", "3/A", "4", "4/A", "5", "5/A"}
ROSTER_MONTHS = 24          # how far back we look to build the people list
MAX_NEW_FORMS_PER_RUN = 40   # per company, keeps the first run from taking forever


def cik_map():
    m = cache_get("cik_map")
    if m and m.get("_date") == str(today()):
        return m
    raw = sec_get("https://www.sec.gov/files/company_tickers.json")
    m = {v["ticker"].upper(): str(v["cik_str"]).zfill(10) for v in raw.values()}
    m["_date"] = str(today())
    cache_put("cik_map", m)
    return m


def _doc_url(cik, acc, doc):
    return f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{acc.replace('-', '')}/{doc}"


def submissions(cik):
    s = sec_get(f"https://data.sec.gov/submissions/CIK{cik}.json")
    r = s["filings"]["recent"]
    n = len(r["accessionNumber"])
    filings = []
    for i in range(n):
        filings.append({
            "acc": r["accessionNumber"][i], "form": r["form"][i], "date": r["filingDate"][i],
            "accepted": r["acceptanceDateTime"][i], "period": r["reportDate"][i],
            "doc": r["primaryDocument"][i], "desc": r["primaryDocDescription"][i],
            "items": r.get("items", [""] * n)[i],
        })
    addr = (s.get("addresses") or {}).get("business") or {}
    profile = {
        "cik": cik, "name": s.get("name"), "sic": s.get("sic"), "sicDescription": s.get("sicDescription"),
        "exchanges": s.get("exchanges"), "fiscalYearEnd": s.get("fiscalYearEnd"),
        "stateOfIncorporation": s.get("stateOfIncorporation"), "website": s.get("website"),
        "phone": s.get("phone"), "ein": s.get("ein"),
        "address": ", ".join(x for x in [addr.get("street1"), addr.get("city"), addr.get("stateOrCountry"), addr.get("zipCode")] if x),
        "formerNames": [f.get("name") for f in s.get("formerNames", [])][:5],
    }
    return profile, filings


def _t(el, path):
    x = el.find(path)
    return x.text.strip() if x is not None and x.text else None


def parse_ownership_xml(xml_text):
    root = ET.fromstring(xml_text.encode() if isinstance(xml_text, str) else xml_text)
    owners = []
    for ro in root.findall("reportingOwner"):
        rel = ro.find("reportingOwnerRelationship")
        flag = lambda k: (_t(rel, k) or "0").lower() in ("1", "true") if rel is not None else False
        owners.append({
            "cik": _t(ro, "reportingOwnerId/rptOwnerCik"), "name": _t(ro, "reportingOwnerId/rptOwnerName"),
            "director": flag("isDirector"), "officer": flag("isOfficer"), "tenPct": flag("isTenPercentOwner"),
            "title": (_t(rel, "officerTitle") if rel is not None else None) or (_t(rel, "otherText") if rel is not None else None),
        })
    remarks = (_t(root, "remarks") or "").strip()
    for o in owners:  # "See Remarks" titles: use the remarks text, or a plain label
        if o["title"] and re.search(r"see\s+(remarks?|explanation|footnote)", o["title"], re.I):
            o["title"] = (remarks[:80] if remarks and len(remarks) < 120 else "Officer (title in filing)")
    plan = (_t(root, "aff10b5One") or "0").lower() in ("1", "true")
    txns = []
    for tr in root.findall("nonDerivativeTable/nonDerivativeTransaction"):
        try:
            shares = float(_t(tr, "transactionAmounts/transactionShares/value") or 0)
            price = float(_t(tr, "transactionAmounts/transactionPricePerShare/value") or 0)
        except ValueError:
            shares, price = 0.0, 0.0
        txns.append({
            "date": _t(tr, "transactionDate/value"), "code": _t(tr, "transactionCoding/transactionCode"),
            "ad": _t(tr, "transactionAmounts/transactionAcquiredDisposedCode/value"),
            "shares": shares, "price": price,
            "after": float(_t(tr, "postTransactionAmounts/sharesOwnedFollowingTransaction/value") or 0),
        })
    return {"owners": owners, "plan10b51": plan, "txns": txns,
            "issuer": {"cik": _t(root, "issuer/issuerCik"), "name": _t(root, "issuer/issuerName"), "t": _t(root, "issuer/issuerTradingSymbol")}}


def insider_filings(cik, filings, known):
    """Fetch and parse new Forms 3/4/5. `known` = dict acc -> parsed (cache)."""
    cutoff = str(today() - dt.timedelta(days=ROSTER_MONTHS * 31))
    new = 0
    for f in filings:
        if f["form"] not in INSIDER_FORMS or f["date"] < cutoff or f["acc"] in known:
            continue
        if new >= MAX_NEW_FORMS_PER_RUN:
            break
        doc = f["doc"].split("/")[-1]  # strip the xsl viewer folder -> raw XML
        try:
            parsed = parse_ownership_xml(sec_get(_doc_url(cik, f["acc"], doc), as_json=False))
        except Exception as e:  # keep going; one bad file shouldn't stop the run
            parsed = {"error": str(e)[:120], "owners": [], "txns": []}
        parsed.update({"form": f["form"], "filed": f["date"], "url": _doc_url(cik, f["acc"], f["doc"])})
        known[f["acc"]] = parsed
        new += 1
    # drop entries older than the window
    for acc in [a for a, p in known.items() if p.get("filed", "") < cutoff]:
        known.pop(acc)
    return known


# ---------- financial statements (XBRL company facts) ----------
FLOW = {
    # income statement
    "revenue": ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet",
                "RevenuesNetOfInterestExpense", "RevenueFromContractWithCustomerIncludingAssessedTax"],
    "costOfRevenue": ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization"],
    "grossProfit": ["GrossProfit"],
    "rnd": ["ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost"],
    "sga": ["SellingGeneralAndAdministrativeExpense", "GeneralAndAdministrativeExpense"],
    "opex": ["OperatingExpenses", "CostsAndExpenses"],
    "operatingIncome": ["OperatingIncomeLoss"],
    "interestExpense": ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt"],
    "otherIncome": ["NonoperatingIncomeExpense", "OtherNonoperatingIncomeExpense"],
    "pretaxIncome": ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
                     "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"],
    "incomeTax": ["IncomeTaxExpenseBenefit"],
    "netIncome": ["NetIncomeLoss", "ProfitLoss"],
    "eps": ["EarningsPerShareDiluted", "EarningsPerShareBasic"],
    "epsBasic": ["EarningsPerShareBasic"],
    "sharesDiluted": ["WeightedAverageNumberOfDilutedSharesOutstanding"],
    "dna": ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet", "Depreciation"],
    # cash flow statement
    "sbc": ["ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"],
    "opCashFlow": ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
    "capex": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
    "acquisitions": ["PaymentsToAcquireBusinessesNetOfCashAcquired"],
    "investCashFlow": ["NetCashProvidedByUsedInInvestingActivities", "NetCashProvidedByUsedInInvestingActivitiesContinuingOperations"],
    "buybacks": ["PaymentsForRepurchaseOfCommonStock"],
    "dividendsPaid": ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"],
    "debtIssued": ["ProceedsFromIssuanceOfLongTermDebt", "ProceedsFromIssuanceOfDebt"],
    "debtRepaid": ["RepaymentsOfLongTermDebt", "RepaymentsOfDebt"],
    "finCashFlow": ["NetCashProvidedByUsedInFinancingActivities", "NetCashProvidedByUsedInFinancingActivitiesContinuingOperations"],
}
# values that can't be added up across quarters (no Q4 = year minus 3 quarters)
NONADD = {"eps", "epsBasic", "sharesDiluted"}
INSTANT = {
    "cash": ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"],
    "shortInvest": ["ShortTermInvestments", "MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent"],
    "receivables": ["AccountsReceivableNetCurrent", "ReceivablesNetCurrent"],
    "inventory": ["InventoryNet"],
    "curAssets": ["AssetsCurrent"],
    "ppe": ["PropertyPlantAndEquipmentNet"],
    "goodwill": ["Goodwill"],
    "intangibles": ["IntangibleAssetsNetExcludingGoodwill", "FiniteLivedIntangibleAssetsNet"],
    "assets": ["Assets"],
    "payables": ["AccountsPayableCurrent"],
    "deferredRev": ["ContractWithCustomerLiabilityCurrent", "DeferredRevenueCurrent"],
    "shortDebt": ["LongTermDebtCurrent", "DebtCurrent", "ShortTermBorrowings"],
    "curLiab": ["LiabilitiesCurrent"],
    "longTermDebt": ["LongTermDebtNoncurrent", "LongTermDebt"],
    "liabilities": ["Liabilities"],
    "retained": ["RetainedEarningsAccumulatedDeficit"],
    "equity": ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
    "liabEquity": ["LiabilitiesAndStockholdersEquity"],
    "sharesOut": ["CommonStockSharesOutstanding"],
}


def _days(a, b):
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def _pick_concept(gaap, names):
    best, best_end = None, ""
    for n in names:
        c = gaap.get(n)
        if not c:
            continue
        units = c["units"].get("USD") or c["units"].get("USD/shares") or next(iter(c["units"].values()))
        last = max((u["end"] for u in units), default="")
        if last > best_end:
            best, best_end = units, last
    return best or []


def _flow_series(units, derive_q4=True):
    q, a = {}, {}
    for u in units:
        if "start" not in u or u.get("form") not in ("10-Q", "10-K", "10-Q/A", "10-K/A"):
            continue
        d = _days(u["start"], u["end"])
        key = (u["start"], u["end"])
        if 80 <= d <= 100:
            if key not in q or u["filed"] > q[key]["filed"]:
                q[key] = u
        elif 350 <= d <= 380:
            if key not in a or u["filed"] > a[key]["filed"]:
                a[key] = u
    quarters = {k[1]: v["val"] for k, v in q.items()}
    # derive Q4 = full year minus the three reported quarters
    for (s, e), v in a.items():
        if e in quarters or not derive_q4:
            continue
        inside = [val for (qs, qe), val in ((k, x["val"]) for k, x in q.items()) if qs >= s and qe <= e and qe != e]
        if len(inside) == 3:
            quarters[e] = v["val"] - sum(inside)
    annual = {k[1]: v["val"] for k, v in a.items()}
    return quarters, annual


def _instant_series(units):
    out = {}
    for u in units:
        if u.get("form") not in ("10-Q", "10-K", "10-Q/A", "10-K/A"):
            continue
        if u["end"] not in out or u["filed"] > out[u["end"]][1]:
            out[u["end"]] = (u["val"], u["filed"])
    return {k: v[0] for k, v in out.items()}


_NICE = [1.5, 2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 40, 50, 100]


def _split_adjust(rows):
    """Put per-share numbers on today's share basis. Old filings are never restated after a later
    stock split (e.g. NVDA FY22 EPS 3.85 is pre-2024-split, FY23 0.17 is post-split), so detect
    jumps in the share count between consecutive periods that match a split ratio and rescale."""
    def shares(r):
        if r.get("sharesDiluted"):
            return r["sharesDiluted"]
        if r.get("netIncome") and r.get("eps") and abs(r["eps"]) > 0.005:
            return r["netIncome"] / r["eps"]
        return None
    factor = 1.0
    for i in range(len(rows) - 1, 0, -1):
        a, b = shares(rows[i - 1]), shares(rows[i])
        if a and b and a > 0 and b > 0:
            r = (b / factor) / a  # share count of the later period (still in its own basis) vs the earlier one
            for n in _NICE:
                for cand in (n, 1 / n):
                    if abs(r / cand - 1) < 0.12 and (r >= 1.4 or r <= 0.7):
                        factor *= cand
                        break
                else:
                    continue
                break
        if factor != 1.0:
            row = rows[i - 1]
            for k in ("eps", "epsBasic"):
                if row.get(k) is not None:
                    row[k] = round(row[k] / factor, 4)
            for k in ("sharesDiluted", "sharesOut"):
                if row.get(k) is not None:
                    row[k] = round(row[k] * factor)
            row["splitAdj"] = round(factor, 3)
    return rows


def financials(cik):
    facts = sec_get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json")
    gaap = facts.get("facts", {}).get("us-gaap", {})
    dei = facts.get("facts", {}).get("dei", {})
    q_rows, a_rows = {}, {}
    for key, names in FLOW.items():
        qs, ans = _flow_series(_pick_concept(gaap, names), derive_q4=key not in NONADD)
        for e, v in qs.items():
            q_rows.setdefault(e, {})[key] = v
        for e, v in ans.items():
            a_rows.setdefault(e, {})[key] = v
    for key, names in INSTANT.items():
        ser = _instant_series(_pick_concept(gaap, names))
        for e, v in ser.items():
            if e in q_rows:
                q_rows[e][key] = v
            if e in a_rows:
                a_rows[e][key] = v
    shares = None
    so = dei.get("EntityCommonStockSharesOutstanding", {}).get("units", {}).get("shares", [])
    if so:
        shares = max(so, key=lambda u: u["end"])["val"]
    qs = sorted(q_rows.items())[-20:]
    ans = sorted(a_rows.items())[-12:]
    return {"quarterly": _split_adjust([{"end": e, **v} for e, v in qs]), "annual": _split_adjust([{"end": e, **v} for e, v in ans]),
            "sharesOutstanding": shares}


def run(full=True):
    """Refresh SEC data for the whole watchlist. full=False skips financial statements."""
    cmap = cik_map()
    profiles = cache_get("sec_profiles", {})
    filings_all = cache_get("sec_filings", {})
    insiders = cache_get("sec_insiders", {})
    fins = cache_get("sec_financials", {})
    errors = {}
    for t, _, _ in WATCHLIST:
        print("  ", t, end=" ", flush=True)
        cik = cmap.get(sec_symbol(t).upper())
        if not cik:
            errors[t] = "no SEC id found"
            continue
        try:
            prof, fl = submissions(cik)
            profiles[t] = prof
            filings_all[t] = [f for f in fl if f["date"] >= str(today() - dt.timedelta(days=3 * 365))][:400]
            for f in filings_all[t]:
                f["url"] = _doc_url(cik, f["acc"], f["doc"]) if f["doc"] else None
            insiders[t] = insider_filings(cik, fl, insiders.get(t, {}))
            if full:
                fins[t] = financials(cik)
        except Exception as e:
            errors[t] = str(e)[:200]
    cache_put("sec_profiles", profiles)
    cache_put("sec_filings", filings_all)
    cache_put("sec_insiders", insiders)
    cache_put("sec_financials", fins)
    return errors
