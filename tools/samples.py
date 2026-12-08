"""Save raw responses of the live sources for the focus stocks (manual probe). Output: samples/ (uploaded as an artifact)."""
import os
import pathlib
import requests

UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      "Accept": "application/json,text/html,application/xml;q=0.9,*/*;q=0.8"}
SEC = {"User-Agent": os.environ.get("SEC_USER_AGENT", "research bot admin@example.com")}
NQ = {"Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}
FH = os.environ.get("FINNHUB_KEY", "")
out = pathlib.Path("samples"); out.mkdir(exist_ok=True)


def save(name, url, headers=None):
    try:
        r = requests.get(url, headers={**UA, **(headers or {})}, timeout=30)
        (out / name).write_bytes(r.content)
        print(name, r.status_code, len(r.content))
    except Exception as e:
        print(name, "ERROR", e)


tk = requests.get("https://www.sec.gov/files/company_tickers.json", headers=SEC, timeout=30).json()
ciks = {v["ticker"]: v["cik_str"] for v in tk.values() if v["ticker"] in ("USAR", "WRBY", "UMAC", "FLY")}
print("CIKS", ciks)
for s in ["USAR", "WRBY", "UMAC", "FLY"]:
    save(f"nq_info_{s}.json", f"https://api.nasdaq.com/api/quote/{s}/info?assetclass=stocks", NQ)
    save(f"nq_news_{s}.json", f"https://api.nasdaq.com/api/news/topic/articlebysymbol?q={s}|stocks&offset=0&limit=20", NQ)
    save(f"st_{s}.json", f"https://api.stocktwits.com/api/2/streams/symbol/{s}.json")
    save(f"sa_{s}.xml", f"https://seekingalpha.com/api/sa/combined/{s}.xml")
    if s in ciks:
        save(f"sec_{s}.json", f"https://data.sec.gov/submissions/CIK{ciks[s]:010d}.json", SEC)
s = "UMAC"
save("nq_chart_UMAC.json", f"https://api.nasdaq.com/api/quote/{s}/chart?assetclass=stocks&charttype=rs", NQ)
save("nq_inst_UMAC.json", f"https://api.nasdaq.com/api/company/{s}/institutional-holdings?limit=10&type=TOTAL&sortColumn=marketValue", NQ)
save("nq_insider_UMAC.json", f"https://api.nasdaq.com/api/company/{s}/insider-trades?limit=10&type=ALL", NQ)
save("nq_short_UMAC.json", f"https://api.nasdaq.com/api/quote/{s}/short-interest?assetClass=stocks", NQ)
save("gnews_UMAC.xml", "https://news.google.com/rss/search?q=%22Unusual+Machines%22+when:7d&hl=en-US&gl=US&ceid=US:en")
save("halts.xml", "https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts")
save("fh_news_UMAC.json", f"https://finnhub.io/api/v1/company-news?symbol=UMAC&from=2025-12-01&to=2026-12-08&token={FH}")
save("fh_news_FLY.json", f"https://finnhub.io/api/v1/company-news?symbol=FLY&from=2025-12-01&to=2026-12-08&token={FH}")
save("fh_ins_UMAC.json", f"https://finnhub.io/api/v1/stock/insider-transactions?symbol=UMAC&token={FH}")
