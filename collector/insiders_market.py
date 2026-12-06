"""Insider trades across the WHOLE US market (not just the watchlist), from SEC Form 4 filings.

Reads EDGAR's daily index of filings, opens each new Form 4 and keeps open-market buys and sells
(codes P and S). Free, no key. Output feeds the Insiders page (biggest buys, cluster buys, sells).
"""
import datetime as dt
import re

from common import cache_get, cache_put, iso, sec_get, today
from sec import parse_ownership_xml

MAX_PER_RUN = 900
KEEP_DAYS = 120  # market-wide insider trades kept 4 months


def _index(d):
    txt = sec_get(f"https://www.sec.gov/Archives/edgar/daily-index/{d.year}/QTR{(d.month - 1) // 3 + 1}/form.{d:%Y%m%d}.idx", as_json=False)
    out = {}
    for line in txt.splitlines():
        if line.startswith("4 ") or line.startswith("4/A "):
            m = re.search(r"(edgar/data/\S+\.txt)", line)
            if m:
                acc = m.group(1).split("/")[-1][:-4]
                out.setdefault(acc, m.group(1))
    return out


def run():
    st = cache_get("market_insiders", {}) or {}
    done = set(st.get("done", []))
    txns = st.get("txns", [])
    errors, n = {}, 0
    d = today()
    days = []
    for _ in range(8):
        d -= dt.timedelta(days=1)
        if d.weekday() < 5:
            days.append(d)
    for d in days[:5]:
        if n >= MAX_PER_RUN:
            break
        try:
            idx = _index(d)
        except Exception as e:
            errors[f"idx_{d}"] = str(e)[:80]
            continue
        for acc, path in idx.items():
            if acc in done:
                continue
            if n >= MAX_PER_RUN:
                break
            n += 1
            done.add(acc)
            try:
                raw = sec_get(f"https://www.sec.gov/Archives/{path}", as_json=False)
                m = re.search(r"<XML>\s*(.*?)\s*</XML>", raw, re.S)
                if not m:
                    continue
                p = parse_ownership_xml(m.group(1))
            except Exception as e:
                errors["parse"] = str(e)[:80]
                continue
            iss = p.get("issuer") or {}
            own = (p.get("owners") or [{}])[0]
            role = own.get("title") or ("Director" if own.get("director") else "10% owner" if own.get("tenPct") else "Officer" if own.get("officer") else "")
            for x in p["txns"]:
                if x["code"] not in ("P", "S") or not x["shares"] or not x["price"]:
                    continue
                txns.append({"t": re.sub(r"^(NONE|N/?A|-+)$", "", (iss.get("t") or "").upper().strip()), "co": iss.get("name"), "who": own.get("name"), "cik": own.get("cik"),
                             "role": role, "dir": bool(own.get("director")), "off": bool(own.get("officer")), "code": x["code"],
                             "date": x["date"], "filed": d.isoformat(), "shares": x["shares"], "price": x["price"],
                             "value": round(x["shares"] * x["price"]), "after": x["after"], "plan": p.get("plan10b51", False),
                             "url": f"https://www.sec.gov/Archives/{path}"})
    cut = (today() - dt.timedelta(days=KEEP_DAYS)).isoformat()
    txns = [x for x in txns if (x["filed"] or "") >= cut]
    # cluster buys: 3+ different insiders buying the same stock within 30 days
    buyers = {}
    cut30 = (today() - dt.timedelta(days=30)).isoformat()
    for x in txns:
        if x["code"] == "P" and (x["filed"] or "") >= cut30:
            buyers.setdefault(x["t"], set()).add(x["cik"])
    clusters = sorted([{"t": t, "buyers": len(c), "value": sum(x["value"] for x in txns if x["t"] == t and x["code"] == "P" and (x["filed"] or "") >= cut30),
                        "co": next(x["co"] for x in txns if x["t"] == t)} for t, c in buyers.items() if len(c) >= 3 and t],
                      key=lambda x: -x["value"])
    cache_put("market_insiders", {"generated": iso(), "done": sorted(done)[-20000:], "txns": sorted(txns, key=lambda x: x["filed"], reverse=True),
                                  "clusters": clusters})
    print(f"  {n} new Form 4s, {len(txns)} trades kept", flush=True)
    return errors
