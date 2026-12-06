# Daily report format (written by Alfred in the Claude app, archived on Black Terminal)

Every trading day around 14:00 Spain time (before the 15:30 New York open), Alfred writes two files and commits them to `main`:

1. `site/data/report/YYYY-MM-DD.md` - the report in Markdown.
   - First line: `# <one-line headline of the day>` (shown in the library list).
   - Second paragraph: a one or two sentence summary (shown under the headline).
   - Mention stocks as `$NVDA` (becomes a link) or `**NVDA**`. Tables and bullet lists are fine.
   - Also copy it to `site/data/report/latest.md`.
2. `site/data/report/YYYY-MM-DD.json` - the calls, so the robots can grade them:
   ```json
   {"vibe": "Risk-off", "picks": [{"t": "NVDA", "bias": "Lean bearish", "why": "Lost the 50-day on heavy volume"}]}
   ```
   `bias` is one of Bullish, Lean bullish, Mixed, Lean bearish, Bearish. Up to 30 picks.

Do not write `index.json`: the data robots rebuild it every run from these files (title, summary, tickers,
and the 1/5/20-day scorecard from the close before the report). Reports are never deleted; they are also
saved in the daily archive (GitHub Releases). Luca's notes on reports live in his browser and come back to
Alfred through the "Download all reports" file.
