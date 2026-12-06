# My trades journal: how Alfred logs things

The **My trades** page (`#/journal`) reads three files. The site does all the maths (P&L, win rate,
profit factor, drawdown, prop-rule progress), so Alfred only has to record raw facts.

```
site/data/journal/trades.json            all of Luca's trades, oldest first
site/data/journal/accounts.json          one entry per prop-firm account
site/data/journal/feedback/index.json    list of feedback documents
site/data/journal/feedback/<file>        the documents themselves (.md shows inside the site; .pdf/.docx open as a file)
```

## Logging trades from a screenshot

1. Read every row in the screenshot (Trade The Pool table columns: ID, Symbol, Side, Open Date, Close Date,
   Entry, Exit, Qty, Fee, P&L, Status). Skip rows that are still open.
2. Read the current `trades.json` again just before editing (it may have changed).
3. For each closed trade, skip it if a trade with the same `id` already exists (screenshots overlap).
4. Append it in this shape, keeping the file sorted by `close`:

```json
{
  "id": "ttp-123456",               // "ttp-" + the firm's trade ID; if none, symbol + open time
  "account": "ttp-flex25-1",        // id from accounts.json
  "symbol": "NVDA",
  "side": "long",                   // long | short (a "Sell" that opens a position is short)
  "open": "2026-12-08T09:41:00-05:00",   // ISO time WITH the New York offset (-05:00 winter, -04:00 summer)
  "close": "2026-12-08T10:12:00-05:00",
  "entry": 138.42,
  "exit": 139.10,
  "qty": 20,
  "fee": 0.10,
  "pnl": 13.50,                     // copy the firm's P&L when shown (it wins over entry/exit maths); else omit
  "setup": "opening range breakout",// only if Luca said so
  "tags": [],                        // short words, e.g. "breakout", "news", "revenge"
  "notes": "",                       // Luca's own words, if he gave any
  "screenshot": ""                   // optional link to the image, if it is stored somewhere
}
```

5. If the screenshot shows the account dashboard (balance, phase, status), update that account in
   `accounts.json` (`status`, `phase`) instead of inventing trades from it.
6. Commit with a message like `journal: log 4 trades from 8 Dec` and push. Tell Luca how many trades were added,
   how many were skipped as duplicates, and the day's P&L, and ask about anything that was unreadable.

Never guess a number that is not visible. Ask instead.

## Accounts

`accounts.json` entries hold the firm's rules, which drive the **Prop accounts** tab:
`startBalance, profitGoal, maxLoss, dailyPause, minTrades, inactivityDays, bestTradeMaxPct, steps`.
`maxLossType` is `static` (measured from the starting balance) or `trailing` (measured from the best balance so far).
It is set to `static` until Luca confirms how Trade The Pool measures it.
When Luca buys a new account, add a new entry with a new `id` and log its trades with that id.

## Feedback documents

When Luca uploads a feedback document (often written with Claude in a chat):

1. Save it as `site/data/journal/feedback/YYYY-MM-DD-short-title.<ext>`. Markdown is best: it shows inside the site.
2. Add an entry to `feedback/index.json`, newest first:

```json
{ "id": "2026-12-20-week-2-review", "title": "Week 2 review", "date": "2026-12-20",
  "file": "2026-12-20-week-2-review.md", "summary": "One sentence.", "tags": ["review"] }
```

## Privacy

The site URL is public until an access lock is added. Do not put account numbers, order IDs or login details in
these files.
