"""Daily price history (2 years) for the watchlist and benchmarks.

Primary: Yahoo chart endpoint (consolidated volume). Backup: Alpaca free IEX bars
(volume there is IEX-only, so relative volume is still fine but totals are smaller).
"""
import datetime as dt

from common import ALPACA_KEY, ALPACA_SECRET, BROWSER_UA, cache_get, cache_put, get
from config import BENCHMARKS, WATCHLIST, yahoo_symbol


def yahoo_daily(sym):
    j = get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
            params={"range": "2y", "interval": "1d", "includePrePost": "false"},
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
    start = (dt.date.today() - dt.timedelta(days=740)).isoformat()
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
            bars[t] = yahoo_daily(yahoo_symbol(t))
            continue
        except Exception as e:
            err = f"yahoo: {str(e)[:100]}"
        if t.startswith("^"):
            errors[t] = err
            continue
        try:
            bars[t] = alpaca_daily(t)
        except Exception as e:
            errors[t] = f"{err}; alpaca: {str(e)[:100]}"
    cache_put("bars", bars)
    return errors
