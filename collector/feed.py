"""Turns the raw sources into two site files:

  data/feed.json      WHAT HAPPENED: one timeline of news, economic releases, earnings, SEC filings, insider and
                      Congress trades and robot alerts. Each item says where it came from, how reliable it is,
                      who it affects, how it compares with before and how the market reacted.
  data/calendar.json  WHAT'S COMING: scheduled events (certain), expected and possible events (with a chance and the
                      reason for it), estimates vs previous, and what usually happens on such days (measured on
                      5 years of prices).

Only facts and measured base rates; nothing here is a prediction.
"""
import datetime as dt
import hashlib
import json
import re
from zoneinfo import ZoneInfo

from common import DATA, cache_get, now_utc, read_json, safe_name, today, write_json
from config import FOMC_DAYS, WATCHLIST

NY = ZoneInfo("America/New_York")
TICKERS = [t for t, _, _ in WATCHLIST]
NAME = {t: n for t, n, _ in WATCHLIST}
GROUP = {t: g for t, _, g in WATCHLIST}
FEED_DAYS = 30
CAL_DAYS = 45

# Past FOMC decision days (for "what usually happens on Fed days"). Source: federalreserve.gov meeting calendars.
FOMC_PAST = ["2021-01-27", "2021-03-17", "2021-04-28", "2021-06-16", "2021-07-28", "2021-09-22", "2021-11-03", "2021-12-15",
             "2022-01-26", "2022-03-16", "2022-05-04", "2022-06-15", "2022-07-27", "2022-09-21", "2022-11-02", "2022-12-14",
             "2023-02-01", "2023-03-22", "2023-05-03", "2023-06-14", "2023-07-26", "2023-09-20", "2023-11-01", "2023-12-13",
             "2024-01-31", "2024-03-20", "2024-05-01", "2024-06-12", "2024-07-31", "2024-09-18", "2024-11-07", "2024-12-18",
             "2025-01-29", "2025-03-19", "2025-05-07", "2025-06-18", "2025-07-30", "2025-09-17", "2025-10-29", "2025-12-10"] + FOMC_DAYS

# NYSE closed days and 1 PM early closes (nyse.com holiday calendar)
HOLIDAYS = {"2026-11-26": "closed", "2026-11-27": "early", "2026-12-24": "early", "2026-12-25": "closed", "2027-01-01": "closed",
            "2027-01-18": "closed", "2027-02-15": "closed", "2027-03-26": "closed", "2027-05-31": "closed", "2027-06-18": "closed",
            "2027-07-05": "closed", "2027-09-06": "closed", "2027-11-25": "closed", "2027-11-26": "early"}
HOLIDAY_NAME = {"2026-11-26": "Thanksgiving", "2026-11-27": "Day after Thanksgiving", "2026-12-24": "Christmas Eve", "2026-12-25": "Christmas",
                "2027-01-01": "New Year's Day", "2027-01-18": "Martin Luther King Jr. Day", "2027-02-15": "Presidents' Day",
                "2027-03-26": "Good Friday", "2027-05-31": "Memorial Day", "2027-06-18": "Juneteenth (observed)",
                "2027-07-05": "Independence Day (observed)", "2027-09-06": "Labor Day", "2027-11-25": "Thanksgiving",
                "2027-11-26": "Day after Thanksgiving"}
# clock changes that move the New York - Spain time gap
CLOCKS = {"2027-03-14": "US clocks go forward: until 28 Mar New York is only 5 hours behind Spain (the open is at 14:30 Spain time)",
          "2027-03-28": "Spain's clocks go forward: New York is 6 hours behind again (the open is back at 15:30 Spain time)",
          "2027-10-31": "Spain's clocks go back: until 7 Nov New York is only 5 hours behind Spain (the open is at 14:30 Spain time)",
          "2027-11-07": "US clocks go back: New York is 6 hours behind again (the open is back at 15:30 Spain time)"}

# ---------------------------------------------------------------- source reliability
OFFICIAL_PUB = {"business wire", "businesswire", "pr newswire", "prnewswire", "globenewswire", "globe newswire", "accesswire", "newsfile",
                "sec", "u.s. securities and exchange commission", "federal reserve", "bls", "bea", "census bureau"}
MAJOR_PUB = {"reuters", "bloomberg", "bloomberg.com", "associated press", "ap news", "ap", "the wall street journal", "wsj", "wall street journal",
             "financial times", "ft", "cnbc", "barron's", "barrons", "marketwatch", "the new york times", "new york times", "axios", "politico",
             "the washington post", "washington post", "dow jones", "fortune", "the economist", "cnn", "cnn business", "bbc", "the information",
             "nikkei asia", "semafor", "fox business", "business insider", "the guardian", "los angeles times", "fierce biotech",
             "fiercebiotech", "stat", "stat news", "endpoints news", "the verge", "techcrunch", "defense news", "breaking defense", "spacenews",
             "american banker", "s&p global", "investing.com"}
ANALYSIS_PUB = {"the motley fool", "motley fool", "seeking alpha", "seekingalpha", "zacks", "zacks investment research", "benzinga", "investorplace",
                "24/7 wall st.", "24/7 wall st", "tipranks", "simply wall st", "simply wall st.", "chartmill", "fintel", "gurufocus", "insider monkey",
                "marketbeat", "nasdaq", "thestreet", "forbes", "kiplinger", "investor's business daily", "investopedia", "barchart", "rttnews",
                "the globe and mail", "finbold", "quiver quantitative", "stocktwits", "investors business daily", "gobankingrates", "msn",
                "invezz", "ainvest", "stock titan", "benzinga india", "proactive investors", "247wallst", "the street", "trefis", "validea"}
# sites that mostly republish other outlets' stories or user posts: the original writer is not clear
AGGREGATOR_PUB = {"yahoo finance", "yahoo! finance canada", "yahoo finance uk", "yahoo finance australia", "yahoo finance singapore", "yahoo", "msn",
                  "tradingview", "moomoo", "biggo finance", "pluang", "tikr.com", "ad hoc news", "tradingkey", "marketscreener", "finviz",
                  "investing.com india", "head topics", "newsbreak", "ground news", "shattered.io", "crypto briefing", "inkl", "flipboard"}
RUMOR = re.compile(r"\b(reportedly|people familiar|familiar with the matter|sources (?:say|said|tell)|according to (?:people|sources|a person)|"
                   r"in talks|in advanced talks|weighs|weighing|considering|considers|explores|exploring|said to (?:be|consider|plan)|rumou?r|"
                   r"could announce|is said to|mulls|mulling)\b", re.I)
OPINION = re.compile(r"(\?\s*$|\b(should you|is it time|buy now|best (?:stock|ai stock|dividend)|stocks? to buy|here'?s why|here'?s what|here'?s how|"
                     r"i'?d|i would|i'?m buying|my top|prediction:|could soar|could double|millionaire|billionaire|cramer|top pick|too late|"
                     r"don'?t miss|no-brainer|smartest|forever|retire|passive income|what to expect|what investors|things to know|"
                     r"should investors|worth buying|time to buy|bull case|bear case|undervalued|overvalued|is .* a buy)\b)", re.I)
TOPICS = [("earnings", r"\b(earnings|results|quarter|q[1-4]\b|revenue|eps|guidance|outlook|forecast|profit)\b"),
          ("deal", r"\b(acquire|acquisition|merger|merge|buyout|takeover|to buy|deal|stake|spin[- ]?off|divest)\b"),
          ("legal", r"\b(sec\b|doj|ftc|lawsuit|sued|sues|probe|investigation|antitrust|subpoena|fine[sd]?\b|settle|court|regulator|ban|export|sanction|tariff|congress|senate|testimony)\b"),
          ("analyst", r"\b(upgrade|downgrade|price target|initiat|outperform|underperform|overweight|underweight|rating)\b"),
          ("product", r"\b(launch|unveil|announce[sd]? new|approval|approved|fda|trial|data|contract|award|partnership|partner|order)\b"),
          ("people", r"\b(ceo|cfo|chief|resign|steps down|appoint|names .* (?:ceo|chief)|board|director|chairman|founder)\b")]
MACRO = re.compile(r"\b(fed|fomc|powell|rates?|inflation|cpi|pce|jobs|payrolls|unemployment|tariffs?|treasur|yields?|bonds?|oil|opec|recession|gdp|"
                   r"stocks|wall street|s&p|nasdaq|dow|futures|dollar|china|trade war|shutdown|debt|earnings|ai\b|chips?|semiconductor)", re.I)
TOPIC_LABEL = {"earnings": "Earnings & outlook", "deal": "Deal / M&A", "legal": "Legal & regulation", "analyst": "Analyst view",
               "product": "Product & business", "people": "Management", "market": "Market", "other": "Company news"}
STOP = set("""the a an and or of to in on for with at by from as is are was were be been it its this that these those after before over
under into about amid than more most new news says said say will would can could may might just still also now today week year stock stocks
shares share inc corp company companies co ltd plc nyse nasdaq update report reports""".split())


def _norm_pub(p):
    return (p or "").strip().lower().replace("the ", "the ", 1)


def trust(pub, title, via=None):
    """-> (level, why, tier). Levels: official, reliable, unconfirmed, opinion, unverified."""
    p = _norm_pub(pub)
    if LAWFIRM.search(title or ""):
        return "unverified", "Advert from a law firm looking for clients for a lawsuit. It means a lawsuit exists or is being prepared, not that the claims are proven.", "aggregator"
    tier = ("official" if p in OFFICIAL_PUB else "major" if p in MAJOR_PUB else "analysis" if p in ANALYSIS_PUB
            else "aggregator" if p in AGGREGATOR_PUB else "unknown")
    if RUMOR.search(title or ""):
        return "unconfirmed", "Relies on unnamed sources or describes plans that are not decided yet. Not confirmed by the company.", tier
    if tier == "official":
        return "official", "Published by the company itself (press release wire) or an official body.", tier
    if OPINION.search(title or ""):
        return "opinion", "Opinion or analysis piece. It gives a view, not new facts.", tier
    if tier == "major":
        return "reliable", f"{pub} is a major newsroom with editors and fact-checking.", tier
    if tier == "analysis":
        return "opinion", f"{pub} mainly publishes analysis and commentary for investors.", tier
    if p == "yahoo":
        return "unverified", "Came through Yahoo Finance's feed without the original publisher's name. Check before acting on it.", tier
    if tier == "aggregator":
        return "unverified", f"{pub} mostly republishes stories from other sites, so the original writer is not clear. Check before acting on it.", tier
    return "unverified", f"Smaller or unknown publisher ({pub or 'not given'}). Check before acting on it.", tier


LAWFIRM = re.compile(r"\b(law firm|class action (lawsuit )?(filed|deadline|reminder)|filing of a (securities )?class action|investors? (who|that) (lost|suffered)|shareholder alert|investor alert|deadline alert|lead plaintiff|"
                     r"rosen law|pomerantz|levi & korsinsky|bragar|faruqi|glancy|bronstein|kessler topaz|schall law|gross law|frank r\. cruz|"
                     r"robbins geller|kirby mcinerney|portnoy|block & leviton|johnson fistel|halper sadeh|bernstein liebhard|hagens berman|"
                     r"securities fraud (lawsuit|investigation)|encourages .* investors|reminds .* investors)\b", re.I)
TRUST_RANK = {"official": 5, "reliable": 4, "unconfirmed": 2, "unverified": 1, "opinion": 0}


def _words(s):
    return {w for w in re.findall(r"[a-z0-9$%]+", (s or "").lower()) if len(w) > 2 and w not in STOP}


def _jacc(a, b):
    return len(a & b) / max(1, len(a | b))


def _topic(title):
    for k, rx in TOPICS:
        if re.search(rx, title or "", re.I):
            return k
    return "other"


ALIAS = {"NVDA": ["nvidia"], "MSFT": ["microsoft"], "AAPL": ["apple", "iphone"], "GOOGL": ["alphabet", "google", "waymo", "youtube"],
         "META": ["meta platforms", "facebook", "instagram", "zuckerberg"], "AMZN": ["amazon", "aws"], "TSLA": ["tesla"], "PLTR": ["palantir"],
         "AMD": ["amd"], "AVGO": ["broadcom"], "ORCL": ["oracle"], "MU": ["micron"], "SMCI": ["super micro", "supermicro"], "IONQ": ["ionq"],
         "SOUN": ["soundhound"], "CEG": ["constellation energy"], "VST": ["vistra"], "SMR": ["nuscale"], "XOM": ["exxon"], "LLY": ["eli lilly", "lilly"],
         "AMGN": ["amgen"], "VRTX": ["vertex pharma"], "REGN": ["regeneron"], "MRNA": ["moderna"], "BEAM": ["beam therapeutics"],
         "VKTX": ["viking therapeutics"], "HIMS": ["hims & hers", "hims and hers"], "LMT": ["lockheed"], "RKLB": ["rocket lab"],
         "ASTS": ["ast spacemobile"], "JPM": ["jpmorgan", "jp morgan"], "BRK.B": ["berkshire"], "PGR": ["progressive corp", "progressive insurance"],
         "WMT": ["walmart"], "KO": ["coca-cola", "coca cola"], "PG": ["procter"], "MCD": ["mcdonald"], "UNH": ["unitedhealth"],
         "NEM": ["newmont"], "UNP": ["union pacific"]}


def mentioned(text):
    low = f" {(text or '').lower()} "
    out = []
    for t in TICKERS:
        if re.search(rf"\b{re.escape(t.lower().replace('.b', ''))}\b", low) and len(t) > 2 and t not in ("AMD",):
            out.append(t)
            continue
        if any(a in low for a in ALIAS.get(t, [])):
            out.append(t)
    return out


# ---------------------------------------------------------------- prices: reactions and base rates
class Px:
    def __init__(self, bars):
        self.d = {}
        for t, b in bars.items():
            rows = [x for x in (b or []) if x and x[4]]
            self.d[t] = rows
        self.idx = {t: {x[0]: i for i, x in enumerate(rows)} for t, rows in self.d.items()}
        self.intra = {}

    def day(self, t, date):
        i = self.idx.get(t, {}).get(date)
        return (self.d[t][i], self.d[t][i - 1] if i else None) if i is not None else (None, None)

    def ret(self, t, date):
        cur, prev = self.day(t, date)
        return (cur[4] / prev[4] - 1) * 100 if cur and prev and prev[4] else None

    def next_date(self, t, date):
        for x in self.d.get(t, []):
            if x[0] > date:
                return x[0]
        return None

    def intraday(self, t):
        if t not in self.intra:
            self.intra[t] = read_json(DATA / "intraday" / f"{safe_name(t)}.json", []) or []
        return self.intra[t]

    def last(self, t):
        ib = self.intraday(t)
        d = self.d.get(t) or []
        li = ib[-1] if ib else None
        if li and (not d or dt.datetime.fromtimestamp(li[0], dt.timezone.utc).date().isoformat() >= d[-1][0]):
            return li[4], li[0]
        return (d[-1][4], None) if d else (None, None)

    def since(self, t, ts):
        """% move from the price at the moment ts (the last trade before it, pre/after-hours included) to the latest price.
        None when nothing has traded since."""
        if not t or ts is None:
            return None
        ib = self.intraday(t)
        p0 = None
        if ib and ib[0][0] <= ts:
            if ts >= ib[-1][0] + 300:
                return None  # no trading since (night, weekend)
            p0 = next((x[4] for x in reversed(ib) if x[0] <= ts), None)
        if p0 is None:
            date = dt.datetime.fromtimestamp(ts, NY).date().isoformat()
            rows = self.d.get(t) or []
            prev = [x for x in rows if x[0] < date] if dt.datetime.fromtimestamp(ts, NY).hour < 16 else [x for x in rows if x[0] <= date]
            if not prev or prev[-1] is rows[-1] and not ib:
                return None
            p0 = prev[-1][4]
        p1, _ = self.last(t)
        return round((p1 / p0 - 1) * 100, 2) if p0 and p1 else None


def base_rate(px, dates, t="SPY"):
    rows = px.d.get(t) or []
    if len(rows) < 60:
        return None
    allr = [abs(rows[i][4] / rows[i - 1][4] - 1) * 100 for i in range(1, len(rows))]
    ds = [px.ret(t, d) for d in dates]
    ds = [x for x in ds if x is not None]
    if len(ds) < 4:
        return None
    a = [abs(x) for x in ds]
    return {"n": len(ds), "avgAbs": round(sum(a) / len(a), 2), "normalAbs": round(sum(allr) / len(allr), 2),
            "bigPct": round(sum(1 for x in a if x >= 1) / len(a) * 100), "normalBigPct": round(sum(1 for x in allr if x >= 1) / len(allr) * 100),
            "upPct": round(sum(1 for x in ds if x > 0) / len(ds) * 100), "since": min(dates) if dates else None}


def sensitivity(px, dates, n=5):
    out = []
    for t in TICKERS:
        rows = px.d.get(t) or []
        if len(rows) < 250:
            continue
        allr = [abs(rows[i][4] / rows[i - 1][4] - 1) * 100 for i in range(1, len(rows))]
        ds = [abs(x) for x in (px.ret(t, d) for d in dates) if x is not None]
        if len(ds) < 6:
            continue
        norm = sum(allr) / len(allr)
        out.append({"t": t, "avgAbs": round(sum(ds) / len(ds), 2), "ratio": round((sum(ds) / len(ds)) / norm, 2)})
    return sorted(out, key=lambda x: -x["ratio"])[:n]


# ---------------------------------------------------------------- economic events
ECON = [  # regex on the event name -> key, FRED release for history, impact, plain words, how to read a surprise
    (r"\bcore cpi\b|\bcpi\b", "cpi", 10, "high", "Consumer prices (inflation). Hotter than expected usually means rates stay high for longer, which tends to hurt growth and tech stocks; cooler usually helps.", "up_hawkish"),
    (r"nonfarm payrolls|non-farm", "nfp", 50, "high", "Jobs added last month. A big surprise either way moves everything: too strong can mean higher rates, too weak means recession worries.", "up_strong"),
    (r"unemployment rate", "unemp", 50, "high", "Share of people looking for work who can't find it. Rising unemployment is a recession warning; the Fed may cut rates sooner.", "up_weak"),
    (r"average hourly earnings", "wages", 50, "med", "Wage growth. Fast wage growth can keep inflation high.", "up_hawkish"),
    (r"\bgdp\b", "gdp", 53, "high", "Size of the economy's growth. A big miss raises recession fears.", "up_strong"),
    (r"core pce|\bpce\b", "pce", 54, "high", "The Fed's favourite inflation gauge. Hotter than expected is usually bad for stocks.", "up_hawkish"),
    (r"personal (income|spending)", "income", 54, "med", "How much Americans earn and spend. Consumers are about two thirds of the economy.", "up_strong"),
    (r"\bppi\b", "ppi", 46, "med", "Prices businesses pay and charge. An early hint for consumer inflation.", "up_hawkish"),
    (r"retail sales|retail control", "retail", 9, "high", "Spending in shops and online. Strong spending = healthy economy (good for Walmart, Amazon, McDonald's...).", "up_strong"),
    (r"initial jobless claims", "claims", 180, "med", "New unemployment claims last week. A jump means the job market is cracking.", "up_weak"),
    (r"continuing jobless claims", "claims2", 180, "low", "People still on unemployment benefits.", "up_weak"),
    (r"jolts", "jolts", 192, "med", "Job openings. Fewer openings = cooling job market.", "up_strong"),
    (r"michigan", "umich", 91, "med", "How confident consumers feel, plus their inflation expectations.", "up_strong"),
    (r"ism (manufacturing|non-manufacturing|services)|ism .*pmi", "ism", None, "high", "Survey of purchasing managers: above 50 = growing, below 50 = shrinking.", "up_strong"),
    (r"\bpmi\b", "pmi", None, "low", "Business activity survey: above 50 = growing.", "up_strong"),
    (r"adp", "adp", None, "med", "Private payroll estimate from ADP: a preview of the official jobs report.", "up_strong"),
    (r"durable goods", "durables", None, "med", "Orders for long-lasting goods (machines, planes): a gauge of business investment.", "up_strong"),
    (r"consumer confidence", "conf", None, "med", "How optimistic consumers feel about the economy.", "up_strong"),
    (r"crude oil inventories|eia crude", "oil", None, "low", "US oil stockpiles. A big drop tends to lift oil prices (Exxon, energy stocks).", "up_weak"),
    (r"(new|existing|pending) home sales|housing starts|building permits", "housing", None, "low", "Housing activity. Very sensitive to mortgage rates.", "up_strong"),
    (r"philadelphia fed|empire state|richmond|dallas fed|kansas city|chicago pmi", "regional", None, "low", "Regional factory survey: an early read on manufacturing.", "up_strong"),
    (r"trade balance", "trade", None, "low", "Exports minus imports.", "up_strong"),
    (r"(\d+-?y(ear)?|bond|note) auction", "auction", None, "med", "The government sells bonds. Weak demand pushes interest rates up, which can weigh on stocks.", None),
    (r"fed interest rate decision|fomc statement|federal funds rate", "fomc", "fomc", "high", "The Fed decides US interest rates. The statement and the press conference 30 minutes later often move the whole market.", None),
]


# sub-lines and minor weekly numbers: shown only in the official calendars, not here (too much noise)
MINOR = re.compile(r"index, ?n\.?s\.?a|cpi index|cpi, n\.s\.a|index, s\.a|interest rate projection|\bu6\b|ism .*(employment|prices|new orders|business activity|"
                   r"inventories|deliveries|backlog|export|import)|michigan (current|consumer expectations|5-year)|gdpnow|redbook|\bmba\b|mortgage|"
                   r"\beia\b|api weekly|cushing|distillate|gasoline|heating oil|refinery|bill auction|crude oil imports|employment trends|ipsos|"
                   r"\bnfib\b|consumer credit|wholesale|^exports|^imports|productivity|unit labor|business inventories|leading index|"
                   r"treasury (budget|statement)|tic |capacity utilization|import price|export price|construction spending|factory orders|"
                   r"baker hughes|rig count|cftc|money supply|fed's balance|reserve balances|4-week|8-week|17-week|52-week|7-year note|5-year tips|"
                   r"10-year tips|20-year bond|2-year frn|average weekly hours|participation rate|government payrolls|manufacturing payrolls|"
                   r"real earnings|cpi.*n\.s\.a|ism .*inventor|retail sales ex|nonfarm productivity|core retail sales|cleveland cpi|dallas fed|"
                   r"gdp sales|gdp price index|^core pce prices|^pce prices|ex\. food/energy/transport|adp employment change weekly", re.I)
FOLDED = re.compile(r"fomc (economic projections|press conference|member)|interest rate projection|^fed .*(speaks|testifies)|speech", re.I)


def econ_info(name):
    low = (name or "").lower()
    if FOLDED.search(low):
        return {"key": "folded", "rel": None, "impact": "low", "plain": "", "read": None, "minor": True}
    if MINOR.search(low):
        return {"key": None, "rel": None, "impact": "low", "plain": "", "read": None, "minor": True}
    for rx, key, rel, imp, plain, read in ECON:
        if re.search(rx, low):
            return {"key": key, "rel": rel, "impact": imp, "plain": plain, "read": read}
    return {"key": None, "rel": None, "impact": "low", "plain": "", "read": None}


def _label_pairs(econ):
    """Two rows with the same name (ignoring case) on one day are usually the monthly and the yearly reading."""
    by = {}
    for v in econ.values():
        by.setdefault((v["date"], v["name"].lower()), []).append(v)
    for lst in by.values():
        if len(lst) == 2 and not any(x.get("label") for x in lst):
            nums = [abs(_num(x.get("previous") or x.get("consensus")) or 0) for x in lst]
            if min(nums) > 0 and max(nums) / min(nums) >= 3:
                small = 0 if nums[0] < nums[1] else 1
                lst[small]["label"] = f"{lst[small]['name']} (month over month)"
                lst[1 - small]["label"] = f"{lst[1 - small]['name']} (year over year)"
    return econ


def _unit(v):
    m = re.search(r"(-?\d[\d,]*(?:\.\d+)?)\s*([%KMBT]?)", str(v or ""))
    return m.group(2) if m else None


def _sane_cons(cons, prev):
    """Nasdaq's estimate column is sometimes shifted to the wrong row: drop an estimate whose unit differs from the previous number's."""
    if cons and prev and _unit(cons) is not None and _unit(prev) is not None and _unit(cons) != _unit(prev):
        return None
    return cons


SCEN = {
    "up_hawkish": [["Above the estimate", "More inflation than expected. Interest rates may stay high for longer: usually negative for stocks, most of all tech and growth names."],
                   ["Below the estimate", "Less inflation than expected: usually positive for stocks, as rate cuts become more likely."]],
    "up_strong": [["Above the estimate", "The economy is stronger than expected: usually good for stocks, unless it makes rate cuts less likely."],
                  ["Below the estimate", "The economy is weaker than expected: recession worries, partly softened by hopes of rate cuts."]],
    "up_weak": [["Above the estimate", "The job market is weaker than expected: recession worries, but rate cuts become more likely."],
                ["Below the estimate", "The job market is stronger than expected: good for the economy, but rate cuts become less likely."]],
    "fomc": [["Same as the estimate", "The usual case. Markets then react to the statement and the press conference: hints about the next moves."],
             ["Different from the estimate", "Rare, and it moves everything: a surprise cut usually lifts stocks, a surprise hike or no cut usually hits them."]],
}


def surprise_text(read, actual, cons):
    a, c = _num(actual), _num(cons)
    if a is None or c is None or a == c:
        return ("In line with expectations" if a is not None and a == c else None), 0
    up = a > c
    words = {"up_hawkish": ("Hotter than expected (more inflation)", "Cooler than expected (less inflation)"),
             "up_strong": ("Stronger than expected", "Weaker than expected"),
             "up_weak": ("Worse than expected", "Better than expected")}.get(read, ("Above expectations", "Below expectations"))
    return words[0] if up else words[1], (1 if up else -1)


def _num(s):
    if s is None:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", str(s).replace(",", ""))
    return float(m.group(0)) if m else None


def _ts(date, hhmm):
    m = re.match(r"\s*(\d{1,2}):(\d{2})", hhmm or "")
    try:
        h, mi = (int(m.group(1)), int(m.group(2))) if m else (0, 0)
        return int(dt.datetime.fromisoformat(date).replace(hour=h, minute=mi, tzinfo=NY).timestamp())
    except Exception:
        return None


def _hid(s):
    return hashlib.sha1((s or "").encode()).hexdigest()[:10]


def _ff_match(ff, date, name):
    w = _words(name) - {"rate", "index", "change"}
    best = None
    for x in ff.values():
        if x["date"] != date:
            continue
        s = len(w & _words(x["title"]))
        if s and (best is None or s > best[0]):
            best = (s, x)
    return best[1] if best else None


# ---------------------------------------------------------------- earnings history
def earnings_history(t, filings, ext, px, fh_hour=None):
    """Past report dates (SEC 8-K item 2.02 + Nasdaq) -> the stock's reaction each time."""
    dates = {}
    for f in filings.get(t, []) or []:
        if f.get("form", "").startswith("8-K") and "2.02" in (f.get("items") or "") and f.get("accepted"):
            a = dt.datetime.fromisoformat(f["accepted"].replace("Z", "+00:00")).astimezone(NY)
            dates[a.date().isoformat()] = "amc" if a.hour >= 16 else "bmo" if (a.hour, a.minute) < (9, 30) else "dmh"
    for h in (ext.get("hist") or []):
        dates.setdefault(h["date"], None)
    # keep one per quarter (a pre-announcement or delivery update can also use item 2.02): the later one wins
    keep = []
    for d in sorted(dates):
        if keep and (dt.date.fromisoformat(d) - dt.date.fromisoformat(keep[-1])).days < 50:
            keep[-1] = d
        else:
            keep.append(d)
    default = next((dates[d] for d in sorted(dates, reverse=True) if dates[d]), fh_hour if fh_hour in ("amc", "bmo") else "amc")
    surp = {h["date"]: h for h in (ext.get("hist") or [])}
    out = []
    for d in keep[-12:]:
        when = dates.get(d) or default
        cur, prev = px.day(t, d)
        if not cur or not prev:
            continue
        if when == "amc":
            nd = px.next_date(t, d)
            nxt, _ = px.day(t, nd) if nd else (None, None)
            if not nxt:
                continue
            gap, move = (nxt[1] / cur[4] - 1) * 100, (nxt[4] / cur[4] - 1) * 100
        else:
            gap, move = (cur[1] / prev[4] - 1) * 100, (cur[4] / prev[4] - 1) * 100
        s = surp.get(d) or {}
        out.append({"date": d, "when": when, "gap": round(gap, 2), "move": round(move, 2), "eps": s.get("eps"), "est": s.get("est"), "surprise": s.get("surprise")})
    return out


def earnings_stats(hist):
    if len(hist) < 3:
        return None
    mv = [abs(h["move"]) for h in hist]
    beats = [h for h in hist if h.get("surprise") is not None]
    return {"n": len(hist), "avgAbsMove": round(sum(mv) / len(mv), 1), "avgAbsGap": round(sum(abs(h["gap"]) for h in hist) / len(hist), 1),
            "up": sum(1 for h in hist if h["move"] > 0), "maxMove": max(hist, key=lambda h: abs(h["move"]))["move"],
            "beats": sum(1 for h in beats if h["surprise"] > 0), "nSurp": len(beats),
            "upAfterBeat": sum(1 for h in beats if h["surprise"] > 0 and h["move"] > 0)}


# ---------------------------------------------------------------- 8-K items in plain words
ITEMS = {"1.01": ("Signed a major agreement", 3), "1.02": ("Ended a major agreement", 3), "1.03": ("Bankruptcy", 3), "1.05": ("Cybersecurity incident", 3),
         "2.01": ("Completed a purchase or sale of a business", 3), "2.02": ("Quarterly results (earnings)", 3), "2.03": ("Took on new debt", 2),
         "2.04": ("Debt payment triggered early", 3), "2.05": ("Restructuring / layoffs", 3), "2.06": ("Wrote down the value of assets", 3),
         "3.01": ("Exchange listing warning", 3), "3.02": ("Sold unregistered shares", 2), "3.03": ("Changed shareholder rights", 2),
         "4.01": ("Changed auditor", 3), "4.02": ("Past financial statements can no longer be relied on", 3), "5.01": ("Change of control", 3),
         "5.02": ("Director or top manager change / pay", 2), "5.03": ("Changed bylaws or fiscal year", 1), "5.07": ("Shareholder vote results", 1),
         "7.01": ("Announcement or presentation (Reg FD)", 2), "8.01": ("Other important event", 2), "9.01": ("Financial exhibits", 0)}
FORMS = {"10-Q": ("Quarterly report (10-Q)", 2), "10-K": ("Annual report (10-K)", 2), "NT 10-Q": ("Late quarterly report notice (NT 10-Q)", 3),
         "NT 10-K": ("Late annual report notice (NT 10-K)", 3), "S-3": ("Registered shares it may sell (S-3)", 2), "S-1": ("Share offering (S-1)", 3),
         "424B5": ("Share or bond offering details (424B5)", 2), "SC 13D": ("Investor with more than 5% who may push for changes (13D)", 3),
         "SC 13D/A": ("Update from a 5%+ activist investor (13D/A)", 2), "SC 13G": ("New passive 5%+ holder (13G)", 1), "SC 13G/A": ("Update from a passive 5%+ holder (13G/A)", 1),
         "DEF 14A": ("Proxy: shareholder meeting, board and pay (DEF 14A)", 1), "8-K/A": ("Amended 8-K", 1), "10-Q/A": ("Amended quarterly report", 2),
         "10-K/A": ("Amended annual report", 2), "S-8": ("Shares for employee plans (S-8)", 0), "144": ("Notice of a planned insider sale (144)", 1)}


# ---------------------------------------------------------------- main
def build(over, alerts, graph):
    px = Px(cache_get("bars", {}))
    filings = cache_get("sec_filings", {})
    ext_earn = cache_get("ext_earn", {})
    econ = _label_pairs(cache_get("ext_econ", {}))
    ff = cache_get("ext_ff", {})
    relhist = cache_get("ext_relhist", {})
    now = now_utc()
    tdy = today().isoformat()
    fac = {f["t"]: f for f in over}
    links = {}
    for e in (graph or {}).get("edges", []):
        if e.get("type") == "person":
            continue
        a, b = e.get("from"), e.get("to")
        if a in fac and b in fac and a != b:
            links.setdefault(a, []).append({"t": b, "rel": e["type"]})
            links.setdefault(b, []).append({"t": a, "rel": {"supplier": "customer", "customer": "supplier"}.get(e["type"], e["type"])})

    # base rates per release type
    rel_dates = {k: v.get("dates", []) for k, v in relhist.items()}
    rel_dates["fomc"] = [d for d in FOMC_PAST if d < tdy]
    base, sens = {}, {}
    for k, ds in rel_dates.items():
        base[k], sens[k] = base_rate(px, ds), sensitivity(px, ds)
    opex_days = _third_fridays(px.d.get("SPY", []))
    base["opex"] = base_rate(px, opex_days)

    def effect_for(rel):
        b = base.get(str(rel)) if rel else None
        if not b:
            return None
        return {"base": b, "sensitive": sens.get(str(rel)) or []}

    # ============================================================ CALENDAR (what's coming)
    cal, end = [], (today() + dt.timedelta(days=CAL_DAYS)).isoformat()
    fomc_rows = {}
    for k, e in econ.items():
        if not (tdy <= e["date"] <= end):
            continue
        info = econ_info(e["name"])
        if info["key"] == "fomc":
            fomc_rows.setdefault(e["date"], e)
            continue
        if info.get("minor"):
            continue
        m = _ff_match(ff, e["date"], e["name"])
        impact = info["impact"]
        if m and m.get("impact") == "High":
            impact = "high"
        elif m and m.get("impact") == "Medium" and impact == "low":
            impact = "med"
        if impact == "low":
            continue
        ny_time = (m or {}).get("nyTime") or e["nyTime"]
        cal.append({"id": f"econ:{k}", "date": e["date"], "nyTime": ny_time, "ts": _ts(e["date"], ny_time), "kind": "econ",
                    "title": e.get("label") or e["name"], "plain": info["plain"] or e.get("desc", "")[:220], "impact": impact,
                    "certainty": "scheduled", "certaintyWhy": "On the official US release calendar (government agencies publish dates months ahead).",
                    "consensus": _sane_cons(e.get("consensus") or (m or {}).get("forecast"), e.get("previous") or (m or {}).get("previous")),
                    "previous": e.get("previous") or (m or {}).get("previous"),
                    "source": {"name": "US government release calendar (via Nasdaq; impact level from ForexFactory)", "url": "https://www.nasdaq.com/market-activity/economic-calendar"},
                    "effect": effect_for(info["rel"]), "last": _last_release(econ, e, px), "actual": e.get("actual"), "scenarios": SCEN.get(info["read"])})
    for d in sorted(set(FOMC_DAYS) | set(fomc_rows)):
        if tdy <= d <= end:
            r = fomc_rows.get(d) or {}
            cal.append({"id": f"fomc:{d}", "date": d, "nyTime": "14:00", "ts": _ts(d, "14:00"), "kind": "fed", "title": "Fed interest rate decision (FOMC)",
                        "plain": econ_info("fomc statement")["plain"] + " Press conference at 14:30 New York.", "impact": "high", "certainty": "scheduled",
                        "certaintyWhy": "The Fed publishes its meeting dates a year ahead.", "consensus": r.get("consensus"), "previous": r.get("previous"),
                        "source": {"name": "Federal Reserve", "url": "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"},
                        "effect": effect_for("fomc"), "last": _last_release(econ, r, px) if r else None, "actual": r.get("actual"), "scenarios": SCEN["fomc"]})
    fomc_dates = set(FOMC_DAYS)
    for e in cache_get("ext_fed", []) or []:
        if not (tdy <= e["date"] <= end):
            continue
        title = e["title"]
        if e["type"] == "FOMC" and e["date"] in fomc_dates and not re.search(r"minutes", title, re.I):
            continue  # the decision itself is already listed
        chair = bool(re.search(r"\bchair\b", title, re.I) and not re.search(r"vice chair", title, re.I))
        imp = "high" if chair else "med" if (e["type"] in ("Testimony",) or re.search(r"minutes|vice chair", title, re.I)) else "low"
        plain = ("Minutes of the last Fed meeting: details of the debate about rates." if re.search("minutes", title, re.I)
                 else "Beige Book: the Fed's survey of business conditions around the country." if e["type"] == "Beige"
                 else f"{title.split(' - ')[0]} by a Fed official. Hints about future rate moves can move markets" + (" a lot (the Chair speaks for the Fed)." if chair else " a little."))
        cal.append({"id": f"fed:{e['date']}:{title[:40]}", "date": e["date"], "nyTime": e.get("nyTime") or "", "ts": _ts(e["date"], e.get("nyTime") or "12:00"),
                    "kind": "fed", "title": title, "plain": plain + (f" Topic: {e['desc']}." if e.get("desc") and len(e["desc"]) < 120 else ""),
                    "impact": imp, "certainty": "scheduled", "certaintyWhy": "Listed on the Federal Reserve's official calendar.",
                    "where": e.get("where"), "source": {"name": "Federal Reserve calendar", "url": e.get("url")}})
    # earnings of your stocks
    fh_cal = {e["symbol"]: e for e in (cache_get("earnings", []) or []) if e.get("date", "") >= tdy}
    for t in TICKERS:
        x, n = fh_cal.get(t), (ext_earn.get(t) or {}).get("next") or {}
        d1, d2 = (x or {}).get("date"), n.get("date")
        date = d1 or d2
        if not date or not (tdy <= date <= end):
            continue
        hour = (x or {}).get("hour") or ("amc" if "after" in (n.get("when") or "") else "bmo" if "before" in (n.get("when") or "") or "prior" in (n.get("when") or "") else "")
        if d1 and d2 and d1 == d2:
            cert, why = "scheduled", "Both earnings calendars we check (Finnhub and Zacks/Nasdaq) show this date."
        elif d1 and d2:
            cert, why = "expected", f"The calendars disagree: Finnhub says {d1}, Zacks says {d2}. The company may not have confirmed the date yet."
        else:
            cert, why = "expected", "Only one calendar lists this date so far; it may be an estimate until the company confirms it."
        hist = earnings_history(t, filings, ext_earn.get(t) or {}, px, hour)[-8:]
        st = earnings_stats(hist)
        cal.append({"id": f"earn:{t}:{date}", "date": date, "nyTime": {"bmo": "07:00", "amc": "16:05"}.get(hour, ""), "ts": _ts(date, {"bmo": "07:00", "amc": "16:05"}.get(hour, "12:00")),
                    "kind": "earnings", "tickers": [t], "title": f"{NAME[t]} ({t}) earnings", "impact": "high",
                    "when": {"bmo": "Before the open", "amc": "After the close"}.get(hour, "Time not announced"),
                    "plain": "Quarterly results and outlook. The stock often moves several times its normal daily range the next session.",
                    "certainty": cert, "certaintyWhy": why,
                    "consensus": f"EPS ${(x or {}).get('epsEstimate') or n.get('eps'):.2f}" if ((x or {}).get("epsEstimate") or n.get("eps")) else None,
                    "revenueEst": (x or {}).get("revenueEstimate"), "analysts": n.get("analysts"),
                    "previous": f"EPS ${n['epsLastYear']:.2f} same quarter last year" if n.get("epsLastYear") is not None else None,
                    "source": {"name": "Finnhub + Zacks (Nasdaq) earnings calendars", "url": f"https://www.nasdaq.com/market-activity/stocks/{t.lower().replace('.', '-')}/earnings"},
                    "earn": {"hist": hist[-8:], "stats": st}, "linked": links.get(t, [])[:4], "atrPct": (fac.get(t) or {}).get("atrPct"),
                    "normalMove": _normal_move(px, t)})
    # dividends
    for k, v in (cache_get("ext_div", {}) or {}).items():
        if tdy <= v["exDate"] <= end:
            last = (fac.get(v["t"]) or {}).get("last")
            pctv = (v["amount"] / last * 100) if last and v.get("amount") else None
            cal.append({"id": f"div:{k}", "date": v["exDate"], "nyTime": "09:30", "ts": _ts(v["exDate"], "09:30"), "kind": "dividend", "tickers": [v["t"]],
                        "title": f"{NAME.get(v['t'], v['t'])} ({v['t']}) goes ex-dividend", "impact": "low", "certainty": "scheduled",
                        "certaintyWhy": f"Declared by the company{(' on ' + v['announced']) if v.get('announced') else ''}.",
                        "plain": f"Buyers from this day on don't get the next ${v['amount']} dividend, so the stock usually opens about that much lower" + (f" (≈{pctv:.2f}% of the price)." if pctv else "."),
                        "consensus": f"${v['amount']} per share", "previous": f"Paid on {v['pay']}" if v.get("pay") else None,
                        "source": {"name": "Nasdaq dividend calendar", "url": "https://www.nasdaq.com/market-activity/dividends"}})
    # options expiry, holidays, clock changes
    d = today()
    while d.isoformat() <= end:
        ds = d.isoformat()
        if d.weekday() == 4 and 15 <= d.day <= 21:
            quarterly = d.month in (3, 6, 9, 12)
            b = base.get("opex")
            cal.append({"id": f"opex:{ds}", "date": ds, "nyTime": "16:00", "ts": _ts(ds, "16:00"), "kind": "market",
                        "title": "Quarterly options expiry (\"triple witching\") + S&P index rebalance" if quarterly else "Monthly options expiry",
                        "impact": "med" if quarterly else "low", "certainty": "scheduled", "certaintyWhy": "Fixed by exchange rules: the third Friday of every month.",
                        "plain": ("Stock options, index options and futures all expire, and index funds rebalance at the close. Volume is usually very high, especially in the last hour, and big stocks can be pinned near popular option prices."
                                  if quarterly else "Monthly stock options expire. Volume is higher than usual and prices can stick near popular option strike prices."),
                        "effect": {"base": b, "sensitive": []} if b else None,
                        "source": {"name": "Exchange rules (Cboe / Nasdaq / NYSE)", "url": "https://www.cboe.com/about/hours/"}})
        if ds in HOLIDAYS:
            closed = HOLIDAYS[ds] == "closed"
            cal.append({"id": f"hol:{ds}", "date": ds, "nyTime": "" if closed else "13:00", "ts": _ts(ds, "09:30" if closed else "13:00"), "kind": "market",
                        "title": f"Market {'closed' if closed else 'closes early at 1 PM New York (19:00 Spain)'}: {HOLIDAY_NAME.get(ds, 'holiday')}",
                        "impact": "med", "certainty": "scheduled", "certaintyWhy": "NYSE and Nasdaq official holiday calendar.",
                        "plain": "No trading today." if closed else "Short session. Volume is usually thin, so moves can be erratic.",
                        "source": {"name": "NYSE holiday calendar", "url": "https://www.nyse.com/markets/hours-calendars"}})
        if ds in CLOCKS:
            cal.append({"id": f"clock:{ds}", "date": ds, "nyTime": "", "ts": _ts(ds, "02:00"), "kind": "market", "title": "Clock change: New York vs Spain time gap",
                        "impact": "low", "certainty": "scheduled", "certaintyWhy": "Daylight saving dates are fixed by law (US: 2nd Sunday of March / 1st of November; EU: last Sunday of March / October).",
                        "plain": CLOCKS[ds], "source": {"name": "US and EU daylight saving rules", "url": "https://www.timeanddate.com/time/change/usa/new-york"}})
        d += dt.timedelta(days=1)
    # big tech shows and world events from curated/world_events.json (checked by hand, each with its source); up to ~4 months ahead
    far = (today() + dt.timedelta(days=120)).isoformat()
    try:
        from common import CURATED
        wev = (read_json(CURATED / "world_events.json", {}) or {}).get("events", [])
    except Exception:
        wev = []
    for e in wev:
        if e.get("bank") == "Fed" or not (tdy <= (e.get("end") or e["date"]) and e["date"] <= far):
            continue  # Fed decisions are already listed above
        ny_time, ts = "", None
        if e.get("time") and e.get("tz"):
            try:
                loc = dt.datetime.fromisoformat(f"{e['date']}T{e['time']}").replace(tzinfo=ZoneInfo(e["tz"]))
                ny = loc.astimezone(NY)
                ny_time, ts = ny.strftime("%H:%M"), int(loc.timestamp())
                d_ny = ny.date().isoformat()
            except Exception:
                d_ny = e["date"]
        else:
            d_ny = e["date"]
        bank = e.get("kind") == "bank"
        cal.append({"id": f"world:{e['id']}", "date": d_ny, "end": e.get("end"), "nyTime": ny_time, "ts": ts or _ts(e["date"], "09:30"),
                    "kind": "tech" if e.get("area") == "tech" else "world", "tickers": [t for t in e.get("tickers", []) if t in TICKERS],
                    "title": e["title"], "plain": e.get("plain") or (f"The {e['bank']} sets interest rates for {({'ECB': 'the euro area', 'BoE': 'the UK', 'BoJ': 'Japan'}).get(e['bank'], 'its economy')}. A surprise moves currencies first and can move US stocks too" + (" (a Japanese rate rise can make investors sell US stocks they bought with cheap borrowed yen)." if e['bank'] == 'BoJ' else ".") if bank else ""),
                    "impact": "high" if bank and e.get("bank") in ("ECB", "BoJ") else "med", "certainty": "scheduled",
                    "certaintyWhy": "Date published by the organiser." + ("" if ny_time or not bank else " The exact time is not fixed in advance."),
                    "source": e.get("source")})
    # possible events (not scheduled), each with a chance and the reason
    cal += possible_events(filings, ext_earn, fh_cal, px, tdy, end)
    cal.sort(key=lambda c: (c["date"], c.get("nyTime") or "99"))
    write_json(DATA / "calendar.json", {"generated": now.isoformat(timespec="seconds").replace("+00:00", "Z"), "days": CAL_DAYS, "events": cal,
                                        "baseNote": "\"What usually happens\" is measured on the S&P 500 (SPY) and your stocks over the last ~5 years of daily prices."})

    # ============================================================ FEED (what happened)
    items = []
    lo = (today() - dt.timedelta(days=FEED_DAYS)).isoformat()
    lo_ts = (now - dt.timedelta(days=FEED_DAYS)).timestamp()
    # economic releases with a result
    for k, e in econ.items():
        if not (lo <= e["date"] <= tdy) or not e.get("actual"):
            continue
        info = econ_info(e["name"])
        if info.get("minor"):
            continue
        m = _ff_match(ff, e["date"], e["name"])
        impact = "high" if (m and m.get("impact") == "High") or info["impact"] == "high" else "med" if info["impact"] == "med" or (m and m.get("impact") == "Medium") else "low"
        if impact == "low":
            continue
        e = dict(e, consensus=_sane_cons(e.get("consensus"), e.get("previous")))
        txt, sgn = surprise_text(info["read"], e["actual"], e.get("consensus"))
        spy = px.ret("SPY", e["date"])
        ts = _ts(e["date"], (m or {}).get("nyTime") or e["nyTime"] or "08:30")
        sensitive = (sens.get(str(info["rel"])) or [])[:5] if info["rel"] else []
        items.append({"id": f"econ:{k}", "ts": ts, "kind": "econ", "importance": 3 if impact == "high" else 2,
                      "title": f"{e.get('label') or e['name']}: {e['actual']}" + (f" vs {e['consensus']} expected" if e.get("consensus") else ""),
                      "sub": info["plain"], "topic": "Economy",
                      "source": {"name": "US government data (via Nasdaq economic calendar)", "url": "https://www.nasdaq.com/market-activity/economic-calendar"},
                      "trust": {"level": "official", "why": "Official government statistics."},
                      "compare": [c for c in [txt, f"Previous reading: {e['previous']}" if e.get("previous") else None] if c],
                      "reaction": {"t": "SPY", "label": "S&P 500 that day", "pct": round(spy, 2)} if spy is not None else None,
                      "tickers": [], "sensitive": sensitive, "signal": sgn})
    # earnings reported
    for t in TICKERS:
        eh = earnings_history(t, filings, ext_earn.get(t) or {}, px, (fh_cal.get(t) or {}).get("hour"))
        for h in eh:
            if not (lo <= h["date"] <= tdy):
                continue
            prior = [x for x in eh if x["date"] < h["date"]][-4:]
            beat = h.get("surprise")
            items.append({"id": f"earnrep:{t}:{h['date']}", "ts": _ts(h["date"], "16:05" if h["when"] == "amc" else "07:00"), "kind": "earnings", "importance": 3,
                          "title": f"{t} earnings" + (f": EPS ${h['eps']} vs ${h['est']} expected ({beat:+.1f}%)" if h.get("eps") is not None and h.get("est") is not None else " reported"),
                          "sub": f"Next session the stock opened {h['gap']:+.1f}% and closed {h['move']:+.1f}%.", "topic": "Earnings & outlook",
                          "source": {"name": "Company results (SEC 8-K) + Zacks consensus via Nasdaq", "url": f"https://www.nasdaq.com/market-activity/stocks/{t.lower()}/earnings"},
                          "trust": {"level": "official", "why": "Reported by the company in an SEC filing."},
                          "compare": ([("Beat" if beat > 0 else "Missed") + f" the estimate by {abs(beat):.1f}%"] if beat is not None else [])
                          + ([f"Previous {len(prior)} reports: average move ±{sum(abs(p['move']) for p in prior) / len(prior):.1f}%"] if prior else []),
                          "reaction": {"t": t, "label": "Next session", "pct": h["move"]}, "tickers": [t], "linked": links.get(t, [])[:4]})
    # SEC filings
    for t in TICKERS:
        fl = filings.get(t) or []
        for i, f in enumerate(fl):
            if f["date"] < lo:
                break
            form = f.get("form", "")
            if form in ("4", "3", "5", "4/A", "S-8", "424B2", "FWP", "13F-HR"):
                continue
            if form.startswith("8-K"):
                its = [x.strip() for x in (f.get("items") or "").split(",") if x.strip() and x.strip() != "9.01"]
                words = [ITEMS.get(x, (x, 1))[0] for x in its]
                imp = max([ITEMS.get(x, (x, 1))[1] for x in its] or [1])
                title = f"{t} filed an 8-K: {', '.join(words) or 'company event'}"
                prev = next((g for g in fl[i + 1:] if g.get("form", "").startswith("8-K")), None)
                cmp = [f"Previous 8-K: {prev['date']} ({', '.join(ITEMS.get(x.strip(), (x.strip(), 1))[0] for x in (prev.get('items') or '').split(',') if x.strip() and x.strip() != '9.01') or 'event'})"] if prev else []
            elif form in FORMS:
                title, imp = f"{t} filed {FORMS[form][0]}", FORMS[form][1]
                prev = next((g for g in fl[i + 1:] if g.get("form") == form), None)
                cmp = [f"Previous {form}: {prev['date']}"] if prev else []
            else:
                continue
            if imp == 0:
                continue
            ts = int(dt.datetime.fromisoformat((f.get("accepted") or f["date"] + "T21:00:00Z").replace("Z", "+00:00")).timestamp())
            r = px.since(t, ts)
            items.append({"id": f"sec:{f['acc']}", "ts": ts, "kind": "filing", "importance": imp, "title": title,
                          "sub": "Late filing notices, auditor changes and 'non-reliance' items are rare and usually serious." if form.startswith("NT") or "4.02" in (f.get("items") or "") else "",
                          "topic": "Official filing", "source": {"name": "SEC EDGAR", "url": f.get("url")},
                          "trust": {"level": "official", "why": "Legal filing with the US market regulator."}, "compare": cmp,
                          "reaction": {"t": t, "label": "Since filed", "pct": r} if r is not None else None, "tickers": [t], "linked": links.get(t, [])[:4]})
    # robot alerts (price, volume, setups, insiders, news spikes)
    for a in alerts or []:
        if a.get("kind") in ("filing", "macro", "earnings") or (a.get("ts") or "") < lo:
            continue
        ts = int(dt.datetime.fromisoformat(a["ts"].replace("Z", "+00:00")).timestamp())
        ins = a["kind"] == "insider"
        r = px.since(a.get("t"), ts)
        items.append({"id": f"al:{a['id']}", "ts": ts, "kind": "insider" if ins else "alert", "importance": {"high": 3, "med": 2, "low": 1}.get(a.get("sev"), 1),
                      "title": a["title"], "sub": a.get("detail") or "", "topic": "Insider trade" if ins else "Robot alert",
                      "source": {"name": "SEC Form 4 (insider filing)" if ins else "Black Terminal robots, from exchange prices and volumes", "url": a.get("url")},
                      "trust": {"level": "official" if ins else "measured", "why": "Insiders must report trades to the SEC within 2 business days." if ins else "Calculated from the day's prices and volumes; no opinion involved."},
                      "compare": [c for c in [a.get("compare")] if c], "reaction": {"t": a.get("t"), "label": "Since then", "pct": r} if r is not None and a.get("t") else None,
                      "tickers": [a["t"]] if a.get("t") else [], "linked": links.get(a.get("t"), [])[:4], "alertId": a["id"], "sev": a.get("sev")})
    # Congress trades in your stocks: one item per disclosure (a member often reports several trades at once)
    groups = {}
    for x in (cache_get("congress", {}) or {}).get("trades", []):
        if x.get("t") in fac and (x.get("filed") or "") >= lo:
            groups.setdefault((x.get("url") or x["filed"], x["who"]), []).append(x)
    for (url, who), xs in groups.items():
        xs.sort(key=lambda x: -_amt(x.get("amount")))
        x0 = xs[0]
        dates = sorted(x["date"] for x in xs if x.get("date"))
        lag = (dt.date.fromisoformat(x0["filed"]) - dt.date.fromisoformat(dates[-1])).days if dates else None
        top = _amt(x0.get("amount"))
        buys = sum(1 for x in xs if x.get("type", "").lower().startswith(("buy", "purchase")))
        what = "; ".join(f"{x['type'].lower()} {x['t']} ({x.get('amount')})" for x in xs[:6]) + (f"; +{len(xs) - 6} more" if len(xs) > 6 else "")
        items.append({"id": f"cong:{url}:{who}", "ts": _ts(x0["filed"], "18:00"), "kind": "congress", "importance": 3 if top >= 250001 else 2 if top >= 50001 or buys else 1,
                      "title": f"{who} ({x0['chamber']}) reported {len(xs)} trade{'s' if len(xs) > 1 else ''} in your stocks: {what}",
                      "sub": (f"Traded {dates[0]}" + (f" to {dates[-1]}" if dates[-1] != dates[0] else "") + "." if dates else "") + " Amounts are ranges, not exact figures.",
                      "topic": "Politics", "source": {"name": f"{x0['chamber']} financial disclosure", "url": url if str(url).startswith("http") else None},
                      "trust": {"level": "official", "why": "Official disclosure filed by the member of Congress."},
                      "compare": [f"Reported {lag} days after the trade (the law allows up to 45 days)"] if lag is not None else [],
                      "reaction": None, "tickers": list(dict.fromkeys(x["t"] for x in xs))[:8]})
    old_ts = (now - dt.timedelta(days=7)).timestamp()
    news = [n for n in news_stories(px, links, lo_ts) if n["importance"] >= 2 or n["ts"] >= old_ts]
    news.sort(key=lambda i: -i["ts"])
    items = [i for i in items + news[:2200] if i.get("ts")]
    items.sort(key=lambda i: -i["ts"])
    write_json(DATA / "feed.json", {"generated": now.isoformat(timespec="seconds").replace("+00:00", "Z"), "days": FEED_DAYS, "items": items})
    return {"calendar": len(cal), "feed": len(items)}


def _last_release(econ, e, px):
    """The previous time this same release came out: result vs expectation and how the S&P moved."""
    same = sorted([x for x in econ.values() if x["name"] == e["name"] and x.get("n") == e.get("n") and x["date"] < e["date"] and x.get("actual")],
                  key=lambda x: x["date"])
    if not same:
        return None
    p = same[-1]
    return {"date": p["date"], "actual": p["actual"], "consensus": p.get("consensus"), "spy": round(px.ret("SPY", p["date"]), 2) if px.ret("SPY", p["date"]) is not None else None}


def _normal_move(px, t, n=250):
    """Average size of a normal day's close-to-close move over the last year, in %."""
    rows = (px.d.get(t) or [])[-n - 1:]
    r = [abs(rows[i][4] / rows[i - 1][4] - 1) * 100 for i in range(1, len(rows)) if rows[i - 1][4]]
    return round(sum(r) / len(r), 2) if len(r) > 20 else None


def _third_fridays(rows):
    out = []
    for x in rows:
        d = dt.date.fromisoformat(x[0])
        if d.weekday() == 4 and 15 <= d.day <= 21:
            out.append(x[0])
    return out


def possible_events(filings, ext_earn, fh_cal, px, tdy, end):
    out = []
    for t in TICKERS:
        fl = filings.get(t) or []
        # 1) a late-filing notice without the report yet: the report is due within the extension
        for f in fl[:40]:
            if f.get("form") in ("NT 10-Q", "NT 10-K") and f["date"] >= (today() - dt.timedelta(days=20)).isoformat():
                rep = f["form"].replace("NT ", "")
                done = any(g.get("form") == rep and g["date"] >= f["date"] for g in fl[:40])
                if not done:
                    due = (dt.date.fromisoformat(f["date"]) + dt.timedelta(days=5 if rep == "10-Q" else 15)).isoformat()
                    out.append({"id": f"late:{t}:{f['date']}", "date": max(tdy, due if due >= tdy else tdy), "nyTime": "", "ts": _ts(due, "17:30"), "kind": "filing",
                                "tickers": [t], "title": f"{t}: late {rep} report due by about {dt.date.fromisoformat(due):%-d %b}", "impact": "high", "certainty": "expected",
                                "certaintyWhy": f"{t} filed a late-filing notice ({f['form']}) on {f['date']}. SEC rules give {'5' if rep == '10-Q' else '15'} extra calendar days, so the deadline is known, but the company may still miss it.",
                                "plain": "Watch for the report itself (any restatement or auditor comments). If it is not filed by then, the stock exchange usually sends the company a non-compliance notice, which the company must disclose in an 8-K.",
                                "source": {"name": "SEC EDGAR", "url": f.get("url")}})
                break
        # 2) insider trades after earnings: how often insiders filed in the 3 weeks after past reports
        reports = sorted({h["date"] for h in (ext_earn.get(t) or {}).get("hist", [])} |
                         {f["date"] for f in fl if f.get("form", "").startswith("8-K") and "2.02" in (f.get("items") or "")})
        form4 = sorted(f["date"] for f in fl if f.get("form") == "4")
        if form4 and len(reports) >= 3:
            oldest4 = form4[0]
            past = [r for r in reports if r >= oldest4 and r <= (today() - dt.timedelta(days=21)).isoformat()][-8:]
            if len(past) >= 3:
                hits = sum(1 for r in past if any(r < d <= (dt.date.fromisoformat(r) + dt.timedelta(days=21)).isoformat() for d in form4))
                nxt = (fh_cal.get(t) or {}).get("date") or ((ext_earn.get(t) or {}).get("next") or {}).get("date")
                recent = [r for r in reports if (today() - dt.timedelta(days=14)).isoformat() <= r <= tdy]
                start = recent[-1] if recent else nxt
                if start and tdy <= (dt.date.fromisoformat(start) + dt.timedelta(days=21)).isoformat() and start <= end and hits / len(past) >= 0.5:
                    s0 = max(tdy, (dt.date.fromisoformat(start) + dt.timedelta(days=1)).isoformat())
                    out.append({"id": f"ins4:{t}:{start}", "date": s0, "nyTime": "", "ts": _ts(s0, "17:00"), "kind": "insider", "tickers": [t],
                                "title": f"{t}: insider trades likely in the 3 weeks after earnings", "impact": "low", "certainty": "possible",
                                "chance": min(95, round(hits / len(past) * 100)), "chanceWhy": f"After {hits} of the last {len(past)} earnings reports, {t} insiders filed trades (Form 4) within 3 weeks. Insiders may only trade in 'open windows', which usually start a day or two after results.",
                                "plain": "Mostly planned sales or option exercises. A purchase with their own money would be the notable one.",
                                "source": {"name": "Measured on SEC Form 4 filing history", "url": f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={t}&type=4"}})
        # 3) updates in the first days of a new quarter (deliveries, production, pre-announcements)
        qs = [dt.date(y, m, 1) for y in (today().year - 1, today().year) for m in (1, 4, 7, 10)]
        qs = [q for q in qs if q < today()][-4:]
        early = [q for q in qs if any(f.get("form", "").startswith("8-K") and q.isoformat() <= f["date"] <= (q + dt.timedelta(days=6)).isoformat()
                                      and re.search(r"2\.02|7\.01|8\.01", f.get("items") or "") for f in fl)]
        nq = next((dt.date(y, m, 1) for y in (today().year, today().year + 1) for m in (1, 4, 7, 10) if dt.date(y, m, 1) > today()), None)
        if len(qs) == 4 and len(early) >= 3 and nq and nq.isoformat() <= end:
            out.append({"id": f"qstart:{t}:{nq}", "date": (nq + dt.timedelta(days=1)).isoformat(), "nyTime": "", "ts": _ts((nq + dt.timedelta(days=1)).isoformat(), "08:00"),
                        "kind": "company", "tickers": [t], "title": f"{t}: possible update in the first days of the quarter", "impact": "med", "certainty": "possible",
                        "chance": min(95, round(len(early) / 4 * 100)), "chanceWhy": f"{t} published an SEC update (8-K) in the first week of {len(early)} of the last 4 quarters (for example deliveries, production or a business update).",
                        "plain": "If it comes, it can move the stock before the full earnings report.", "source": {"name": "Measured on SEC 8-K history", "url": None}})
    return out


# ---------------------------------------------------------------- news stories
def news_stories(px, links, lo_ts):
    fin = cache_get("news", {}) or {}
    gn = cache_get("ext_gnews", {}) or {}
    mk = cache_get("market_news", []) or []
    raw = []
    for t in TICKERS:
        for x in fin.get(t, []):
            if (x.get("ts") or 0) >= lo_ts:
                raw.append({"t": t, "ts": x["ts"], "title": x.get("headline") or "", "pub": x.get("source") or "", "url": x.get("url"), "sum": x.get("summary") or "", "sent": x.get("sent")})
        for x in gn.get(t, []):
            if (x.get("ts") or 0) >= lo_ts and _mentions_t(x["title"], t) and _businessy(x["title"], x.get("pub")):
                raw.append({"t": t, "ts": x["ts"], "title": x["title"], "pub": x.get("pub") or "", "url": x.get("url"), "sum": "", "sent": None})
    for x in mk:
        if (x.get("ts") or 0) >= lo_ts:
            raw.append({"t": None, "ts": x["ts"], "title": x.get("headline") or "", "pub": x.get("source") or "", "url": x.get("url"), "sum": "", "sent": x.get("sent")})
    for r in raw:
        r["w"] = _words(r["title"]) - {w for t in TICKERS for w in [t.lower()] + [a for al in ALIAS.get(t, []) for a in al.split()]}
        r["trust"], r["why"], r["tier"] = trust(r["pub"], r["title"])
    raw.sort(key=lambda r: r["ts"])
    clusters = []
    by_key = {}
    for r in raw:
        key = r["t"] or "MKT"
        best = None
        for c in by_key.get(key, [])[-60:]:
            if r["ts"] - c["last"] > 36 * 3600:
                continue
            j = _jacc(r["w"], c["w"])
            if j >= 0.5 or (j >= 0.34 and len(r["w"] & c["w"]) >= 4):
                best = c
                break
        if best:
            best["rows"].append(r)
            best["last"] = r["ts"]
            best["w"] |= r["w"]
        else:
            c = {"key": key, "rows": [r], "first": r["ts"], "last": r["ts"], "w": set(r["w"])}
            by_key.setdefault(key, []).append(c)
            clusters.append(c)
    # the same article is often filed under several stocks: merge those stories into one
    parent = list(range(len(clusters)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    first_seen = {}
    for i, c in enumerate(clusters):
        for r in c["rows"]:
            k = re.sub(r"[^a-z0-9]+", " ", r["title"].lower()).strip()[:90]
            if len(k) < 25:
                continue
            if k in first_seen:
                parent[root(i)] = root(first_seen[k])
            else:
                first_seen[k] = i
    merged = {}
    for i, c in enumerate(clusters):
        merged.setdefault(root(i), []).append(c)
    stories = []
    for g in merged.values():
        keys = list(dict.fromkeys(c["key"] for c in g if c["key"] != "MKT"))
        stories.append({"keys": keys, "rows": [r for c in g for r in c["rows"]], "first": min(c["first"] for c in g),
                        "w": set().union(*[c["w"] for c in g]), "key": keys[0] if keys else "MKT"})
    out = []
    for c in stories:
        rows = c["rows"]
        lead = max(rows, key=lambda r: (TRUST_RANK[r["trust"]], r["tier"] != "unknown", -r["ts"]))
        pubs = {}
        for r in sorted(rows, key=lambda r: r["ts"]):
            pubs.setdefault(r["pub"] or "Unknown", r)
        majors = [p for p, r in pubs.items() if r["tier"] in ("major", "official")]
        level, why = lead["trust"], lead["why"]
        if level == "reliable" and len(majors) >= 2:
            level, why = "confirmed", f"Reported by {len(majors)} major newsrooms ({', '.join(majors[:4])})."
        elif level == "unverified" and len(pubs) >= 3:
            why += f" Also carried by {len(pubs) - 1} other outlets."
        named = mentioned(lead["title"])
        tickers = [t for t in named if t in c["keys"]] + [t for t in c["keys"] if t not in named] + [t for t in named if t not in c["keys"]]
        topic = "market" if not tickers else _topic(lead["title"])
        if level == "opinion":
            topic = "opinion"
        n = len(pubs)
        if level in ("official", "confirmed"):
            imp = 3
        elif level == "reliable":
            imp = 3 if topic in ("deal", "legal", "earnings") and tickers else 2 if tickers or MACRO.search(lead["title"]) else 1
        elif level == "unconfirmed":
            imp = 2
        elif level == "unverified":
            imp = 2 if n >= 3 else 1
        else:
            imp = 1
        t0 = tickers[0] if tickers else None
        react = px.since(t0, c["first"]) if t0 else px.since("SPY", c["first"])
        sents = [r["sent"] for r in rows if r.get("sent") is not None]
        out.append({"id": f"news:{c['key']}:{c['first']}:{_hid(lead['title'])}", "ts": c["first"], "kind": "news", "importance": imp,
                    "title": lead["title"], "sub": (lead.get("sum") or "")[:220] if lead.get("sum") and lead["sum"][:60] not in lead["title"] else "",
                    "topic": TOPIC_LABEL.get(topic, "Opinion & analysis") if topic != "opinion" else "Opinion & analysis",
                    "source": {"name": lead["pub"] or "Unknown", "url": lead.get("url")}, "trust": {"level": level, "why": why},
                    "sources": [{"name": p, "url": r.get("url"), "tier": r["tier"]} for p, r in list(pubs.items())[:8]], "nSources": len(pubs),
                    "tickers": tickers[:5], "linked": links.get(t0, [])[:4] if t0 else [], "tone": round(sum(sents) / len(sents), 2) if sents else None,
                    "reaction": {"t": t0 or "SPY", "label": "Since first reported", "pct": react} if react is not None else None, "w": sorted(c["w"])[:30]})
    # "earlier on this": an older story on the same stock with similar words
    by_t = {}
    for s in sorted(out, key=lambda s: s["ts"]):
        k = (s["tickers"] or ["MKT"])[0]
        w = set(s["w"])
        prev = next((p for p in reversed(by_t.get(k, [])) if s["ts"] - p["ts"] > 36 * 3600 and _jacc(w, set(p["w"])) >= 0.3), None)
        if prev:
            s["compare"] = [f"Earlier on this ({dt.datetime.fromtimestamp(prev['ts'], NY):%d %b}): {prev['title'][:110]}"]
        by_t.setdefault(k, []).append(s)
    for s in out:
        s.pop("w", None)
        s.setdefault("compare", [])
    return out


BUSINESS = re.compile(r"\b(stocks?|shares?|earnings|revenue|profits?|investors?|analysts?|acqui\w*|merger|takeover|lawsuit|sued|sec\b|fda|"
                      r"ceo|cfo|guidance|outlook|dividend|buyback|price target|upgrade[sd]?|downgrade[sd]?|layoffs?|tariffs?|ipo|quarterly|"
                      r"q[1-4]\b|results|valuation|antitrust|probe|stake|wall street|nasdaq|s&p|market cap|sell-?off|rally)\b", re.I)


def _businessy(title, pub):
    """Google News search also returns sport, lifestyle and marketing pieces that merely name a company."""
    tier = trust(pub, title)[2]
    return tier in ("official", "major", "analysis") or bool(BUSINESS.search(title or ""))


def _amt(s):
    m = re.search(r"\$?([\d,]+)", str(s or ""))
    return int(m.group(1).replace(",", "")) if m else 0


def _mentions_t(title, t):
    low = (title or "").lower()
    return t.lower().replace(".b", "") in re.findall(r"[a-z.]+", low) or any(a in low for a in ALIAS.get(t, []))
