"""One-off check of which free data sources answer from a GitHub runner. Prints status + a short sample."""
import datetime as dt, json, os, requests
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"
FH, FRED = os.environ.get("FINNHUB_KEY", ""), os.environ.get("FRED_KEY", "")
d0, d1 = dt.date.today(), dt.date.today() + dt.timedelta(days=14)
N = {"User-Agent": UA, "Accept": "application/json, text/plain, */*", "Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}
tests = [
    ("forexfactory week", "https://nfs.faireconomy.media/ff_calendar_thisweek.json", {}),
    ("forexfactory next", "https://nfs.faireconomy.media/ff_calendar_nextweek.json", {}),
    ("google news rss", "https://news.google.com/rss/search?q=NVIDIA+stock&hl=en-US&gl=US&ceid=US:en", {}),
    ("nasdaq earnings cal", f"https://api.nasdaq.com/api/calendar/earnings?date={d1.isoformat()}", N),
    ("nasdaq earnings date", "https://api.nasdaq.com/api/analyst/NVDA/earnings-date", N),
    ("nasdaq eps surprise", "https://api.nasdaq.com/api/company/NVDA/earnings-surprise", N),
    ("nasdaq dividends", "https://api.nasdaq.com/api/quote/KO/dividends?assetclass=stocks", N),
    ("nasdaq news", "https://api.nasdaq.com/api/news/topic/articlebysymbol?q=nvda|stocks&offset=0&limit=10&fallback=true", N),
    ("nasdaq econ cal", f"https://api.nasdaq.com/api/calendar/economicevents?date={d0.isoformat()}", N),
    ("nasdaq dividend cal", f"https://api.nasdaq.com/api/calendar/dividends?date={d1.isoformat()}", N),
    ("treasury upcoming", "https://www.treasurydirect.gov/TA_WS/securities/upcoming?format=json", {}),
    ("finnhub econ cal", f"https://finnhub.io/api/v1/calendar/economic?token={FH}", {}),
    ("finnhub ipo cal", f"https://finnhub.io/api/v1/calendar/ipo?from={d0}&to={d1}&token={FH}", {}),
    ("finnhub price target", f"https://finnhub.io/api/v1/stock/price-target?symbol=NVDA&token={FH}", {}),
    ("finnhub fda", f"https://finnhub.io/api/v1/fda-advisory-committee-calendar?token={FH}", {}),
    ("fred CPI past dates", f"https://api.stlouisfed.org/fred/release/dates?release_id=10&api_key={FRED}&file_type=json&sort_order=desc&limit=5&include_release_dates_with_no_data=false", {}),
    ("fred release tables", f"https://api.stlouisfed.org/fred/release/dates?release_id=101&api_key={FRED}&file_type=json&sort_order=desc&limit=5", {}),
    ("bls api", "https://api.bls.gov/publicAPI/v2/timeseries/data/CUUR0000SA0", {}),
    ("fed calendar", "https://www.federalreserve.gov/json/calendar.json", {}),
    ("sec 8k NVDA", "https://data.sec.gov/submissions/CIK0001045810.json", {"User-Agent": os.environ.get("SEC_USER_AGENT", "research")}),
]
for name, url, h in tests:
    try:
        r = requests.get(url, headers=h or {"User-Agent": UA}, timeout=20)
        body = r.text[:500].replace("\n", " ")
        print(f"=== {name}: {r.status_code} {len(r.text)} bytes\n{body}\n")
    except Exception as e:
        print(f"=== {name}: ERROR {e}\n")
