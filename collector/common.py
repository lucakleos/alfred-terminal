import datetime as dt
import json
import os
import pathlib
import time

import requests

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(os.environ.get("TT_OUT", str(ROOT)))  # sample previews write elsewhere
DATA = OUT / "site" / "data"           # what the website reads
STATE = OUT / "state"                  # robot memory between runs (not shown on the site)
CACHE = STATE / "cache"
CURATED = ROOT / "curated"

# SEC asks every automated visitor to identify itself with a contact. Set the
# SEC_USER_AGENT secret in GitHub (e.g. "TradingTerminal yourname@example.com").
SEC_UA = os.environ.get("SEC_USER_AGENT", "TradingTerminal personal-research")
BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"

FINNHUB_KEY = os.environ.get("FINNHUB_KEY", "")
FRED_KEY = os.environ.get("FRED_KEY", "")
ALPACA_KEY = os.environ.get("ALPACA_KEY_ID", "")
ALPACA_SECRET = os.environ.get("ALPACA_SECRET", "") or os.environ.get("ALPACA_SECRET_KEY", "")

_session = requests.Session()
_last = {}


def now_utc():
    return dt.datetime.now(dt.timezone.utc)


def iso(t=None):
    return (t or now_utc()).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def today():
    return now_utc().date()


_fails = {}  # host -> consecutive failures; a host that keeps failing is skipped for the rest of the run


def get(url, *, params=None, headers=None, host_gap=0.0, tries=3, timeout=20, as_json=True, method="GET", body=None):
    """HTTP with polite spacing per host, simple retries and a per-host circuit breaker."""
    host = url.split("/")[2]
    if _fails.get(host, 0) >= 6:
        raise RuntimeError(f"{host} skipped: failed too often this run")
    for attempt in range(tries):
        wait = host_gap - (time.time() - _last.get(host, 0))
        if wait > 0:
            time.sleep(wait)
        _last[host] = time.time()
        try:
            r = _session.request(method, url, params=params, headers=headers, json=body, timeout=timeout)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(2 + attempt * 5)
                continue
            if r.status_code == 404:
                _fails[host] = 0
            r.raise_for_status()
            _fails[host] = 0
            return r.json() if as_json else r.text
        except requests.HTTPError:
            if r.status_code in (401, 403):
                _fails[host] = _fails.get(host, 0) + 1
            raise
        except requests.RequestException:
            if attempt == tries - 1:
                _fails[host] = _fails.get(host, 0) + 1
                raise
            time.sleep(2 + attempt * 3)
    _fails[host] = _fails.get(host, 0) + 1
    raise RuntimeError(f"gave up on {url}")


def sec_get(url, as_json=True):
    return get(url, headers={"User-Agent": SEC_UA, "Accept-Encoding": "gzip, deflate"}, host_gap=0.13, as_json=as_json)


def write_json(path, obj):
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False, default=str))
    tmp.replace(path)


def read_json(path, default=None):
    path = pathlib.Path(path)
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text())
    except Exception:
        return default


def cache_get(part, default=None):
    return read_json(CACHE / f"{part}.json", default)


def cache_put(part, obj):
    write_json(CACHE / f"{part}.json", obj)


def safe_name(t):
    return t.replace(".", "_").replace("^", "_")
