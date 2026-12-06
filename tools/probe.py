"""One-off check of source formats from a GitHub runner."""
import datetime as dt, json, os, re, requests, xml.etree.ElementTree as ET
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"
FH = os.environ.get("FINNHUB_KEY", "")
N = {"User-Agent": UA, "Accept": "application/json, text/plain, */*", "Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}
def j(url, h=None): return requests.get(url, headers=h or {"User-Agent": UA}, timeout=25).json()
def show(name, x): print(f"=== {name}\n{json.dumps(x, ensure_ascii=False)[:1800]}\n")
# fed calendar: types and a few upcoming
fed = json.loads(requests.get("https://www.federalreserve.gov/json/calendar.json", headers={"User-Agent": UA}, timeout=25).content.decode("utf-8-sig"))
ev = fed["events"]; types = {}
for e in ev: types[e.get("type")] = types.get(e.get("type"), 0) + 1
show("fed types", types)
show("fed sample", [e for e in ev if e.get("month", "") >= "2026-12"][:12])
show("fed fomc", [e for e in ev if "FOMC" in (e.get("type", "") + e.get("title", ""))][:8])
tr = j("https://www.treasurydirect.gov/TA_WS/securities/upcoming?format=json")
show("treasury", [{k: x.get(k) for k in ("securityType", "securityTerm", "auctionDate", "announcementDate", "issueDate", "offeringAmount", "closingTimeCompetitive")} for x in tr][:12])
for d in ["2026-12-07", "2026-12-10", "2026-12-11"]:
    e = j(f"https://api.nasdaq.com/api/calendar/economicevents?date={d}", N)
    show(f"nasdaq econ {d}", [r for r in (e.get("data") or {}).get("rows") or [] if "United States" in r.get("country", "")][:10])
e = j("https://api.nasdaq.com/api/calendar/economicevents?date=2026-12-05", N)
show("nasdaq econ 12-05 (past)", [r for r in (e.get("data") or {}).get("rows") or [] if "United States" in r.get("country", "")][:6])
ec = j("https://api.nasdaq.com/api/calendar/earnings?date=2026-12-09", N)
show("nasdaq earnings 12-09", ((ec.get("data") or {}).get("rows") or [])[:3])
ed = j("https://api.nasdaq.com/api/analyst/AVGO/earnings-date", N); show("nasdaq earnings-date AVGO", ed.get("data"))
ed = j("https://api.nasdaq.com/api/analyst/ORCL/earnings-date", N); show("nasdaq earnings-date ORCL", ed.get("data"))
es = j("https://api.nasdaq.com/api/company/AVGO/earnings-surprise", N); show("nasdaq surprise AVGO", (es.get("data") or {}).get("earningsSurpriseTable"))
dv = j("https://api.nasdaq.com/api/calendar/dividends?date=2026-12-11", N); show("nasdaq div cal 12-11", ((dv.get("data") or {}).get("calendar") or {}).get("rows", [])[:3] if dv.get("data") else dv)
ff = j("https://nfs.faireconomy.media/ff_calendar_thisweek.json"); show("ff USD", [x for x in ff if x.get("country") == "USD"][:15])
r = requests.get("https://news.google.com/rss/search?q=%22Nvidia%22+when:2d&hl=en-US&gl=US&ceid=US:en", headers={"User-Agent": UA}, timeout=25)
root = ET.fromstring(r.content); items = root.findall(".//item")
show("gnews", [{"title": i.findtext("title"), "src": i.findtext("source"), "srcurl": (i.find("source").attrib if i.find("source") is not None else None), "date": i.findtext("pubDate"), "link": i.findtext("link")[:80]} for i in items[:8]])
print("gnews count", len(items))
fda = j(f"https://finnhub.io/api/v1/fda-advisory-committee-calendar?token={FH}")
up = [x for x in fda if x.get("fromDate", "") >= "2026-12-01"]
show("fda upcoming", up[:10]); print("fda upcoming count", len(up))
nn = j("https://api.nasdaq.com/api/news/topic/articlebysymbol?q=lly|stocks&offset=0&limit=5&fallback=true", N)
show("nasdaq news LLY", [{k: r.get(k) for k in ("created", "ago", "publisher", "title", "url", "related_symbols")} for r in (nn.get("data") or {}).get("rows") or []])
