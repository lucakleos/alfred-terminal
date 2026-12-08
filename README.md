# Black Terminal

Luca's personal market terminal: a black, minimal website for his 40-stock watchlist.
Everything is free: GitHub (code + data robots), Cloudflare Workers (website), and free data sources.

Live site: https://black-terminal.lucakleos.workers.dev

## How it works

```
 free data sources ──► GitHub Actions robots (on a timer) ──► site/data/*.json ──► website (Cloudflare Workers)
                                                                     │
 live prices (Finnhub websocket) ──────────────── straight into your browser
                                                                     │
                                     Alfred (Claude) reads the data and writes the daily report
```

| What | Where it comes from | How often |
|---|---|---|
| Live prices, today's high/low | Finnhub free websocket + quotes (in the browser) | live, seconds |
| Watchlist page (USAR, WRBY, UMAC, FLY): quotes, minute chart, news, SEC filings, halts, StockTwits, insiders, holders | `worker.js` live helper on Cloudflare (`/api/live`, `/api/chart`, `/api/slow`) reading Nasdaq, SEC, Seeking Alpha, Google News, StockTwits, Nasdaq Trader | every 20 s in the session |
| News-impact odds (what usually happened after each type of news) | `collector/impact.py`: a year of Finnhub news on ~90 small caps vs Nasdaq daily prices (+ Alpaca minute bars if keys are set) | weekly (Sunday) |
| Daily price history (2 years) | Yahoo, Alpaca as backup | hourly in session |
| Filings archive, 8-K events | SEC EDGAR | hourly in session |
| Insider trades, directors & officers | SEC Forms 3/4/5 | hourly in session |
| Financial statements | SEC XBRL company facts | twice a day |
| News, earnings dates, analysts, peers | Finnhub free | hourly / weekly |
| Economy + release calendar | FRED | daily |
| Lobbying, government contracts | Senate LDA, USAspending | weekly |
| Suppliers, customers, partners | `curated/relationships.json` (checked by Alfred) | when verified |

All times on the site are shown in **New York and Spain** time, with summer/winter time handled automatically.

## Folders

- `site/` the website (no build step). `site/data/` is written by the robots.
- `worker.js` the live helper (Cloudflare Worker): answers `/api/...` for the Watchlist page, everything else is served from `site/`.
- `collector/` the Python robots. `python collector/run.py daily|intraday|weekly|sample`.
- `curated/` facts no free database has (company relationships) and resolved checks.
- `state/` the robots' memory between runs (insider filings already read, previous facts for change detection).
- `.github/workflows/collect.yml` the timer.

## Keys (all free) — stored as GitHub secrets, never in the code

| Secret name | What |
|---|---|
| `SEC_USER_AGENT` | `BlackTerminal your-email@example.com` (SEC asks bots to name a contact) |
| `FINNHUB_KEY` | finnhub.io free key |
| `FRED_KEY` | fred.stlouisfed.org free key |
| `ALPACA_KEY_ID`, `ALPACA_SECRET` (or `ALPACA_SECRET_KEY`) | alpaca.markets free paper account (backup prices, minute bars for the news-impact test) |

The live price key (Finnhub) and intraday chart keys (Alpaca) are also typed once into the website's **Settings** page; they stay in that browser only.

## Change detection

Every run compares what the site shows with the official sources and lists differences on the **Checks** page:
new insiders (Form 3), role changes, people who stopped filing, 8-K leadership-change filings (item 5.02), company name/address
changes at the SEC, SEC vs Finnhub share counts, unverified or outdated relationships, and stale data sources.
To dismiss a check after confirming it, add its id to `curated/checks_resolved.json`.

## Preview with made-up data

```
TT_OUT=/tmp/preview python collector/run.py sample
cp -r site/index.html site/css site/js site/vendor /tmp/preview/site/
cd /tmp/preview/site && python -m http.server
```

Libraries included: TradingView Lightweight Charts (Apache 2.0), vis-network (Apache 2.0 / MIT).
