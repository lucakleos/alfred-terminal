"""Live-price check: does the same Finnhub feed the site uses deliver trades for every watchlist symbol?

Run by .github/workflows/livecheck.yml (manual). Connects to the Finnhub websocket for ~60 s with the
FINNHUB_KEY secret, counts trades per symbol and compares the last trade with Finnhub's REST quote.
Prints a table only (never the key). Run it during US market hours.
"""
import asyncio
import json
import os
import time

import requests
import websockets

from config import WATCHLIST

KEY = os.environ["FINNHUB_KEY"]
SYMS = [t for t, _, _ in WATCHLIST] + ["SPY", "QQQ", "IWM"]


async def listen(seconds=60):
    seen = {s: [0, None, None] for s in SYMS}  # trades, last price, last time
    other = []
    async with websockets.connect(f"wss://ws.finnhub.io?token={KEY}") as ws:
        for s in SYMS:
            await ws.send(json.dumps({"type": "subscribe", "symbol": s}))
        end = time.time() + seconds
        while time.time() < end:
            try:
                m = json.loads(await asyncio.wait_for(ws.recv(), timeout=end - time.time()))
            except asyncio.TimeoutError:
                break
            if m.get("type") == "trade":
                for tr in m["data"]:
                    r = seen.setdefault(tr["s"], [0, None, None])
                    r[0] += 1; r[1] = tr["p"]; r[2] = tr["t"]
            elif m.get("type") != "ping":
                other.append(m)
    return seen, other


def main():
    seen, other = asyncio.run(listen())
    print("Non-trade messages:", other[:5])
    print(f"{'sym':7} {'trades':>7} {'ws last':>10} {'quote':>10} {'prevClose':>10} {'chg%':>7} {'diff%':>7}  age_s")
    missing = []
    for s in SYMS:
        n, p, t = seen.get(s, [0, None, None])
        q = requests.get("https://finnhub.io/api/v1/quote", params={"symbol": s, "token": KEY}, timeout=10).json()
        time.sleep(1.1)
        c, pc = q.get("c"), q.get("pc")
        diff = (p / c - 1) * 100 if p and c else None
        chg = (c / pc - 1) * 100 if c and pc else None
        age = round(time.time() - t / 1000) if t else None
        f = lambda x, d=2: "-" if x is None else f"{x:.{d}f}"
        print(f"{s:7} {n:7d} {f(p):>10} {f(c):>10} {f(pc):>10} {f(chg):>7} {f(diff, 3):>7}  {age}")
        if not n:
            missing.append(s)
    print("No trades in 60 s:", missing or "none")


if __name__ == "__main__":
    main()
