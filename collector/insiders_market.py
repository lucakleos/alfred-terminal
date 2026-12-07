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


# ---------------------------------------------------------------- who is an insider where (whole market)
# EDGAR's daily index lists every insider filing (Forms 3, 4, 5) once under the company and once under each person who
# filed it, with the same file name. Grouping the lines by file name gives person -> companies for every filing of the
# last 4 months without opening a single filing (one index file per day). Used for "Also insider at" and by the radar.
IDX_RX = re.compile(r"^(3|3/A|4|4/A|5|5/A)\s+(.+?)\s+(\d{1,10})\s+(\d{4}-?\d{2}-?\d{2})\s+(edgar/\S+)\s*$")
ROSTER_DAYS_PER_RUN = 30


def _idx_lines(d):
    return sec_get(f"https://www.sec.gov/Archives/edgar/daily-index/{d.year}/QTR{(d.month - 1) // 3 + 1}/form.{d:%Y%m%d}.idx", as_json=False)


def roster(errors):
    st = cache_get("market_roles", {}) or {}
    owners = st.get("o", {})      # person CIK -> {company CIK: last filing date}
    iss = st.get("iss", {})       # company CIK -> [ticker, name]
    done = set(st.get("days", []))
    miss = st.get("miss", {})     # day -> runs in which its index could not be read
    tick_of = {}
    for t, c in (cache_get("cik_map", {}) or {}).items():
        if not t.startswith("_") and str(c).isdigit():      # skip the "_date" stamp
            tick_of.setdefault(str(int(c)), t)
    cut = today() - dt.timedelta(days=KEEP_DAYS)
    want = []
    d = today()
    while d > cut:
        d -= dt.timedelta(days=1)
        if d.weekday() < 5 and d.isoformat() not in done:
            want.append(d)
    # newest days first (yesterday's filings matter most), then fill the 4 months back a few weeks per run
    got = 0
    for d in want[:ROSTER_DAYS_PER_RUN]:
        try:
            txt = _idx_lines(d)
        except Exception as e:
            # SEC answers 403 or 404 for days with no index (federal holidays such as Veterans Day). A day that fails
            # that way in two runs is taken as a holiday, so a one-off block does not drop a real day.
            if "404" in str(e) or ("403" in str(e) and miss.get(d.isoformat(), 0) >= 1):
                done.add(d.isoformat())
            else:
                miss[d.isoformat()] = miss.get(d.isoformat(), 0) + 1
                errors[f"roster_{d}"] = str(e)[:80]
            continue
        groups = {}
        for line in txt.splitlines():
            m = IDX_RX.match(line)
            if m:
                groups.setdefault(m.group(5).split("/")[-1], []).append((str(int(m.group(3))), m.group(2).strip()))
        ds = d.isoformat()
        for rows in groups.values():
            cos = [(c, n) for c, n in rows if c in tick_of]
            if len(cos) != 1:               # no listed company in the group, or two (a company owning 10% of another): skip
                continue
            co, name = cos[0]
            iss[co] = [tick_of[co], name.title() if name.isupper() else name]
            for c, _ in rows:
                if c != co:
                    o = owners.setdefault(c, {})
                    if o.get(co, "") < ds:
                        o[co] = ds
        done.add(ds)
        got += 1
    cs = cut.isoformat()
    owners = {c: {k: v for k, v in o.items() if v >= cs} for c, o in owners.items()}
    owners = {c: o for c, o in owners.items() if o}
    used = {k for o in owners.values() for k in o}
    iss = {k: v for k, v in iss.items() if k in used}
    cache_put("market_roles", {"generated": iso(), "days": sorted(x for x in done if x >= cs), "o": owners, "iss": iss,
                               "miss": {k: v for k, v in miss.items() if k >= cs and k not in done}})
    multi = sum(1 for o in owners.values() if len(o) > 1)
    print(f"  insider roster: {got} new days, {len(owners)} people, {multi} at 2+ companies, {len(iss)} companies", flush=True)
    return owners, iss


def elsewhere(cik, owners=None, iss=None, skip=()):
    """Other listed companies where this person filed as an insider in the last 4 months: [[ticker, name, last date, company CIK]]."""
    if owners is None:
        st = cache_get("market_roles", {}) or {}
        owners, iss = st.get("o", {}), st.get("iss", {})
    try:
        o = owners.get(str(int(cik)), {})
    except (TypeError, ValueError):
        return []
    out = [[iss[k][0], iss[k][1], v, k] for k, v in o.items() if k in iss and iss[k][0] not in skip]
    return sorted(out, key=lambda x: x[2], reverse=True)


def run():
    errors0 = {}
    try:
        roster(errors0)
    except Exception as e:
        errors0["roster"] = f"{type(e).__name__}: {str(e)[:100]}"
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
    return {**errors0, **errors}
