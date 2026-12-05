"""Entry point used by GitHub Actions.

  python collector/run.py daily      # everything except the slow weekly sources
  python collector/run.py intraday   # quick refresh: prices, filings, insiders, news
  python collector/run.py weekly     # lobbying, gov contracts, company profiles, peers
  python collector/run.py sample     # fill the site with made-up sample data (for previews)
"""
import sys
import traceback

import build
from common import DATA, STATE, iso, read_json, write_json


def main(mode):
    meta = read_json(DATA / "meta.json", {}) or {}
    sources = meta.get("sources", {})

    def step(name, fn):
        try:
            errs = fn() or {}
            s = sources.setdefault(name, {})
            s["tried"] = iso()
            bad = len(errs)
            if bad == 0 or not errs.get("_all"):
                s["ok"] = iso()
            s["errors"] = dict(list(errs.items())[:15])
            print(f"[{name}] done, {bad} problems")
        except Exception:
            traceback.print_exc()
            sources.setdefault(name, {})["tried"] = iso()
            sources[name]["errors"] = {"_crash": traceback.format_exc()[-300:]}

    if mode == "sample":
        import sample
        sample.make()
        for s in ("prices", "sec", "news", "macro", "politics"):
            sources[s] = {"ok": iso(), "tried": iso(), "errors": {}}
    else:
        import macro
        import news
        import politics
        import prices
        import sec
        step("prices", prices.run)
        step("sec", lambda: sec.run(full=(mode != "intraday")))
        step("news", lambda: news.run(weekly=(mode == "weekly")))
        if mode in ("daily", "weekly"):
            step("macro", macro.run)
        if mode == "weekly":
            step("politics", politics.run)

    res = build.build(sources)
    write_json(DATA / "meta.json", {"generated": iso(), "mode": mode, "sample": mode == "sample", "sources": sources,
                                    "result": res})
    STATE.mkdir(exist_ok=True)
    print("build:", res)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "daily")
