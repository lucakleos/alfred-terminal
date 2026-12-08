"""Watchlist and settings for the collectors.

To change the watchlist, edit WATCHLIST below (ticker, short name, group).
Everything else (SEC id, profile, etc.) is looked up automatically.
"""

GROUPS = {
    "AI": "AI & big tech",
    "HW": "AI hardware & quantum",
    "EN": "Energy",
    "BIO": "Biotech & health",
    "DEF": "Defense & space",
    "MAT": "Critical materials",
    "CON": "Consumer",
    "DIV": "Diversifiers",
}

WATCHLIST = [
    ("NVDA", "NVIDIA", "AI"), ("MSFT", "Microsoft", "AI"), ("AAPL", "Apple", "AI"),
    ("GOOGL", "Alphabet", "AI"), ("META", "Meta Platforms", "AI"), ("AMZN", "Amazon", "AI"),
    ("TSLA", "Tesla", "AI"), ("PLTR", "Palantir", "AI"), ("AMD", "AMD", "AI"),
    ("AVGO", "Broadcom", "AI"), ("ORCL", "Oracle", "AI"),
    ("MU", "Micron", "HW"), ("SMCI", "Super Micro", "HW"), ("IONQ", "IonQ", "HW"),
    ("SOUN", "SoundHound AI", "HW"),
    ("CEG", "Constellation Energy", "EN"), ("VST", "Vistra", "EN"), ("SMR", "NuScale Power", "EN"),
    ("XOM", "Exxon Mobil", "EN"),
    ("LLY", "Eli Lilly", "BIO"), ("AMGN", "Amgen", "BIO"), ("VRTX", "Vertex", "BIO"),
    ("REGN", "Regeneron", "BIO"), ("MRNA", "Moderna", "BIO"), ("BEAM", "Beam Therapeutics", "BIO"),
    ("VKTX", "Viking Therapeutics", "BIO"), ("HIMS", "Hims & Hers", "BIO"),
    ("LMT", "Lockheed Martin", "DEF"), ("RKLB", "Rocket Lab", "DEF"), ("ASTS", "AST SpaceMobile", "DEF"),
    ("UMAC", "Unusual Machines", "DEF"), ("FLY", "Firefly Aerospace", "DEF"),
    ("USAR", "USA Rare Earth", "MAT"),
    ("WRBY", "Warby Parker", "CON"),
    ("JPM", "JPMorgan Chase", "DIV"), ("BRK.B", "Berkshire Hathaway", "DIV"), ("PGR", "Progressive", "DIV"),
    ("WMT", "Walmart", "DIV"), ("KO", "Coca-Cola", "DIV"), ("PG", "Procter & Gamble", "DIV"),
    ("MCD", "McDonald's", "DIV"), ("UNH", "UnitedHealth", "DIV"), ("NEM", "Newmont", "DIV"),
    ("UNP", "Union Pacific", "DIV"),
]

# Luca's trading focus list (2026-12-08): the live Watchlist page follows only these.
# The other names stay as background for reading the economy.
FOCUS = ["USAR", "WRBY", "UMAC", "FLY"]

# Market reference symbols (shown in the market pulse, used for beta / relative strength).
BENCHMARKS = [("SPY", "S&P 500"), ("QQQ", "Nasdaq 100"), ("IWM", "Russell 2000"), ("^VIX", "VIX fear index")]

# The groups the diversifiers are compared against in the correlation check.
AI_GROUPS = {"AI", "HW"}


def yahoo_symbol(t):
    return t.replace(".", "-")


def sec_symbol(t):
    return t.replace(".", "-")


# FRED economic series shown on the Economy page.
FRED_SERIES = [
    ("DFF", "Fed funds rate", "%"), ("DGS2", "2-year Treasury", "%"), ("DGS10", "10-year Treasury", "%"),
    ("T10Y2Y", "10y minus 2y spread", "%"), ("VIXCLS", "VIX", ""), ("CPIAUCSL", "CPI index", ""),
    ("UNRATE", "Unemployment rate", "%"), ("PAYEMS", "Non-farm payrolls (thousands)", ""),
    ("ICSA", "Initial jobless claims", ""), ("DCOILWTICO", "WTI crude oil", "$"),
    ("DTWEXBGS", "US dollar index (broad)", ""), ("GDPC1", "Real GDP (billions)", ""),
]

# FRED release ids that move markets (used for the upcoming-events calendar).
FRED_RELEASES = {
    10: "CPI (inflation)", 50: "Jobs report (NFP)", 53: "GDP", 46: "PPI (producer prices)",
    9: "Retail sales", 54: "PCE / personal income", 180: "Initial jobless claims", 192: "JOLTS job openings",
}

# FOMC decision days (2nd day of the meeting, 2:00 PM New York), from the Fed's published calendar.
# 2027: Fed press release 12 Nov 2026 (the 26-27 Oct 2027 meeting is a strategy meeting with no rate decision, so it's left out).
FOMC_DAYS = ["2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17", "2026-07-29",
             "2026-09-16", "2026-10-28", "2026-12-09",
             "2027-01-27", "2027-03-17", "2027-04-28", "2027-06-09", "2027-07-28", "2027-09-15", "2027-11-17"]
