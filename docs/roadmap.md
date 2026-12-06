# What a pro terminal has, and what Black Terminal has

Compiled 5 Dec 2026 from what Bloomberg, Koyfin, TradingView, FinViz, Fiscal.ai, the Goldman/JPM morning notes and
the trading-desk "morning meeting" format put in front of a trader. Checked items are built (or built and waiting for
the first data run). Unchecked items are ideas, with the free source we would use, or why it is hard.

## The morning picture (what moved overnight and why)
- [x] Session vibe: risk-on / risk-off score with the reasons behind it
- [x] Indexes worldwide (S&P, Nasdaq, Russell, Dow, equal-weight S&P, Euro Stoxx, DAX, FTSE, IBEX, Nikkei, Hang Seng)
- [x] Rates, dollar, FX, oil, gold, silver, copper, natural gas, Bitcoin, Ether
- [x] VIX and its term structure (9-day / 30-day / 3-month; backwardation = stress)
- [x] US yield curve today vs 1 month and 1 year ago, 10y minus 2y spread
- [x] Credit spreads (high yield, investment grade), financial conditions, real yields, inflation expectations
- [x] Liquidity: Fed balance sheet, M2, reverse repo
- [x] Economic calendar with NY + Spain times, FOMC days
- [x] Earnings calendar (next 14 days) for the watchlist
- [ ] Pre-market movers across the whole market (needs an intraday feed for 5,000 stocks; Alpaca free covers it with keys)
- [ ] Futures (ES, NQ) overnight (Yahoo has them; easy add)
- [ ] Treasury auction calendar and results (TreasuryDirect, free)

## Sectors, styles and the whole market
- [x] Sector rotation map (leading / weakening / improving / lagging vs S&P)
- [x] Sector, industry and theme ETFs (semis, software, biotech, uranium, regional banks...) with 1D to 1Y returns
- [x] Style factors: momentum, quality, value, low volatility, small caps
- [x] 5,000+ US companies grouped by sector, industry, size, country and US state
- [x] 25 ratios per group (P/E, P/S, P/B, EV/EBITDA, FCF yield, dividend + buyback yield, margins, ROE, growth, debt...)
- [x] Index-style (size-weighted) and median-company versions of every ratio
- [x] Sector x size matrix
- [x] Daily history of sector valuations (builds up over time)
- [x] Screener over the 3,000 largest companies
- [ ] Market breadth for the whole market: % above 50/200-day average, new 52-week highs vs lows (needs daily bars for all; doable weekly)
- [ ] Forward P/E (needs analyst estimates; no good free source)

## World economy
- [x] 24 countries: GDP, growth, inflation, unemployment, debt, deficit, current account, GDP per person (IMF, incl. forecasts)
- [x] 10-year government bond yields by country
- [x] Each country's stock market in US$ (country ETFs)
- [x] ECB deposit rate
- [ ] Monthly country data (PMIs are paid; OECD leading indicators are free, could add)
- [ ] Central bank calendar outside the Fed (ECB, BoE, BoJ dates; easy to hard-code yearly)

## Your 40 stocks
- [x] Trend score, relative volume (pace-adjusted intraday), gap, ATR, RSI, moving averages, 52-week range, beta, relative strength
- [x] Attention score with plain-language reasons, bias, setups (breakouts, squeezes, gaps)
- [x] Full sortable table with every factor
- [x] Price chart: line or candles, 1D to 5Y, 5m / 15m / 1h / 4h / daily / weekly, vs S&P, averages
- [x] Textbook financial statements (income, balance sheet, cash flow, ratios) with charts and explanations
- [x] Key statistics, company profile, valuation vs sector
- [x] Volume analysis: averages, up/down volume, volume flow, biggest volume days, short-sale % history
- [x] Insider buying and selling (Form 4), cluster buys, planned (10b5-1) sales
- [x] Filings feed (8-K items explained), financial statements archive
- [x] News with tone score and news spikes
- [x] Analyst recommendation trend
- [x] Lobbying spend and government contracts
- [x] Correlations and diversifier check
- [x] Reddit buzz ranking (ApeWisdom)
- [x] Daily short-sale volume (FINRA)
- [x] Live prices in the browser (Finnhub key in Settings)
- [x] Earnings history: actual vs expected EPS, beats and misses
- [ ] Short interest (bi-monthly FINRA file; free, needs parsing)
- [ ] Options: put/call ratio, implied volatility, unusual options (no reliable free source; Yahoo options pages are fragile)
- [x] Market-wide insider trades (all US companies, SEC Form 4): biggest buys, cluster buys, unplanned sales
- [ ] Institutional holders (13F, SEC, free; quarterly and heavy to parse)
- [x] Congress trades from official STOCK Act filings (Senate eFD + House Clerk), page + per company
- [ ] Float and days-to-cover (needs short interest first)

## Connections and change detection
- [x] Company map: suppliers, customers, partners, competitors, investors, shared board members
- [x] People pages (insiders, directors, roles, trades)
- [x] Checks page: new insiders, role changes, departures (8-K 5.02), SEC fact changes, stale or unverified links
- [ ] Verify the 100 starting relationships against 10-K text (Alfred can do this in the daily task, a few per day)

## Trading tools
- [x] Position size calculator (risk %, prop firm daily loss limit, ATR or price stop, R targets)
- [x] NY + Spain clocks everywhere, DST-aware, session countdown
- [x] Alerts panel on the site (no pop-ups)
- [ ] Trading journal (log trades, tag setups, see what works; can be stored in the browser)
- [ ] Price alerts you set yourself (browser-side, while the site is open)

## AI
- [ ] Daily report at ~14:00 Spain written by Alfred (set up after the first real data run)
- [ ] Alfred verifying a few relationships and checks every day
