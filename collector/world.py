"""World & markets: country economies, cross-asset prices, sector / country ETFs, yield curve,
credit spreads, Reddit buzz and daily short-sale volume. All free.

- IMF DataMapper (no key): GDP growth, inflation, unemployment, debt, deficits, current account,
  history + IMF forecasts, ~190 countries.
- FRED (free key): 10-year government bond yields by country, US curve, credit spreads, liquidity.
- Yahoo (no key, from GitHub's servers): ETFs and cross-asset daily history.
- ApeWisdom (no key): most-mentioned tickers on Reddit (r/wallstreetbets, r/stocks...).
- FINRA (no key): daily short-sale volume for every US stock.
"""
import datetime as dt

from common import BROWSER_UA, DATA, FRED_KEY, cache_get, get, iso, today, write_json
from config import WATCHLIST
from prices import daily as yahoo_daily

IMF = "https://www.imf.org/external/datamapper/api/v1"
IMF_IND = [("NGDP_RPCH", "Real GDP growth", "%"), ("PCPIPCH", "Inflation", "%"), ("LUR", "Unemployment", "%"),
           ("GGXWDG_NGDP", "Gov. debt / GDP", "%"), ("GGXCNL_NGDP", "Gov. budget balance / GDP", "%"),
           ("BCA_NGDPD", "Current account / GDP", "%"), ("NGDPDPC", "GDP per person", "$"), ("NGDPD", "GDP (US$ bn)", "$bn")]
COUNTRIES = [("USA", "United States", "US"), ("CHN", "China", "CN"), ("JPN", "Japan", "JP"), ("DEU", "Germany", "DE"),
             ("GBR", "United Kingdom", "GB"), ("FRA", "France", "FR"), ("ITA", "Italy", "IT"), ("ESP", "Spain", "ES"),
             ("CAN", "Canada", "CA"), ("IND", "India", "IN"), ("BRA", "Brazil", "BR"), ("KOR", "South Korea", "KR"),
             ("AUS", "Australia", "AU"), ("MEX", "Mexico", "MX"), ("TWN", "Taiwan", "TW"), ("CHE", "Switzerland", "CH"),
             ("NLD", "Netherlands", "NL"), ("SAU", "Saudi Arabia", "SA"), ("TUR", "Turkey", "TR"), ("ZAF", "South Africa", "ZA"),
             ("ISR", "Israel", "IL"), ("SGP", "Singapore", "SG"), ("IDN", "Indonesia", "ID"), ("ARG", "Argentina", "AR")]
# World Bank equivalents (indicator, scale) used when the IMF API refuses
WB = {"NGDP_RPCH": ("NY.GDP.MKTP.KD.ZG", 1), "PCPIPCH": ("FP.CPI.TOTL.ZG", 1), "LUR": ("SL.UEM.TOTL.ZS", 1),
      "GGXWDG_NGDP": ("GC.DOD.TOTL.GD.ZS", 1), "GGXCNL_NGDP": ("GC.NLD.TOTL.GD.ZS", 1), "BCA_NGDPD": ("BN.CAB.XOKA.GD.ZS", 1),
      "NGDPDPC": ("NY.GDP.PCAP.CD", 1), "NGDPD": ("NY.GDP.MKTP.CD", 1e-9)}
# FRED: OECD long-term (10y) government bond yields, monthly
LONG_YIELD = {"US": "IRLTLT01USM156N", "DE": "IRLTLT01DEM156N", "GB": "IRLTLT01GBM156N", "JP": "IRLTLT01JPM156N",
              "FR": "IRLTLT01FRM156N", "IT": "IRLTLT01ITM156N", "ES": "IRLTLT01ESM156N", "CA": "IRLTLT01CAM156N",
              "AU": "IRLTLT01AUM156N", "KR": "IRLTLT01KRM156N", "CH": "IRLTLT01CHM156N", "NL": "IRLTLT01NLM156N",
              "MX": "IRLTLT01MXM156N", "IN": "INDIRLTLT01STM", "ZA": "IRLTLT01ZAM156N"}
US_EXTRA = [("DGS1MO", "1 month"), ("DGS3MO", "3 month"), ("DGS6MO", "6 month"), ("DGS1", "1 year"), ("DGS2", "2 year"),
            ("DGS5", "5 year"), ("DGS7", "7 year"), ("DGS10", "10 year"), ("DGS20", "20 year"), ("DGS30", "30 year")]
US_RISK = [("BAMLH0A0HYM2", "High-yield credit spread", "%"), ("BAMLC0A0CM", "Investment-grade credit spread", "%"),
           ("NFCI", "Chicago Fed financial conditions (below 0 = loose)", ""), ("T5YIE", "5y inflation expectation", "%"),
           ("DFII10", "10y real yield", "%"), ("WALCL", "Fed balance sheet ($M)", ""), ("M2SL", "M2 money supply ($bn)", ""),
           ("RRPONTSYD", "Reverse repo ($bn)", ""), ("UMCSENT", "Consumer sentiment (UMich)", ""), ("INDPRO", "Industrial production", ""),
           ("RSAFS", "Retail sales ($M)", ""), ("HOUST", "Housing starts (thousands)", ""), ("PCEPILFE", "Core PCE price index", ""),
           ("SAHMREALTIME", "Sahm recession indicator", ""), ("MORTGAGE30US", "30y mortgage rate", "%"), ("ECBDFR", "ECB deposit rate", "%")]
CROSS = [("^GSPC", "S&P 500"), ("^NDX", "Nasdaq 100"), ("^RUT", "Russell 2000"), ("^DJI", "Dow Jones"), ("RSP", "S&P 500 equal weight"),
         ("^VIX", "VIX"), ("^VIX9D", "VIX 9-day"), ("^VIX3M", "VIX 3-month"), ("^TNX", "US 10y yield"), ("DX-Y.NYB", "US dollar index"),
         ("EURUSD=X", "EUR/USD"), ("USDJPY=X", "USD/JPY"), ("GC=F", "Gold"), ("SI=F", "Silver"), ("CL=F", "WTI oil"),
         ("NG=F", "Natural gas"), ("HG=F", "Copper"), ("BTC-USD", "Bitcoin"), ("ETH-USD", "Ether"), ("TLT", "20y+ Treasuries ETF"),
         ("HYG", "High-yield bond ETF"), ("^STOXX50E", "Euro Stoxx 50"), ("^IBEX", "IBEX 35"), ("^N225", "Nikkei 225"),
         ("^HSI", "Hang Seng"), ("^FTSE", "FTSE 100"), ("^GDAXI", "DAX")]
# ETFs that track things Nasdaq doesn't serve (used only if the real series can't be fetched)
PROXY = {"^GSPC": "SPY", "^NDX": "QQQ", "^RUT": "IWM", "^DJI": "DIA", "DX-Y.NYB": "UUP", "EURUSD=X": "FXE", "USDJPY=X": "FXY",
         "GC=F": "GLD", "SI=F": "SLV", "CL=F": "USO", "NG=F": "UNG", "HG=F": "CPER", "BTC-USD": "IBIT", "ETH-USD": "ETHA",
         "^STOXX50E": "FEZ", "^IBEX": "EWP", "^N225": "EWJ", "^HSI": "EWH", "^FTSE": "EWU", "^GDAXI": "EWG", "^TNX": "IEF"}
# honest names when an ETF stands in: what the ETF itself tracks, and which way it moves
PROXY_NAME = {"^TNX": "7-10y Treasury bonds (price, falls when yields rise)", "DX-Y.NYB": "US dollar vs 6 currencies",
              "EURUSD=X": "Euro in dollars (up = stronger euro)", "USDJPY=X": "Japanese yen in dollars (up = stronger yen)"}
SECTOR_ETF = [("XLK", "Technology"), ("XLC", "Communication"), ("XLY", "Consumer discretionary"), ("XLP", "Consumer staples"),
              ("XLF", "Financials"), ("XLV", "Health care"), ("XLI", "Industrials"), ("XLE", "Energy"), ("XLB", "Materials"),
              ("XLU", "Utilities"), ("XLRE", "Real estate"), ("SMH", "Semiconductors"), ("IGV", "Software"), ("XBI", "Biotech"),
              ("ITA", "Aerospace & defense"), ("KRE", "Regional banks"), ("XHB", "Homebuilders"), ("URA", "Uranium/nuclear"), ("REMX", "Rare earths & strategic metals"),
              ("ARKK", "Innovation (ARK)"), ("IWM", "Small caps"), ("MTUM", "Momentum factor"), ("QUAL", "Quality factor"),
              ("VLUE", "Value factor"), ("USMV", "Low volatility factor")]
COUNTRY_ETF = [("SPY", "US"), ("EWJ", "JP"), ("EWG", "DE"), ("EWU", "GB"), ("EWQ", "FR"), ("EWI", "IT"), ("EWP", "ES"),
               ("EWC", "CA"), ("INDA", "IN"), ("EWZ", "BR"), ("EWY", "KR"), ("EWA", "AU"), ("EWW", "MX"), ("EWT", "TW"),
               ("EWL", "CH"), ("EWN", "NL"), ("KSA", "SA"), ("TUR", "TR"), ("EZA", "ZA"), ("EIS", "IL"), ("EWS", "SG"),
               ("EIDO", "ID"), ("ARGT", "AR"), ("FXI", "CN"), ("MCHI", "CN")]


def _perf(rows):
    if not rows or len(rows) < 30:
        return None
    c = [r[4] for r in rows]
    last = c[-1]
    p = lambda n: round((last / c[-1 - n] - 1) * 100, 2) if len(c) > n else None
    ytd_base = next((r[4] for r in reversed(rows) if r[0] < f"{today().year}-01-01"), None)
    hi = max(r[2] for r in rows[-252:])
    return {"last": last, "d1": p(1), "w1": p(5), "m1": p(21), "m3": p(63), "m6": p(126), "y1": p(252),
            "ytd": round((last / ytd_base - 1) * 100, 2) if ytd_base else None, "fromHigh": round((last / hi - 1) * 100, 2),
            "spark": [round(x, 4) for x in c[-130:][::2]]}


def _rrg(rows, spy, back=(20, 15, 10, 5, 0)):
    """[[3-month, 1-month] return minus SPY's, in points] at 20, 15, 10, 5 and 0 sessions ago, on the days both traded."""
    if not rows or not spy:
        return None
    pairs = [(r[4], spy[r[0]]) for r in rows if r[0] in spy and r[4] and spy[r[0]]]
    if len(pairs) < 63 + max(back) + 1:
        return None
    a, b, n = [p[0] for p in pairs], [p[1] for p in pairs], len(pairs)
    rs = lambda k, w: round((a[k] / a[k - w] - b[k] / b[k - w]) * 100, 2)
    return [[rs(n - 1 - k, 63), rs(n - 1 - k, 21)] for k in back]


def fred(sid, start_years=6):
    j = get("https://api.stlouisfed.org/fred/series/observations",
            params={"series_id": sid, "api_key": FRED_KEY, "file_type": "json",
                    "observation_start": (today() - dt.timedelta(days=365 * start_years)).isoformat()}, host_gap=0.55)
    obs = [[o["date"], float(o["value"])] for o in j["observations"] if o["value"] not in (".", "")]
    if len(obs) > 300:
        step = max(1, len(obs) // 300)
        obs = obs[::step] + ([obs[-1]] if obs[-1] != obs[::step][-1] else [])
    return obs


def run():
    errors = {}
    # ---- countries (IMF)
    countries = {code: {"name": name, "iso2": i2, "imf": {}} for code, name, i2 in COUNTRIES}
    wb_used = set()
    for ind, label, unit in IMF_IND:
        try:
            j = get(f"{IMF}/{ind}/{'/'.join(c for c, _, _ in COUNTRIES)}", headers={"User-Agent": BROWSER_UA}, host_gap=1.0)
            vals = j.get("values", {}).get(ind, {})
            for code in countries:
                ser = vals.get(code) or {}
                countries[code]["imf"][ind] = [[int(y), round(v, 2)] for y, v in sorted(ser.items()) if v is not None and int(y) >= today().year - 12 and int(y) <= today().year + 4]
        except Exception as e:
            # IMF sometimes blocks GitHub's servers: fall back to the World Bank (actuals only, no forecasts)
            try:
                wb, scale = WB[ind]
                j = get(f"https://api.worldbank.org/v2/country/{';'.join(c for c, _, _ in COUNTRIES)}/indicator/{wb}",
                        params={"format": "json", "date": f"{today().year - 12}:{today().year}", "per_page": 2000}, host_gap=0.5)
                ser = {}
                for r in (j[1] if isinstance(j, list) and len(j) > 1 and j[1] else []):
                    if r.get("value") is not None:
                        ser.setdefault(r["countryiso3code"], []).append([int(r["date"]), round(r["value"] * scale, 2)])
                for code in countries:
                    countries[code]["imf"][ind] = sorted(ser.get(code, []))
                wb_used.add(ind)
            except Exception as e2:
                errors[f"imf_{ind}"] = f"{str(e)[:60]} / worldbank: {str(e2)[:60]}"
    # ---- bond yields by country (FRED)
    if FRED_KEY:
        for code, c in countries.items():
            sid = LONG_YIELD.get(c["iso2"])
            if sid:
                try:
                    c["yield10"] = fred(sid, 6)
                except Exception as e:
                    errors[f"yield_{code}"] = str(e)[:100]
    # ---- country stock markets (ETFs, in US$)
    etf_by_country = {}
    for sym, i2 in COUNTRY_ETF:
        try:
            pf = _perf(yahoo_daily(sym))
            if pf:
                etf_by_country.setdefault(i2, {"etf": sym, **pf})
        except Exception as e:
            errors[f"etf_{sym}"] = str(e)[:80]
    for code, c in countries.items():
        c["market"] = etf_by_country.get(c["iso2"])
    write_json(DATA / "macro" / "countries.json", {"generated": iso(), "indicators": [{"k": k, "label": l, "unit": u} for k, l, u in IMF_IND],
                                                   "countries": countries,
                                                   "note": "World Bank (latest reported years)" if wb_used else "IMF World Economic Outlook (latest years are IMF forecasts)"})
    # ---- cross-asset, sectors, factors
    markets = {"generated": iso(), "cross": [], "sectors": []}
    hist_rows = {}
    for lst, key in ((CROSS, "cross"), (SECTOR_ETF, "sectors")):
        for sym, label in lst:
            try:
                hist_rows[sym] = yahoo_daily(sym)
                pf = _perf(hist_rows[sym])
                if pf:
                    markets[key].append({"t": sym, "name": label, **pf})
                    continue
            except Exception as e:
                errors[f"y_{sym}"] = str(e)[:80]
            if sym.startswith("^VIX"):   # Yahoo blocks the robots: Cboe publishes the same index for free
                try:
                    from outlook import CBOE, cboe_hist
                    pf = _perf(cboe_hist(CBOE[sym], (today() - dt.timedelta(days=400)).isoformat()))
                    if pf:
                        markets[key].append({"t": sym, "name": label, "src": "Cboe", **pf})
                        errors.pop(f"y_{sym}", None)
                        continue
                except Exception as e:
                    errors[f"y_{sym}"] += f" / cboe: {str(e)[:60]}"
            if sym in PROXY:  # index/future/FX blocked: use the ETF that tracks it
                try:
                    pf = _perf(yahoo_daily(PROXY[sym]))
                    if pf:
                        markets[key].append({"t": sym, "name": PROXY_NAME.get(sym, label), "via": f"{PROXY[sym]} ETF", "proxy": PROXY[sym], **pf})
                        errors.pop(f"y_{sym}", None)
                except Exception as e:
                    errors[f"y_{sym}"] += f" / proxy: {str(e)[:60]}"
    # relative-rotation style numbers for sectors: strength vs S&P and its momentum
    spx = next((x for x in markets["cross"] if x["t"] == "^GSPC"), None)
    try:   # same source and same days for both sides: each ETF vs SPY, plus where it stood 1-4 weeks ago (the graph's tail)
        spy = {r[0]: r[4] for r in (yahoo_daily("SPY") or [])}
    except Exception as e:
        spy, errors["rrg_spy"] = {}, str(e)[:80]
    for s in markets["sectors"] + [x for x in markets["cross"] if x["t"] == "RSP"]:
        tr = _rrg(hist_rows.get(s["t"]), spy)
        if tr:
            s["rsVsSpx3m"], s["rsVsSpx1m"] = tr[-1]
            s["trail"] = tr[:-1]
            s["quadrant"] = ("Leading" if s["rsVsSpx3m"] >= 0 and s["rsVsSpx1m"] >= 0 else "Weakening" if s["rsVsSpx3m"] >= 0
                             else "Improving" if s["rsVsSpx1m"] >= 0 else "Lagging")
    if spx:
        for s in [x for x in markets["sectors"] if "trail" not in x]:
            s["rsVsSpx1m"] = round((s["m1"] or 0) - (spx["m1"] or 0), 2)
            s["rsVsSpx3m"] = round((s["m3"] or 0) - (spx["m3"] or 0), 2)
            s["quadrant"] = ("Leading" if s["rsVsSpx3m"] >= 0 and s["rsVsSpx1m"] >= 0 else "Weakening" if s["rsVsSpx3m"] >= 0
                             else "Improving" if s["rsVsSpx1m"] >= 0 else "Lagging")
    vix = {x["t"]: x["last"] for x in markets["cross"] if x["t"].startswith("^VIX")}
    if len(vix) == 3:
        markets["vixTerm"] = {"9d": vix["^VIX9D"], "30d": vix["^VIX"], "3m": vix["^VIX3M"],
                              "state": "Backwardation (stress)" if vix["^VIX"] > vix["^VIX3M"] else "Contango (normal)"}
    # ---- US curve + risk gauges (FRED)
    if FRED_KEY:
        curve = []
        for sid, label in US_EXTRA:
            try:
                o = fred(sid, 2)
                ago = lambda days: next((v for d, v in reversed(o) if d <= (today() - dt.timedelta(days=days)).isoformat()), None)
                curve.append({"id": sid, "label": label, "now": o[-1][1], "m1": ago(30), "y1": ago(365), "date": o[-1][0]})
            except Exception as e:
                errors[sid] = str(e)[:80]
        markets["curve"] = curve
        try:
            o = fred("DGS10", 2)
            rows = [[d, v, v, v, v, 0] for d, v in o if v is not None]
            pf = _perf(rows)
            if pf:
                last = rows[-1][4]
                pts = lambda n: round(last - rows[-1 - n][4], 2) if len(rows) > n else None
                ytd0 = next((r[4] for r in reversed(rows) if r[0] < f"{today().year}-01-01"), None)
                pf.update({"d1": pts(1), "w1": pts(5), "m1": pts(21), "m3": pts(63), "m6": pts(126), "y1": pts(250),
                           "ytd": round(last - ytd0, 2) if ytd0 is not None else None, "fromHigh": round(last - max(r[4] for r in rows[-250:]), 2)})
                markets["cross"].append({"t": "DGS10", "name": "US 10-year yield", "via": f"FRED, {rows[-1][0]}", "unit": "pt", **pf})
        except Exception as e:
            errors["DGS10 row"] = str(e)[:80]
        risk = []
        for sid, label, unit in US_RISK:
            try:
                risk.append({"id": sid, "label": label, "unit": unit, "obs": fred(sid, 5)})
            except Exception as e:
                errors[sid] = str(e)[:80]
        markets["risk"] = risk
    # ---- Reddit buzz (ApeWisdom)
    try:
        j = get("https://apewisdom.io/api/v1.0/filter/all-stocks/page/1", headers={"User-Agent": BROWSER_UA}, host_gap=1.0)
        mine = {t for t, _, _ in WATCHLIST}
        markets["reddit"] = [{"t": r["ticker"], "name": r.get("name"), "rank": r.get("rank"), "rank24hAgo": r.get("rank_24h_ago"),
                              "mentions": r.get("mentions"), "mentions24hAgo": r.get("mentions_24h_ago"), "upvotes": r.get("upvotes"),
                              "mine": r["ticker"] in mine} for r in j.get("results", [])[:50]]
    except Exception as e:
        errors["reddit"] = str(e)[:100]
    # ---- FINRA daily short-sale volume (last trading day available)
    try:
        markets["shortVolume"] = short_volume()
    except Exception as e:
        errors["finra"] = str(e)[:100]
    try:
        short_history()
    except Exception as e:
        errors["finra_hist"] = str(e)[:100]
    write_json(DATA / "macro" / "markets.json", markets)
    return errors


def short_volume():
    mine = {t.replace(".", "") for t, _, _ in WATCHLIST} | {t for t, _, _ in WATCHLIST}
    d = today()
    for _ in range(7):
        d -= dt.timedelta(days=1)
        if d.weekday() >= 5:
            continue
        try:
            txt = get(f"https://cdn.finra.org/equity/regsho/daily/CNMSshvol{d:%Y%m%d}.txt", as_json=False, host_gap=0.5,
                      headers={"User-Agent": BROWSER_UA}, tries=1)
        except Exception:
            continue
        out = {}
        for line in txt.splitlines()[1:]:
            p = line.split("|")
            if len(p) >= 5 and p[1] in mine:
                short, total = float(p[2]), float(p[4])
                out[p[1]] = {"short": short, "total": total, "pct": round(short / total * 100, 1) if total else None}
        return {"date": d.isoformat(), "data": out,
                "note": "Share of reported volume that was short sales (FINRA). ~40-50% is normal; very high or rising can mean pressure or a squeeze setup."}
    return None


def short_history(days=45, max_new=25):
    """Daily short-sale % per watchlist stock for the last ~2 months (FINRA), kept in the cache."""
    from common import cache_put
    mine = {t.replace(".", "") for t, _, _ in WATCHLIST}
    hist = cache_get("short_hist", {}) or {}
    have = {r[0] for rows in hist.values() for r in rows}
    d, fetched = today(), 0
    for _ in range(days + 20):
        d -= dt.timedelta(days=1)
        if d.weekday() >= 5 or d.isoformat() in have or fetched >= max_new:
            continue
        try:
            txt = get(f"https://cdn.finra.org/equity/regsho/daily/CNMSshvol{d:%Y%m%d}.txt", as_json=False, host_gap=0.4,
                      headers={"User-Agent": BROWSER_UA}, tries=1)
        except Exception:
            continue
        fetched += 1
        for line in txt.splitlines()[1:]:
            p = line.split("|")
            if len(p) >= 5 and p[1] in mine and float(p[4] or 0) > 0:
                hist.setdefault(p[1], []).append([d.isoformat(), round(float(p[2]) / float(p[4]) * 100, 1), int(float(p[2])), int(float(p[4]))])
    cut = (today() - dt.timedelta(days=days * 1.5)).isoformat()
    for k in hist:
        hist[k] = sorted({r[0]: r for r in hist[k] if r[0] >= cut}.values())
    cache_put("short_hist", hist)
