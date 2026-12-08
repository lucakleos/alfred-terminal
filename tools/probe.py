"""One-off check of candidate free sources from a GitHub runner (manual workflow). Prints status + a short sample."""
import os
import time
import requests

UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      "Accept": "application/json,text/html,application/xml;q=0.9,*/*;q=0.8"}
FH = os.environ.get("FINNHUB_KEY", "")
SEC = {"User-Agent": os.environ.get("SEC_USER_AGENT", "research bot admin@example.com")}
NQ = {"Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}


def show(name, url, headers=None, n=400, params=None):
    try:
        r = requests.get(url, headers={**UA, **(headers or {})}, timeout=25, params=params)
        body = r.text
        print(f"\n=== {name}: {r.status_code} {len(body)} bytes {r.headers.get('content-type', '')[:40]} cors={r.headers.get('access-control-allow-origin')}")
        print(body[:n].replace("\n", " "))
    except Exception as e:
        print(f"\n=== {name}: ERROR {str(e)[:200]}")


fh = "https://finnhub.io/api/v1"
for s in ["UMAC", "FLY"]:
    show(f"fh profile {s}", f"{fh}/stock/profile2", params={"symbol": s, "token": FH})
    show(f"fh quote {s}", f"{fh}/quote", params={"symbol": s, "token": FH})
s = "USAR"
show("fh company-news", f"{fh}/company-news", params={"symbol": s, "from": "2025-12-01", "to": "2026-12-08", "token": FH}, n=600)
show("fh insider-tx", f"{fh}/stock/insider-transactions", params={"symbol": s, "token": FH})
show("fh insider-sentiment", f"{fh}/stock/insider-sentiment", params={"symbol": s, "from": "2026-01-01", "to": "2026-12-08", "token": FH})
show("fh recommendation", f"{fh}/stock/recommendation", params={"symbol": s, "token": FH})
show("fh upgrade-downgrade", f"{fh}/stock/upgrade-downgrade", params={"symbol": s, "token": FH})
show("fh price-target", f"{fh}/stock/price-target", params={"symbol": s, "token": FH})
show("fh social", f"{fh}/stock/social-sentiment", params={"symbol": s, "token": FH})
show("fh ownership", f"{fh}/stock/ownership", params={"symbol": s, "token": FH})
show("fh fund-ownership", f"{fh}/stock/fund-ownership", params={"symbol": s, "token": FH})
show("fh candle 1m", f"{fh}/stock/candle", params={"symbol": s, "resolution": "1", "from": int(time.time()) - 86400 * 5, "to": int(time.time()), "token": FH})
show("fh press", f"{fh}/press-releases", params={"symbol": s, "token": FH})
show("stocktwits", "https://api.stocktwits.com/api/2/streams/symbol/USAR.json", n=600)
show("reddit search", "https://www.reddit.com/search.json?q=USAR&sort=new&limit=3", n=300)
show("reddit rss", "https://www.reddit.com/search.rss?q=USAR&sort=new", n=300)
show("halts rss", "https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts", n=600)
show("gnews", "https://news.google.com/rss/search?q=%22USA+Rare+Earth%22+when:2d&hl=en-US&gl=US&ceid=US:en", n=300)
show("nq institutional", "https://api.nasdaq.com/api/company/USAR/institutional-holdings?limit=5&type=TOTAL&sortColumn=marketValue", headers=NQ, n=700)
show("nq insider", "https://api.nasdaq.com/api/company/USAR/insider-trades?limit=5&type=ALL", headers=NQ, n=500)
show("nq short interest", "https://api.nasdaq.com/api/quote/USAR/short-interest?assetClass=stocks", headers=NQ, n=500)
show("nq news", "https://api.nasdaq.com/api/news/topic/articlebysymbol?q=USAR|stocks&offset=0&limit=5", headers=NQ, n=500)
show("nq chart 1m", "https://api.nasdaq.com/api/quote/USAR/chart?assetclass=stocks&charttype=rs", headers=NQ, n=400)
show("nq realtime trades", "https://api.nasdaq.com/api/quote/USAR/realtime-trades?limit=5", headers=NQ, n=400)
show("nq info", "https://api.nasdaq.com/api/quote/FLY/info?assetclass=stocks", headers=NQ, n=400)
show("nq info umac", "https://api.nasdaq.com/api/quote/UMAC/info?assetclass=stocks", headers=NQ, n=400)
show("sec tickers", "https://www.sec.gov/files/company_tickers.json", headers=SEC, n=100)
show("sec current 8-K atom", "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&count=10&output=atom", headers=SEC, n=300)
show("sec efts", "https://efts.sec.gov/LATEST/search-index?q=%22USA%20Rare%20Earth%22&forms=SC%2013D,SC%2013G", headers=SEC, n=300)
show("seekingalpha rss", "https://seekingalpha.com/api/sa/combined/USAR.xml", n=300)
show("yahoo rss", "https://feeds.finance.yahoo.com/rss/2.0/headline?s=USAR&region=US&lang=en-US", n=300)
show("benzinga rss", "https://www.benzinga.com/feed", n=200)
show("prnewswire rss", "https://www.prnewswire.com/rss/news-releases-list.rss", n=200)
show("globenewswire rss", "https://www.globenewswire.com/RssFeed/orgclass/1/feedTitle/GlobeNewswire%20-%20News%20about%20Public%20Companies", n=200)
show("businesswire rss", "https://feed.businesswire.com/rss/home/?rss=G1QFDERJXkJeEFtRWA==", n=200)
show("accesswire", "https://www.accessnewswire.com/newsroom/api", n=200)
show("finviz", "https://finviz.com/quote.ashx?t=USAR", n=200)
show("alpaca news nokey", "https://data.alpaca.markets/v1beta1/news?symbols=USAR&limit=2", n=200)
show("tipranks", "https://www.tipranks.com/api/stocks/getData/?name=USAR", n=300)
show("marketbeat", "https://www.marketbeat.com/stocks/NASDAQ/USAR/", n=200)
show("openinsider", "http://openinsider.com/screener?s=USAR", n=200)
show("cboe options", "https://cdn.cboe.com/api/global/delayed_quotes/options/USAR.json", n=400)
show("finra short vol", "https://cdn.finra.org/equity/regsho/daily/CNMSshvol20261207.txt", n=200)
