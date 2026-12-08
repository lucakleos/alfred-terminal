"""Shared helpers for the AI & Tech and World robots: RSS / Google News reading, story grouping,
which companies a headline touches, betting odds (Polymarket), Wikipedia attention, FRED and Nasdaq prices.
All sources are free and need no key (FRED uses the existing FRED_KEY secret)."""
import datetime as dt
import email.utils
import hashlib
import html
import json
import re
import time
import xml.etree.ElementTree as ET

from common import BROWSER_UA, FRED_KEY, cache_get, cache_put, get, today
import feed

WIKI_UA = "BlackTerminal/1.0 (personal market research; non-commercial)"


def hid(s):
    return hashlib.sha1(s.encode("utf-8", "ignore")).hexdigest()[:12]


def _clean(s):
    s = html.unescape(re.sub(r"<[^>]+>", " ", s or ""))
    return re.sub(r"\s+", " ", s).strip()


def _when(txt):
    if not txt:
        return None
    try:
        return int(email.utils.parsedate_to_datetime(txt).timestamp())
    except Exception:
        pass
    try:
        return int(dt.datetime.fromisoformat(txt.replace("Z", "+00:00")).timestamp())
    except Exception:
        return None


def rss(url, pub_default="", gap=1.0):
    """RSS 2.0 or Atom -> [{ts, title, pub, url, summary}]"""
    xml = get(url, headers={"User-Agent": BROWSER_UA, "Accept": "application/rss+xml,application/xml,text/xml,*/*"}, host_gap=gap, as_json=False)
    root = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
    out = []
    for it in root.iter():
        tag = it.tag.split("}")[-1]
        if tag not in ("item", "entry"):
            continue
        g = lambda name: next((c for c in it if c.tag.split("}")[-1] == name), None)
        title = _clean((g("title").text if g("title") is not None else "") or "")
        link_el = g("link")
        link = (link_el.text or "").strip() if link_el is not None and link_el.text else (link_el.attrib.get("href", "") if link_el is not None else "")
        when = None
        for k in ("pubDate", "published", "updated", "date"):
            el = g(k)
            if el is not None and el.text:
                when = _when(el.text.strip())
                if when:
                    break
        src = g("source")
        pub = (src.text or "").strip() if src is not None and src.text else pub_default
        pub = re.sub(r"^https?://(www\.)?|/+$", "", pub or "")
        if pub and title.endswith(f" - {pub}"):
            title = title[: -len(pub) - 3].strip()
        summ = g("description") if g("description") is not None else g("summary")
        if title and when:
            out.append({"ts": when, "title": title, "pub": pub, "url": link,
                        "summary": _clean(summ.text if summ is not None else "")[:260]})
    return out


def gnews(query, days=2):
    return rss(f"https://news.google.com/rss/search?q={_q(query)}+when:{days}d&hl=en-US&gl=US&ceid=US:en", gap=1.2)


def _q(s):
    from urllib.parse import quote_plus
    return quote_plus(s)


# ---------------------------------------------------------------- companies a headline touches
# watchlist names come from feed.ALIAS; these are other big names that move AI / world stories
EXTRA = {"TSM": ["tsmc", "taiwan semiconductor"], "ASML": ["asml"], "INTC": ["intel"], "QCOM": ["qualcomm"], "ARM": ["arm holdings"],
         "AMAT": ["applied materials"], "LRCX": ["lam research"], "CRWV": ["coreweave"], "CRM": ["salesforce"], "IBM": ["ibm"],
         "BABA": ["alibaba", "qwen"], "BIDU": ["baidu"], "TCEHY": ["tencent"], "SSNLF": ["samsung"], "DELL": ["dell"], "ANET": ["arista"],
         "GEV": ["ge vernova"], "NOW": ["servicenow"], "ADBE": ["adobe"], "SNOW": ["snowflake"], "UBER": ["uber"], "RGTI": ["rigetti"],
         "QBTS": ["d-wave"], "BA": ["boeing"], "CVX": ["chevron"], "OXY": ["occidental"], "COP": ["conocophillips"], "FCX": ["freeport"],
         "CAT": ["caterpillar"], "DE": ["john deere", "deere"], "F": ["ford motor"], "GM": ["general motors"], "NIO": ["nio inc"],
         "BYDDY": ["byd"], "XPEV": ["xpeng"], "PDD": ["temu", "pdd holdings"], "JD": ["jd.com"], "SONY": ["sony"], "TM": ["toyota"],
         "NVO": ["novo nordisk"], "SAP": ["sap se"], "SHEL": ["shell plc"], "BP": ["bp plc"], "RTX": ["raytheon", "rtx"],
         "NOC": ["northrop"], "GD": ["general dynamics"],
         "MP": ["mp materials"], "UUUU": ["energy fuels"]}
# private labs: show which listed companies are tied to them
PRIVATE = {"openai": ["MSFT"], "chatgpt": ["MSFT"], "anthropic": ["AMZN"], "claude": ["AMZN"],
           "xai": ["TSLA"], "grok": ["TSLA"], "spacex": ["RKLB", "ASTS"], "starlink": ["ASTS"], "deepseek": ["NVDA"],
           "huawei": ["NVDA"], "stargate": ["ORCL"], "gemini": ["GOOGL"], "deepmind": ["GOOGL"], "llama": ["META"],
           "copilot": ["MSFT"], "azure": ["MSFT"], "optimus": ["TSLA"], "robotaxi": ["TSLA", "GOOGL"], "waymo": ["GOOGL"],
           "figure ai": ["NVDA", "MSFT"], "mistral": ["ASML"], "hbm": ["MU"], "blackwell": ["NVDA"], "rubin": ["NVDA"], "cuda": ["NVDA"],
           "tpu": ["GOOGL", "AVGO"], "trainium": ["AMZN"], "opec": ["XOM"], "crude": ["XOM"], "oil price": ["XOM"],
           "uranium": ["SMR"], "nuclear power": ["CEG", "SMR"], "gold price": ["NEM"], "rare earth": ["USAR"], "rare-earth": ["USAR"], "critical minerals": ["USAR"], "drone": ["UMAC"], "drones": ["UMAC"], "lunar lander": ["FLY"], "eyewear": ["WRBY"], "data center power": ["CEG", "VST"]}


def tickers_in(text):
    """-> (watchlist tickers, other tickers), each list without repeats, in order of importance."""
    low = f" {(text or '').lower()} "
    mine = feed.mentioned(text)
    other = []
    for t, names in EXTRA.items():
        if any(re.search(rf"\b{re.escape(n)}\b", low) for n in names):
            other.append(t)
    for k, ts in PRIVATE.items():
        if re.search(rf"\b{re.escape(k)}\b", low):
            for t in ts:
                if t not in mine and t not in other and t in feed.TICKERS:
                    mine.append(t)
    return mine[:6], other[:5]


def trust(pub, title):
    lvl, why, tier = feed.trust(pub, title)
    if tier == "unknown" and (pub or "").strip().lower() in TECH_PUB:
        tier, lvl, why = "major", "reliable", f"{pub} is an established tech newsroom with editors."
    return lvl, why, tier


TECH_PUB = {"wired", "ars technica", "the information", "mit technology review", "ieee spectrum", "techcrunch", "the verge", "engadget",
            "zdnet", "venturebeat", "tom's hardware", "anandtech", "the register", "semianalysis", "digitimes", "scmp", "south china morning post",
            "nikkei asia", "caixin", "caixin global", "rest of world", "nature", "science", "new scientist", "quanta magazine", "electrek",
            "spacenews", "data center dynamics", "datacenterdynamics", "eetimes", "ee times", "protocol", "platformer", "the decoder", "9to5mac",
            "9to5google", "fast company", "time", "the atlantic", "npr", "al jazeera", "dw", "deutsche welle", "france 24", "euronews",
            "financial post", "the globe and mail", "japan times", "the japan times", "korea herald", "yonhap", "xinhua", "global times",
            "oilprice.com", "argus media", "s&p global commodity insights", "platts", "lloyd's list", "freightwaves", "politico europe",
            "kyodo news", "abc news", "cbs news", "nbc news", "the hill", "foreign policy", "defense one"}


# ---------------------------------------------------------------- group the same story told by many outlets
JUNK = re.compile(r"(price prediction|stocks? to (buy|own|watch|hold)|better (ai |tech )?stock|should you buy|too late to buy|millionaire|could make you|"
                  r"\bbest\b.*\bstocks?\b|top \d+ .*stocks|buy (it )?(now|today|before)|no-brainer|dividend stocks?|forever stock|retire|"
                  r"\bhoroscope\b|\bpromo code\b|\bdeals? of the day\b|black friday|cyber monday deals?|\bcoupon|official exchange rates|exchange rates? on selected date)", re.I)


def cluster(items, theme_fn, keep_days=14, max_out=700):
    """items: [{ts,title,pub,url,...}] newest first. Returns stories with sources, reliability, tickers, themes."""
    cut = time.time() - keep_days * 86400
    items = sorted([x for x in items if x["ts"] >= cut and not JUNK.search(x["title"])], key=lambda x: -x["ts"])
    stories = []
    for it in items:
        w = feed._words(it["title"])
        if len(w) < 3:
            continue
        hit = None
        for s in stories[-400:]:
            if abs(s["_t0"] - it["ts"]) < 2.5 * 86400 and (feed._jacc(w, s["_w"]) >= 0.5 or (len(w & s["_w"]) >= 3 and feed._jacc(w, s["_w"]) >= 0.3)):
                hit = s
                break
        lvl, why, tier = trust(it["pub"], it["title"])
        src = {"pub": re.sub(r"^https?://(www\.)?|/+$", "", it["pub"] or "") or "unknown", "url": it["url"], "ts": it["ts"], "tier": tier, "title": it["title"]}
        if hit:
            if all(x["pub"] != src["pub"] for x in hit["sources"]):
                hit["sources"].append(src)
            hit["_lv"].append(lvl)
            hit["first"] = min(hit["first"], it["ts"])
            continue
        stories.append({"_w": w, "_t0": it["ts"], "_lv": [lvl], "title": it["title"], "summary": it.get("summary", ""),
                        "first": it["ts"], "sources": [src], "q": it.get("q")})
    out = []
    for s in stories:
        srcs = sorted(s["sources"], key=lambda x: {"official": 0, "major": 1, "trade": 2, "analysis": 3, "aggregator": 4, "unknown": 5}.get(x["tier"], 5))
        best = srcs[0]
        majors = sum(1 for x in srcs if x["tier"] in ("major", "official"))
        lv = "confirmed" if majors >= 2 else max(s["_lv"], key=lambda l: feed.TRUST_RANK.get(l, 0))
        if lv not in ("confirmed",) and "unconfirmed" in s["_lv"] and majors < 2:
            lv = "unconfirmed"
        title = best["title"]
        mine, other = tickers_in(" ".join(x["title"] for x in srcs[:4]))
        themes = theme_fn(" ".join(x["title"] for x in srcs[:4]) + " " + (s.get("summary") or ""), s.get("q"))
        score = len(srcs) * 2 + majors * 3 + len(mine) * 2 + (2 if lv in ("confirmed", "official") else 0)
        out.append({"id": hid(title.lower()[:80] + str(s["first"] // 86400)), "ts": s["first"], "title": title, "summary": s.get("summary", ""),
                    "url": best["url"], "pub": best["pub"], "tier": best["tier"], "trust": lv,
                    "n": len(srcs), "sources": [{"pub": x["pub"], "url": x["url"], "tier": x["tier"]} for x in srcs[:8]],
                    "tickers": mine, "others": other, "themes": themes, "score": score})
    out.sort(key=lambda x: -x["ts"])
    return out[:max_out]


def news_store(name, fresh, keep_days=21, cap=2500):
    """Keep raw headlines between runs so a story's sources can grow; dedupe by url/title."""
    store = cache_get(name, []) or []
    have = {(x.get("url") or "")[:200] for x in store} | {x["title"][:90].lower() for x in store}
    for x in fresh:
        if (x.get("url") or "")[:200] in have or x["title"][:90].lower() in have:
            continue
        have.add((x.get("url") or "")[:200]); have.add(x["title"][:90].lower())
        store.append(x)
    cut = time.time() - keep_days * 86400
    store = sorted([x for x in store if x["ts"] >= cut], key=lambda x: -x["ts"])[:cap]
    cache_put(name, store)
    return store


# ---------------------------------------------------------------- betting odds
def polymarket(tag, limit=12, min_vol=20000):
    j = get("https://gamma-api.polymarket.com/events", params={"closed": "false", "tag_slug": tag, "limit": 40, "order": "volume", "ascending": "false"},
            headers={"User-Agent": BROWSER_UA}, host_gap=0.8)
    out = []
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    for e in j or []:
        if (e.get("endDate") or "9") < now or e.get("closed"):
            continue
        mk = []
        for m in e.get("markets") or []:
            if m.get("closed") or not m.get("active", True):
                continue
            try:
                outs = json.loads(m.get("outcomes") or "[]")
                prices = [float(p) for p in json.loads(m.get("outcomePrices") or "[]")]
            except Exception:
                continue
            if not prices or "Yes" not in outs:
                continue
            yes = prices[outs.index("Yes")]
            mk.append({"q": m.get("groupItemTitle") or m.get("question"), "yes": round(yes * 100, 1),
                       "vol": round(float(m.get("volume") or 0)), "chg1d": round(float(m.get("oneDayPriceChange") or 0) * 100, 1)})
        if not mk:
            continue
        vol = float(e.get("volume") or 0)
        if vol < min_vol:
            continue
        mk.sort(key=lambda x: -x["yes"])
        out.append({"title": e.get("title"), "url": f"https://polymarket.com/event/{e.get('slug')}", "vol": round(vol),
                    "end": (e.get("endDate") or "")[:10], "markets": mk[:6], "n": len(mk), "src": "Polymarket"})
        if len(out) >= limit:
            break
    return out


# ---------------------------------------------------------------- Wikipedia attention
def wiki_views(article, days=120):
    end = today() - dt.timedelta(days=1)
    start = end - dt.timedelta(days=days)
    j = get(f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/{article}/daily/{start:%Y%m%d}/{end:%Y%m%d}",
            headers={"User-Agent": WIKI_UA}, host_gap=0.6, tries=2)
    s = [[f"{x['timestamp'][:4]}-{x['timestamp'][4:6]}-{x['timestamp'][6:8]}", x["views"]] for x in j.get("items", [])]
    if len(s) < 30:
        return None
    v = [x[1] for x in s]
    last7 = sum(v[-7:]) / 7
    base = sum(v[-35:-7]) / 28 or 1
    return {"series": s, "last7": round(last7), "base28": round(base), "ratio": round(last7 / base, 2)}


# ---------------------------------------------------------------- FRED + prices
def fred(sid, years=3, limit_pts=400):
    if not FRED_KEY:
        raise RuntimeError("no FRED key")
    j = get("https://api.stlouisfed.org/fred/series/observations",
            params={"series_id": sid, "api_key": FRED_KEY, "file_type": "json",
                    "observation_start": (today() - dt.timedelta(days=int(365 * years))).isoformat()}, host_gap=0.55)
    obs = [[o["date"], float(o["value"])] for o in j["observations"] if o["value"] not in (".", "")]
    if len(obs) > limit_pts:
        step = max(1, len(obs) // limit_pts)
        obs = obs[::step] + ([obs[-1]] if obs[-1] != obs[::step][-1] else [])
    return obs


def closes(symbols, max_age_h=10):
    """Daily closes (about 1.5 years) for any US stock/ETF, cached between runs."""
    from prices import nasdaq_daily
    from common import DATA
    store = cache_get("ext_px", {}) or {}
    errs = {}
    now = time.time()
    for s in symbols:
        have = store.get(s)
        if have and now - have.get("at", 0) < max_age_h * 3600:
            continue
        # watchlist names already have bars on the site
        p = DATA / "bars" / f"{s.replace('.', '_')}.json"
        try:
            if p.exists():
                rows = json.loads(p.read_text())
            else:
                rows = nasdaq_daily(s)
            store[s] = {"at": now, "c": [[r[0], round(r[4], 4)] for r in rows[-400:]]}
        except Exception as e:
            errs[s] = str(e)[:80]
    cache_put("ext_px", store)
    return {k: v["c"] for k, v in store.items() if k in symbols}, errs


def perf(c):
    """c: [[date, close], ...] -> moves over standard windows + a small 6-month line."""
    if not c or len(c) < 25:
        return None
    v = [x[1] for x in c]
    last = v[-1]
    p = lambda n: round((last / v[-1 - n] - 1) * 100, 2) if len(v) > n and v[-1 - n] else None
    yb = next((x[1] for x in reversed(c) if x[0] < f"{today().year}-01-01"), None)
    return {"last": last, "date": c[-1][0], "d1": p(1), "w1": p(5), "m1": p(21), "m3": p(63), "y1": p(252),
            "ytd": round((last / yb - 1) * 100, 2) if yb else None, "spark": [round(x, 3) for x in v[-126:][::3]]}
