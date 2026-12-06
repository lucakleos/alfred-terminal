"""Daily price history (2 years) for the watchlist and benchmarks.

Primary: Yahoo chart endpoint (consolidated volume). Backup: Alpaca free IEX bars
(volume there is IEX-only, so relative volume is still fine but totals are smaller).
"""
import datetime as dt

from common import ALPACA_KEY, ALPACA_SECRET, BROWSER_UA, cache_get, cache_put, get
from config import BENCHMARKS, WATCHLIST, yahoo_symbol


def daily(sym):
    """2 years of daily bars from the first free source that answers: Yahoo (two hosts), Nasdaq, Stooq."""
    errs = []
    for fn in (yahoo_daily, lambda s: yahoo_daily(s, host="query2"), nasdaq_daily, stooq_daily):
        try:
            rows = fn(sym)
            if rows and len(rows) >= 30:
                return rows
            errs.append("too few rows")
        except Exception as e:
            errs.append(str(e)[:60])
    raise RuntimeError(" | ".join(errs))


NASDAQ_CLASS = {"SPY": "etf", "QQQ": "etf", "IWM": "etf", "RSP": "etf", "TLT": "etf", "HYG": "etf"}


NASDAQ_INDEX = {"^GSPC": "SPX", "^NDX": "NDX", "^RUT": "RUT", "^DJI": "INDU", "^VIX": "VIX", "^VIX9D": "VIX9D", "^VIX3M": "VIX3M"}


def nasdaq_daily(sym):
    if sym in NASDAQ_INDEX:
        classes, code = ["index"], NASDAQ_INDEX[sym]
    elif "^" in sym or "=" in sym or sym.endswith("-USD"):
        raise RuntimeError("nasdaq: not a stock")
    else:
        classes, code = ([NASDAQ_CLASS[sym]] if sym in NASDAQ_CLASS else ["stocks", "etf"]), sym.replace("-", ".")
    end = dt.date.today()
    for cls in classes:
        j = get(f"https://api.nasdaq.com/api/quote/{code}/historical",
                params={"assetclass": cls, "fromdate": (end - dt.timedelta(days=1850)).isoformat(), "todate": end.isoformat(), "limit": 9999},
                headers={"User-Agent": BROWSER_UA, "Accept": "application/json", "Origin": "https://www.nasdaq.com",
                         "Referer": "https://www.nasdaq.com/"}, host_gap=0.6, tries=2)
        rows = (((j or {}).get("data") or {}).get("tradesTable") or {}).get("rows") or []
        if rows:
            n = lambda v: float(str(v).replace("$", "").replace(",", "")) if v not in (None, "", "N/A") else None
            out = []
            for r in rows:
                m, d, y = r["date"].split("/")
                o, h, l, c = n(r["open"]), n(r["high"]), n(r["low"]), n(r["close"])
                if None in (o, h, l, c):
                    continue
                out.append([f"{y}-{m}-{d}", o, h, l, c, int(n(r.get("volume")) or 0)])
            return sorted(out)
    raise RuntimeError("nasdaq: no rows")


STOOQ = {"^GSPC": "^spx", "^NDX": "^ndx", "^DJI": "^dji", "^VIX": "^vix", "GC=F": "gc.f", "SI=F": "si.f", "CL=F": "cl.f",
         "NG=F": "ng.f", "HG=F": "hg.f", "EURUSD=X": "eurusd", "USDJPY=X": "usdjpy", "BTC-USD": "btcusd", "ETH-USD": "ethusd",
         "^N225": "^nkx", "^FTSE": "^ftm", "^GDAXI": "^dax", "^HSI": "^hsi", "^STOXX50E": "^stx", "^IBEX": "^ibex", "DX-Y.NYB": "dx.f"}


def stooq_daily(sym):
    s = STOOQ.get(sym) or (sym.lower().replace("-", ".") + ".us" if "^" not in sym else None)
    if not s:
        raise RuntimeError("stooq: no symbol")
    txt = get("https://stooq.com/q/d/l/", params={"s": s, "i": "d", "d1": (dt.date.today() - dt.timedelta(days=1850)).strftime("%Y%m%d")},
              headers={"User-Agent": BROWSER_UA}, as_json=False, host_gap=0.5, tries=2)
    out = []
    for line in txt.splitlines()[1:]:
        p = line.split(",")
        if len(p) >= 5 and p[0][:2] in ("19", "20"):
            try:
                out.append([p[0], float(p[1]), float(p[2]), float(p[3]), float(p[4]), int(float(p[5])) if len(p) > 5 and p[5] else 0])
            except ValueError:
                pass
    if not out:
        raise RuntimeError("stooq: " + txt[:60].replace("\n", " "))
    return out


def yahoo_daily(sym, host="query1"):
    j = get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{sym}",
            params={"range": "5y", "interval": "1d", "includePrePost": "false"},
            headers={"User-Agent": BROWSER_UA}, host_gap=0.4)
    r = j["chart"]["result"][0]
    q = r["indicators"]["quote"][0]
    out = []
    for i, ts in enumerate(r.get("timestamp") or []):
        o, h, l, c, v = (q[k][i] for k in ("open", "high", "low", "close", "volume"))
        if None in (o, h, l, c):
            continue
        d = dt.datetime.fromtimestamp(ts + r["meta"].get("gmtoffset", 0), dt.timezone.utc).date().isoformat()
        out.append([d, round(o, 4), round(h, 4), round(l, 4), round(c, 4), int(v or 0)])
    # merge duplicates of the same date (Yahoo sometimes repeats the live day)
    ded = {}
    for row in out:
        ded[row[0]] = row
    return [ded[k] for k in sorted(ded)]


def alpaca_daily(sym):
    if not ALPACA_KEY:
        raise RuntimeError("no Alpaca key")
    start = (dt.date.today() - dt.timedelta(days=1850)).isoformat()
    bars, token = [], None
    while True:
        params = {"timeframe": "1Day", "start": start, "limit": 10000, "feed": "iex", "adjustment": "all"}
        if token:
            params["page_token"] = token
        j = get(f"https://data.alpaca.markets/v2/stocks/{sym}/bars", params=params,
                headers={"APCA-API-KEY-ID": ALPACA_KEY, "APCA-API-SECRET-KEY": ALPACA_SECRET}, host_gap=0.35)
        for b in j.get("bars") or []:
            bars.append([b["t"][:10], b["o"], b["h"], b["l"], b["c"], int(b["v"])])
        token = j.get("next_page_token")
        if not token:
            return bars


def run():
    bars = cache_get("bars", {})
    errors = {}
    for t, _, _ in WATCHLIST + [(b[0], b[1], "") for b in BENCHMARKS]:
        print("  ", t, end=" ", flush=True)
        try:
            bars[t] = daily(yahoo_symbol(t))
            continue
        except Exception as e:
            err = f"free sources: {str(e)[:200]}"
        if t.startswith("^"):
            errors[t] = err
            continue
        try:
            bars[t] = alpaca_daily(t)
        except Exception as e:
            errors[t] = f"{err}; alpaca: {str(e)[:100]}"
    cache_put("bars", bars)
    return errors
