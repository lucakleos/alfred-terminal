"""Sources for the calendar ("what's coming") and the news timeline ("what happened"):

  Nasdaq economic calendar   US releases with actual / consensus / previous (the date asked returns the day before)
  ForexFactory weekly feed   impact level (High / Medium / Low) for US events this week
  Federal Reserve calendar   FOMC, minutes, Chair and Governor speeches, testimony
  Nasdaq (Zacks) earnings    next report date + consensus, last 4 reports with surprise
  Nasdaq dividend calendar   ex-dividend dates
  Google News RSS            headlines with the real publisher name (Reuters, CNBC, Motley Fool...)
  FRED release dates         past release days, to measure what usually happens on those days

All free, no key except FRED. Everything is cached in state/cache/ext_*.json; feed.py turns it into site data.
"""
import datetime as dt
import email.utils
import html
import re
import xml.etree.ElementTree as ET

from common import BROWSER_UA, FRED_KEY, cache_get, cache_put, get, today
from config import WATCHLIST

NQ = {"User-Agent": BROWSER_UA, "Accept": "application/json, text/plain, */*", "Origin": "https://www.nasdaq.com",
      "Referer": "https://www.nasdaq.com/"}
FRED = "https://api.stlouisfed.org/fred"
# FRED release ids used for "what usually happens" (S&P and your stocks on past release days)
HIST_RELEASES = {10: "CPI", 50: "Jobs report", 53: "GDP", 46: "PPI", 9: "Retail sales", 54: "PCE", 180: "Jobless claims",
                 192: "JOLTS", 91: "Consumer sentiment"}

# Google News search words per ticker (company names that are also common words need more context)
GNEWS_Q = {"GOOGL": '"Alphabet" OR "Google"', "META": '"Meta Platforms" OR "Meta" stock', "PGR": '"Progressive" insurer OR "Progressive Corp"',
           "BRK.B": '"Berkshire Hathaway"', "PG": '"Procter & Gamble"', "KO": '"Coca-Cola"', "VRTX": '"Vertex Pharmaceuticals"',
           "SMR": '"NuScale"', "AMD": '"AMD"', "UNH": '"UnitedHealth"', "JPM": '"JPMorgan"', "XOM": '"Exxon"', "AAPL": '"Apple" stock OR iPhone',
           "AMZN": '"Amazon"', "LLY": '"Eli Lilly"', "MU": '"Micron"', "SMCI": '"Super Micro"', "SOUN": '"SoundHound"', "CEG": '"Constellation Energy"',
           "VST": '"Vistra"', "HIMS": '"Hims & Hers"', "LMT": '"Lockheed Martin"', "RKLB": '"Rocket Lab"', "ASTS": '"AST SpaceMobile"',
           "NEM": '"Newmont"', "UNP": '"Union Pacific"', "MCD": '"McDonald\'s"', "WMT": '"Walmart"', "BEAM": '"Beam Therapeutics"',
           "VKTX": '"Viking Therapeutics"', "MRNA": '"Moderna"', "REGN": '"Regeneron"', "AMGN": '"Amgen"',
           "USAR": '"USA Rare Earth"', "WRBY": '"Warby Parker"', "UMAC": '"Unusual Machines"',
           "FLY": '"Firefly Aerospace"'}

TAG = re.compile(r"<[^>]+>")


def _clean(s):
    s = html.unescape(html.unescape(s or "")).replace("\r", " ").replace("\n", " ")
    s = TAG.sub(" ", s)
    s = re.sub(r"A (higher|lower) than expected reading should be taken as.*$", "", s, flags=re.I)
    return re.sub(r"\s+", " ", s).strip()


def _val(s):
    s = _clean(s)
    return None if s in ("", "-", "N/A") else s


def _weekdays(a, b):
    d = a
    while d <= b:
        if d.weekday() < 5:
            yield d
        d += dt.timedelta(days=1)


# ---------------------------------------------------------------- economic calendar
def econ(days_back=10, days_ahead=35):
    """US releases. Nasdaq's calendar answers ?date=D with the events of D-1 (checked Dec 2026), so ask for D+1."""
    errors, store = {}, cache_get("ext_econ", {})
    start, end = today() - dt.timedelta(days=days_back), today() + dt.timedelta(days=days_ahead)
    d = start
    while d <= end:
        if d.weekday() < 5:
            try:
                j = get("https://api.nasdaq.com/api/calendar/economicevents", params={"date": (d + dt.timedelta(days=1)).isoformat()},
                        headers=NQ, host_gap=0.5)
                rows = [r for r in ((j.get("data") or {}).get("rows") or []) if "United States" in (r.get("country") or "")]
                seen = {}
                for r in rows:
                    name = _clean(r.get("eventName"))
                    n = seen[name] = seen.get(name, 0) + 1
                    key = f"{d.isoformat()}|{name}|{n}"
                    old = store.get(key, {})
                    store[key] = {"date": d.isoformat(), "nyTime": (r.get("gmt") or "").strip()[:5], "name": name, "n": n,
                                  "actual": _val(r.get("actual")) or old.get("actual"), "consensus": _val(r.get("consensus")) or old.get("consensus"),
                                  "previous": _val(r.get("previous")) or old.get("previous"), "desc": _clean(r.get("description"))[:400] or old.get("desc", "")}
            except Exception as e:
                errors[f"econ_{d}"] = str(e)[:120]
        d += dt.timedelta(days=1)
    cut = (today() - dt.timedelta(days=200)).isoformat()
    store = {k: v for k, v in store.items() if v["date"] >= cut}
    # a name that appears twice on one day is usually the monthly and the yearly reading (e.g. Core CPI 0.3% and 2.9%)
    byday = {}
    for k, v in store.items():
        byday.setdefault((v["date"], v["name"]), []).append(v)
    for lst in byday.values():
        if len(lst) == 2:
            nums = [abs(_num(x.get("previous") or x.get("consensus")) or 0) for x in lst]
            if all("%" in (x.get("previous") or x.get("consensus") or "") for x in lst) and min(nums) > 0 and max(nums) / min(nums) >= 3:
                small = 0 if nums[0] < nums[1] else 1
                lst[small]["label"] = f"{lst[small]['name']} (month over month)"
                lst[1 - small]["label"] = f"{lst[1 - small]['name']} (year over year)"
    cache_put("ext_econ", store)
    return errors


def _num(s):
    if s is None:
        return None
    m = re.search(r"-?\d+(?:[.,]\d+)?", str(s).replace(",", ""))
    return float(m.group(0)) if m else None


def forexfactory():
    """Impact level of this week's US events (keeps history so past weeks keep their level)."""
    store = cache_get("ext_ff", {})
    try:
        rows = get("https://nfs.faireconomy.media/ff_calendar_thisweek.json", headers={"User-Agent": BROWSER_UA}, host_gap=1)
        for r in rows:
            if r.get("country") != "USD":
                continue
            ts = r.get("date") or ""
            store[f"{ts}|{r.get('title')}"] = {"ts": ts, "date": ts[:10], "nyTime": ts[11:16], "title": r.get("title"),
                                                "impact": r.get("impact"), "forecast": r.get("forecast") or None, "previous": r.get("previous") or None}
        cut = (today() - dt.timedelta(days=200)).isoformat()
        cache_put("ext_ff", {k: v for k, v in store.items() if v["date"] >= cut})
        return {}
    except Exception as e:
        return {"ff": str(e)[:150]}


# ---------------------------------------------------------------- Federal Reserve
def _fed_time(s):
    m = re.match(r"\s*(\d{1,2}):(\d{2})\s*([ap])", s or "", re.I)
    if not m:
        return ""
    h = int(m.group(1)) % 12 + (12 if m.group(3).lower() == "p" else 0)
    return f"{h:02d}:{m.group(2)}"


def fed():
    try:
        raw = get("https://www.federalreserve.gov/json/calendar.json", headers={"User-Agent": BROWSER_UA}, host_gap=1, as_json=False)
        import json
        events = json.loads(raw.lstrip("﻿")).get("events", [])
    except Exception as e:
        return {"fed": str(e)[:150]}
    lo, hi = (today() - dt.timedelta(days=21)).isoformat(), (today() + dt.timedelta(days=60)).isoformat()
    out = []
    for e in events:
        typ = e.get("type") or ""
        if typ not in ("Speeches", "Testimony", "FOMC", "Beige"):
            continue
        month, days = e.get("month") or "", str(e.get("days") or "")
        first = re.match(r"\d+", days)
        if not month or not first:
            continue
        # a two-day FOMC meeting "8-9": the decision is on the last day
        last = re.findall(r"\d+", days)[-1]
        date = f"{month}-{int(last if typ == 'FOMC' else first.group(0)):02d}"
        if not (lo <= date <= hi):
            continue
        out.append({"date": date, "nyTime": _fed_time(e.get("time")), "type": typ, "title": _clean(e.get("title")),
                    "desc": _clean(e.get("description"))[:200], "where": _clean(e.get("location"))[:160],
                    "url": e.get("link") or e.get("live") or "https://www.federalreserve.gov/newsevents/calendar.htm"})
    cache_put("ext_fed", out)
    return {}


# ---------------------------------------------------------------- earnings dates, surprises, dividends
REPORT = re.compile(r"expected\*? to report earnings on\s+(\d{1,2}/\d{1,2}/\d{4})\s*(after market close|before market open|prior to market open)?", re.I)


def _mdy(s):
    try:
        m, d, y = [int(x) for x in s.split("/")]
        return dt.date(y, m, d).isoformat()
    except Exception:
        return None


def earnings():
    errors, store = {}, cache_get("ext_earn", {})
    for t, _, _ in WATCHLIST:
        sym = t.replace(".", "-") if t == "BRK.B" else t
        rec = store.get(t, {})
        try:
            j = get(f"https://api.nasdaq.com/api/analyst/{sym}/earnings-date", headers=NQ, host_gap=0.4)
            d = j.get("data") or {}
            txt = _clean(d.get("reportText"))
            m = REPORT.search(txt)
            cons = re.search(r"consensus EPS forecast for the quarter is \$?(-?\d+(?:\.\d+)?)", txt)
            n_an = re.search(r"based on\s+(\d+)\s+analysts", txt)
            last = re.search(r"same quarter last year was \$?(-?\d+(?:\.\d+)?)", txt)
            q = re.search(r"fiscal Quarter ending (\w+ \d{4})", txt)
            rec["next"] = {"date": _mdy(m.group(1)) if m else None, "when": (m.group(2) or "").lower() if m else "",
                           "eps": float(cons.group(1)) if cons else None, "analysts": int(n_an.group(1)) if n_an else None,
                           "epsLastYear": float(last.group(1)) if last else None, "quarter": q.group(1) if q else None,
                           "text": txt[:300]}
        except Exception as e:
            errors[f"{t}_date"] = str(e)[:100]
        try:
            j = get(f"https://api.nasdaq.com/api/company/{sym}/earnings-surprise", headers=NQ, host_gap=0.4)
            rows = (((j.get("data") or {}).get("earningsSurpriseTable") or {}).get("rows")) or []
            hist = {h["date"]: h for h in rec.get("hist", [])}
            for r in rows:
                dte = _mdy(r.get("dateReported") or "")
                if dte:
                    hist[dte] = {"date": dte, "quarter": r.get("fiscalQtrEnd"), "eps": _num(r.get("eps")), "est": _num(r.get("consensusForecast")),
                                 "surprise": _num(r.get("percentageSurprise"))}
            rec["hist"] = sorted(hist.values(), key=lambda h: h["date"], reverse=True)[:16]
        except Exception as e:
            errors[f"{t}_hist"] = str(e)[:100]
        store[t] = rec
    cache_put("ext_earn", store)
    return errors


def dividends(days_ahead=30):
    errors, mine, out = {}, {t for t, _, _ in WATCHLIST}, cache_get("ext_div", {})
    for d in _weekdays(today(), today() + dt.timedelta(days=days_ahead)):
        try:
            j = get("https://api.nasdaq.com/api/calendar/dividends", params={"date": d.isoformat()}, headers=NQ, host_gap=0.4)
            rows = (((j.get("data") or {}).get("calendar") or {}).get("rows")) or []
            for r in rows:
                s = (r.get("symbol") or "").replace("/", ".")
                if s in mine:
                    ex = _mdy(r.get("dividend_Ex_Date") or "") or d.isoformat()
                    out[f"{s}|{ex}"] = {"t": s, "exDate": ex, "pay": _mdy(r.get("payment_Date") or ""), "amount": r.get("dividend_Rate"),
                                        "annual": r.get("indicated_Annual_Dividend"), "announced": _mdy(r.get("announcement_Date") or "")}
        except Exception as e:
            errors[f"div_{d}"] = str(e)[:100]
    cut = (today() - dt.timedelta(days=60)).isoformat()
    cache_put("ext_div", {k: v for k, v in out.items() if v["exDate"] >= cut})
    return errors


# ---------------------------------------------------------------- news with publisher names
def gnews(days=2):
    errors, store = {}, cache_get("ext_gnews", {})
    cut_ts = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=45)).timestamp()
    for t, name, _ in WATCHLIST:
        q = GNEWS_Q.get(t, f'"{name}"')
        try:
            xml = get("https://news.google.com/rss/search", params={"q": f"{q} when:{days}d", "hl": "en-US", "gl": "US", "ceid": "US:en"},
                      headers={"User-Agent": BROWSER_UA}, host_gap=1.2, as_json=False)
            root = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
            have = {x["title"][:90] for x in store.get(t, [])}
            fresh = []
            for it in root.findall(".//item"):
                src = it.find("source")
                pub = (src.text or "").strip() if src is not None else ""
                title = (it.findtext("title") or "").strip()
                if pub and title.endswith(f" - {pub}"):
                    title = title[: -len(pub) - 3].strip()
                try:
                    ts = email.utils.parsedate_to_datetime(it.findtext("pubDate")).timestamp()
                except Exception:
                    continue
                if title[:90] in have:
                    continue
                have.add(title[:90])
                fresh.append({"ts": int(ts), "title": title, "pub": pub, "site": (src.attrib.get("url") if src is not None else "") or "",
                              "url": it.findtext("link")})
            store[t] = sorted([x for x in store.get(t, []) + fresh if x["ts"] >= cut_ts], key=lambda x: -x["ts"])[:300]
        except Exception as e:
            errors[t] = str(e)[:100]
    cache_put("ext_gnews", store)
    return errors


# ---------------------------------------------------------------- past release days (for "what usually happens")
def release_history(years=5):
    if not FRED_KEY:
        return {"fred": "FRED_KEY not set"}
    errors, out = {}, cache_get("ext_relhist", {})
    start = (today() - dt.timedelta(days=365 * years)).isoformat()
    for rid, label in HIST_RELEASES.items():
        try:
            j = get(f"{FRED}/release/dates", params={"release_id": rid, "api_key": FRED_KEY, "file_type": "json", "realtime_start": start,
                                                      "include_release_dates_with_no_data": "false", "sort_order": "asc", "limit": 1000}, host_gap=0.6)
            out[str(rid)] = {"label": label, "dates": [r["date"] for r in j.get("release_dates", []) if r["date"] <= today().isoformat()]}
        except Exception as e:
            errors[str(rid)] = str(e)[:120]
    cache_put("ext_relhist", out)
    return errors


def run(mode="daily"):
    errors = {}
    if mode == "intraday":
        errors.update(econ(days_back=1, days_ahead=1))   # pick up actuals as they are released
        errors.update(gnews(days=1))
        return errors
    # look further back once a week (and until the store holds about two months) so "last time" exists for monthly releases
    deep = mode == "weekly" or len({v["date"] for v in (cache_get("ext_econ", {}) or {}).values()}) < 40
    for fn in (lambda: econ(days_back=45 if deep else 10), forexfactory, fed, earnings, dividends, gnews):
        try:
            errors.update(fn() or {})
        except Exception as e:
            errors[getattr(fn, "__name__", "econ")] = str(e)[:150]
    if mode == "weekly" or not cache_get("ext_relhist"):
        errors.update(release_history())
    return errors
