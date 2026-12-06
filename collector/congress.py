"""Stock trades by members of Congress, from the official STOCK Act disclosures. Free, no key.

- Senate: efdsearch.senate.gov periodic transaction reports (electronic ones are HTML tables).
- House: disclosures-clerk.house.gov yearly index (XML) + each report's PDF (text extracted with pypdf).
Members must report within 45 days of a trade, so this always lags. Amounts are ranges, not exact.
"""
import datetime as dt
import io
import re
import time
import zipfile
import xml.etree.ElementTree as ET

import requests

from common import BROWSER_UA, cache_get, cache_put, iso, today

SENATE = "https://efdsearch.senate.gov"
HOUSE = "https://disclosures-clerk.house.gov/public_disc"
LOOKBACK_DAYS = 120
MAX_REPORTS_PER_RUN = 120

TYPE = {"purchase": "Buy", "sale (full)": "Sell", "sale (partial)": "Sell (partial)", "sale": "Sell", "exchange": "Exchange",
        "p": "Buy", "s": "Sell", "s (partial)": "Sell (partial)", "e": "Exchange"}



def _clean_name(n):
    """Drop honorifics the filings sometimes put inside the name ('John J Mr McGuire' -> 'John J McGuire')."""
    n = re.sub(r"\b(Mr|Mrs|Ms|Miss|Dr|Hon|Honorable)\b\.?", " ", n or "")
    return re.sub(r"\s+", " ", n).strip()

def _amount_mid(a):
    nums = [float(x.replace(",", "")) for x in re.findall(r"\$([\d,]+)", a or "")]
    if not nums:
        return None
    return sum(nums[:2]) / len(nums[:2]) if len(nums) >= 2 else nums[0]


def _sess():
    s = requests.Session()
    s.headers.update({"User-Agent": BROWSER_UA})
    return s


def senate(done, errors):
    s = _sess()
    out = []
    r = s.get(f"{SENATE}/search/home/", timeout=30)
    tok = re.search(r'name="csrfmiddlewaretoken" value="([^"]+)"', r.text)
    if not tok:
        raise RuntimeError("senate: no csrf token")
    s.post(f"{SENATE}/search/home/", data={"prohibition_agreement": "1", "csrfmiddlewaretoken": tok.group(1)},
           headers={"Referer": f"{SENATE}/search/home/"}, timeout=30)
    csrf = s.cookies.get("csrftoken") or s.cookies.get("csrf")
    start_date = (today() - dt.timedelta(days=LOOKBACK_DAYS)).strftime("%m/%d/%Y 00:00:00")
    rows, start = [], 0
    while start < 1000:
        j = s.post(f"{SENATE}/search/report/data/", timeout=30, headers={"Referer": f"{SENATE}/search/", "X-CSRFToken": csrf},
                   data={"start": str(start), "length": "100", "report_types": "[11]", "filer_types": "[]",
                         "submitted_start_date": start_date, "submitted_end_date": "", "candidate_state": "", "senator_state": "",
                         "office_id": "", "first_name": "", "last_name": "", "csrfmiddlewaretoken": csrf}).json()
        data = j.get("data") or []
        rows += data
        if len(data) < 100:
            break
        start += 100
        time.sleep(1)
    n = 0
    for first, last, office, link, filed in rows:
        m = re.search(r'href="([^"]+)"', link)
        if not m or "/ptr/" not in m.group(1):
            continue  # paper filings are scanned images
        url = SENATE + m.group(1)
        if url in done:
            continue
        if n >= MAX_REPORTS_PER_RUN:
            break
        n += 1
        time.sleep(1.2)
        try:
            html = s.get(url, timeout=30, headers={"Referer": f"{SENATE}/search/"}).text
        except Exception as e:
            errors["senate_ptr"] = str(e)[:80]
            continue
        done[url] = filed
        who = _clean_name(f"{first} {last}")
        body = html.split("<tbody>", 1)[-1]
        for tr in re.findall(r"<tr>(.*?)</tr>", body, re.S):
            cells = [re.sub(r"<[^>]+>", " ", c) for c in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)]
            cells = [re.sub(r"\s+", " ", c).strip() for c in cells]
            if len(cells) < 8:
                continue
            _, tdate, owner, ticker, asset, atype, ttype, amount = cells[:8]
            ticker = ticker if re.fullmatch(r"[A-Z.]{1,6}", ticker or "") else ""
            mm, dd, yy = (tdate.split("/") + ["", "", ""])[:3]
            out.append({"chamber": "Senate", "who": who, "party": "", "state": "", "t": ticker.replace(".", "."), "asset": asset[:90],
                        "type": TYPE.get(ttype.lower(), ttype), "date": f"{yy}-{mm}-{dd}" if yy else tdate,
                        "filed": _iso(filed), "amount": amount, "mid": _amount_mid(amount), "owner": owner, "url": url})
    return out


def _iso(mdy):
    try:
        return dt.datetime.strptime(mdy.strip()[:10], "%m/%d/%Y").date().isoformat()
    except Exception:
        return mdy


HOUSE_RX = re.compile(r"(?P<asset>[A-Za-z0-9&.,'\- ]{2,90}?)\s*\((?P<t>[A-Z]{1,5}(?:\.[A-Z])?)\)\s*\[(?P<kind>[A-Z]{2})\]\s*"
                      r"(?P<type>P|S \(partial\)|S|E)\s+(?P<date>\d{2}/\d{2}/\d{4})\s+(?P<notif>\d{2}/\d{2}/\d{4})\s+"
                      r"(?P<amount>\$[\d,]+\s*-\s*\$[\d,]+|Over \$[\d,]+|\$[\d,]+)")


def house(done, errors):
    from pypdf import PdfReader
    s = _sess()
    out, n = [], 0
    cut = today() - dt.timedelta(days=LOOKBACK_DAYS)
    for year in sorted({today().year, cut.year}, reverse=True):
        z = zipfile.ZipFile(io.BytesIO(s.get(f"{HOUSE}/financial-pdfs/{year}FD.zip", timeout=60).content))
        name = next(x for x in z.namelist() if x.lower().endswith(".xml"))
        root = ET.fromstring(z.read(name))
        members = []
        for m in root.findall("Member"):
            g = lambda k: (m.findtext(k) or "").strip()
            if g("FilingType") != "P":
                continue
            filed = _iso(g("FilingDate"))
            if filed < cut.isoformat():
                continue
            members.append((filed, g("DocID"), _clean_name(f"{g('First')} {g('Last')}"), g("StateDst")))
        for filed, doc, who, dist in sorted(members, reverse=True):
            url = f"{HOUSE}/ptr-pdfs/{year}/{doc}.pdf"
            if url in done:
                continue
            if n >= MAX_REPORTS_PER_RUN:
                break
            n += 1
            time.sleep(0.8)
            done[url] = filed
            try:
                pdf = PdfReader(io.BytesIO(s.get(url, timeout=60).content))
                text = " ".join((p.extract_text() or "") for p in pdf.pages)
            except Exception as e:
                errors["house_pdf"] = str(e)[:80]
                continue
            text = re.sub(r"\s+", " ", text.replace("\x00", " "))
            for m in HOUSE_RX.finditer(text):
                out.append({"chamber": "House", "who": who, "party": "", "state": dist[:2], "t": m["t"], "asset": m["asset"].strip()[-90:],
                            "type": TYPE.get(m["type"].lower(), m["type"]), "date": _iso(m["date"]), "filed": filed,
                            "amount": m["amount"], "mid": _amount_mid(m["amount"]), "owner": "", "url": url})
    return out


def run():
    st = cache_get("congress", {}) or {}
    done = st.get("done", {})
    trades = st.get("trades", [])
    errors = {}
    for name, fn in (("senate", senate), ("house", house)):
        try:
            new = fn(done, errors)
            trades += new
            print(f"  {name}: {len(new)} new trades", flush=True)
        except Exception as e:
            errors[name] = str(e)[:150]
    cut = (today() - dt.timedelta(days=400)).isoformat()
    seen, keep = set(), []
    for x in sorted(trades, key=lambda x: (x.get("filed") or "", x.get("date") or ""), reverse=True):
        x["who"] = _clean_name(x["who"])
        k = (x["who"], x["t"], x["asset"], x["date"], x["type"], x["amount"])
        if k in seen or (x.get("filed") or "") < cut:
            continue
        seen.add(k)
        keep.append(x)
    cache_put("congress", {"generated": iso(), "done": {k: v for k, v in done.items() if v >= cut}, "trades": keep,
                           "notes": "Official STOCK Act disclosures (Senate eFD + House Clerk). Filed up to 45 days after the trade; amounts are ranges."})
    return errors
