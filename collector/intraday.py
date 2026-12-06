"""Intraday 5-minute bars for the watchlist, built up day by day (so 1h / 4h charts have history).

Source: Nasdaq's public quote chart (minute prices + volume for the current/last session). Free, no key.
Each run merges the latest session into data/intraday/<T>.json and keeps ~60 sessions.
"""
import datetime as dt
from zoneinfo import ZoneInfo

from common import BROWSER_UA, DATA, get, read_json, safe_name, write_json
from config import BENCHMARKS, WATCHLIST

NY = ZoneInfo("America/New_York")
KEEP_SESSIONS = 60


def _num(s):
    try:
        return float(str(s).replace("$", "").replace(",", ""))
    except (TypeError, ValueError):
        return None


def session_minutes(sym):
    cls = "etf" if sym in ("SPY", "QQQ", "IWM") else "stocks"
    j = get(f"https://api.nasdaq.com/api/quote/{sym.replace('-', '.')}/chart", params={"assetclass": cls, "charttype": "rs"},
            headers={"User-Agent": BROWSER_UA, "Accept": "application/json", "Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"},
            host_gap=0.6, tries=2)
    d = (j or {}).get("data") or {}
    pts = d.get("chart") or []
    if not pts:
        raise RuntimeError("no chart points")
    out = []
    for p in pts:
        x, y = p.get("x"), _num(p.get("y"))
        if x is None or y is None:
            continue
        # Nasdaq encodes New York wall-clock time as if it were UTC
        wall = dt.datetime.fromtimestamp(x / 1000, dt.timezone.utc).replace(tzinfo=None)
        ts = int(wall.replace(tzinfo=NY).timestamp())
        z = p.get("z") or {}
        out.append((ts, y, int(_num(z.get("shares")) or 0)))
    return out


def to_5m(mins):
    bars = {}
    for ts, px, v in sorted(mins):
        k = ts - ts % 300
        b = bars.get(k)
        if not b:
            bars[k] = [k, px, px, px, px, v]
        else:
            b[2], b[3], b[4], b[5] = max(b[2], px), min(b[3], px), px, b[5] + v
    return list(bars.values())


def run():
    errors = {}
    for t, _, _ in WATCHLIST + [(b[0], b[1], "") for b in BENCHMARKS if not b[0].startswith("^")]:
        try:
            new = to_5m(session_minutes(t))
        except Exception as e:
            errors[t] = str(e)[:100]
            continue
        path = DATA / "intraday" / f"{safe_name(t)}.json"
        old = {b[0]: b for b in (read_json(path, []) or [])}
        old.update({b[0]: b for b in new})
        rows = [old[k] for k in sorted(old)]
        days = sorted({dt.datetime.fromtimestamp(r[0], NY).date() for r in rows})[-KEEP_SESSIONS:]
        keep = set(days)
        write_json(path, [r for r in rows if dt.datetime.fromtimestamp(r[0], NY).date() in keep])
    return errors if len(errors) < 10 else {"_all": f"{len(errors)} failed", **dict(list(errors.items())[:5])}
