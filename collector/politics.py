"""Political processes: federal lobbying (Senate LDA) and government contracts (USAspending). Free, no key.

Runs weekly; both sources update slowly. Name matching is by company name, so a few results
may include similarly named firms (marked as a guess on the site).
"""
import datetime as dt
import re

from common import cache_get, cache_put, get, today
from config import WATCHLIST

LDA = "https://lda.senate.gov/api/v1/filings/"
USA = "https://api.usaspending.gov/api/v2/search/spending_by_award/"

# Names the government databases use (they differ from tickers).
SEARCH_NAME = {
    "GOOGL": "Google", "META": "Meta Platforms", "AMZN": "Amazon", "BRK.B": "Berkshire Hathaway",
    "AMD": "Advanced Micro Devices", "AVGO": "Broadcom", "SMCI": "Super Micro Computer", "CEG": "Constellation Energy",
    "VST": "Vistra", "SMR": "NuScale", "XOM": "Exxon", "LLY": "Eli Lilly", "VRTX": "Vertex Pharmaceuticals",
    "REGN": "Regeneron", "LMT": "Lockheed Martin", "RKLB": "Rocket Lab", "ASTS": "AST SpaceMobile",
    "JPM": "JPMorgan", "PGR": "Progressive", "PG": "Procter & Gamble", "MCD": "McDonald", "UNH": "UnitedHealth",
    "UNP": "Union Pacific", "KO": "Coca-Cola", "HIMS": "Hims", "BEAM": "Beam Therapeutics", "VKTX": "Viking Therapeutics",
    "USAR": "USA Rare Earth", "WRBY": "Warby Parker", "UMAC": "Unusual Machines", "FLY": "Firefly Aerospace",
}


def lobbying(name):
    out = []
    for year in (today().year, today().year - 1):
        j = get(LDA, params={"client_name": name, "filing_year": year, "page_size": 25}, host_gap=4.2)
        for f in j.get("results", []):
            amt = float(f.get("income") or f.get("expenses") or 0)
            issues = sorted({a.get("general_issue_code_display") for a in f.get("lobbying_activities", []) if a.get("general_issue_code_display")})
            out.append({"period": f"{f.get('filing_year')} {f.get('filing_period_display')}",
                        "registrant": (f.get("registrant") or {}).get("name"),
                        "client": (f.get("client") or {}).get("name"), "amount": amt, "issues": issues[:8],
                        "url": f.get("filing_document_url"), "posted": (f.get("dt_posted") or "")[:10]})
    out.sort(key=lambda x: x["posted"], reverse=True)
    total = sum(x["amount"] for x in out[:4])  # roughly the last year (4 quarterly reports)
    return {"filings": out[:20], "total_recent": total}


def contracts(name):
    body = {"filters": {"recipient_search_text": [name], "award_type_codes": ["A", "B", "C", "D"],
                        "time_period": [{"start_date": (today() - dt.timedelta(days=365)).isoformat(),
                                         "end_date": today().isoformat()}]},
            "fields": ["Award ID", "Recipient Name", "Award Amount", "Awarding Agency", "Start Date", "Description"],
            "limit": 15, "page": 1, "sort": "Award Amount", "order": "desc"}
    j = get(USA, method="POST", body=body, host_gap=1.0)
    rows = [{"id": r.get("Award ID"), "recipient": r.get("Recipient Name"), "amount": r.get("Award Amount"),
             "agency": r.get("Awarding Agency"), "start": r.get("Start Date"), "desc": (r.get("Description") or "")[:160],
             "url": f"https://www.usaspending.gov/award/{r.get('generated_internal_id')}" if r.get("generated_internal_id") else None}
            for r in j.get("results", [])]
    return {"awards": rows, "top_total": sum(r["amount"] or 0 for r in rows)}


def missing():
    """Watchlist stocks with no government data yet (just added): filled on the next daily run, not only on Sunday."""
    data = cache_get("politics", {}) or {}
    return [t for t, _, _ in WATCHLIST if t not in data]


def run(only=None):
    data = cache_get("politics", {})
    errors = {}
    for t, short, _ in WATCHLIST:
        if only is not None and t not in only:
            continue
        print("  ", t, end=" ", flush=True)
        name = SEARCH_NAME.get(t, re.sub(r"\s+(Inc|Corp|Corporation)\.?$", "", short))
        entry = data.get(t, {})
        try:
            entry["lobbying"] = lobbying(name)
        except Exception as e:
            errors[f"{t}_lobby"] = str(e)[:150]
        try:
            entry["contracts"] = contracts(name)
        except Exception as e:
            errors[f"{t}_contracts"] = str(e)[:150]
        entry["searchName"] = name
        data[t] = entry
    cache_put("politics", data)
    return errors
