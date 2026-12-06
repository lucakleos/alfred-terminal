"""AI & Tech robot -> site/data/aitech.json

What came out in AI and tech (grouped by theme, with sources and the stocks it touches), the model race
(new models by lab and country, prices), open models people are downloading, what builders are excited
about (Hacker News, GitHub), research pace (arXiv), public attention (Wikipedia), betting odds (Polymarket),
Big Tech AI spending (SEC filings), the AI supply chain and theme baskets (prices), and tech events.

Free sources only. Every part is optional: if a source fails, the rest still publishes and the page says so.
"""
import csv
import datetime as dt
import io
import os
import re
import time
import xml.etree.ElementTree as ET

import ext
from common import BROWSER_UA, CURATED, DATA, cache_get, cache_put, get, iso, read_json, sec_get, today, write_json

# ---------------------------------------------------------------- news themes
THEMES = [
    ("models", "Models", r"\b(model|llm|gpt[- ]?\d|chatgpt|gemini|claude|llama|qwen|deepseek|grok|mistral|kimi|reasoning|benchmark|open[- ]source|open[- ]weight|chatbot|multimodal|agents?|agentic)\b"),
    ("chips", "Chips", r"\b(chips?|semiconductor|gpus?|tpus?|nvidia|tsmc|asml|hbm|foundry|fabs?|wafer|blackwell|rubin|lithography|export controls?|chipmaker)\b"),
    ("infra", "Data centers & power", r"\b(data ?cent(er|re)s?|hyperscalers?|capex|capital spending|gigawatts?|megawatts?|power grid|electricity|nuclear|cooling|stargate|compute)\b"),
    ("robots", "Robotics & autonomy", r"\b(robots?|robotics|humanoids?|self[- ]driving|autonomous|robotaxis?|drones?|optimus|waymo|figure ai|boston dynamics|unitree)\b"),
    ("work", "AI at work & jobs", r"\b(jobs?|layoffs?|laid off|workers?|workforce|replac\w+|hiring|automation|automate|productivity|adoption|enterprise|copilot|white[- ]collar|unemployment)\b"),
    ("money", "Deals & funding", r"\b(raises?|raised|funding|valuation|ipo|acquir\w+|acquisition|merger|invest(s|ment|ing)?|stake|deal|billion|trillion|bubble)\b"),
    ("rules", "Rules & politics", r"\b(regulat\w+|ban(s|ned)?|law|bill|act\b|antitrust|lawsuit|sues?|copyright|white house|congress|senate|eu\b|european commission|policy|sanctions?|export|china|tariffs?|national security)\b"),
    ("science", "Breakthroughs & science", r"\b(breakthrough|discover\w*|solv\w+|cure|drug discovery|protein|alphafold|math(ematic\w*)?|proof|scientists?|research(ers)?|study|fusion|materials?|weather forecast)\b"),
    ("quantum", "Quantum & space", r"\b(quantum|qubits?|satellites?|rockets?|spacex|starship|orbit|space ?craft|launch vehicle|lunar|moon|mars)\b"),
    ("launch", "Launches & events", r"\b(launch(es|ed)?|unveil\w*|announc\w+|introduc\w+|keynote|conference|ces\b|gtc\b|wwdc|i/o\b|demo|rolls? out|released?|debuts?|available)\b"),
]
THEME_NAME = {k: n for k, n, _ in THEMES}
TECH = re.compile(r"\b(ai|a\.i\.|artificial intelligence|machine learning|llms?|chatbots?|openai|anthropic|nvidia|chips?|chipmakers?|semiconductors?|"
                  r"gpus?|robots?|robotics|humanoids?|quantum|data ?cent(er|re)s?|self-driving|robotaxis?|autonomous|deepseek|gemini|chatgpt|claude|"
                  r"tech|technology|tsmc|asml|spacex|satellites?|software|cloud|hyperscalers?|cyber\w*|qwen|llama|grok|xai|copilot|agentic|agents?)\b", re.I)
Q_THEME = {}  # the search that found a headline hints its theme


def themes_of(text, q=None):
    out = [k for k, _, rx in THEMES if re.search(rx, text or "", re.I)]
    if q and Q_THEME.get(q) and Q_THEME[q] not in out:
        out.insert(0, Q_THEME[q])
    return out[:3] or ["other"]


SEARCHES = [  # (Google News query, theme it mostly feeds)
    ('"artificial intelligence" OR "AI model" OR "generative AI"', "models"),
    ('OpenAI OR Anthropic OR DeepSeek OR "Google Gemini" OR xAI OR "Meta AI"', "models"),
    ('"open source model" OR "open-weight" OR Qwen OR Llama OR Mistral', "models"),
    ('"AI chips" OR semiconductor OR Nvidia OR TSMC OR "export controls"', "chips"),
    ('"data center" AI power OR gigawatt OR hyperscaler capex', "infra"),
    ('humanoid robot OR robotics OR robotaxi OR "self-driving"', "robots"),
    ('"AI layoffs" OR "replaced by AI" OR "AI jobs" OR "AI agents" enterprise', "work"),
    ('AI startup raises OR valuation OR acquisition OR "AI bubble"', "money"),
    ('"AI regulation" OR "AI law" OR "AI Act" OR "chip ban"', "rules"),
    ('"AI breakthrough" OR "AI discovers" OR "AI solves" OR AlphaFold', "science"),
    ('"quantum computing" OR qubit OR SpaceX OR "satellite launch"', "quantum"),
    ('"China AI" OR Huawei chips OR "Chinese AI"', "rules"),
    ('tech conference keynote OR "product launch" AI OR unveils', "launch"),
]
FEEDS = [("https://techcrunch.com/category/artificial-intelligence/feed/", "TechCrunch"),
         ("https://www.theverge.com/rss/ai-artificial-intelligence/index.xml", "The Verge"),
         ("https://www.technologyreview.com/topic/artificial-intelligence/feed", "MIT Technology Review"),
         ("https://spectrum.ieee.org/feeds/topic/robotics.rss", "IEEE Spectrum"),
         ("https://spectrum.ieee.org/feeds/topic/semiconductors.rss", "IEEE Spectrum")]


def news(errors):
    fresh = []
    for q, th in SEARCHES:
        Q_THEME[q] = th
        try:
            for x in ext.gnews(q, days=2):
                x["q"] = q
                fresh.append(x)
        except Exception as e:
            errors[f"gnews:{th}"] = str(e)[:80]
    for url, pub in FEEDS:
        try:
            for x in ext.rss(url, pub_default=pub):
                x["pub"] = x["pub"] or pub
                fresh.append(x)
        except Exception as e:
            errors[f"rss:{pub}"] = str(e)[:80]
    # keep only headlines that are about tech (Google News search is loose)
    fresh = [x for x in fresh if TECH.search(x["title"])]
    store = [x for x in ext.news_store("ai_news", fresh) if TECH.search(x["title"])]
    for x in store:  # restore the query→theme hint for stored items
        if x.get("q"):
            Q_THEME.setdefault(x["q"], dict(SEARCHES).get(x["q"]))
    return ext.cluster(store, themes_of, keep_days=14, max_out=600)


# ---------------------------------------------------------------- who makes the models, and where
LAB = {  # OpenRouter / Hugging Face org -> (display name, country group)
    "openai": ("OpenAI", "US"), "anthropic": ("Anthropic", "US"), "google": ("Google", "US"), "meta-llama": ("Meta", "US"),
    "facebook": ("Meta", "US"), "x-ai": ("xAI", "US"), "xai-org": ("xAI", "US"), "microsoft": ("Microsoft", "US"), "amazon": ("Amazon", "US"),
    "amazon-fmr": ("Amazon", "US"), "nvidia": ("NVIDIA", "US"), "ibm-granite": ("IBM", "US"), "ibm": ("IBM", "US"),
    "perplexity": ("Perplexity", "US"), "allenai": ("Ai2", "US"), "nousresearch": ("Nous Research", "US"), "arcee-ai": ("Arcee", "US"),
    "liquid": ("Liquid AI", "US"), "liquidai": ("Liquid AI", "US"), "inception": ("Inception", "US"), "apple": ("Apple", "US"),
    "deepcogito": ("Deep Cogito", "US"), "salesforce": ("Salesforce", "US"), "databricks": ("Databricks", "US"), "snowflake": ("Snowflake", "US"),
    "reka": ("Reka", "US"), "inflection": ("Inflection", "US"), "openai-community": ("OpenAI", "US"), "unsloth": ("Unsloth", "US"),
    "huggingfacetb": ("Hugging Face", "US"), "stanford": ("Stanford", "US"), "black-forest-labs": ("Black Forest Labs", "Europe"),
    "deepseek": ("DeepSeek", "China"), "deepseek-ai": ("DeepSeek", "China"), "qwen": ("Alibaba Qwen", "China"), "alibaba": ("Alibaba", "China"),
    "alibaba-nlp": ("Alibaba", "China"), "moonshotai": ("Moonshot (Kimi)", "China"), "z-ai": ("Zhipu (GLM)", "China"), "zai-org": ("Zhipu (GLM)", "China"),
    "thudm": ("Zhipu (GLM)", "China"), "minimax": ("MiniMax", "China"), "minimaxai": ("MiniMax", "China"), "baidu": ("Baidu", "China"),
    "tencent": ("Tencent", "China"), "bytedance": ("ByteDance", "China"), "bytedance-seed": ("ByteDance", "China"), "stepfun-ai": ("StepFun", "China"),
    "stepfun": ("StepFun", "China"), "01-ai": ("01.AI", "China"), "kwaipilot": ("Kuaishou", "China"), "kwai-klear": ("Kuaishou", "China"),
    "meituan": ("Meituan", "China"), "meituan-longcat": ("Meituan", "China"), "xiaomi": ("Xiaomi", "China"), "xiaomimimo": ("Xiaomi", "China"),
    "inclusionai": ("Ant Group", "China"), "baichuan-inc": ("Baichuan", "China"), "internlm": ("Shanghai AI Lab", "China"),
    "opengvlab": ("Shanghai AI Lab", "China"), "rednote-hilab": ("RedNote", "China"), "openbmb": ("OpenBMB", "China"),
    "mistralai": ("Mistral", "Europe"), "mistral": ("Mistral", "Europe"), "aleph-alpha": ("Aleph Alpha", "Europe"),
    "stabilityai": ("Stability AI", "Europe"), "huggingface": ("Hugging Face", "US"), "lightricks": ("Lightricks", "Other"),
    "cohere": ("Cohere", "Other"), "coherelabs": ("Cohere", "Other"), "ai21": ("AI21", "Other"), "ai21labs": ("AI21", "Other"),
    "lgai-exaone": ("LG", "Other"), "naver-hyperclovax": ("Naver", "Other"), "sarvamai": ("Sarvam", "Other"), "tiiuae": ("TII", "Other"),
    "upstage": ("Upstage", "Other"), "sakanaai": ("Sakana", "Other"), "nexusflow": ("Nexusflow", "US"), "thinkingmachines": ("Thinking Machines", "US"), "ssi": ("Safe Superintelligence", "US"),
    "physical-intelligence": ("Physical Intelligence", "US"), "genmo": ("Genmo", "US"), "tencent-hunyuan": ("Tencent", "China"),
    "zhipuai": ("Zhipu (GLM)", "China"), "moonshot": ("Moonshot (Kimi)", "China"), "bytedance-research": ("ByteDance", "China"), "essentialai": ("Essential AI", "US"),
}
SKIP_LAB = {"openrouter", "stealth", "~", "switchpoint", "sao10k", "thedrummer", "gryphe", "neversleep", "anthracite-org", "alpindale",
            "undi95", "mancer", "cognitivecomputations", "eva-unit-01", "raifle", "aion-labs", "infermatic", "bartowski", "lmstudio-community",
            "mlx-community", "thebloke", "nothingiisreal", "featherless", "opengvlab-legacy"}


def lab_of(org):
    o = (org or "").lower().strip()
    if o in LAB:
        return LAB[o]
    return (org, "Other")


def openrouter(errors):
    j = get("https://openrouter.ai/api/v1/models", headers={"User-Agent": BROWSER_UA}, host_gap=0.5, timeout=40)
    seen, rows = set(), []
    for m in j.get("data", []):
        mid = m.get("id") or ""
        org = mid.split("/")[0].lower()
        if org in SKIP_LAB or org.startswith("~") or ":" in mid and mid.split(":")[1] in ("free", "extended", "beta", "nitro", "floor", "thinking", "online"):
            continue
        base = (m.get("canonical_slug") or mid).split(":")[0]
        if base in seen:
            continue
        seen.add(base)
        name, country = lab_of(org)
        pr = m.get("pricing") or {}
        try:
            pin, pout = float(pr.get("prompt") or 0) * 1e6, float(pr.get("completion") or 0) * 1e6
        except ValueError:
            pin = pout = None
        nm = (m.get("name") or mid)
        if ": " in nm:
            nm = nm.split(": ", 1)[1]
        rows.append({"id": mid, "name": nm, "lab": name, "country": country, "created": int(m.get("created") or 0),
                     "open": bool(m.get("is_open_weight") or m.get("hugging_face_id")), "in": round(pin, 3) if pin is not None else None,
                     "out": round(pout, 3) if pout is not None else None, "ctx": m.get("context_length"),
                     "mods": (m.get("architecture") or {}).get("input_modalities") or []})
    rows.sort(key=lambda r: -r["created"])
    now = time.time()
    recent = [r for r in rows if now - r["created"] < 75 * 86400 and r["lab"] != "Other" or now - r["created"] < 21 * 86400]
    # new models per month by country (last 12 months)
    months = {}
    for r in rows:
        d = dt.datetime.fromtimestamp(r["created"], dt.timezone.utc)
        if now - r["created"] > 370 * 86400:
            continue
        mk = f"{d.year}-{d.month:02d}"
        months.setdefault(mk, {"m": mk, "US": 0, "China": 0, "Europe": 0, "Other": 0})[r["country"]] += 1
    # newest model + its price for the big labs (the "price of AI" table)
    big = ["OpenAI", "Anthropic", "Google", "xAI", "Meta", "DeepSeek", "Alibaba Qwen", "Moonshot (Kimi)", "Zhipu (GLM)", "MiniMax", "Mistral", "Amazon", "NVIDIA"]
    flagship = []
    for lab in big:
        mine = [r for r in rows if r["lab"] == lab and r["in"] is not None and r["in"] > 0]
        if mine:
            top = max(mine[:8], key=lambda r: (r["out"] or 0))  # the priciest of its recent models = usually the flagship
            flagship.append({**{k: top[k] for k in ("name", "lab", "country", "in", "out", "created", "open")},
                             "models90": sum(1 for r in rows if r["lab"] == lab and now - r["created"] < 90 * 86400)})
    return {"recent": recent[:80], "months": sorted(months.values(), key=lambda x: x["m"]), "flagship": flagship, "total": len(rows),
            "by30": _count([r for r in rows if now - r["created"] < 30 * 86400]),
            "by90": _count([r for r in rows if now - r["created"] < 90 * 86400])}


def _count(rows):
    c = {"US": 0, "China": 0, "Europe": 0, "Other": 0}
    for r in rows:
        c[r["country"]] = c.get(r["country"], 0) + 1
    return c


EU = ("United Kingdom", "France", "Germany", "Switzerland", "Netherlands", "Sweden", "Finland", "Italy", "Spain", "Belgium", "Austria",
      "Denmark", "Norway", "Ireland", "Poland", "Czech", "Portugal", "Luxembourg", "Estonia")


def _cgroups(s):
    s = s or ""
    g = set()
    if "United States" in s:
        g.add("US")
    if "China" in s or "Hong Kong" in s:
        g.add("China")
    if any(x in s for x in EU):
        g.add("Europe")
    return g or {"Other"}


def epoch(errors):
    """Epoch AI's database of notable and large-scale models: who builds the frontier, by country."""
    out = {}
    cached = cache_get("ai_epoch", {}) or {}
    if cached.get("day") == today().isoformat():
        return cached.get("data")
    for key, url in (("notable", "https://epoch.ai/data/notable_ai_models.csv"), ("large", "https://epoch.ai/data/large_scale_ai_models.csv")):
        try:
            txt = get(url, headers={"User-Agent": BROWSER_UA}, as_json=False, host_gap=1, timeout=60)
            rows = list(csv.DictReader(io.StringIO(txt)))
        except Exception as e:
            errors[f"epoch:{key}"] = str(e)[:80]
            continue
        years = {}
        recent = []
        for r in rows:
            d = (r.get("Publication date") or "")[:10]
            if len(d) < 4 or not d[:4].isdigit():
                continue
            y = int(d[:4])
            groups = _cgroups(r.get("Country (of organization)"))
            if y >= 2016:
                yy = years.setdefault(y, {"y": y, "US": 0, "China": 0, "Europe": 0, "Other": 0})
                for g in groups:
                    yy[g] += 1
            if d >= (today() - dt.timedelta(days=400)).isoformat():
                try:
                    flop = float(r.get("Training compute (FLOP)") or 0) or None
                except ValueError:
                    flop = None
                recent.append({"model": r.get("Model"), "org": (r.get("Organization") or "")[:60], "date": d, "groups": sorted(groups),
                               "flop": flop, "access": (r.get("Model accessibility") or "")[:40],
                               "frontier": str(r.get("Frontier model") or "").strip().lower() in ("true", "1", "yes")})
        recent.sort(key=lambda r: r["date"], reverse=True)
        last12 = {"US": 0, "China": 0, "Europe": 0, "Other": 0}
        for r in recent:
            if r["date"] >= (today() - dt.timedelta(days=365)).isoformat():
                for g in r["groups"]:
                    last12[g] += 1
        out[key] = {"years": sorted(years.values(), key=lambda x: x["y"]), "recent": recent[:40], "last12": last12}
    if out:
        cache_put("ai_epoch", {"day": today().isoformat(), "data": out})
    return out or cached.get("data")


def hf(errors):
    j = get("https://huggingface.co/api/models", params={"sort": "trendingScore", "limit": 60}, headers={"User-Agent": BROWSER_UA}, host_gap=0.5)
    out = []
    for m in j:
        org = (m.get("id") or "/").split("/")[0]
        base = next((t.split(":")[-1] for t in m.get("tags", []) if t.startswith("base_model:")), None)
        lab, country = lab_of(org)
        if country == "Other" and base:
            lab2, c2 = lab_of(base.split("/")[0])
            if c2 != "Other":
                lab, country = f"{lab} (based on {lab2})", c2
        out.append({"id": m.get("id"), "lab": lab, "country": country, "likes": m.get("likes"), "downloads": m.get("downloads"),
                    "trend": m.get("trendingScore"), "created": (m.get("createdAt") or "")[:10], "task": m.get("pipeline_tag"),
                    "license": next((t.split(":")[1] for t in m.get("tags", []) if t.startswith("license:")), None)})
    return {"trending": out, "by": _count(out[:50])}


def hackernews(errors):
    since = int(time.time() - 3 * 86400)
    j = get("https://hn.algolia.com/api/v1/search", params={"tags": "story", "numericFilters": f"created_at_i>{since},points>120", "hitsPerPage": 80},
            headers={"User-Agent": BROWSER_UA}, host_gap=0.3)
    rows = []
    for h in j.get("hits", []):
        t = h.get("title") or ""
        rows.append({"title": t, "url": h.get("url") or f"https://news.ycombinator.com/item?id={h.get('objectID')}",
                     "hn": f"https://news.ycombinator.com/item?id={h.get('objectID')}", "points": h.get("points"),
                     "comments": h.get("num_comments"), "ts": h.get("created_at_i"), "themes": themes_of(t),
                     "tickers": ext.tickers_in(t)[0]})
    rows.sort(key=lambda r: -(r["points"] or 0))
    return rows[:40]


def github(errors):
    since = (today() - dt.timedelta(days=30)).isoformat()
    tok = os.environ.get("GITHUB_TOKEN", "")
    hdr = {"Accept": "application/vnd.github+json", "User-Agent": "alfred-terminal"}
    if tok:
        hdr["Authorization"] = f"Bearer {tok}"
    j = get("https://api.github.com/search/repositories", params={"q": f"created:>{since} stars:>300", "sort": "stars", "order": "desc", "per_page": 30},
            headers=hdr, host_gap=2)
    return [{"name": r["full_name"], "url": r["html_url"], "stars": r["stargazers_count"], "desc": (r.get("description") or "")[:160],
             "lang": r.get("language"), "created": (r.get("created_at") or "")[:10], "topics": (r.get("topics") or [])[:5]}
            for r in j.get("items", [])]


def arxiv(errors, weeks=12, max_new=4):
    """Papers submitted per week: AI + machine learning, and robotics. Past weeks are cached."""
    store = cache_get("ai_arxiv", {}) or {}
    mon = today() - dt.timedelta(days=today().weekday())
    new = 0
    for k in range(weeks):
        if new >= max_new:
            break
        a = mon - dt.timedelta(days=7 * (k + 1))
        key = a.isoformat()
        if key in store:
            continue
        b = a + dt.timedelta(days=6)
        rng = f"submittedDate:[{a:%Y%m%d}0000 TO {b:%Y%m%d}2359]"
        row = {}
        for nm, q in (("ai", "(cat:cs.AI OR cat:cs.LG OR cat:cs.CL)"), ("robots", "cat:cs.RO")):
            try:
                x = get("http://export.arxiv.org/api/query", params={"search_query": f"{q} AND {rng}", "max_results": 1},
                        headers={"User-Agent": "AlfredTerminal/1.0 (personal research)"}, host_gap=4, as_json=False, timeout=60, tries=2)
                m = re.search(r"totalResults[^>]*>(\d+)<", x)
                row[nm] = int(m.group(1)) if m else None
            except Exception as e:
                errors["arxiv"] = str(e)[:80]
                return [{"w": k2, **v} for k2, v in sorted(store.items())][-weeks:]
        new += 1
        if all(v for v in row.values()):
            store[key] = row
    cache_put("ai_arxiv", store)
    return [{"w": k, **v} for k, v in sorted(store.items())][-weeks:]


HYPE = [("ChatGPT", "ChatGPT"), ("Claude_(language_model)", "Claude"), ("Gemini_(language_model)", "Gemini"), ("DeepSeek", "DeepSeek"),
        ("Grok_(chatbot)", "Grok"), ("Large_language_model", "Large language models"), ("Artificial_general_intelligence", "AGI"),
        ("AI_bubble", "AI bubble"), ("Vibe_coding", "Vibe coding"), ("Humanoid_robot", "Humanoid robots"), ("Optimus_(robot)", "Tesla Optimus"),
        ("Waymo", "Waymo"), ("Quantum_computing", "Quantum computing"), ("Nvidia", "Nvidia"), ("OpenAI", "OpenAI"), ("Anthropic", "Anthropic"),
        ("Small_modular_reactor", "Small nuclear reactors"), ("Data_center", "Data centers"), ("Technological_unemployment", "AI and jobs")]


def hype(errors):
    out = []
    for art, label in HYPE:
        try:
            v = ext.wiki_views(art)
            if v:
                out.append({"label": label, "article": art, **v, "series": v["series"][-90:]})
        except Exception as e:
            errors[f"wiki:{label}"] = str(e)[:60]
    out.sort(key=lambda x: -x["ratio"])
    return out


# ---------------------------------------------------------------- AI spending (SEC filings)
CAPEX = [("MSFT", "Microsoft"), ("AMZN", "Amazon"), ("GOOGL", "Alphabet"), ("META", "Meta"), ("ORCL", "Oracle")]
CAPEX_TAGS = ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"]


def _quarters(facts):
    """10-Q cash-flow numbers are year-to-date: turn them into single quarters."""
    by_start = {}
    for f in facts:
        if f.get("form") not in ("10-Q", "10-K", "10-Q/A", "10-K/A") or not f.get("start"):
            continue
        by_start.setdefault(f["start"], {})[f["end"]] = f["val"]
    q = {}
    for start, ends in by_start.items():
        prev_end, prev_val = start, 0
        for end in sorted(ends):
            days = (dt.date.fromisoformat(end) - dt.date.fromisoformat(prev_end)).days
            if 75 <= days <= 100 or (prev_end == start and 75 <= days <= 100):
                q[end] = ends[end] - prev_val
            prev_end, prev_val = end, ends[end]
    return sorted(q.items())


def capex(errors):
    cik = cache_get("cik_map", {}) or {}
    out = []
    for t, name in CAPEX:
        c = cik.get(t) or cik.get(t.replace(".", "-"))
        if not c:
            errors[f"capex:{t}"] = "no CIK"
            continue
        best = []
        for tag in CAPEX_TAGS:
            try:
                j = sec_get(f"https://data.sec.gov/api/xbrl/companyconcept/CIK{int(c):010d}/us-gaap/{tag}.json")
                qs = _quarters(j.get("units", {}).get("USD", []))
                if qs and (not best or qs[-1][0] > best[-1][0]):
                    best = qs
            except Exception:
                continue
        if best:
            out.append({"t": t, "name": name, "q": [[e, round(v / 1e9, 2)] for e, v in best[-12:]]})
        else:
            errors[f"capex:{t}"] = "no data"
    return out


# ---------------------------------------------------------------- the AI supply chain and theme baskets
CHAIN = [
    ("tools", "Chip machines", "Make the machines that print chips", ["ASML", "AMAT", "LRCX"]),
    ("foundry", "Chip factories", "Manufacture chips for others", ["TSM", "INTC"]),
    ("chips", "AI chips & memory", "Design the AI chips and memory", ["NVDA", "AMD", "AVGO", "MU", "ARM"]),
    ("servers", "Servers & networks", "Build the computers and cables", ["SMCI", "DELL", "ANET"]),
    ("cloud", "Clouds", "Rent AI computing to everyone", ["MSFT", "AMZN", "GOOGL", "ORCL", "META", "CRWV"]),
    ("power", "Power", "Supply the electricity", ["CEG", "VST", "SMR", "GEV"]),
    ("apps", "AI software", "Sell AI to businesses", ["PLTR", "CRM", "NOW", "ADBE"]),
]
BASKETS = [
    ("chips", "AI chips", ["NVDA", "AMD", "AVGO", "MU", "TSM", "ASML"], "SMH"),
    ("software", "AI software", ["MSFT", "GOOGL", "META", "PLTR", "ORCL", "CRM", "NOW"], "IGV"),
    ("robots", "Robotics & autonomy", ["TSLA", "ISRG", "SYM", "TER", "ROK"], "BOTZ"),
    ("quantum", "Quantum", ["IONQ", "RGTI", "QBTS"], "QTUM"),
    ("power", "Power for AI", ["CEG", "VST", "SMR", "GEV", "OKLO"], "URA"),
    ("space", "Space", ["RKLB", "ASTS", "LUNR"], "UFO"),
    ("cyber", "Cybersecurity", ["CRWD", "PANW", "ZS", "FTNT"], "CIBR"),
    ("china", "China tech", ["BABA", "BIDU", "PDD", "JD"], "KWEB"),
]
NAMES = {"ASML": "ASML", "AMAT": "Applied Materials", "LRCX": "Lam Research", "TSM": "TSMC", "INTC": "Intel", "ARM": "Arm", "SMCI": "Super Micro",
         "DELL": "Dell", "ANET": "Arista", "CRWV": "CoreWeave", "GEV": "GE Vernova", "CRM": "Salesforce", "NOW": "ServiceNow", "ADBE": "Adobe",
         "ISRG": "Intuitive Surgical", "SYM": "Symbotic", "TER": "Teradyne", "ROK": "Rockwell", "RGTI": "Rigetti", "QBTS": "D-Wave", "OKLO": "Oklo",
         "LUNR": "Intuitive Machines", "CRWD": "CrowdStrike", "PANW": "Palo Alto", "ZS": "Zscaler", "FTNT": "Fortinet", "BABA": "Alibaba",
         "BIDU": "Baidu", "PDD": "PDD (Temu)", "JD": "JD.com", "SMH": "Chip ETF", "IGV": "Software ETF", "BOTZ": "Robotics ETF", "QTUM": "Quantum ETF",
         "URA": "Uranium ETF", "UFO": "Space ETF", "CIBR": "Cyber ETF", "KWEB": "China internet ETF", "SPY": "S&P 500", "QQQ": "Nasdaq 100"}


def market(errors):
    from config import WATCHLIST
    wl = {t: n for t, n, _ in WATCHLIST}
    syms = sorted({s for _, _, _, ss in CHAIN for s in ss} | {s for _, _, ss, e in BASKETS for s in ss + [e]} | {"SPY", "QQQ"})
    px, errs = ext.closes(syms)
    errors.update({f"px:{k}": v for k, v in list(errs.items())[:10]})
    P = {s: ext.perf(c) for s, c in px.items()}
    nm = lambda s: wl.get(s) or NAMES.get(s, s)
    chain = [{"k": k, "name": n, "what": w, "names": [{"t": s, "name": nm(s), "mine": s in wl, **(P.get(s) or {})} for s in ss if P.get(s)]}
             for k, n, w, ss in CHAIN]
    spy = P.get("SPY") or {}
    baskets = []
    for k, n, ss, etf in BASKETS:
        got = [s for s in ss if P.get(s)]
        if not got:
            continue
        avg = lambda key: round(sum(P[s][key] for s in got if P[s].get(key) is not None) / max(1, sum(1 for s in got if P[s].get(key) is not None)), 2)
        # an equal-weight line: each name rebased to 100 six months ago, then averaged
        L = min(len(P[s]["spark"]) for s in got)
        line = [round(sum(P[s]["spark"][-L:][i] / P[s]["spark"][-L:][0] * 100 for s in got) / len(got), 2) for i in range(L)] if L > 2 else []
        b = {"k": k, "name": n, "etf": etf, "etfPerf": P.get(etf), "names": [{"t": s, "name": nm(s), "mine": s in wl, **P[s]} for s in got],
             "line": line, **{key: avg(key) for key in ("d1", "w1", "m1", "m3", "ytd", "y1")}}
        b["vsSpy"] = {key: round((b[key] or 0) - (spy.get(key) or 0), 2) for key in ("d1", "w1", "m1", "ytd")}
        baskets.append(b)
    return {"chain": chain, "baskets": baskets, "spy": spy, "qqq": P.get("QQQ")}


# ---------------------------------------------------------------- events (curated, dates checked by hand)
def events():
    ev = read_json(CURATED / "world_events.json", {}) or {}
    t0 = today().isoformat()
    return sorted([e for e in ev.get("events", []) if e.get("area") == "tech" and (e.get("end") or e["date"]) >= t0], key=lambda e: e["date"])


def run(mode="daily"):
    errors = {}
    prev = read_json(DATA / "aitech.json", {}) or {}
    out = {"generated": iso(), "themes": [{"k": k, "name": n} for k, n, _ in THEMES]}
    parts = [("news", news), ("odds", lambda e: ext.polymarket("ai", 14))]
    if mode in ("daily", "weekly") or not prev.get("models"):
        parts += [("models", openrouter), ("epoch", epoch), ("open", hf), ("hn", hackernews), ("github", github), ("hype", hype),
                  ("capex", capex), ("market", market), ("research", arxiv)]
    else:
        parts += [("hn", hackernews)]
    status = {}
    for key, fn in parts:
        t0 = time.time()
        try:
            out[key] = fn(errors)
            status[key] = {"ok": iso(), "s": round(time.time() - t0, 1)}
        except Exception as e:
            errors[key] = str(e)[:120]
            status[key] = {"err": str(e)[:120]}
    for key in ("news", "odds", "models", "epoch", "open", "hn", "github", "hype", "capex", "market", "research"):
        if key not in out and key in prev:  # keep the last good copy, marked with its age
            out[key] = prev[key]
            status.setdefault(key, {})["kept"] = (prev.get("status", {}).get(key) or {}).get("ok") or prev.get("generated")
    out["events"] = events()
    out["status"] = {**(prev.get("status") or {}), **status}
    write_json(DATA / "aitech.json", out)
    return errors
