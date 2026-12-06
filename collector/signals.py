"""Smart-money radar: links insider and Congress trades to the reasons that could make them informed.

A trade on its own says little. This robot adds context and scores every trade:
- who the politician is (party, state, committees) -> does their committee oversee that company's industry?
- what is coming for the company (catalysts): FDA decision dates (PDUFA) the company disclosed in its SEC filings,
  FDA expert-panel meetings, big clinical-trial results due, federal contracts, Senate hearings, earnings
- how unusual the trade is (size, first buy, own account vs managed account, late report, several people buying)
- how the person's past trades worked out (track record vs the S&P 500)
- what the news and Reddit say about the stock now

All sources are free and need no key:
  unitedstates/congress-legislators (members, committees), SEC EDGAR full-text search + filings, FDA advisory committee
  calendar, ClinicalTrials.gov API, USAspending API, senate.gov hearings XML, Nasdaq (prices, earnings dates),
  Google News RSS, ApeWisdom (Reddit), Stocktwits (when it answers).
Output: site/data/signals.json. Nothing here predicts: every point in a score comes with the plain reason and its source.
"""
import datetime as dt
import html as htmllib
import re
import statistics
import time
import unicodedata
import xml.etree.ElementTree as ET

from common import BROWSER_UA, DATA, SEC_UA, cache_get, cache_put, get, iso, read_json, sec_get, today, write_json
from config import WATCHLIST

MINE = {t for t, _, _ in WATCHLIST}
TODAY = lambda: today().isoformat()
D = lambda s: dt.date.fromisoformat(s[:10])

# ---------------------------------------------------------------- small helpers
def _norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return [w for w in re.sub(r"[^a-z ]", " ", s).split() if len(w) > 1]


def _text(html):
    html = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", html or "")
    return re.sub(r"\s+", " ", htmllib.unescape(re.sub(r"<[^>]+>", " ", html))).strip()


SUFFIX = re.compile(r"\b(inc|corp|corporation|co|company|plc|ltd|limited|llc|lp|l p|n v|nv|s a|sa|ag|se|holdings?|group|the|class [a-z])\b\.?", re.I)


def core_name(name):
    """'Kymera Therapeutics, Inc.' -> 'kymera therapeutics' (used to find the company in other databases)."""
    s = re.sub(r"[^A-Za-z0-9&' ]", " ", name or "")
    s = SUFFIX.sub(" ", s)
    w = [x for x in s.lower().split() if x]
    return " ".join(w[:2]) if len(w) >= 2 else (w[0] if w and len(w[0]) >= 5 else "")


def _days(a, b):
    try:
        return (D(b) - D(a)).days
    except Exception:
        return None


# ---------------------------------------------------------------- members of Congress, committees
LEG_URLS = ["https://unitedstates.github.io/congress-legislators/{f}.json",
            "https://theunitedstates.io/congress-legislators/{f}.json",
            "https://raw.githubusercontent.com/unitedstates/congress-legislators/gh-pages/{f}.json"]
LEG_YAML = "https://raw.githubusercontent.com/unitedstates/congress-legislators/main/{f}.yaml"


def _leg_file(f):
    last = None
    for u in LEG_URLS:
        try:
            return get(u.format(f=f), headers={"User-Agent": BROWSER_UA}, host_gap=0.3, tries=2, timeout=40)
        except Exception as e:
            last = e
    try:
        import yaml
        return yaml.safe_load(get(LEG_YAML.format(f=f), headers={"User-Agent": BROWSER_UA}, as_json=False, timeout=60))
    except Exception as e:
        raise RuntimeError(f"{f}: {last or e}")


# which industries each committee oversees (matched on the committee's name)
COMM_RULES = [
    (r"energy and commerce", ["health", "tech", "energy"]),
    (r"health|aging|veterans", ["health"]),
    (r"armed services|intelligence|homeland security|defense|space", ["defense"]),
    (r"banking|financial services|financial institutions|capital markets|digital assets|housing", ["finance"]),
    (r"\bfinance\b|ways and means", ["health", "finance"]),
    (r"energy|natural resources|environment|climate|public works", ["energy"]),
    (r"commerce|science|technology|communications|innovation|antitrust|cyber|artificial intelligence", ["tech"]),
    (r"transportation|infrastructure|aviation|railroad", ["transport"]),
    (r"agriculture|nutrition|forestry", ["agri"]),
    (r"china|chinese communist|export control", ["tech", "defense"]),
    (r"foreign affairs|foreign relations", ["defense"]),
]
BUCKET_NAME = {"health": "health care, drug and biotech companies", "defense": "defense, aerospace and government contractors",
               "finance": "banks, insurers and finance companies", "energy": "energy, utilities and mining companies",
               "tech": "tech, chip, internet and telecom companies", "transport": "airlines, railroads, car makers and transport companies",
               "agri": "food, farming and tobacco companies"}


def comm_buckets(name):
    out = []
    for rx, b in COMM_RULES:
        if re.search(rx, name or "", re.I):
            out += [x for x in b if x not in out]
    return out


def legislators(errors):
    st = cache_get("sig_leg", {}) or {}
    if st.get("members") and time.time() - st.get("at", 0) < 6 * 86400:
        return st
    try:
        leg = _leg_file("legislators-current")
        com = _leg_file("committees-current")
        mem = _leg_file("committee-membership-current")
    except Exception as e:
        errors["legislators"] = str(e)[:150]
        return st
    cname = {}
    for c in com:
        cname[c["thomas_id"]] = c["name"]
        for s in c.get("subcommittees") or []:
            cname[c["thomas_id"] + s["thomas_id"]] = f'{c["name"]}: {s["name"]}'
    bycom = {}
    for cid, people in (mem or {}).items():
        for p in people or []:
            if p.get("bioguide"):
                bycom.setdefault(p["bioguide"], []).append({"id": cid, "title": p.get("title") or ""})
    members = {}
    for L in leg:
        b, t, n = L["id"]["bioguide"], L["terms"][-1], L["name"]
        cm = [{"id": x["id"], "name": cname.get(x["id"], x["id"]), "title": x["title"], "sub": len(x["id"]) > 4} for x in bycom.get(b, [])]
        members[b] = {"id": b, "first": n.get("first"), "last": n.get("last"), "nick": n.get("nickname"),
                      "full": n.get("official_full") or f'{n.get("first")} {n.get("last")}',
                      "party": {"Democrat": "D", "Republican": "R", "Independent": "I"}.get(t.get("party"), (t.get("party") or "")[:1]),
                      "state": t.get("state"), "district": t.get("district"), "chamber": "Senate" if t.get("type") == "sen" else "House",
                      "committees": cm}
    st = {"at": time.time(), "members": members}
    cache_put("sig_leg", st)
    return st


def match_member(who, chamber, state, members, memo):
    key = f"{chamber}|{who}|{state}"
    if key in memo:
        return memo[key]
    tw = set(_norm(who))
    best, bs = None, 0
    for m in members.values():
        last = _norm(m["last"])
        if not last or not all(x in tw for x in last):
            continue
        firsts = set(_norm(m["first"])) | set(_norm(m.get("nick")))
        fm = any(a == b or (len(a) >= 3 and len(b) >= 3 and (a.startswith(b) or b.startswith(a))) for a in firsts for b in tw)
        if chamber and m["chamber"] != chamber:  # moved from the House to the Senate: same first name and state required
            if not (fm and state and m["state"] == state):
                continue
            s = 16
        else:
            s = 10 + (5 if fm else 0) + (3 if state and m["state"] == state else 0)
        if s > bs:
            best, bs = m["id"], s
    same_last = sum(1 for m in members.values() if (not chamber or m["chamber"] == chamber) and _norm(m["last"]) and all(x in tw for x in _norm(m["last"])))
    memo[key] = best if bs >= 13 or (bs >= 10 and (state or same_last == 1)) else None
    return memo[key]


# ---------------------------------------------------------------- what each company does (industry bucket + size)
SECTOR_RULES = [
    ("health", r"pharm|biotech|medic|health|hospital|drug|diagnos|surgical|dental|ophthalm|biolog|genetic|therapeut|in vitro|life scien"),
    ("defense", r"aerospace|defen[cs]e|military|ordnance|guided missile|space|government/technical|search, detection|aircraft"),
    ("finance", r"bank|financ|insur|invest|brokerage|savings|credit|capital market|asset manag|crypto|payment|real estate investment"),
    ("energy", r"oil|gas|petroleum|coal|electric|power|energy|pipeline|uranium|nuclear|mining|metal|gold|silver|solar|utilit"),
    ("tech", r"semiconductor|software|computer|internet|electronic|telecom|communication|data process|technology|edp|wireless|cable|prepackaged"),
    ("transport", r"airline|air freight|railroad|trucking|automotive|auto manufact|motor vehicle|marine|transportation|shipping|air courier"),
    ("agri", r"farm|agricult|food|beverage|tobacco|meat|grain|fertiliz|packaged foods|restaurant"),
]


def bucket_of(text):
    for b, rx in SECTOR_RULES:
        if re.search(rx, text or "", re.I):
            return b
    return None


def company_info(tickers, cik, errors, budget=40):
    """ticker -> {name, sector, industry, bucket, mcapM}. Universe file first, SEC company facts (SIC) for the rest."""
    uni = read_json(DATA / "macro" / "companies.json", {}) or {}
    cols = uni.get("cols") or []
    out = {}
    for r in uni.get("rows") or []:
        x = dict(zip(cols, r))
        out[x["t"]] = {"name": x.get("name"), "sector": x.get("sector"), "industry": x.get("industry"), "mcapM": x.get("mcapM"),
                       "price": x.get("price"), "bucket": bucket_of(f'{x.get("sector")} {x.get("industry")}')}
    sic = cache_get("sig_sic", {}) or {}
    n = 0
    for t in tickers:
        if t in out or not t:
            continue
        c = cik.get(t.replace(".", "-")) or cik.get(t)
        if not c:
            continue
        if c not in sic and n < budget:
            n += 1
            try:
                s = sec_get(f"https://data.sec.gov/submissions/CIK{c}.json")
                sic[c] = {"name": s.get("name"), "sic": s.get("sic"), "desc": s.get("sicDescription")}
            except Exception as e:
                errors["sic"] = str(e)[:80]
                sic[c] = {"name": None, "sic": None, "desc": None, "err": True}
        if c in sic:
            x = sic[c]
            out[t] = {"name": x.get("name"), "sector": None, "industry": x.get("desc"), "mcapM": None, "bucket": bucket_of(x.get("desc"))}
    cache_put("sig_sic", sic)
    return out


# ---------------------------------------------------------------- catalysts
MON = {m: i + 1 for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}
DATE_RX = re.compile(r"\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2}),?\s+(20\d\d)\b")
QTR_RX = re.compile(r"\b(?:(first|second|third|fourth|1st|2nd|3rd|4th)\s+quarter\s+(?:of\s+)?(20\d\d)|Q([1-4])\s*[’']?(20\d\d|\d\d))\b", re.I)
HALF_RX = re.compile(r"\b(first|second)\s+half\s+(?:of\s+)?(20\d\d)\b|\b(?:1H|2H|H1|H2)\s*(20\d\d)\b", re.I)
QN = {"first": 1, "1st": 1, "second": 2, "2nd": 2, "third": 3, "3rd": 3, "fourth": 4, "4th": 4}


def _dates_near(text, anchor_rx, lo, hi, width=(320, 420)):
    """Dates written near a keyword: exact dates first, else quarters / halves (marked approximate)."""
    found = []
    for a in re.finditer(anchor_rx, text):
        w0, w1 = max(0, a.start() - width[0]), min(len(text), a.end() + width[1])
        win = text[w0:w1]
        for m in DATE_RX.finditer(win):
            try:
                d = dt.date(int(m[3]), MON[m[1][:3].lower()], int(m[2]))
            except Exception:
                continue
            found.append((abs((w0 + m.start()) - a.start()), d, False, d.strftime("%-d %b %Y"), win))
        for m in QTR_RX.finditer(win):
            q = QN.get((m[1] or "").lower()) or (int(m[3]) if m[3] else None)
            y = m[2] or m[4]
            if not q or not y:
                continue
            y = int(y) if len(y) == 4 else 2000 + int(y)
            end = dt.date(y, q * 3, 28) + dt.timedelta(days=4)
            end = end - dt.timedelta(days=end.day)
            found.append((abs((w0 + m.start()) - a.start()) + 40, end, True, f"Q{q} {y}", win))
        for m in HALF_RX.finditer(win):
            h = 1 if (m[1] or "").lower() == "first" or "1H" in m[0].upper() or "H1" in m[0].upper() else 2
            y = int(m[2] or m[3])
            found.append((abs((w0 + m.start()) - a.start()) + 60, dt.date(y, 6 if h == 1 else 12, 30 if h == 1 else 31), True, f"H{h} {y}", win))
    found = [f for f in found if lo <= f[1] <= hi]
    found.sort(key=lambda f: f[0])
    return found


def _sentence(win, key):
    parts = re.split(r"(?<=[.;])\s+(?=[A-Z])", win)
    s = next((p for p in parts if re.search(key, p, re.I)), win)
    return s.strip()[:280]


TICK_RX = re.compile(r"\(([A-Z][A-Z0-9.\-]{0,6})(?:,\s*[A-Z][A-Z0-9.\-]{0,6})*\)\s*\(CIK")


def pdufa(errors, want, budget=45):
    """FDA decision dates (PDUFA) that companies wrote in their own SEC filings (EDGAR full-text search)."""
    st = cache_get("sig_pdufa", {}) or {}
    docs, hits = st.get("docs", {}), st.get("hits", [])
    if not hits or time.time() - st.get("at", 0) > 20 * 3600:
        new = []
        start = (today() - dt.timedelta(days=150)).isoformat()
        for q in ('"PDUFA"', '"target action date"'):
            for frm in range(0, 600, 100):
                try:
                    j = get("https://efts.sec.gov/LATEST/search-index", params={"q": q, "dateRange": "custom", "startdt": start, "enddt": TODAY(),
                                                                                  "forms": "8-K,10-Q,10-K,6-K,20-F", "from": frm},
                            headers={"User-Agent": SEC_UA}, host_gap=0.35, tries=2)
                except Exception as e:
                    errors["efts"] = str(e)[:100]
                    break
                hh = ((j or {}).get("hits") or {}).get("hits") or []
                for h in hh:
                    s = h.get("_source") or {}
                    names = s.get("display_names") or []
                    tk = next((m[1] for m in (TICK_RX.search(n) for n in names) if m), "")
                    new.append({"id": h.get("_id"), "cik": (s.get("ciks") or [""])[0], "t": tk, "co": re.sub(r"\s*\(.*$", "", names[0]) if names else "",
                                "filed": s.get("file_date"), "form": s.get("form") or s.get("file_type"), "adsh": s.get("adsh")})
                if len(hh) < 100:
                    break
        if new:
            seen = set()
            hits = [h for h in sorted(new, key=lambda h: h["filed"] or "", reverse=True) if h["id"] and not (h["id"] in seen or seen.add(h["id"]))]
            st["at"] = time.time()
    # read the newest 2 filings per company (companies with trades first)
    per, todo = {}, []
    for h in hits:
        k = h["cik"] or h["t"]
        per[k] = per.get(k, 0) + 1
        if per[k] <= 2 and h["id"] not in docs:
            todo.append(h)
    todo.sort(key=lambda h: (h["t"] not in want, -(D(h["filed"]).toordinal() if h.get("filed") else 0)))
    n = 0
    for h in todo:
        if n >= budget:
            break
        n += 1
        acc, fn = (h["id"].split(":") + [""])[:2]
        url = f"https://www.sec.gov/Archives/edgar/data/{int(h['cik'] or 0)}/{acc.replace('-', '')}/{fn}"
        try:
            txt = _text(sec_get(url, as_json=False))
        except Exception as e:
            errors["pdufa_doc"] = str(e)[:80]
            docs[h["id"]] = {"err": True, "filed": h["filed"]}
            continue
        filed = D(h["filed"]) if h.get("filed") else today()
        ds = _dates_near(txt, r"PDUFA|[Tt]arget [Aa]ction [Dd]ate", filed - dt.timedelta(days=10), filed + dt.timedelta(days=730))
        out, used = [], set()
        for _, d, approx, label, win in ds:
            if d.isoformat() in used:
                continue
            used.add(d.isoformat())
            out.append({"date": d.isoformat(), "approx": approx, "label": label, "text": _sentence(win, r"PDUFA|target action date")})
            if len(out) >= 3:
                break
        docs[h["id"]] = {"t": h["t"], "co": h["co"], "filed": h["filed"], "form": h["form"], "url": url, "dates": out}
    cut = (today() - dt.timedelta(days=200)).isoformat()
    docs = {k: v for k, v in docs.items() if (v.get("filed") or "") >= cut}
    cache_put("sig_pdufa", {"at": st.get("at", 0), "hits": hits, "docs": docs})
    # newest statement per company and date wins
    cats = {}
    for v in sorted(docs.values(), key=lambda v: v.get("filed") or ""):
        for x in v.get("dates") or []:
            if not v.get("t"):
                continue
            cats[(v["t"], x["date"] if not x["approx"] else x["label"])] = {
                "t": v["t"], "co": v["co"], "kind": "fda", "date": x["date"], "approx": x["approx"], "label": x["label"],
                "title": f"FDA decision date (PDUFA){' around ' + x['label'] if x['approx'] else ''}", "text": x["text"],
                "source": {"name": f"{v['co']} {v['form']} filed {v['filed']}", "url": v["url"]}}
    return list(cats.values()), {"hits": len(hits), "read": n}


def adcom(errors, names):
    """FDA advisory committee (expert panel) meetings; the company is found by name in the meeting page."""
    st = cache_get("sig_adcom", {}) or {}
    if st.get("items") is not None and time.time() - st.get("at", 0) < 20 * 3600:
        items = st["items"]
    else:
        items = []
        try:
            page = get("https://www.fda.gov/advisory-committees/advisory-committee-calendar", headers={"User-Agent": BROWSER_UA},
                       as_json=False, host_gap=1.0, tries=2)
            for m in re.finditer(r'<a[^>]+href="(/advisory-committees/advisory-committee-calendar/[^"#?]+)"[^>]*>(.*?)</a>', page, re.S):
                title = _text(m[2])
                dm = DATE_RX.search(title)
                if not dm:
                    continue
                try:
                    d = dt.date(int(dm[3]), MON[dm[1][:3].lower()], int(dm[2]))
                except Exception:
                    continue
                if d < today() - dt.timedelta(days=120) or any(i["url"].endswith(m[1]) for i in items):
                    continue
                items.append({"date": d.isoformat(), "title": title[:200], "url": "https://www.fda.gov" + m[1], "text": ""})
            for it in sorted(items, key=lambda i: i["date"], reverse=True)[:14]:
                old = next((o for o in st.get("items") or [] if o["url"] == it["url"]), None)
                if old and old.get("text"):
                    it["text"] = old["text"]
                    continue
                try:
                    body = _text(get(it["url"], headers={"User-Agent": BROWSER_UA}, as_json=False, host_gap=1.0, tries=2))
                    a = re.search(r"Agenda[:\s](.{0,1600})", body)
                    it["text"] = (a.group(1) if a else body[:1600])
                except Exception as e:
                    errors["adcom_page"] = str(e)[:80]
        except Exception as e:
            errors["adcom_fda"] = str(e)[:100]
        # fda.gov often blocks robots: the same meetings are announced in the Federal Register (official, free JSON API)
        try:
            items += fedreg_adcom(errors, st.get("items") or [])
        except Exception as e:
            errors["adcom_fedreg"] = str(e)[:100]
        if items:
            st = {"at": time.time(), "items": items}
            cache_put("sig_adcom", st)
        else:
            errors["adcom"] = "no source answered"
            items = st.get("items") or []
    cats, seen = [], set()
    for it in items:
        low = (it.get("text") or "").lower() + " " + it["title"].lower()
        for t, nm in names.items():
            if nm and len(nm) >= 6 and re.search(r"\b" + re.escape(nm) + r"\b", low) and (t, it["date"]) not in seen:
                seen.add((t, it["date"]))
                sent = _sentence(it.get("text") or it["title"], re.escape(nm.split()[0]))
                cats.append({"t": t, "co": nm.title(), "kind": "adcom", "date": it["date"], "approx": False, "label": it["date"],
                             "title": "FDA expert panel (advisory committee) meeting", "text": sent,
                             "source": {"name": it.get("src") or "FDA advisory committee calendar", "url": it["url"]}})
    return cats, {"meetings": len(items)}


def fedreg_adcom(errors, old_items, budget=16):
    """FDA advisory committee meeting notices from the Federal Register API. The meeting date is in the 'dates' field,
    the agenda (drug, company) in the notice text."""
    since = (today() - dt.timedelta(days=150)).isoformat()
    js = get("https://www.federalregister.gov/api/v1/documents.json", params=[
        ("conditions[agencies][]", "food-and-drug-administration"), ("conditions[type][]", "NOTICE"),
        ("conditions[term]", '"advisory committee" "notice of meeting"'), ("conditions[publication_date][gte]", since),
        ("per_page", "100"), ("order", "newest"),
        ("fields[]", "title"), ("fields[]", "html_url"), ("fields[]", "raw_text_url"), ("fields[]", "dates"),
        ("fields[]", "abstract"), ("fields[]", "publication_date")], host_gap=0.5, tries=2)
    out, n = [], 0
    for d in js.get("results") or []:
        if "advisory committee" not in (d.get("title") or "").lower():
            continue
        dm = DATE_RX.search(d.get("dates") or "") or DATE_RX.search(d.get("abstract") or "")
        if not dm:
            continue
        try:
            when = dt.date(int(dm[3]), MON[dm[1][:3].lower()], int(dm[2]))
        except Exception:
            continue
        if when < today() - dt.timedelta(days=120):
            continue
        it = {"date": when.isoformat(), "title": (d.get("title") or "")[:200], "url": d.get("html_url") or "", "src": "Federal Register (FDA notice)",
              "text": d.get("abstract") or ""}
        old = next((o for o in old_items if o.get("url") == it["url"] and o.get("full")), None)
        if old:
            it["text"], it["full"] = old["text"], True
        elif d.get("raw_text_url") and n < budget:
            n += 1
            try:
                body = re.sub(r"\s+", " ", get(d["raw_text_url"], as_json=False, host_gap=0.5, tries=2))
                a = re.search(r"Agenda[:.\s](.{0,1800})", body)
                it["text"], it["full"] = (a.group(1) if a else body[:1800]), True
            except Exception as e:
                errors["adcom_text"] = str(e)[:80]
        out.append(it)
    return out


def trials(errors, health, names, budget=18):
    """Big clinical-trial results due soon (phase 2/3, primary completion date) for health companies with trades."""
    st = cache_get("sig_trials", {}) or {}
    lo, hi = (today() - dt.timedelta(days=60)).isoformat(), (today() + dt.timedelta(days=300)).isoformat()
    n = 0
    for t in health:
        rec = st.get(t)
        if rec and time.time() - rec.get("at", 0) < 7 * 86400:
            continue
        nm = names.get(t)
        if not nm or n >= budget:
            continue
        n += 1
        try:
            j = get("https://clinicaltrials.gov/api/v2/studies", params={"query.spons": nm, "pageSize": 40,
                                                                         "filter.advanced": f"AREA[PrimaryCompletionDate]RANGE[{lo},{hi}]"},
                    headers={"User-Agent": BROWSER_UA}, host_gap=0.5, tries=2)
            rows = []
            for s in j.get("studies") or []:
                p = s.get("protocolSection") or {}
                ph = (p.get("designModule") or {}).get("phases") or []
                lead = (((p.get("sponsorCollaboratorsModule") or {}).get("leadSponsor")) or {}).get("name") or ""
                if not any(x in ("PHASE3", "PHASE2") for x in ph) or nm.split()[0] not in lead.lower():
                    continue
                stt = p.get("statusModule") or {}
                pc = (stt.get("primaryCompletionDateStruct") or {}).get("date") or ""
                if len(pc) == 7:
                    pc += "-28"
                rows.append({"nct": (p.get("identificationModule") or {}).get("nctId"), "title": ((p.get("identificationModule") or {}).get("briefTitle") or "")[:160],
                             "phase": "Phase 3" if "PHASE3" in ph else "Phase 2", "date": pc[:10], "status": stt.get("overallStatus"),
                             "estimated": (stt.get("primaryCompletionDateStruct") or {}).get("type") == "ESTIMATED"})
            st[t] = {"at": time.time(), "rows": rows}
        except Exception as e:
            errors["trials"] = str(e)[:100]
            st[t] = {"at": time.time() - 6 * 86400, "rows": (rec or {}).get("rows", [])}
    cache_put("sig_trials", st)
    cats = []
    for t, rec in st.items():
        for r in rec.get("rows") or []:
            if not r.get("date") or not (lo <= r["date"] <= hi):
                continue
            cats.append({"t": t, "co": (names.get(t) or "").title(), "kind": "trial", "date": r["date"], "approx": bool(r.get("estimated")),
                         "label": r["date"], "title": f"{r['phase']} trial results due{' (estimated date)' if r.get('estimated') else ''}",
                         "text": r["title"], "source": {"name": f"ClinicalTrials.gov {r['nct']}", "url": f"https://clinicaltrials.gov/study/{r['nct']}"}})
    return cats


def contracts(errors, tickers, names, budget=14):
    """Big federal contracts (USAspending) for companies politicians traded, mainly defense / tech / health."""
    from politics import contracts as usa
    st = cache_get("sig_contracts", {}) or {}
    n = 0
    for t in tickers:
        rec = st.get(t)
        if rec and time.time() - rec.get("at", 0) < 7 * 86400:
            continue
        if n >= budget or not names.get(t):
            continue
        n += 1
        try:
            st[t] = {"at": time.time(), **usa(names[t])}
        except Exception as e:
            errors["contracts"] = str(e)[:100]
            st[t] = {"at": time.time() - 6 * 86400, "awards": (rec or {}).get("awards", [])}
    cache_put("sig_contracts", st)
    cats = []
    for t, rec in st.items():
        nm = (names.get(t) or "").split()[0] if names.get(t) else ""
        for a in rec.get("awards") or []:
            if not a.get("start") or not a.get("amount") or a["amount"] < 25e6 or (nm and nm not in (a.get("recipient") or "").lower()):
                continue
            cats.append({"t": t, "co": a.get("recipient"), "kind": "contract", "date": a["start"][:10], "approx": False, "label": a["start"][:10],
                         "title": f"Federal contract ${a['amount'] / 1e6:,.0f}M ({a.get('agency') or 'US government'})", "text": a.get("desc") or "",
                         "amount": a["amount"], "source": {"name": "USAspending.gov", "url": a.get("url") or "https://www.usaspending.gov"}})
    return cats


def hearings(errors):
    """Senate committee hearings (official schedule). Kept for 4 months so past hearings can be matched to trades."""
    st = cache_get("sig_hearings", {}) or {}
    items = {h["k"]: h for h in st.get("items", [])}
    try:
        xml = get("https://www.senate.gov/general/committee_schedules/hearings.xml", headers={"User-Agent": BROWSER_UA}, as_json=False, host_gap=1.0, tries=2)
        root = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
        for m in root.iter("meeting"):
            g = lambda k: (m.findtext(k) or "").strip()
            date = g("date")
            try:
                d = dt.datetime.strptime(date[:11].strip(), "%d-%b-%Y").date() if re.match(r"\d", date) else None
            except Exception:
                d = None
            if not d:
                mm = DATE_RX.search(date) or re.search(r"(\d{2})/(\d{2})/(\d{4})", date)
                try:
                    d = dt.date(int(mm[3]), MON[mm[1][:3].lower()], int(mm[2])) if mm and not mm[1].isdigit() else dt.date(int(mm[3]), int(mm[1]), int(mm[2])) if mm else None
                except Exception:
                    d = None
            if not d:
                continue
            h = {"k": f"{g('cmte_code')}|{d}|{g('matter')[:60]}", "code": g("cmte_code"), "committee": g("committee"), "sub": g("sub_cmte"),
                 "date": d.isoformat(), "matter": _text(g("matter"))[:400]}
            items[h["k"]] = h
    except Exception as e:
        errors["hearings"] = str(e)[:100]
    cut = (today() - dt.timedelta(days=130)).isoformat()
    keep = sorted([h for h in items.values() if h["date"] >= cut], key=lambda h: h["date"])
    cache_put("sig_hearings", {"at": time.time(), "items": keep})
    return keep


def earnings_dates(errors, tickers, budget=30):
    from events import NQ, REPORT, _clean, _mdy
    st = cache_get("sig_earn", {}) or {}
    ext = cache_get("ext_earn", {}) or {}
    n = 0
    for t in tickers:
        if t in MINE:
            nx = (ext.get(t) or {}).get("next") or {}
            if nx.get("date"):
                st[t] = {"at": time.time(), "date": nx["date"]}
            continue
        rec = st.get(t)
        if rec and time.time() - rec.get("at", 0) < 5 * 86400 and (not rec.get("date") or rec["date"] >= TODAY()):
            continue
        if n >= budget:
            continue
        n += 1
        try:
            j = get(f"https://api.nasdaq.com/api/analyst/{t.replace('.', '-')}/earnings-date", headers=NQ, host_gap=0.4, tries=1)
            m = REPORT.search(_clean(((j or {}).get("data") or {}).get("reportText")))
            st[t] = {"at": time.time(), "date": _mdy(m.group(1)) if m else None}
        except Exception as e:
            errors["earnings"] = str(e)[:80]
            st[t] = {"at": time.time() - 4 * 86400, "date": (rec or {}).get("date")}
    cache_put("sig_earn", st)
    return [{"t": t, "kind": "earnings", "date": r["date"], "approx": False, "label": r["date"], "title": "Quarterly earnings report",
             "text": "", "source": {"name": "Nasdaq earnings calendar", "url": f"https://www.nasdaq.com/market-activity/stocks/{t.lower()}/earnings"}}
            for t, r in st.items() if r.get("date")]


# ---------------------------------------------------------------- prices (for track records and price checks)
def prices(errors, tickers, budget=110):
    import ext
    store = cache_get("ext_px", {}) or {}
    stale = [t for t in tickers if not store.get(t) or time.time() - store[t].get("at", 0) > 20 * 3600]
    fresh = [t for t in tickers if t not in stale]
    px, errs = ext.closes(fresh + stale[:budget] + ["SPY"], max_age_h=20)
    if errs:
        errors["prices"] = f"{len(errs)} symbols failed, e.g. {next(iter(errs.items()))}"[:120]
    return px


class PX:
    def __init__(self, px):
        self.c = {t: v for t, v in px.items() if v}
        self.ix = {t: {d: i for i, (d, _) in enumerate(v)} for t, v in self.c.items()}

    def at(self, t, date):
        """index of the first trading day on/after date"""
        rows = self.c.get(t)
        if not rows or not date:
            return None
        if date in self.ix[t]:
            return self.ix[t][date]
        for i, (d, _) in enumerate(rows):
            if d >= date:
                return i
        return None

    def close(self, t, date):
        i = self.at(t, date)
        return self.c[t][i][1] if i is not None else None

    def ret(self, t, date, n=None):
        """% move from the close on `date` to n trading days later (or to the latest close)."""
        i = self.at(t, date)
        if i is None:
            return None
        rows = self.c[t]
        j = len(rows) - 1 if n is None else i + n
        if j >= len(rows) or j <= i and n is not None:
            return None
        return round((rows[j][1] / rows[i][1] - 1) * 100, 2) if rows[i][1] else None

    def before(self, t, date, n):
        """% move over the n trading days before `date`"""
        i = self.at(t, date)
        if i is None or i - n < 0:
            return None
        rows = self.c[t]
        return round((rows[i][1] / rows[i - n][1] - 1) * 100, 2)

    def excess(self, t, date, n=None):
        a, b = self.ret(t, date, n), self.ret("SPY", date, n)
        return round(a - b, 2) if a is not None and b is not None else None


# ---------------------------------------------------------------- news and opinions on flagged stocks
POS = re.compile(r"approv|beat|surge|soar|jump|win|award|upgrade|breakthrough|positive|accept|grant|clear|record|raise", re.I)
NEG = re.compile(r"reject|delay|complete response|\bcrl\b|miss|plunge|tumble|fall|drop|downgrade|halt|fail|lawsuit|probe|investigat|recall|warning|cut", re.I)


def chatter(errors, flagged, names):
    import ext
    st = cache_get("sig_news", {}) or {}
    reddit = {}
    try:
        for pg in (1, 2, 3, 4):
            j = get(f"https://apewisdom.io/api/v1.0/filter/all-stocks/page/{pg}", headers={"User-Agent": BROWSER_UA}, host_gap=1.0, tries=1)
            for r in j.get("results") or []:
                reddit[r["ticker"]] = {"rank": r.get("rank"), "mentions": r.get("mentions"), "before": r.get("mentions_24h_ago"), "upvotes": r.get("upvotes")}
    except Exception as e:
        errors["reddit"] = str(e)[:80]
    twits_ok = True
    for t in flagged:
        rec = st.get(t) or {}
        if rec.get("at") and time.time() - rec["at"] < 10 * 3600:
            continue
        nm = names.get(t) or ""
        q = f'"{nm}"' if nm else f"{t} stock"
        try:
            items = ext.gnews(q, days=21)[:25]
            heads = []
            for it in items:
                lvl, _, tier = ext.trust(it.get("pub"), it.get("title"))
                tone = 1 if POS.search(it["title"]) and not NEG.search(it["title"]) else -1 if NEG.search(it["title"]) and not POS.search(it["title"]) else 0
                heads.append({"title": it["title"][:180], "pub": it.get("pub"), "url": it.get("url"), "ts": it.get("ts"), "trust": lvl, "tone": tone})
            rec = {"at": time.time(), "news": sorted(heads, key=lambda h: -(h.get("ts") or 0))[:8], "n": len(items),
                   "tone": sum(h["tone"] for h in heads)}
        except Exception as e:
            errors["news"] = str(e)[:80]
            rec = {**rec, "at": time.time() - 8 * 3600}
        if twits_ok:
            try:
                j = get(f"https://api.stocktwits.com/api/2/streams/symbol/{t}.json", headers={"User-Agent": BROWSER_UA}, host_gap=1.0, tries=1)
                sent = [((m.get("entities") or {}).get("sentiment") or {}).get("basic") for m in j.get("messages") or []]
                rec["twits"] = {"n": len(sent), "bull": sent.count("Bullish"), "bear": sent.count("Bearish")}
            except Exception as e:
                twits_ok = False
                errors["stocktwits"] = str(e)[:80]
        st[t] = rec
    st = {k: v for k, v in st.items() if v.get("at") and time.time() - v["at"] < 20 * 86400}
    cache_put("sig_news", st)
    return st, reddit


# ---------------------------------------------------------------- scoring
FUND_RX = re.compile(r"\b(fund|investment trust|income trust|income|credit|senior loan|private markets|private equity|bdc|interval|etf|portfolio|municipal|"
                     r"capital corp|lending|strategic credit|infrastructure partners|real estate income|floating rate|business development|investment corp)\b", re.I)
TOP_ROLE = re.compile(r"\b(ceo|chief executive|cfo|chief financial|president|chair(man|woman)?|coo|chief operating|founder)\b", re.I)
KIND_PTS = {"fda": 30, "adcom": 25, "trial": 15, "contract": 12, "earnings": 6}
KIND_NAME = {"fda": "an FDA decision date", "adcom": "an FDA expert-panel meeting", "trial": "clinical-trial results",
             "contract": "a federal contract award", "earnings": "an earnings report"}


def _r(k, pts, text):
    return {"k": k, "pts": pts, "text": text}


def _cat_reasons(cats, date, sell=False, window=150):
    """catalysts that came after the trade, best first"""
    out, best = [], None
    for c in sorted(cats, key=lambda c: (-KIND_PTS.get(c["kind"], 0), c["date"])):
        gap = _days(date, c["date"])
        lim = 90 if c["kind"] == "contract" else 45 if c["kind"] == "earnings" else window
        if gap is None or gap < (-30 if c["kind"] == "contract" else 0) or gap > lim:
            continue
        pts = KIND_PTS.get(c["kind"], 5) // (2 if sell else 1)
        if best is not None:
            pts = min(5, pts)
        ahead = c["date"] >= TODAY()
        when = f"{gap} days before" if gap >= 0 else f"{-gap} days after"
        txt = (f"{'Sold' if sell else 'Bought'} {when} {KIND_NAME.get(c['kind'], c['kind'])}"
               f" ({c['label'] if c.get('approx') else D(c['date']).strftime('%-d %b %Y')}){' that is still ahead' if ahead else ''}.")
        out.append({**_r("catalyst", pts, txt), "cat": c, "ahead": ahead})
        best = best or c
        if len(out) >= 3:
            break
    return out


def score_congress(trades, mem_of, members, info, cats_by_t, hear, P, ins_buys):
    by_member = {}
    for x in trades:
        by_member.setdefault(x["who"], []).append(x)
    med = {w: statistics.median([y["mid"] or 0 for y in v]) for w, v in by_member.items() if v}
    # group the same member + stock + side within 10 days (several lots of one decision)
    groups = []
    for x in sorted([x for x in trades if x.get("t") and x.get("date")], key=lambda x: (x["who"], x["t"], x["date"])):
        side = "buy" if x["type"] == "Buy" else "sell" if x["type"].startswith("Sell") else None
        if not side:
            continue
        g = groups[-1] if groups else None
        if g and g["who"] == x["who"] and g["t"] == x["t"] and g["side"] == side and _days(g["last"], x["date"]) <= 10:
            g["rows"].append(x)
            g["last"] = x["date"]
        else:
            groups.append({"who": x["who"], "t": x["t"], "side": side, "first": x["date"], "last": x["date"], "rows": [x]})
    out = []
    for g in groups:
        x0, t, rows = g["rows"][0], g["t"], g["rows"]
        mid = sum(r["mid"] or 0 for r in rows)
        lo = sum(float(re.sub(r"[^\d.]", "", (r["amount"] or "0").split("-")[0]) or 0) for r in rows)
        mb = members.get(mem_of.get(x0["who"])) if mem_of.get(x0["who"]) else None
        co = info.get(t) or {}
        bucket = co.get("bucket")
        R = []
        cats = cats_by_t.get(t, [])
        R += _cat_reasons(cats, g["first"], sell=g["side"] == "sell")
        # committee oversight
        rel = []
        if mb and bucket:
            for c in mb["committees"]:
                if bucket in comm_buckets(c["name"]) and not any(c["name"].startswith(r["name"]) for r in rel):
                    rel.append(c)
        if rel:
            lead = [c for c in rel if re.search(r"chair|ranking", c.get("title") or "", re.I)]
            names = "; ".join(c["name"] for c in rel[:2])
            R.append(_r("committee", 20 + (5 if lead else 0),
                        f"Sits on {names}{' as ' + lead[0]['title'] if lead else ''}, which oversees {BUCKET_NAME.get(bucket, bucket)}."))
            codes = {c["id"][:4] for c in rel}
            nm = core_name(co.get("name") or "")
            for h in hear:
                gap = _days(g["first"], h["date"])
                if gap is None or abs(gap) > 30 or not any(h["code"].startswith(cd) for cd in codes):
                    continue
                if (nm and nm in h["matter"].lower()) or (t in h["matter"].split()):
                    R.append(_r("hearing", 12, f"Their committee held a hearing that named the company {abs(gap)} days {'after' if gap >= 0 else 'before'} the trade: “{h['matter'][:120]}”."))
                    break
        # size and how unusual it is
        if mid >= 250000:
            R.append(_r("size", 15, f"Big trade for a politician: about ${mid / 1000:,.0f}K."))
        elif mid >= 50000:
            R.append(_r("size", 8, f"Sizeable trade: about ${mid / 1000:,.0f}K."))
        hist = by_member.get(x0["who"], [])
        if len(hist) >= 5 and med.get(x0["who"]) and mid >= 3 * med[x0["who"]]:
            R.append(_r("unusual", 8, f"About {mid / med[x0['who']]:.0f}× their usual trade size."))
        if len(hist) >= 5 and not any(h["t"] == t and h["date"] < g["first"] for h in hist):
            R.append(_r("first", 5, "First trade in this stock in the data (about a year)."))
        managed = any(r.get("managed") for r in rows)
        if managed:
            R.append(_r("managed", -20, "Done in an account a professional manages, so the politician probably did not pick this trade."))
        elif all(r.get("managed") is False for r in rows):
            own = (x0.get("owner") or "").strip()
            R.append(_r("own", 5, f"Not a managed account{' (' + own.lower() + ')' if own else ''}: the politician or family chose this trade."))
        if any(re.search(r"option", r.get("kind") or r.get("asset") or "", re.I) for r in rows):
            R.append(_r("option", 8, "Used options: a bigger, time-limited bet."))
        late = _days(g["first"], x0.get("filed"))
        if late and late > 45:
            R.append(_r("late", 6, f"Reported {late} days after the trade, past the 45-day legal limit."))
        # others doing the same
        others = sorted({y["who"] for y in trades if y["t"] == t and y["who"] != x0["who"] and y["type"][:3] == x0["type"][:3] and y.get("date")
                         and abs(_days(g["first"], y["date"]) or 99) <= 30})
        if others:
            R.append(_r("cluster", 10, f"{len(others)} other member{'s' if len(others) > 1 else ''} of Congress did the same within 30 days: {', '.join(others[:3])}."))
        if g["side"] == "buy":
            ib = [b for b in ins_buys.get(t, []) if abs(_days(g["first"], b["date"]) or 99) <= 30]
            if ib:
                R.append(_r("insiders", 12, f"Company insiders also bought within 30 days ({len({b['who'] for b in ib})} people)."))
            dip = P.before(t, g["first"], 21)
            if dip is not None and dip <= -15:
                R.append(_r("dip", 5, f"Bought after a {dip:.0f}% fall in the month before."))
        if co.get("mcapM") and co["mcapM"] < 2000 and (cats or bucket == "health"):
            R.append(_r("small", 6, f"Small company (${co['mcapM']:,.0f}M): one piece of news can move it a lot."))
        if g["side"] == "sell":  # sales are often just rebalancing: generic points count half, "first trade" means nothing
            R = [dict(r, pts=r["pts"] // 2 if r["k"] in ("size", "unusual", "cluster", "own", "small") else r["pts"]) for r in R if r["k"] != "first"]
        score = max(0, min(100, sum(r["pts"] for r in R)))
        out.append({"id": f"c:{x0['who']}:{t}:{g['first']}:{g['side']}", "src": "congress", "t": t, "co": co.get("name") or x0.get("asset", "")[:60],
                    "side": g["side"], "who": x0["who"], "name": (mb or {}).get("full") or x0["who"], "member": mem_of.get(x0["who"]), "chamber": x0["chamber"],
                    "party": (mb or {}).get("party", ""), "state": (mb or {}).get("state") or x0.get("state", ""),
                    "date": g["first"], "filed": max(r.get("filed") or "" for r in rows), "amount": rows[0]["amount"] if len(rows) == 1 else f"{len(rows)} trades",
                    "mid": mid, "low": lo, "url": x0.get("url"), "managed": managed, "bucket": bucket, "industry": co.get("industry"),
                    "mcapM": co.get("mcapM"), "score": score, "reasons": R,
                    "move": {"sinceTrade": P.ret(t, g["first"]), "sinceFiled": P.ret(t, x0.get("filed")), "d20": P.excess(t, g["first"], 20), "d60": P.excess(t, g["first"], 60)}})
    return out


def score_insiders(txns, info, cats_by_t, P, cong_buys):
    clean, flags = [], {}
    # reference price: the day's close, else today's price from the universe file, else the median of all filed prices
    filed_px = {}
    for x in txns:
        if x.get("t") and (x.get("price") or 0) > 0:
            filed_px.setdefault(x["t"], []).append(x["price"])
    med = {t: sorted(v)[len(v) // 2] for t, v in filed_px.items() if len(v) >= 3}
    for x in txns:
        key = f"{x.get('url')}|{x.get('date')}|{x.get('shares')}"
        if not x.get("t") or FUND_RX.search(x.get("co") or ""):
            flags[key] = "fund"
            continue
        c = P.close(x["t"], x.get("date")) or (info.get(x["t"]) or {}).get("price") or med.get(x["t"])
        if c and x.get("price") and (x["price"] > 3 * c or x["price"] < c / 3):
            flags[key] = "price"
            continue
        val, mc = (x.get("shares") or 0) * (x.get("price") or 0), (info.get(x["t"]) or {}).get("mcapM")
        if (not c and (x.get("price") or 0) >= 1000 and val >= 25e6) or (mc and val > 0.5 * mc * 1e6):
            flags[key] = "price"   # no price to check against and an implausible size, or more than half the company
            continue
        clean.append(x)
    groups = []
    for x in sorted(clean, key=lambda x: (x.get("cik") or "", x["t"], x["code"], x.get("date") or "")):
        g = groups[-1] if groups else None
        if g and g["cik"] == x.get("cik") and g["t"] == x["t"] and g["code"] == x["code"] and (_days(g["last"], x["date"]) or 99) <= 10:
            g["rows"].append(x)
            g["last"] = x["date"]
        else:
            groups.append({"cik": x.get("cik"), "t": x["t"], "code": x["code"], "first": x["date"], "last": x["date"], "rows": [x]})
    buyers = {}
    for x in clean:
        if x["code"] == "P":
            buyers.setdefault(x["t"], []).append(x)
    out = []
    for g in groups:
        rows, t, x0 = g["rows"], g["t"], g["rows"][-1]
        val = sum(r["value"] for r in rows)
        co = info.get(t) or {}
        cats = cats_by_t.get(t, [])
        R = []
        if g["code"] == "P":
            role = x0.get("role") or ""
            if TOP_ROLE.search(role):
                R.append(_r("role", 15, f"Bought by a top executive ({role})."))
            elif x0.get("off"):
                R.append(_r("role", 10, f"Bought by an officer ({role or 'officer'})."))
            elif x0.get("dir"):
                R.append(_r("role", 6, "Bought by a board director."))
            if val >= 1e6:
                R.append(_r("size", 10, f"Large buy: ${val / 1e6:,.1f}M of their own money."))
            elif val >= 250000:
                R.append(_r("size", 6, f"Meaningful buy: ${val / 1000:,.0f}K."))
            sh = sum(r["shares"] for r in rows)
            before = (x0.get("after") or 0) - sh
            if before > 0 and sh / before >= 0.25:
                R.append(_r("stake", 8, f"Raised their stake by {sh / before * 100:,.0f}%."))
            ppl = {b.get("cik") for b in buyers.get(t, []) if abs(_days(g["first"], b["date"]) or 99) <= 14}
            if len(ppl) >= 3:
                R.append(_r("cluster", 15, f"{len(ppl)} different insiders bought within two weeks (cluster buy)."))
            elif len(ppl) == 2:
                R.append(_r("cluster", 6, "Another insider bought within two weeks."))
            R += _cat_reasons(cats, g["first"])
            dip = P.before(t, g["first"], 42)
            if dip is not None and dip <= -20:
                R.append(_r("dip", 6, f"Bought after a {dip:.0f}% fall over the 2 months before."))
            cb = [b for b in cong_buys.get(t, []) if abs(_days(g["first"], b["date"]) or 99) <= 30]
            if cb:
                R.append(_r("congress", 12, f"Members of Congress also bought within 30 days: {', '.join(sorted({b['who'] for b in cb})[:3])}."))
            if co.get("mcapM") and co["mcapM"] < 2000:
                R.append(_r("small", 5, f"Small company (${co['mcapM']:,.0f}M)."))
        else:
            if x0.get("plan") or val < 500000 or not (x0.get("off") or x0.get("dir")):
                continue
            R.append(_r("unplanned", 10, f"Unplanned sale (not a pre-set 10b5-1 plan) of ${val / 1e6:,.1f}M by {x0.get('role') or 'an insider'}."))
            R += _cat_reasons(cats, g["first"], sell=True, window=90)
            after = P.ret(t, g["first"], 21)
            if after is not None and after <= -20:
                R.append(_r("timing", 15, f"Well-timed: the stock fell {after:.0f}% in the month after the sale."))
        score = max(0, min(100, sum(r["pts"] for r in R)))
        if score < 15:
            continue
        out.append({"id": f"i:{g['cik']}:{t}:{g['first']}:{g['code']}", "src": "insider", "t": t, "co": co.get("name") or x0.get("co"),
                    "side": "buy" if g["code"] == "P" else "sell", "who": x0.get("who"), "role": x0.get("role"), "cik": g["cik"],
                    "date": g["first"], "filed": max(r.get("filed") or "" for r in rows), "value": val, "url": x0.get("url"),
                    "bucket": co.get("bucket"), "industry": co.get("industry"), "mcapM": co.get("mcapM"), "score": score, "reasons": R,
                    "move": {"sinceTrade": P.ret(t, g["first"]), "sinceFiled": P.ret(t, x0.get("filed")), "d20": P.excess(t, g["first"], 20), "d60": P.excess(t, g["first"], 60)}})
    return out, flags


def track_records(sigs, members):
    """How each politician's buys (and sells) did afterwards, vs the S&P 500."""
    rec = {}
    for s in sigs:
        if s["src"] != "congress":
            continue
        r = rec.setdefault(s["who"], {"who": s["who"], "name": s.get("name") or s["who"], "member": s.get("member"), "party": s.get("party"), "state": s.get("state"), "chamber": s.get("chamber"),
                                      "trades": 0, "buys": 0, "b20": [], "b60": [], "s20": [], "last": "", "managed": 0})
        r["trades"] += 1
        r["managed"] += 1 if s.get("managed") else 0
        r["last"] = max(r["last"], s["date"])
        m = s["move"]
        if s["side"] == "buy":
            r["buys"] += 1
            if m.get("d20") is not None:
                r["b20"].append(m["d20"])
            if m.get("d60") is not None:
                r["b60"].append(m["d60"])
        elif m.get("d20") is not None:
            r["s20"].append(-m["d20"])
    out = []
    for r in rec.values():
        mb = members.get(r["member"]) if r.get("member") else None
        avg = lambda a: round(sum(a) / len(a), 2) if a else None
        out.append({**{k: v for k, v in r.items() if k not in ("b20", "b60", "s20")}, "n20": len(r["b20"]), "avg20": avg(r["b20"]), "avg60": avg(r["b60"]),
                    "hit20": round(sum(1 for v in r["b20"] if v > 0) / len(r["b20"]) * 100) if r["b20"] else None, "sellAvoid20": avg(r["s20"]),
                    "committees": [c["name"] for c in (mb or {}).get("committees", []) if not c.get("sub")][:6]})
    return sorted(out, key=lambda r: -(r["trades"]))


# ---------------------------------------------------------------- main
def run(mode="daily"):
    errors, t0 = {}, time.time()
    light = mode == "intraday"
    cong = (cache_get("congress", {}) or {}).get("trades", [])
    mins = (cache_get("market_insiders", {}) or {}).get("txns", [])
    cik = cache_get("cik_map", {}) or {}
    L = legislators(errors) if not light else (cache_get("sig_leg", {}) or {})
    members = L.get("members", {})
    memo = {}
    mem_of = {}
    for x in cong:
        b = match_member(x["who"], x.get("chamber"), x.get("state"), members, memo) if members else None
        if b:
            mem_of[x["who"]] = b
    cache_put("sig_whomap", {w: {"id": b, "party": members[b]["party"], "state": members[b]["state"],
                                 "district": members[b].get("district")} for w, b in mem_of.items()})
    # tickers that matter: anything traded by Congress (13 months) or bought/sold by insiders (4 months)
    cut = (today() - dt.timedelta(days=400)).isoformat()
    cong = [x for x in cong if (x.get("date") or "") >= cut]
    ctk = sorted({x["t"] for x in cong if x.get("t")})
    itk = sorted({x["t"] for x in mins if x.get("t") and x["code"] == "P"})
    recent = sorted({x["t"] for x in cong if x.get("t") and (x.get("date") or "") >= (today() - dt.timedelta(days=120)).isoformat()} | set(itk))
    info = company_info(ctk + itk, cik, errors, budget=0 if light else 45)
    names = {t: core_name(v.get("name") or "") for t, v in info.items() if v.get("name")}
    want = set(ctk) | set(itk)
    stats = {}
    cats = []
    if light:
        cats = (cache_get("sig_cats", {}) or {}).get("items", [])
    else:
        for nm, fn in (("pdufa", lambda: pdufa(errors, want)),
                       ("adcom", lambda: adcom(errors, {t: names[t] for t in want if t in names and (info.get(t) or {}).get("bucket") == "health"})),
                       ("trials", lambda: (trials(errors, [t for t in recent if (info.get(t) or {}).get("bucket") == "health"], names), {})),
                       ("contracts", lambda: (contracts(errors, [t for t in recent if t in set(ctk) and (info.get(t) or {}).get("bucket") in ("defense", "tech", "health", "transport", "energy")], names), {})),
                       ("earnings", lambda: (earnings_dates(errors, recent), {}))):
            try:
                c, s = fn()
                cats += c
                stats[nm] = {"n": len(c), **(s or {})}
            except Exception as e:
                errors[nm] = str(e)[:150]
        # FDA dates for companies that nobody traded yet are kept too: the calendar is useful on its own
        cache_put("sig_cats", {"at": time.time(), "items": cats})
    hear = hearings(errors) if not light else (cache_get("sig_hearings", {}) or {}).get("items", [])
    cats_by_t = {}
    for c in cats:
        cats_by_t.setdefault(c["t"], []).append(c)
    if light:
        px = {k: v["c"] for k, v in (cache_get("ext_px", {}) or {}).items()}
    else:
        px = prices(errors, sorted(set(recent) | {t for t in cats_by_t if t in want}), budget=110)
    P = PX(px)
    ins_buys = {}
    for x in mins:
        if x.get("t") and x["code"] == "P":
            ins_buys.setdefault(x["t"], []).append(x)
    cong_buys = {}
    for x in cong:
        if x.get("t") and x["type"] == "Buy":
            cong_buys.setdefault(x["t"], []).append(x)
    S1 = score_congress(cong, mem_of, members, info, cats_by_t, hear, P, ins_buys)
    S2, flags = score_insiders(mins, info, cats_by_t, P, cong_buys)
    # wider net: the other companies where each insider files (whole market, last 4 months), and whether they bought there too
    try:
        from insiders_market import elsewhere
        rst = cache_get("market_roles", {}) or {}
        ro, ri = rst.get("o", {}), rst.get("iss", {})
        buys_by = {}
        for x in mins:
            if x["code"] == "P" and x.get("cik") and x.get("t"):
                buys_by.setdefault(str(int(x["cik"])), set()).add(x["t"])
        for s in S2:
            other = elsewhere(s.get("cik"), ro, ri, skip={s["t"]})
            if not other:
                continue
            s["alsoAt"] = other[:8]
            mine = [o[0] for o in other if o[0] in MINE]
            if mine:
                s["reasons"].append(_r("mine", 6, f"Also an insider at {', '.join(mine[:3])} (your watchlist)."))
                s["score"] = min(100, s["score"] + 6)
            if s["side"] == "buy":
                also = sorted((buys_by.get(str(int(s["cik"]))) or set()) - {s["t"]}) if s.get("cik") else []
                if also:
                    s["reasons"].append(_r("multi", 5, f"Also bought shares of {', '.join(also[:3])} where they are an insider too, in the last 4 months."))
                    s["score"] = min(100, s["score"] + 5)
    except Exception as e:
        errors["alsoAt"] = f"{type(e).__name__}: {str(e)[:100]}"
    cache_put("sig_flags", flags)
    tracks = track_records(S1, members)
    # add the track-record point now that we know it
    tr = {r["who"]: r for r in tracks}
    for s in S1:
        r = tr.get(s["who"])
        if s["side"] == "buy" and r and r.get("n20", 0) >= 5 and (r.get("avg60") or r.get("avg20") or 0) >= 4:
            s["reasons"].append(_r("track", 8, f"Their past buys beat the S&P 500 by {r.get('avg60') or r.get('avg20'):+.1f}% on average afterwards ({r['n20']} measured)."))
            s["score"] = min(100, s["score"] + 8)
    sigs = sorted([s for s in S1 + S2 if s["score"] >= 20], key=lambda s: (-s["score"], -D(s["date"]).toordinal()))
    for s in sigs:
        s["level"] = "strong" if s["score"] >= 55 else "watch" if s["score"] >= 35 else "low"
        s["ahead"] = any(r.get("ahead") for r in s["reasons"])
        s["mine"] = s["t"] in MINE
    flagged = [s["t"] for s in sigs if s["level"] != "low"]
    flagged = list(dict.fromkeys(flagged))[:24]
    if not light:
        news, reddit = chatter(errors, flagged, names)
    else:
        news, reddit = cache_get("sig_news", {}) or {}, {}
    for s in sigs:
        n = news.get(s["t"]) or {}
        s["buzz"] = {"news": n.get("news", [])[:5], "nNews": n.get("n"), "tone": n.get("tone"), "twits": n.get("twits"), "reddit": reddit.get(s["t"])}
    upcoming = sorted([c for c in cats if c["date"] >= (today() - dt.timedelta(days=3)).isoformat() and c["kind"] != "earnings"], key=lambda c: c["date"])
    traded = {}
    for s in sigs:
        traded.setdefault(s["t"], []).append(s["id"])
    for c in upcoming:
        c["signals"] = traded.get(c["t"], [])[:6]
        c["mine"] = c["t"] in MINE
    mem_out = {}
    for w, b in mem_of.items():
        m = members[b]
        mem_out[w] = {"id": b, "full": m["full"], "party": m["party"], "state": m["state"], "chamber": m["chamber"],
                      "committees": [{"name": c["name"], "title": c["title"], "sub": c["sub"], "oversees": comm_buckets(c["name"])} for c in m["committees"]]}
    write_json(DATA / "signals.json", {
        "generated": iso(), "mode": mode, "errors": errors, "stats": {**stats, "members": len(members), "matched": len(mem_of),
                                                                      "congressTrades": len(cong), "insiderTrades": len(mins), "secs": round(time.time() - t0)},
        "signals": sigs[:500], "catalysts": upcoming[:400], "tracks": tracks[:300], "members": mem_out,
        "hearings": [h for h in hear if h["date"] >= (today() - dt.timedelta(days=14)).isoformat()][:80],
        "buckets": BUCKET_NAME,
        "how": [
            ["Catalyst after the trade", "FDA decision date 30, FDA expert panel 25, trial results 15, federal contract 12, earnings 6 (half for sales)"],
            ["Committee oversees the industry", "20 (+5 if chair or ranking member)"],
            ["Committee hearing naming the company within 30 days", "12"],
            ["Size", "over $250K 15, over $50K 8; 3× their usual size 8; first trade in the stock 5"],
            ["Own account", "5; managed by a professional −20"],
            ["Options", "8"], ["Reported after the 45-day limit", "6"],
            ["Others doing the same", "other politicians 10, company insiders 12"],
            ["Bought after a big fall", "5"], ["Small company", "5 to 6"],
            ["Good track record (beat the S&P 500 by 4%+)", "8"],
            ["Company insiders", "top executive 15, officer 10, director 6; $1M+ 10; stake +25% 8; 3+ insiders buying 15; unplanned sale 10; well-timed sale 15"],
            ["Insider at other companies too (whole market, 4 months of filings)", "also an insider at one of your 40: 6; also bought at another company where they are an insider: 5"],
        ]})
    print(f"  signals: {len(sigs)} scored, {sum(1 for s in sigs if s['level'] == 'strong')} strong, {len(upcoming)} catalysts, "
          f"{len(mem_of)} members matched, {round(time.time() - t0)}s, errors: {list(errors)}", flush=True)
    return errors
