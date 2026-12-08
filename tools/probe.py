"""One-off check of candidate free sources from a GitHub runner (manual workflow). Prints status + a short sample."""
import json
import os
import requests

UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      "Accept": "application/json,text/html,application/xml;q=0.9,*/*;q=0.8"}
FRED = os.environ.get("FRED_KEY", "")
GH = os.environ.get("GITHUB_TOKEN", "")


def show(name, url, headers=None, n=500, params=None):
    try:
        r = requests.get(url, headers={**UA, **(headers or {})}, timeout=25, params=params)
        body = r.text
        print(f"\n=== {name}: {r.status_code} {len(body)} bytes {r.headers.get('content-type', '')[:40]}")
        print(body[:n].replace("\n", " "))
    except Exception as e:
        print(f"\n=== {name}: ERROR {str(e)[:200]}")


# ---------------- AI & tech
show("hf trending", "https://huggingface.co/api/models?sort=trendingScore&limit=5")
show("hf by org", "https://huggingface.co/api/models?author=Qwen&sort=downloads&limit=3")
show("hf org overview", "https://huggingface.co/api/organizations/deepseek-ai/overview")
show("openrouter models", "https://openrouter.ai/api/v1/models", n=700)
show("epoch notable csv", "https://epoch.ai/data/notable_ai_models.csv", n=800)
show("epoch all csv", "https://epoch.ai/data/all_ai_models.csv", n=300)
show("epoch large-scale", "https://epoch.ai/data/large_scale_ai_models.csv", n=300)
show("hn front", "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=3", n=600)
show("hn ai", "https://hn.algolia.com/api/v1/search_by_date?query=AI&tags=story&numericFilters=points>150&hitsPerPage=3", n=600)
show("arxiv", "http://export.arxiv.org/api/query?search_query=cat:cs.AI&sortBy=submittedDate&max_results=2", n=600)
show("github trending search", "https://api.github.com/search/repositories?q=created:>2026-11-20&sort=stars&order=desc&per_page=3",
     headers={"Authorization": f"Bearer {GH}"} if GH else None, n=600)
show("reddit ml", "https://www.reddit.com/r/MachineLearning/top.json?t=day&limit=2", n=300)
show("lmarena hf datasets", "https://huggingface.co/api/datasets?search=lmarena&limit=5", n=600)
show("lmarena site", "https://lmarena.ai/leaderboard", n=300)
show("gnews ai", "https://news.google.com/rss/search?q=artificial+intelligence+when:1d&hl=en-US&gl=US&ceid=US:en", n=400)
show("gnews robotics", "https://news.google.com/rss/search?q=humanoid+robot+when:2d&hl=en-US&gl=US&ceid=US:en", n=400)
show("techcrunch rss", "https://techcrunch.com/category/artificial-intelligence/feed/", n=300)
show("verge rss", "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml", n=300)
show("mit tech review rss", "https://www.technologyreview.com/topic/artificial-intelligence/feed", n=300)
show("ieee spectrum robotics", "https://spectrum.ieee.org/feeds/topic/robotics.rss", n=300)
show("wiki pageviews", "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/DeepSeek/daily/20261101/20261205", n=300)
show("polymarket ai", "https://gamma-api.polymarket.com/events?closed=false&tag_slug=ai&limit=3&order=volume&ascending=false", n=900)
show("polymarket tariffs", "https://gamma-api.polymarket.com/events?closed=false&tag_slug=tariffs&limit=3", n=600)
show("polymarket tags", "https://gamma-api.polymarket.com/tags?limit=200", n=1500)
show("kalshi", "https://api.elections.kalshi.com/trade-api/v2/events?status=open&limit=3", n=600)
show("gdelt timeline", "https://api.gdeltproject.org/api/v2/doc/doc?query=tariffs&mode=timelinevolraw&timespan=30d&format=json", n=500)
show("gdelt tone", "https://api.gdeltproject.org/api/v2/doc/doc?query=%22artificial%20intelligence%22%20sourcecountry:china&mode=timelinetone&timespan=30d&format=json", n=400)
show("cnn fear greed", "https://production.dataviz.cnn.io/index/fearandgreed/graphdata", n=400)

# ---------------- world
for sid in ["DCOILBRENTEU", "DCOILWTICO", "DHHNGSP", "PNGASEUUSDM", "PCOPPUSDM", "DEXCHUS", "DEXUSEU", "DTWEXBGS", "EPUTRADE", "GEPUCURRENT",
            "IMPCH", "EXPCH", "XTEXVA01CNM667S", "CLVMNACSCAB1GQEA19", "CP0000EZ19M086NEST", "ECBDFR", "IRLTLT01DEM156N", "NAEXKP01CNQ657S",
            "PWHEAMTUSDM", "PALUMUSDM", "PNICKUSDM", "PURANUSDM", "PIORECRUSDM", "GSCPI", "WPU10170502", "BOPGSTB"]:
    show(f"fred {sid}", f"https://api.stlouisfed.org/fred/series/observations?series_id={sid}&api_key={FRED}&file_type=json&sort_order=desc&limit=2", n=260)
show("nyfed gscpi xlsx", "https://www.newyorkfed.org/medialibrary/research/interactives/gscpi/downloads/gscpi_data.xlsx", n=80)
show("gpr daily", "https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls", n=80)
show("census trade", "https://api.census.gov/data/timeseries/intltrade/imports/enduse?get=CTY_CODE,CTY_NAME,GEN_VAL_MO&time=2026-08&COMM_LVL=E0", n=500)
show("eurostat", "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/teiet005?format=JSON&lang=EN&geo=EU27_2020&sinceTimePeriod=2026-01", n=400)
show("worldbank hightech", "https://api.worldbank.org/v2/country/CN;US;DE;JP/indicator/TX.VAL.TECH.CD?format=json&date=2020:2025&per_page=40", n=400)
show("worldbank rnd", "https://api.worldbank.org/v2/country/CN;US/indicator/GB.XPD.RSDV.GD.ZS?format=json&date=2018:2025", n=300)
show("nasdaq etf FXI", "https://api.nasdaq.com/api/quote/FXI/historical?assetclass=etf&fromdate=2026-11-01&limit=3",
     headers={"Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}, n=300)
show("nasdaq index HSI", "https://api.nasdaq.com/api/quote/HSI/historical?assetclass=index&fromdate=2026-11-01&limit=3",
     headers={"Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}, n=300)
show("ecb fx", "https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?lastNObservations=2&format=jsondata", n=300)
show("wto tariff", "https://api.wto.org/timeseries/v1/indicators?lang=1", n=200)
show("imf datamapper", "https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH/CHN/USA", n=300)
show("oecd", "https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,4.1/USA+CHN.M.LI...AA...H?lastNObservations=2&format=jsondata", n=300)
show("tradingview news", "https://news-headlines.tradingview.com/v2/headlines?category=stock&lang=en", n=200)
