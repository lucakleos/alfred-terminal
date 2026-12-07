"""World robot -> site/data/intl.json

Energy and resources (real prices from FRED + daily ETF moves), currencies (ECB reference rates),
central banks (rates + next meeting), trade and tariffs (US-China trade, customs duties, trade-policy
uncertainty), risk gauges (supply-chain pressure, geopolitical risk, Fear & Greed, global uncertainty),
OECD leading indicators by country, Europe's economy, a world news wire, betting odds, and the
US vs China scoreboard. Country stock markets and macro tables come from world.py (macro/countries.json).

Free sources only. Every part is optional: if a source fails, the last good copy is kept and labelled.
"""
import datetime as dt
import re
import time
from zoneinfo import ZoneInfo

import ext
from common import BROWSER_UA, CURATED, DATA, cache_get, cache_put, get, iso, read_json, today, write_json

# ---------------------------------------------------------------- energy & resources
RES = [  # key, name, FRED series (real price), unit, ETF for the daily move, what moves it, linked watchlist tickers
    ("oil", "Oil (WTI)", "DCOILWTICO", "$ per barrel", "USO", "OPEC+ supply decisions, US stockpiles (Wednesdays), wars in oil regions, China's demand.", ["XOM"]),
    ("brent", "Oil (Brent)", "DCOILBRENTEU", "$ per barrel", "BNO", "The world price for oil. Moves with the Middle East, Russia sanctions and shipping routes.", ["XOM"]),
    ("gas", "Natural gas (US)", "DHHNGSP", "$ per MMBtu", "UNG", "Weather (cold winters), LNG exports, and power demand from data centers.", ["CEG", "VST", "XOM"]),
    ("gas_eu", "Natural gas (Europe)", "PNGASEUUSDM", "$ per MMBtu", None, "Europe's storage levels, Russian and Norwegian supply, LNG ships. Matters for European industry.", []),
    ("gold", "Gold", None, "", "GLD", "Rises when people want safety: wars, falling real interest rates, a weak dollar, central bank buying.", ["NEM"]),
    ("silver", "Silver", None, "", "SLV", "Half safe-haven, half industrial metal (solar panels, electronics).", ["NEM"]),
    ("copper", "Copper", "PCOPPUSDM", "$ per tonne", "CPER", "The 'economy metal': building, power grids, data centers and EVs all need it. China buys about half.", ["FCX"]),
    ("rare", "Rare earths & strategic metals", None, "", "REMX", "Magnets for EVs, wind turbines, missiles and robots. China mines and refines most of it, so its export bans and US government deals move it.", ["USAR"]),
    ("alu", "Aluminium", "PALUMUSDM", "$ per tonne", None, "Used in cars, planes, packaging. Tariffs and Chinese output move it.", []),
    ("nickel", "Nickel", "PNICKUSDM", "$ per tonne", None, "Batteries and steel. Indonesia now produces most of the world's supply.", []),
    ("uranium", "Uranium", "PURANUSDM", "$ per pound", "URA", "Fuel for nuclear plants. New reactors and power deals for AI data centers push it up.", ["CEG", "SMR", "VST"]),
    ("iron", "Iron ore", "PIORECRUSDM", "$ per tonne", None, "Steel's main ingredient. Almost a pure bet on China's building activity.", []),
    ("wheat", "Wheat", "PWHEAMTUSDM", "$ per tonne", "WEAT", "Weather, harvests, and the Black Sea (Russia and Ukraine export a lot of it).", ["WMT", "MCD", "KO"]),
]
FX = [("USD", "US dollar"), ("JPY", "Japanese yen"), ("GBP", "British pound"), ("CNY", "Chinese yuan"), ("CHF", "Swiss franc"),
      ("INR", "Indian rupee"), ("KRW", "Korean won"), ("BRL", "Brazilian real"), ("MXN", "Mexican peso")]
BANKS = [  # bank, country, FRED series for its rate, what the series is
    ("Fed", "United States", "DFEDTARU", "Fed funds target (upper end)"),
    ("ECB", "Euro area", "ECBDFR", "ECB deposit rate"),
    ("BoE", "United Kingdom", "IUDSOIA", "Overnight rate (SONIA, follows the Bank Rate)"),
    ("BoJ", "Japan", "IRSTCI01JPM156N", "Overnight rate (monthly)"),
    ("PBoC", "China", "IRSTCI01CNM156N", "Overnight rate (monthly)"),
]
TRADE = [  # key, label, FRED series, unit, plain explanation
    ("imp_cn", "US imports from China", "IMPCH", "$M per month", "How much the US buys from China. Falling = the two economies separating (tariffs, moving factories)."),
    ("exp_cn", "US exports to China", "EXPCH", "$M per month", "How much the US sells to China (soybeans, chips, planes). Drops when China retaliates."),
    ("balance", "US trade balance (all countries)", "BOPGSTB", "$M per month", "Exports minus imports. Negative = the US buys more than it sells."),
    ("customs", "US customs duties (tariff money collected)", "B235RC1Q027SBEA", "$bn per year (rate)", "Money the US government collects from tariffs. A direct measure of how much tariffs bite."),
    ("tpu", "US trade-policy uncertainty", "EPUTRADE", "index", "Counts newspaper articles about trade-policy uncertainty. Spikes when tariffs are threatened or changed."),
    ("gepu", "Global economic uncertainty", "GEPUCURRENT", "index", "The same idea for the whole world economy, from newspapers in 20+ countries."),
    ("cn_exports", "China's exports (all countries)", "XTEXVA01CNM667S", "$ per month", "How much China sells abroad. Strong = China's factories busy, often at others' expense."),
]
EURO = [("ea_gdp", "Euro area real GDP", "CLVMNACSCAB1GQEA19", "yoy"), ("ea_hicp", "Euro area inflation", "CP0000EZ19M086NEST", "yoy"),
        ("de10", "German 10-year yield", "IRLTLT01DEM156N", "level"), ("cny", "Chinese yuan per US dollar", "DEXCHUS", "level")]
CLI = ["USA", "CHN", "DEU", "JPN", "GBR", "FRA", "ITA", "IND", "BRA", "KOR", "CAN", "ESP", "MEX", "AUS"]

THEMES = [
    ("trade", "Trade & tariffs", r"\b(tariffs?|trade (war|deal|talks|deficit|surplus|agreement)|import(s|ed)?|export(s|ed)?|customs|wto|supply chains?|shipping|freight|ports?|strait|red sea|canal)\b"),
    ("energy", "Energy", r"\b(oil|crude|brent|opec|natural gas|lng|gasoline|diesel|refiner\w*|pipeline|energy prices?|nuclear|power prices?)\b"),
    ("resources", "Metals & food", r"\b(copper|gold|silver|lithium|nickel|uranium|rare earths?|critical minerals|iron ore|steel|aluminium|aluminum|wheat|grain|soybeans?|corn|cocoa|coffee|fertili[sz]er)\b"),
    ("china", "China", r"\b(china|chinese|beijing|xi jinping|yuan|pboc|hong kong|taiwan)\b"),
    ("europe", "Europe", r"\b(europe(an)?|euro ?zone|euro area|ecb|eu\b|brussels|germany|german|france|french|italy|spain|uk\b|britain|british|bank of england)\b"),
    ("geo", "Wars & geopolitics", r"\b(war|attack|missiles?|strikes?|ceasefire|sanctions?|military|troops|invasion|conflict|nato|iran|israel|russia|ukraine|gaza|north korea|coup)\b"),
    ("banks", "Central banks & currencies", r"\b(central bank|rate (cut|hike|decision)|interest rates?|bank of japan|boj|ecb|bank of england|fed\b|federal reserve|yen|euro\b|dollar|currenc(y|ies)|bond yields?)\b"),
    ("emerging", "India, Japan & emerging", r"\b(india|indian|japan|japanese|brazil|mexico|indonesia|saudi|turkey|south africa|argentina|vietnam|korea|emerging markets?)\b"),
]
SEARCHES = [
    ('tariffs OR "trade war" OR "trade deal" OR "trade talks"', "trade"),
    ('OPEC OR "oil prices" OR "natural gas prices" OR LNG', "energy"),
    ('"China economy" OR "Chinese economy" OR yuan OR PBOC OR "China exports"', "china"),
    ('ECB OR eurozone economy OR "European Union" economy OR "Bank of England"', "europe"),
    ('sanctions OR ceasefire OR missile OR "military" geopolitics markets', "geo"),
    ('"Bank of Japan" OR "central bank" rates OR "currency" dollar', "banks"),
    ('copper OR lithium OR "rare earths" OR "critical minerals" OR "gold price"', "resources"),
    ('"supply chain" OR shipping OR "Red Sea" OR freight rates', "trade"),
    ('India economy OR Japan economy OR "emerging markets" OR Brazil economy', "emerging"),
]
Q_THEME = dict(SEARCHES)


def themes_of(text, q=None):
    out = [k for k, _, rx in THEMES if re.search(rx, text or "", re.I)]
    if q and Q_THEME.get(q) and Q_THEME[q] not in out:
        out.insert(0, Q_THEME[q])
    return out[:3] or ["other"]


def news(errors):
    fresh = []
    for q, th in SEARCHES:
        try:
            for x in ext.gnews(q, days=2):
                x["q"] = q
                fresh.append(x)
        except Exception as e:
            errors[f"gnews:{th}"] = str(e)[:80]
    fresh = [x for x in fresh if any(re.search(rx, x["title"], re.I) for _, _, rx in THEMES)]
    store = ext.news_store("world_news", fresh)
    return ext.cluster(store, themes_of, keep_days=14, max_out=600)


# ---------------------------------------------------------------- helpers
def _yoy(obs):
    """[[date, level], ...] -> [[date, % change vs a year earlier], ...] (works for monthly and quarterly)."""
    by = {d: v for d, v in obs}
    out = []
    for d, v in obs:
        y = f"{int(d[:4]) - 1}{d[4:]}"
        if y in by and by[y]:
            out.append([d, round((v / by[y] - 1) * 100, 2)])
    return out


def _chg(obs, days):
    if not obs:
        return None
    cut = (dt.date.fromisoformat(obs[-1][0]) - dt.timedelta(days=days)).isoformat()
    base = next((v for d, v in reversed(obs) if d <= cut), None)
    return round((obs[-1][1] / base - 1) * 100, 2) if base else None


def get_bytes(url):
    import requests
    r = requests.get(url, headers={"User-Agent": BROWSER_UA}, timeout=60)
    r.raise_for_status()
    return r.content


def sdmx(j):
    """SDMX-JSON (1.0 or 2.0) -> {series_key_tuple_of_ids: [[period, value], ...]}"""
    root = j.get("data", j)
    ds = root["dataSets"][0]
    st = root.get("structure") or (root.get("structures") or [{}])[0]
    sdims = st["dimensions"]["series"]
    odim = st["dimensions"]["observation"][0]["values"]
    out = {}
    for key, s in (ds.get("series") or {}).items():
        idx = [int(i) for i in key.split(":")]
        ids = tuple(sdims[n]["values"][i]["id"] for n, i in enumerate(idx))
        pts = []
        for oi, val in (s.get("observations") or {}).items():
            v = val[0] if isinstance(val, list) else val
            if v is not None:
                pts.append([odim[int(oi)]["id"], float(v)])
        out[ids] = sorted(pts)
    return out, [d["id"] for d in sdims]


# ---------------------------------------------------------------- parts
def resources(errors):
    syms = [r[4] for r in RES if r[4]]
    px, errs = ext.closes(syms)
    errors.update({f"px:{k}": v for k, v in errs.items()})
    out = []
    for k, name, sid, unit, etf, why, tick in RES:
        row = {"k": k, "name": name, "unit": unit, "etf": etf, "why": why, "tickers": tick}
        if sid:
            try:
                o = ext.fred(sid, years=3)
                row.update({"series": sid, "obs": o, "last": o[-1][1], "asOf": o[-1][0], "m1": _chg(o, 31), "y1": _chg(o, 365)})
            except Exception as e:
                errors[f"fred:{sid}"] = str(e)[:60]
        p = ext.perf(px.get(etf)) if etf else None
        if p:
            row["move"] = p
        if row.get("obs") or row.get("move"):
            out.append(row)
    return out


def currencies(errors):
    start = (today() - dt.timedelta(days=400)).isoformat()
    j = get(f"https://data-api.ecb.europa.eu/service/data/EXR/D.{'+'.join(c for c, _ in FX)}.EUR.SP00.A",
            params={"startPeriod": start, "format": "jsondata"}, headers={"User-Agent": BROWSER_UA, "Accept": "application/json"}, host_gap=0.5, timeout=40)
    ser, dims = sdmx(j)
    ci = dims.index("CURRENCY")
    per_eur = {k[ci]: v for k, v in ser.items()}
    usd = dict(per_eur.get("USD", []))
    out = []
    # EUR/USD first (dollars for one euro), then each currency against the dollar (units per 1 USD)
    eu = per_eur.get("USD", [])
    if eu:
        out.append({"pair": "EUR/USD", "name": "Euro in dollars", "obs": [[d, round(v, 4)] for d, v in eu][-260:], "last": eu[-1][1], "asOf": eu[-1][0],
                    "w1": _chg(eu, 7), "m1": _chg(eu, 31), "y1": _chg(eu, 365), "note": "Up = the euro buys more dollars (your euros are worth more in US stocks)."})
    for c, nm in FX:
        if c == "USD" or c not in per_eur:
            continue
        if c == "GBP":  # quoted the usual way: dollars per pound
            o = [[d, round(usd[d] / v, 4)] for d, v in per_eur[c] if usd.get(d) and v]
            pair, name, note = "GBP/USD", "Pound in dollars", "Up = the pound is stronger."
        else:
            o = [[d, round(v / usd[d], 4)] for d, v in per_eur[c] if usd.get(d)]
            pair, name, note = f"USD/{c}", f"{nm} per dollar", f"Up = the dollar is stronger against the {nm.split()[-1]}."
        if len(o) < 30:
            continue
        out.append({"pair": pair, "name": name, "obs": o[-260:], "last": o[-1][1], "asOf": o[-1][0],
                    "w1": _chg(o, 7), "m1": _chg(o, 31), "y1": _chg(o, 365), "note": note})
    return out


def banks(errors):
    ev = read_json(CURATED / "world_events.json", {}) or {}
    from config import FOMC_DAYS
    t0 = today().isoformat()
    # the Fed list in config.py is the master copy (it has this year's meetings too)
    nxt = {"Fed": next((d for d in FOMC_DAYS if d >= t0), None)}
    for e in sorted(ev.get("events", []), key=lambda e: e["date"]):
        if e.get("kind") == "bank" and e["date"] >= t0:
            nxt.setdefault(e["bank"], e["date"])
    out = []
    for b, country, sid, what in BANKS:
        row = {"bank": b, "country": country, "series": sid, "what": what, "next": nxt.get(b)}
        try:
            o = ext.fred(sid, years=3)
            row.update({"obs": o, "rate": o[-1][1], "asOf": o[-1][0]})
            # last change: walk back to the last different value
            last = o[-1][1]
            prev = next(((d, v) for d, v in reversed(o) if abs(v - last) >= 0.1), None)
            if prev:
                after = next(d for d, v in o if d > prev[0])
                row["lastChange"] = {"date": after, "from": prev[1], "to": last}
        except Exception as e:
            errors[f"bank:{b}"] = str(e)[:60]
        out.append(row)
    return out


def trade(errors):
    out = []
    for k, label, sid, unit, plain in TRADE:
        try:
            o = ext.fred(sid, years=8 if k in ("customs",) else 5)
            row = {"k": k, "label": label, "series": sid, "unit": unit, "plain": plain, "obs": o, "last": o[-1][1], "asOf": o[-1][0]}
            if k not in ("tpu", "gepu", "balance"):
                yy = _yoy(o)
                row["yoy"] = yy[-1][1] if yy else None
            else:
                base = [v for d, v in o if d >= (today() - dt.timedelta(days=365 * 3)).isoformat()]
                row["avg3y"] = round(sum(base) / len(base), 1) if base else None
            out.append(row)
        except Exception as e:
            errors[f"trade:{sid}"] = str(e)[:60]
    return out


def gscpi(errors):
    import xlrd
    b = get_bytes("https://www.newyorkfed.org/medialibrary/research/interactives/gscpi/downloads/gscpi_data.xlsx")
    wb = xlrd.open_workbook(file_contents=b)
    pts = []
    for sh in wb.sheets():
        if "gscpi" not in sh.name.lower() and sh.nrows < 100:
            continue
        for r in range(sh.nrows):
            row = sh.row_values(r)
            if len(row) < 2:
                continue
            d, v = row[0], row[1]
            try:
                if isinstance(d, float) and d > 20000:
                    d = xlrd.xldate_as_datetime(d, wb.datemode).date().isoformat()
                elif isinstance(d, str) and re.match(r"\d{1,2}-[A-Za-z]{3}-\d{4}", d.strip()):
                    d = dt.datetime.strptime(d.strip(), "%d-%b-%Y").date().isoformat()
                else:
                    continue
                pts.append([d, round(float(v), 2)])
            except Exception:
                continue
        if len(pts) > 100:
            break
    pts = sorted({d: [d, v] for d, v in pts}.values())
    if len(pts) < 24:
        raise RuntimeError("GSCPI: could not read the file")
    return {"obs": pts[-120:], "last": pts[-1][1], "asOf": pts[-1][0],
            "plain": "0 = normal pressure on global supply chains. Above 1 = clearly stressed (ships late, parts scarce, costs rising); it hit 4.3 in Dec 2021."}


def gpr(errors):
    import xlrd
    b = get_bytes("https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls")
    wb = xlrd.open_workbook(file_contents=b)
    sh = wb.sheet_by_index(0)
    head = [str(x).strip().lower() for x in sh.row_values(0)]
    col = lambda *names: next((head.index(n) for n in names if n in head), None)
    ci_day, ci_date, ci_v, ci_ma7, ci_ma30, ci_ev = col("day"), col("date"), col("gprd"), col("gprd_ma7"), col("gprd_ma30"), col("event")
    if ci_v is None:
        raise RuntimeError(f"GPR: columns not found {head[:10]}")
    rows = []
    for r in range(1, sh.nrows):
        x = sh.row_values(r)
        d = None
        try:
            if ci_day is not None and x[ci_day]:
                s = str(int(float(x[ci_day])))
                d = f"{s[:4]}-{s[4:6]}-{s[6:8]}"
            elif ci_date is not None and isinstance(x[ci_date], float):
                d = xlrd.xldate_as_datetime(x[ci_date], wb.datemode).date().isoformat()
            v = float(x[ci_v])
        except Exception:
            continue
        if not d:
            continue
        rows.append([d, round(v, 1), round(float(x[ci_ma7]), 1) if ci_ma7 is not None and x[ci_ma7] not in ("", None) else None,
                     str(x[ci_ev]).strip()[:120] if ci_ev is not None and x[ci_ev] else ""])
    rows.sort()
    if len(rows) < 60:
        raise RuntimeError("GPR: too few rows")
    recent = rows[-400:]
    base = [r[1] for r in rows[-365 * 3:]]
    avg = sum(base) / len(base)
    # the biggest days of the last year, with the event the authors noted (if any)
    spikes = sorted([r for r in rows[-365:]], key=lambda r: -r[1])[:8]
    # tense periods of the last year: days at least double the 3-year average, grouped when less than 3 weeks apart
    hot = [r for r in rows[-365:] if r[1] >= avg * 2]
    eps = []
    for r in hot:
        if eps and (dt.date.fromisoformat(r[0]) - dt.date.fromisoformat(eps[-1]["end"])).days <= 21:
            e = eps[-1]
            e["end"], e["days"] = r[0], e["days"] + 1
            if r[1] > e["peak"]:
                e["peak"], e["peakDate"] = r[1], r[0]
        else:
            eps.append({"start": r[0], "end": r[0], "peak": r[1], "peakDate": r[0], "days": 1})
    eps = sorted(sorted(eps, key=lambda e: -e["peak"])[:5], key=lambda e: e["start"])
    return {"obs": [[r[0], r[1], r[2]] for r in recent], "last": recent[-1][1], "ma7": recent[-1][2], "asOf": recent[-1][0],
            "avg3y": round(avg, 1), "spikes": [{"date": r[0], "v": r[1], "event": r[3]} for r in sorted(spikes)], "episodes": eps,
            "plain": "Counts newspaper articles about wars, terrorism and military tensions (Caldara & Iacoviello, Federal Reserve). 100 = the 1985-2019 average."}


def fear_greed(errors):
    j = get("https://production.dataviz.cnn.io/index/fearandgreed/graphdata",
            headers={"User-Agent": BROWSER_UA, "Accept": "application/json", "Referer": "https://edition.cnn.com/", "Origin": "https://edition.cnn.com"}, host_gap=0.5)
    fg = j.get("fear_and_greed") or {}
    hist = [[dt.datetime.fromtimestamp(p["x"] / 1000, dt.timezone.utc).date().isoformat(), round(p["y"], 1)]
            for p in (j.get("fear_and_greed_historical") or {}).get("data", [])]
    parts = {}
    for k, v in j.items():
        if isinstance(v, dict) and "score" in v and k not in ("fear_and_greed", "fear_and_greed_historical", "market_momentum_sp125", "market_volatility_vix_50"):
            parts[k] = {"score": round(v.get("score") or 0, 1), "rating": v.get("rating")}
    return {"score": round(fg.get("score") or 0, 1), "rating": fg.get("rating"), "asOf": (fg.get("timestamp") or "")[:10],
            "prev": {k: round(fg.get(f"previous_{k}") or 0, 1) for k in ("close", "1_week", "1_month", "1_year")},
            "hist": hist[-260:], "parts": parts}


def oecd_cli(errors):
    start = f"{today().year - 3}-01"
    j = get(f"https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,4.1/{'+'.join(CLI)}.M.LI...AA...H",
            params={"startPeriod": start, "format": "jsondata"}, headers={"User-Agent": BROWSER_UA, "Accept": "application/json"}, host_gap=1, timeout=40)
    ser, dims = sdmx(j)
    ai = dims.index("REF_AREA")
    out = {}
    for k, o in ser.items():
        if len(o) < 6:
            continue
        last, prev = o[-1][1], o[-4][1] if len(o) >= 4 else o[0][1]
        out[k[ai]] = {"obs": o[-36:], "last": round(last, 2), "asOf": o[-1][0], "chg3m": round(last - prev, 2),
                      "state": ("Expanding" if last >= 100 and last > prev else "Slowing" if last >= 100 else "Recovering" if last > prev else "Contracting")}
    return out


def euro(errors):
    out = {}
    for k, label, sid, how in EURO:
        try:
            o = ext.fred(sid, years=6)
            if how == "yoy":
                o = _yoy(o)
            out[k] = {"label": label, "series": sid, "obs": o[-60:], "last": o[-1][1], "asOf": o[-1][0]}
        except Exception as e:
            errors[f"euro:{sid}"] = str(e)[:60]
    return out


def hightech(errors):
    j = get("https://api.worldbank.org/v2/country/CN;US;DE;JP;KR;IN/indicator/TX.VAL.TECH.CD",
            params={"format": "json", "date": f"{today().year - 8}:{today().year}", "per_page": 200}, host_gap=0.5, timeout=40)
    rows = {}
    for r in (j[1] if isinstance(j, list) and len(j) > 1 and j[1] else []):
        if r.get("value") is not None:
            rows.setdefault(r["countryiso3code"], []).append([int(r["date"]), round(r["value"] / 1e9, 1)])
    return {k: sorted(v) for k, v in rows.items()}


def odds(errors):
    seen, out = set(), []
    for tag in ("tariffs", "geopolitics", "china", "economy", "oil", "middle-east", "ukraine"):
        try:
            for e in ext.polymarket(tag, 8):
                if e["url"] not in seen:
                    seen.add(e["url"])
                    out.append({**e, "tag": tag})
        except Exception as e:
            errors[f"odds:{tag}"] = str(e)[:60]
    out.sort(key=lambda e: -e["vol"])
    return out[:24]


def events():
    ev = read_json(CURATED / "world_events.json", {}) or {}
    t0 = today().isoformat()
    out = []
    for e in ev.get("events", []):
        if (e.get("end") or e["date"]) < t0:
            continue
        x = dict(e)
        if e.get("time") and e.get("tz"):
            h, m = map(int, e["time"].split(":"))
            local = dt.datetime.fromisoformat(e["date"]).replace(hour=h, minute=m, tzinfo=ZoneInfo(e["tz"]))
            x["ts"] = int(local.timestamp())
        out.append(x)
    return sorted(out, key=lambda e: e["date"])


# ---------------------------------------------------------------- US vs China scoreboard
def scoreboard(out, errors):
    ai = read_json(DATA / "aitech.json", {}) or {}
    ctry = (read_json(DATA / "macro" / "countries.json", {}) or {}).get("countries", {})
    px, _ = ext.closes(["SPY", "FXI", "KWEB", "MCHI", "QQQ"])
    P = {s: ext.perf(c) for s, c in px.items()}
    rows = []

    def add(k, area, us, cn, unit, better, how, src, fmt="num"):
        if us is None or cn is None:
            return
        lead = "Even" if abs(us - cn) < 1e-9 else ("US" if (us > cn) == (better == "high") else "China")
        share = None
        if fmt == "count" and (us + cn) > 0:
            share = round(us / (us + cn) * 100)
        elif fmt == "pct":  # tug-of-war position from the gap in percentage points (capped)
            share = round(50 + max(-45, min(45, (us - cn) * (1.5 if better == "high" else -1.5))))
        rows.append({"k": k, "area": area, "us": us, "cn": cn, "unit": unit, "lead": lead, "share": share, "how": how, "src": src})

    if P.get("SPY") and P.get("FXI"):
        add("stocks", "Stock market, last 12 months", P["SPY"].get("y1"), P["FXI"].get("y1"), "% in US$", "high",
            "S&P 500 (SPY) vs China's big companies (FXI), both in dollars.", "Nasdaq prices", "pct")
    ep = ((ai.get("epoch") or {}).get("notable") or {}).get("last12") or {}
    if ep:
        add("frontier", "Notable AI models, last 12 months", ep.get("US"), ep.get("China"), "models", "high",
            "Models that Epoch AI counts as notable (state of the art, widely used or historically important).", "Epoch AI", "count")
    lg = ((ai.get("epoch") or {}).get("large") or {}).get("last12") or {}
    if lg:
        add("compute", "Very large AI models, last 12 months", lg.get("US"), lg.get("China"), "models", "high",
            "Models trained with huge computing power (over 10^23 operations). Shows who can afford the biggest training runs.", "Epoch AI", "count")
    m90 = (ai.get("models") or {}).get("by90") or {}
    if m90:
        add("releases", "New AI models on OpenRouter, 90 days", m90.get("US"), m90.get("China"), "models", "high",
            "New models from US and Chinese labs offered to developers on OpenRouter.", "OpenRouter", "count")
    hf = (ai.get("open") or {}).get("by") or {}
    if hf:
        add("open", "Top-50 trending open models", hf.get("US"), hf.get("China"), "models", "high",
            "Which country's labs made the open models developers are downloading most this week.", "Hugging Face", "count")
    us_g, cn_g = (ctry.get("USA", {}).get("imf", {}).get("NGDP_RPCH") or [[0, None]])[-1], (ctry.get("CHN", {}).get("imf", {}).get("NGDP_RPCH") or [[0, None]])[-1]
    if us_g[1] is not None and cn_g[1] is not None:
        add("growth", f"Economic growth ({us_g[0]})", us_g[1], cn_g[1], "% a year", "high",
            "Real GDP growth. China's official figure; many economists think the true number is lower.", "World Bank", "pct")
    ht = out.get("hightech") or {}
    u, c = (ht.get("USA") or [[0, None]])[-1], (ht.get("CHN") or [[0, None]])[-1]
    if u[1] and c[1]:
        add("hightech", f"High-tech exports ({min(u[0], c[0])})", u[1], c[1], "$bn", "high",
            "Exports of chips, computers, phones, medicines, planes and other high-tech goods.", "World Bank", "count")
    cny = (out.get("euro") or {}).get("cny")
    if cny:
        o = cny["obs"]
        ch = _chg(o, 365)
        if ch is not None:
            rows.append({"k": "yuan", "area": "Yuan vs dollar, 12 months", "us": None, "cn": None, "unit": "", "lead": "China" if ch < 0 else "US",
                         "share": round(50 + max(-45, min(45, ch * 5))), "how": f"The yuan {'gained' if ch < 0 else 'lost'} {abs(ch):.1f}% against the dollar. A weaker yuan makes Chinese exports cheaper.",
                         "src": "FRED", "text": f"{'+' if ch > 0 else ''}{ch:.1f}% dollar"})
    chart = {}
    for s in ("SPY", "FXI", "KWEB"):
        c = px.get(s) or []
        c = c[-252:]
        if c:
            chart[s] = [[d, round(v / c[0][1] * 100, 2)] for d, v in c]
    return {"rows": rows, "chart": chart, "lead": {"US": sum(1 for r in rows if r["lead"] == "US"), "China": sum(1 for r in rows if r["lead"] == "China")}}


def run(mode="daily"):
    errors = {}
    prev = read_json(DATA / "intl.json", {}) or {}
    out = {"generated": iso(), "themes": [{"k": k, "name": n} for k, n, _ in THEMES]}
    parts = [("news", news), ("odds", odds), ("fearGreed", fear_greed)]
    if mode in ("daily", "weekly") or not prev.get("resources"):
        parts += [("resources", resources), ("fx", currencies), ("banks", banks), ("trade", trade), ("gscpi", gscpi), ("gpr", gpr),
                  ("cli", oecd_cli), ("euro", euro), ("hightech", hightech)]
    status = {}
    for key, fn in parts:
        t0 = time.time()
        try:
            out[key] = fn(errors)
            status[key] = {"ok": iso(), "s": round(time.time() - t0, 1)}
        except Exception as e:
            errors[key] = str(e)[:120]
            status[key] = {"err": str(e)[:120]}
    for key in ("news", "odds", "fearGreed", "resources", "fx", "banks", "trade", "gscpi", "gpr", "cli", "euro", "hightech"):
        if key not in out and key in prev:
            out[key] = prev[key]
            status.setdefault(key, {})["kept"] = (prev.get("status", {}).get(key) or {}).get("ok") or prev.get("generated")
    try:
        out["vs"] = scoreboard(out, errors)
    except Exception as e:
        errors["vs"] = str(e)[:120]
        if prev.get("vs"):
            out["vs"] = prev["vs"]
    out["events"] = events()
    out["status"] = {**(prev.get("status") or {}), **status}
    write_json(DATA / "intl.json", out)
    return errors
