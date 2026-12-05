"""Economic data from FRED (free key) + market-moving release calendar."""
import datetime as dt

from common import FRED_KEY, cache_put, get, today
from config import FOMC_DAYS, FRED_RELEASES, FRED_SERIES

FRED = "https://api.stlouisfed.org/fred"

# Usual New York release times (most US data: 8:30 AM; JOLTS 10:00 AM; FOMC 2:00 PM).
RELEASE_TIME = {192: "10:00"}


def run():
    if not FRED_KEY:
        return {"_all": "FRED_KEY not set"}
    errors, series = {}, []
    start = (today() - dt.timedelta(days=5 * 365)).isoformat()
    for sid, label, unit in FRED_SERIES:
        try:
            j = get(f"{FRED}/series/observations", params={"series_id": sid, "api_key": FRED_KEY, "file_type": "json",
                                                          "observation_start": start}, host_gap=0.6)
            obs = [[o["date"], float(o["value"])] for o in j["observations"] if o["value"] not in (".", "")]
            # keep it compact: daily series -> weekly points
            if len(obs) > 400:
                obs = obs[::5] + ([obs[-1]] if obs[-1] != obs[::5][-1] else [])
            series.append({"id": sid, "label": label, "unit": unit, "obs": obs})
        except Exception as e:
            errors[sid] = str(e)[:150]
    events = []
    try:
        j = get(f"{FRED}/releases/dates", params={"api_key": FRED_KEY, "file_type": "json",
                                                  "realtime_start": today().isoformat(),
                                                  "realtime_end": (today() + dt.timedelta(days=60)).isoformat(),
                                                  "include_release_dates_with_no_data": "true", "limit": 1000,
                                                  "sort_order": "asc"}, host_gap=0.6)
        for r in j.get("release_dates", []):
            rid = int(r["release_id"])
            if rid in FRED_RELEASES:
                events.append({"date": r["date"], "nyTime": RELEASE_TIME.get(rid, "08:30"),
                               "name": FRED_RELEASES[rid], "kind": "macro"})
    except Exception as e:
        errors["_calendar"] = str(e)[:150]
    for d in FOMC_DAYS:
        if d >= today().isoformat():
            events.append({"date": d, "nyTime": "14:00", "name": "FOMC rate decision", "kind": "fomc"})
    events.sort(key=lambda e: (e["date"], e["nyTime"]))
    cache_put("macro", {"series": series, "events": events})
    return errors
