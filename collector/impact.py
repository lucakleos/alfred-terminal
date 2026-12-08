"""News-impact odds for the Watchlist page: what usually happened to the price after each type of news.

Tested, not guessed. For the 4 focus stocks plus ~85 similar small and mid caps (story stocks with a lot of news),
it collects up to a year of company news (Finnhub free) and the daily prices (Nasdaq), puts each headline into a type
with the same rules as the site (site/js/livesrc.js), and measures the move from the last close BEFORE the news to the
first close AFTER it. Output: site/data/impact.json, read by site/js/focus.js.

If free Alpaca keys are set (secrets ALPACA_KEY_ID + ALPACA_SECRET), it also measures the move in the 30 minutes after
news that came out during the session, from 1-minute bars. Without keys that part is simply skipped.

Run: weekly, or manually with mode "impact".
"""
import datetime as dt
import math
import re
import time
from collections import defaultdict
from statistics import median

from common import ALPACA_KEY, ALPACA_SECRET, DATA, FINNHUB_KEY, cache_get, cache_put, get, iso, write_json
from config import FOCUS
from prices import nasdaq_daily

PEERS = """RGTI QUBT HUT WULF CIFR RIOT MARA CLSK CORZ APLD AAOI AXTI MP LQDA ONDS RCAT KTOS AVAV DPRO LUNR RDW PL SPIR BKSY
ACHR JOBY SOUN BBAI AI IONQ OKLO SMR NNE LEU UUUU TMC UAMY LAC ALB CHWY CELH HIMS OSCR LFST BROS ELF FIGS VKTX SRRK COGT
TNGX FCEL PLUG AEVA OUST SLS LCID RIVN QS ENVX EOSE BE RXRX ASTS RKLB KULR NVTS ARQQ PATH S DKNG SNAP LYFT ZETA CLF AA HL CDE
CAVA TEM SERV""".split()

ALIAS = {"USAR": ["usa rare earth"], "WRBY": ["warby parker", "warby"], "UMAC": ["unusual machines"],
         "FLY": ["firefly aerospace", "firefly", "blue ghost", "alpha rocket"]}

# Same rules and order as TYPES in site/js/livesrc.js (keep in step).
TYPES = [
    ("lawfirm", r"\b(class action|law firm|shareholder alert|investor alert|lead plaintiff|rosen law|pomerantz|levi & korsinsky|bragar|faruqi|glancy|bronstein|kessler topaz|schall law|gross law|robbins geller|portnoy|block & leviton|johnson fistel|halper sadeh|hagens berman|securities fraud (lawsuit|investigation)|reminds .* (investors|shareholders))\b"),
    ("offering", r"\b(public offering|registered direct|private placement|at[- ]the[- ]market|atm (program|offering|facility)|equity (offering|raise)|prices? .{0,40}offering|priced .{0,40}offering|offering of .{0,30}(shares|common stock|units|warrants)|convertible (notes?|senior notes?) offering|shelf registration|dilut\w*)\b"),
    ("setback", r"\b(anomaly|mishap|failure|failed|fails|explo\w+|scrub(bed|s)?|delay(s|ed)?|postpone\w*|recall\w*|going concern|delist\w*|non-?compliance|short[- ]seller|short report|subpoena|probe|investigation|lawsuit|sued|resign\w*|steps down|guidance cut|cuts? (guidance|outlook|forecast)|lowers? (guidance|outlook|forecast)|misses|missed|layoffs?|restructur\w*)\b"),
    ("downgrade", r"\b(downgrade\w*|cuts? .{0,20}(price )?target|lowers? .{0,20}(price )?target|underperform|underweight|sell rating)\b"),
    ("upgrade", r"\b(upgrade\w*|raises? .{0,20}(price )?target|lifts? .{0,20}(price )?target|price target (raised|hike)|(initiat|reiterat|maintain)\w* .{0,40}(buy|outperform|overweight)|buy rating|strong buy|top pick)\b"),
    ("insider_buy", r"\b(insiders?|ceo|cfo|chair\w*|director|founder|executive)s?\b.{0,40}\b(buy|buys|bought|purchas\w*|adds?|scoops? up)\b"),
    ("insider_sell", r"\b(insiders?|ceo|cfo|chair\w*|director|founder|executive)s?\b.{0,40}\b(sell|sells|sold|unload\w*|dump\w*|trims?)\b"),
    ("earnings", r"\b(earnings|results|quarter(ly)?|q[1-4]\b|revenue|guidance|outlook|eps|fiscal (year|20\d\d))\b"),
    ("move", r"\b(shares?|stock)\b.{0,30}\b(jump\w*|soar\w*|surg\w*|ris(e|es|ing)|climb\w*|rall\w*|pop\w*|fall\w*|drop\w*|slid\w*|slide|plung\w*|sink\w*|sank|tumbl\w*|shed\w*|sheds|crater\w*|gain\w*|los(e|es|ing))\b|\b(jump|soar|surg|plung|tumbl|sink|sank|slid|climb|rall|shed|crater|spik|skyrocket)\w*\s+(\d+(\.\d+)?%\s+)?(as|after|on|amid|following)\b|\bwhy .{0,40}(stock|shares)\b|\b(up|down) \d+(\.\d+)?%"),
    ("contract", r"\b(contract|awarded|award|purchase order|orders?|selected (by|for)|task order|idiq|backlog|army|navy|air force|pentagon|department of (war|defense)|nasa|space force|dod)\b"),
    ("deal", r"\b(acquir\w*|acquisition|merger|merge|buyout|takeover|to buy|stake in|spin[- ]?off|divest\w*)\b"),
    ("partner", r"\b(partner\w*|collaborat\w*|agreement|teaming|mou|memorandum|joint venture|supply deal|offtake|alliance)\b"),
    ("policy", r"\b(executive order|tariffs?|export (ban|control)s?|white house|trump|congress|ndaa|chips act|department of commerce|government stake|stockpile|subsid\w*|ban)\b"),
    ("launch", r"\b(launch\w*|unveil\w*|introduc\w*|debut\w*|mission|lander|rocket|opens? .{0,20}(store|plant|factory)|new (product|store|plant|factory)|production|ships?|shipment|deliver\w*)\b"),
    ("opinion", r"\b(should you|is it (time|too late)|buy or sell|undervalued|overvalued|bull case|bear case|my (take|view)|here's why|could (soar|surge|double|crash)|\d+ reasons?|millionaire|best .{0,20}stocks?|stocks? to (buy|watch))\b"),
]
TYPES = [(k, re.compile(rx, re.I)) for k, rx in TYPES]
# types that report a move after it happened, or give a view: measured, but never shown as odds
AFTER_THE_FACT = {"move", "opinion", "lawfirm"}


def classify(title):
    for k, rx in TYPES:
        if rx.search(title or ""):
            return k
    return "other"


def mentions(s, text):
    low = f" {(text or '').lower()} "
    return f"${s.lower()}" in low or re.search(rf"\b{re.escape(s)}\b", text or "") or any(a in low for a in ALIAS.get(s, []))


def _news(sym, start, end):
    """Finnhub company news in 2-month windows (each call returns at most ~250 items). Cached per window."""
    cache = cache_get(f"impact_news_{sym}", {}) or {}
    out, d = [], start
    while d < end:
        e = min(d + dt.timedelta(days=60), end)
        key = f"{d}:{e}"
        if key not in cache or e >= end - dt.timedelta(days=3):   # recent windows are fetched again
            try:
                rows = get("https://finnhub.io/api/v1/company-news", params={"symbol": sym, "from": d.isoformat(), "to": e.isoformat(), "token": FINNHUB_KEY},
                           host_gap=1.05, tries=2) or []
                cache[key] = [[r["datetime"], r["headline"], r.get("source", ""), (r.get("summary") or "")[:300]] for r in rows if r.get("datetime")]
            except Exception as ex:
                print(f"[impact] news {sym} {key}: {str(ex)[:80]}")
                cache.setdefault(key, [])
        out += cache[key]
        d = e
    cache_put(f"impact_news_{sym}", {k: v for k, v in cache.items() if k.split(":")[0] >= (start - dt.timedelta(days=5)).isoformat()})
    return out


def _ny(ts):
    # New York time (DST-aware, US rules since 2007)
    u = dt.datetime.fromtimestamp(ts, dt.timezone.utc)
    y = u.year
    m3 = dt.datetime(y, 3, 8, 7, tzinfo=dt.timezone.utc); m3 += dt.timedelta(days=(6 - m3.weekday()) % 7)
    n11 = dt.datetime(y, 11, 1, 6, tzinfo=dt.timezone.utc); n11 += dt.timedelta(days=(6 - n11.weekday()) % 7)
    return u + dt.timedelta(hours=-4 if m3 <= u < n11 else -5)


def _alpaca_30m(sym, ts):
    """Move from the minute before the news to 30 minutes after, from Alpaca 1-minute bars (free; data >15 min old)."""
    start = dt.datetime.fromtimestamp(ts - 120, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    end = dt.datetime.fromtimestamp(ts + 31 * 60, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    j = get(f"https://data.alpaca.markets/v2/stocks/{sym}/bars", params={"timeframe": "1Min", "start": start, "end": end, "feed": "sip", "limit": 100},
            headers={"APCA-API-KEY-ID": ALPACA_KEY, "APCA-API-SECRET-KEY": ALPACA_SECRET}, host_gap=0.31, tries=2)
    bars = (j or {}).get("bars") or []
    if len(bars) < 5:
        return None
    t = lambda b: dt.datetime.fromisoformat(b["t"].replace("Z", "+00:00")).timestamp()
    before = [b for b in bars if t(b) <= ts]
    after = [b for b in bars if t(b) <= ts + 30 * 60]
    if not before or not after:
        return None
    return (after[-1]["c"] / before[-1]["c"] - 1) * 100


def _stats(moves, normal):
    n = len(moves)
    if not n:
        return None
    down = sum(1 for m in moves if m < 0)
    k = max(down, n - down)
    # two-sided binomial test vs a coin flip (normal approximation, fine for n >= 20)
    z = (k - n / 2) / math.sqrt(n / 4) if n else 0
    p = math.erfc(z / math.sqrt(2))
    return {"n": n, "downPct": round(100 * down / n), "med": round(median(moves), 2), "mean": round(sum(moves) / n, 2),
            "vsNormal": round(normal, 2) if normal is not None else None, "p": round(p, 4), "clear": n >= 20 and p < 0.05}


def run():
    errs = {}
    if not FINNHUB_KEY:
        return {"_all": "no Finnhub key"}
    end = dt.date.today()
    start = end - dt.timedelta(days=365)
    syms = list(dict.fromkeys(FOCUS + PEERS))
    events, normals = [], {}
    for s in syms:
        try:
            px = nasdaq_daily(s)
        except Exception as e:
            errs[s] = f"prices: {str(e)[:60]}"
            continue
        dates = [r[0] for r in px]
        close = {r[0]: r[4] for r in px}
        rets = [abs(px[i][4] / px[i - 1][4] - 1) * 100 for i in range(max(1, len(px) - 250), len(px))]
        normals[s] = median(rets) if rets else None
        seen = set()
        for ts, title, src, summ in _news(s, start, end):
            if not mentions(s, f"{title} {summ}"):
                continue
            ny = _ny(ts)
            d = ny.date().isoformat()
            # last close before the news, first close after it
            after_close = ny.hour > 16 or (ny.hour == 16 and ny.minute > 0)
            i_after = next((i for i, x in enumerate(dates) if x > d or (x == d and not after_close)), None)
            if i_after is None or i_after == 0:
                continue
            typ = classify(title)
            key = (s, dates[i_after], typ)
            if key in seen:
                continue
            seen.add(key)
            p0, p1 = close[dates[i_after - 1]], close[dates[i_after]]
            in_session = ny.weekday() < 5 and (ny.hour > 9 or (ny.hour == 9 and ny.minute >= 30)) and ny.hour < 16
            events.append({"s": s, "ts": ts, "type": typ, "day": round((p1 / p0 - 1) * 100, 2), "session": in_session, "focus": s in FOCUS})
    # 30-minute reactions (only with Alpaca keys; capped per run, cached)
    m30 = cache_get("impact_30m", {}) or {}
    if ALPACA_KEY and ALPACA_SECRET:
        todo = [e for e in events if e["session"] and f"{e['s']}:{e['ts']}" not in m30 and time.time() - e["ts"] > 3600][:1500]
        for e in todo:
            try:
                m30[f"{e['s']}:{e['ts']}"] = _alpaca_30m(e["s"], e["ts"])
            except Exception as ex:
                errs["alpaca"] = str(ex)[:80]
                break
        cache_put("impact_30m", m30)
    for e in events:
        v = m30.get(f"{e['s']}:{e['ts']}")
        if v is not None:
            e["m30"] = round(v, 2)

    normal_day = median([v for v in normals.values() if v is not None] or [0])
    by = defaultdict(list)
    for e in events:
        by[e["type"]].append(e)
    types = {}
    for k, lst in by.items():
        st = _stats([e["day"] for e in lst], normal_day)
        st.update({"horizon": "the next close", "afterTheFact": k in AFTER_THE_FACT,
                   "how": f"{st['n']} headlines of this type on {len({e['s'] for e in lst})} small and mid caps, last 12 months. Move from the last close before the news to the first close after it. Same-day duplicates counted once."})
        m = [e["m30"] for e in lst if "m30" in e]
        if len(m) >= 20:
            s30 = _stats(m, None)
            st["m30"] = s30
        focus = [e["day"] for e in lst if e["focus"]]
        if focus:
            st["focusN"] = len(focus)
            st["focusMed"] = round(median(focus), 2)
        types[k] = st
    write_json(DATA / "impact.json", {"generated": iso(), "stocks": len(normals), "events": len(events), "normalDay": round(normal_day, 2),
                                      "note": "Tested odds: share of past cases that fell or rose, with the typical (median) move. 'clear' = different from a coin flip with 95% confidence.",
                                      "types": types})
    print(f"[impact] {len(events)} events on {len(normals)} stocks; types: " + ", ".join(f"{k} {v['n']}" for k, v in sorted(types.items(), key=lambda x: -x[1]['n'])))
    return errs
