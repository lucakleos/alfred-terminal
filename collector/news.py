"""News, earnings dates, analyst trends and peers from Finnhub's free plan (60 calls/minute)."""
import datetime as dt
import re

from common import FINNHUB_KEY, cache_get, cache_put, get, today
from config import WATCHLIST

FH = "https://finnhub.io/api/v1"

# Simple finance word lists (basic sentiment; good enough to spot tone shifts, not a precise score).
POS = set("""beat beats surge surges soar soars jump jumps rally rallies record upgrade upgraded upgrades outperform
strong growth gains gain raises raised raise boost boosts approval approved approves wins win won bullish buy
breakthrough partnership expands expansion profit profitable exceeds exceeded tops topped higher rebound accelerates
contract awarded award launch launches positive optimistic momentum milestone""".split())
NEG = set("""miss misses missed plunge plunges plunged fall falls fell drop drops dropped slump slumps downgrade downgraded
downgrades underperform weak weakness loss losses cut cuts cuts lawsuit sued probe investigation recall recalls
delay delayed delays bearish sell warning warns warned decline declines declined lower layoffs fraud halt halted
fine fined penalty resign resigns resigned negative concern concerns risk risks tariff tariffs subpoena short""".split())
WORD = re.compile(r"[a-z]+")


def sentiment(text):
    words = WORD.findall((text or "").lower())
    p = sum(w in POS for w in words)
    n = sum(w in NEG for w in words)
    if p + n == 0:
        return 0.0
    return round((p - n) / (p + n), 2)


def fh(path, **params):
    params["token"] = FINNHUB_KEY
    return get(f"{FH}/{path}", params=params, host_gap=1.05)


NEWS_KEEP_DAYS = 180          # company news kept for Alfred's context (6 months)
NEWS_KEEP_PER_STOCK = 400
MARKET_NEWS_KEEP_DAYS = 60

ALIASES = {"GOOGL": ["google", "alphabet", "waymo", "youtube"], "META": ["meta", "facebook", "instagram", "zuckerberg"],
           "BRK.B": ["berkshire", "buffett"], "TSLA": ["tesla", "musk"], "AMZN": ["amazon", "aws"], "MSFT": ["microsoft", "azure", "openai"],
           "AAPL": ["apple", "iphone"], "NVDA": ["nvidia", "jensen huang"], "LLY": ["lilly"], "UNH": ["unitedhealth", "optum"],
           "PG": ["procter"], "KO": ["coca-cola", "coca cola", "coke"], "MCD": ["mcdonald"], "UNP": ["union pacific"], "JPM": ["jpmorgan", "dimon"]}


def _about(it, t, cname):
    """Finnhub's company feed also returns market roundups that merely tag the ticker. Keep a story only
    if the ticker or company name appears in its headline or summary."""
    text = f" {it.get('headline') or ''} {it.get('summary') or ''} ".lower()
    words = [t.lower().replace(".b", ""), cname.lower().split()[0]] + ALIASES.get(t, [])
    return any((f" {w}" in text or f"({w}" in text or f"${w}" in text) for w in words if len(w) >= 2)


MARKET_WORDS = re.compile(r"stock|market|shares|wall street|fed\b|federal reserve|rate|inflation|earnings|economy|economic|dollar|oil|bond|"
                          r"treasur|ipo|tariff|trade|gdp|jobs|payroll|nasdaq|s&p|dow\b|bitcoin|crypto|bank|invest|price|sales|revenue|"
                          r"profit|deal|merger|acqui|chip|semiconductor|\bai\b|tech|ceo|company|companies|sec\b|fund|yield|recession|consumer|retail", re.I)


# personal-finance columns and life stories ("I told my cousin...", "My husband and I...") are not market news
PERSONAL = re.compile(r"^(i|i'm|i've|my|we|we're|should i|can i|how do i|dear)\b|\bmy (husband|wife|cousin|mother|father|mom|dad|son|daughter|parents|brother|sister|boyfriend|girlfriend|partner)\b|\bunclaimed\b|\bretire(ment)? (at|early)\b", re.I)


def _markety(i):
    """The 'general' feed mixes in world news (wars, crime). Keep business and market stories only."""
    h = (i.get("headline") or "").strip()
    if PERSONAL.search(h):
        return False
    return bool(MARKET_WORDS.search(f"{h} {i.get('summary') or ''}"))


def run(weekly=False, full=False):
    if not FINNHUB_KEY:
        return {"_all": "FINNHUB_KEY not set"}
    errors = {}
    news = cache_get("news", {})
    frm, to = (today() - dt.timedelta(days=7)).isoformat(), today().isoformat()
    cut_ts = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=NEWS_KEEP_DAYS)).timestamp()
    for t, cname, _ in WATCHLIST:
        print("  ", t, end=" ", flush=True)
        try:
            items = fh("company-news", symbol=t, **{"from": frm, "to": to})
            seen, out = set(), []
            for it in sorted(items, key=lambda x: -x.get("datetime", 0)):
                key = (it.get("headline") or "")[:80]
                if key in seen:
                    continue
                seen.add(key)
                if not _about(it, t, cname):
                    continue
                out.append({"ts": it.get("datetime"), "headline": it.get("headline"), "source": it.get("source"),
                            "url": it.get("url"), "summary": (it.get("summary") or "")[:300],
                            "related": it.get("related"),
                            "sent": sentiment(f"{it.get('headline')} {it.get('summary')}")})
            # keep history: merge with what we already had (6 months, up to 400 stories per stock)
            old = [x for x in news.get(t, []) if (x.get("ts") or 0) >= cut_ts and (x.get("headline") or "")[:80] not in seen and _about(x, t, cname)]
            news[t] = sorted(out + old, key=lambda x: -(x.get("ts") or 0))[:NEWS_KEEP_PER_STOCK]
        except Exception as e:
            errors[t] = str(e)[:150]
    cache_put("news", news)
    try:
        gen = fh("news", category="general")
        fresh = [{"ts": i.get("datetime"), "headline": i.get("headline"), "source": i.get("source"),
                  "url": i.get("url"), "sent": sentiment(i.get("headline", "") + " " + i.get("summary", ""))}
                 for i in gen if _markety(i)]
        keys = {(x["headline"] or "")[:80] for x in fresh}
        mcut = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=MARKET_NEWS_KEEP_DAYS)).timestamp()
        older = [x for x in cache_get("market_news", []) if (x.get("ts") or 0) >= mcut and (x.get("headline") or "")[:80] not in keys and _markety(x)]
        cache_put("market_news", sorted(fresh + older, key=lambda x: -(x.get("ts") or 0))[:600])
    except Exception as e:
        errors["_general"] = str(e)[:150]
    try:
        cal = fh("calendar/earnings", **{"from": (today() - dt.timedelta(days=10)).isoformat(),
                                         "to": (today() + dt.timedelta(days=45)).isoformat()})
        mine = {t for t, _, _ in WATCHLIST}
        cache_put("earnings", [e for e in cal.get("earningsCalendar", []) if e.get("symbol") in mine])
    except Exception as e:
        errors["_earnings"] = str(e)[:150]
    have = cache_get("fh_metrics") or {}
    new_t = [t for t, _, _ in WATCHLIST if t not in have]   # a stock just added to the watchlist gets its data on the next run
    if full or not have or new_t:
        # key statistics (valuation, margins, growth, 52w, volume averages...) + last earnings surprises
        metrics, ehist = cache_get("fh_metrics", {}), cache_get("fh_earnhist", {})
        for t in ([t for t, _, _ in WATCHLIST] if full or not have else new_t):
            try:
                metrics[t] = (fh("stock/metric", symbol=t, metric="all") or {}).get("metric") or {}
                ehist[t] = fh("stock/earnings", symbol=t) or []
            except Exception as e:
                errors[f"{t}_metric"] = str(e)[:150]
        cache_put("fh_metrics", metrics)
        cache_put("fh_earnhist", ehist)
    havep = cache_get("fh_profiles") or {}
    new_p = [t for t, _, _ in WATCHLIST if t not in havep]
    if weekly or not havep or new_p:
        if weekly or not havep:
            profiles, peers, recs, todo = {}, {}, {}, [t for t, _, _ in WATCHLIST]
        else:   # only the newly added stocks, keep the rest until the weekly refresh
            profiles, peers, recs, todo = havep, cache_get("fh_peers", {}) or {}, cache_get("fh_recs", {}) or {}, new_p
        for t in todo:
            try:
                profiles[t] = fh("stock/profile2", symbol=t)
                peers[t] = fh("stock/peers", symbol=t)
                recs[t] = (fh("stock/recommendation", symbol=t) or [])[:6]
            except Exception as e:
                errors[f"{t}_profile"] = str(e)[:150]
        cache_put("fh_profiles", profiles)
        cache_put("fh_peers", peers)
        cache_put("fh_recs", recs)
    return errors
