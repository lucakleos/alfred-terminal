"""Entry point used by GitHub Actions.

  python collector/run.py daily      # everything except the slow weekly sources
  python collector/run.py intraday   # quick refresh: prices, filings, insiders, news
  python collector/run.py weekly     # lobbying, gov contracts, company profiles, peers
  python collector/run.py extras     # only the AI & Tech and World pages (quick test of those robots)
  python collector/run.py sample     # fill the site with made-up sample data (for previews)
"""
import sys
import time
import traceback

import build
from common import DATA, STATE, iso, read_json, write_json


def main(mode):
    meta = read_json(DATA / "meta.json", {}) or {}
    sources = meta.get("sources", {})

    def step(name, fn):
        t0 = time.time()
        print(f"[{name}] starting", flush=True)
        try:
            errs = fn() or {}
            s = sources.setdefault(name, {})
            s["tried"] = iso()
            bad = len(errs)
            if bad == 0 or not errs.get("_all"):
                s["ok"] = iso()
            s["errors"] = dict(list(errs.items())[:15])
            print(f"[{name}] done in {time.time() - t0:.0f}s, {bad} problems: {list(errs)[:8]}", flush=True)
        except Exception:
            traceback.print_exc()
            sources.setdefault(name, {})["tried"] = iso()
            sources[name]["errors"] = {"_crash": traceback.format_exc()[-300:]}

    if mode == "sample":
        import sample
        sample.make()
        import sample_macro
        step("world", sample_macro.make)
        sample_macro.sample_intraday()
        for s in ("prices", "sec", "news", "macro", "politics", "universe"):
            sources[s] = {"ok": iso(), "tried": iso(), "errors": {}}
    elif mode == "extras":
        import aitech
        import intl
        step("aitech", lambda: aitech.run("daily"))
        step("intl", lambda: intl.run("daily"))
    elif mode == "impact":
        # News-impact odds for the Watchlist page (weekly, Sunday)
        # It writes only impact.json + its own caches. No rebuild here: this run can start from an older
        # checkout (it often waits behind a daily run), and rebuilding would overwrite that run's newer files.
        import impact
        step("impact", impact.run)
        print("impact:", sources.get("impact"))
        return
    elif mode == "outlook":
        import outlook
        step("outlook", lambda: outlook.run("daily"))
        import scorecard
        step("scorecard", scorecard.run)
    elif mode == "radar":
        # Smart-money radar only: Congress trades, then the radar robot
        import congress
        import signals
        step("congress", congress.run)
        step("signals", lambda: signals.run("daily"))
    else:
        import macro
        import news
        import politics
        import prices
        import sec
        step("prices", prices.run)
        step("sec", lambda: sec.run(full=(mode != "intraday")))
        import intraday
        step("intraday", intraday.run)
        step("news", lambda: news.run(weekly=(mode == "weekly"), full=(mode != "intraday")))
        import events
        step("events", lambda: events.run(mode))
        if mode in ("daily", "weekly"):
            step("macro", macro.run)
            import universe
            import world
            step("universe", universe.run)
            step("world", world.run)
            import congress
            import insiders_market
            step("insiders_market", insiders_market.run)
            step("congress", congress.run)
        # AI & Tech and World pages: news + odds every hour, everything else once a day
        import aitech
        import intl
        step("aitech", lambda: aitech.run(mode))
        step("intl", lambda: intl.run(mode))
        # Smart-money radar: full refresh once a day, re-scoring only during the session
        import signals
        step("signals", lambda: signals.run(mode))
        # Session outlook: models re-tested once a day, betting markets refreshed every hour
        import outlook
        step("outlook", lambda: outlook.run(mode))
        if mode != "intraday":
            # weekly model scorecard (what each model called on the 41 stocks last week and how it went)
            import scorecard
            step("scorecard", scorecard.run)
        if mode == "weekly":
            step("politics", politics.run)
        elif mode == "daily" and politics.missing():
            step("politics", lambda: politics.run(only=politics.missing()))

    res = build.build(sources)
    write_json(DATA / "meta.json", {"generated": iso(), "mode": mode, "sample": mode == "sample", "sources": sources,
                                    "result": res})
    STATE.mkdir(exist_ok=True)
    print("build:", res)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "daily")
