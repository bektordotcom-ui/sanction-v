
import json
import re
import time
import threading
import urllib.request
import urllib.parse
from flask import Blueprint, request, jsonify
from flask import render_template_string

evidence = Blueprint("narrative_evidence", __name__)

RPC = "https://api.mainnet.solana.com"
ADDRESS = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")
PROGRAMS = {
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
}

LOCK = threading.Lock()
CACHE = {}
LAST = float("-inf")

def fetch_json(url, payload=None):
    body = None
    if payload is not None:
        body = json.dumps(payload).encode()
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "User-Agent": "SanctionV/2.0",
            "Content-Type": "application/json",
            "Accept": "application/json"
        }
    )
    with urllib.request.urlopen(
        req, timeout=8
    ) as response:
        raw = response.read(4000001)
        if len(raw) > 4000000:
            raise ValueError("Response too large")
        return json.loads(raw)

def safe_url(url):
    try:
        parsed = urllib.parse.urlparse(url)
        if (
            parsed.scheme in ("http", "https")
            and parsed.hostname
            and not parsed.username
            and not parsed.password
        ):
            return url
    except Exception:
        pass
    return None

def number(value):
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0

def verify(mint, narrative):
    global LAST

    if mint and not ADDRESS.fullmatch(mint):
        return {"error": "Invalid token address."}, 400

    narrative = re.sub(
        r"[^\w\s-]", " ", narrative
    ).strip()

    narrative = " ".join(narrative.split())[:100]

    if not mint and len(narrative) < 3:
        return {
            "error": "Enter a mint or narrative."
        }, 400

    if not LOCK.acquire(blocking=False):
        return {
            "error": "Another verification is running."
        }, 429

    try:
        key = (mint, narrative.lower())
        now = time.monotonic()
        cached = CACHE.get(key)

        if cached and now - cached[0] < 120:
            return cached[1], 200

        if now - LAST < 5:
            return {
                "error": "Rate limited. Try again shortly."
            }, 429

        LAST = now

        result = {
            "mint": mint,
            "narrative": narrative,
            "checks": [],
            "articles": [],
            "pairs": [],
            "domains": 0,
            "conclusion": "Narrative not independently verified.",
            "retrieved_at": int(time.time())
        }

        def check(source, status, detail):
            result["checks"].append({
                "source": source,
                "status": status,
                "detail": detail
            })

        if mint:
            try:
                response = fetch_json(RPC, {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "getAccountInfo",
                    "params": [
                        mint,
                        {
                            "encoding": "jsonParsed",
                            "commitment": "finalized"
                        }
                    ]
                })

                account = response["result"]["value"]

                if account is None:
                    check(
                        "Solana",
                        "Not found",
                        "No account returned at this address."
                    )
                else:
                    data = account.get("data")
                    parsed = (
                        data.get("parsed", {})
                        if isinstance(data, dict)
                        else {}
                    )

                    if (
                        account.get("owner") in PROGRAMS
                        and parsed.get("type") == "mint"
                    ):
                        info = parsed.get("info", {})
                        check(
                            "Solana",
                            "Confirmed record",
                            "Token mint exists. Decimals: "
                            + str(info.get("decimals", "?"))
                        )

                        result["mint_info"] = {
                            "supply": info.get("supply"),
                            "decimals": info.get("decimals"),
                            "mint_authority":
                                info.get("mintAuthority"),
                            "freeze_authority":
                                info.get("freezeAuthority")
                        }
                    else:
                        check(
                            "Solana",
                            "Inconclusive",
                            "Account found but token mint "
                            "identity was not confirmed."
                        )

            except Exception:
                check(
                    "Solana",
                    "Unavailable",
                    "Blockchain lookup failed."
                )

            try:
                pairs = fetch_json(
                    "https://api.dexscreener.com"
                    "/token-pairs/v1/solana/" + mint
                )

                if not isinstance(pairs, list):
                    raise ValueError("Unexpected response")

                matched = [
                    p for p in pairs
                    if p.get("chainId") == "solana"
                    and mint in (
                        (p.get("baseToken") or {}).get("address"),
                        (p.get("quoteToken") or {}).get("address")
                    )
                ]

                matched.sort(
                    key=lambda p: number(
                        (p.get("liquidity") or {}).get("usd")
                    ),
                    reverse=True
                )

                for pair in matched[:10]:
                    result["pairs"].append({
                        "dex": pair.get("dexId"),
                        "liquidity": (
                            pair.get("liquidity") or {}
                        ).get("usd"),
                        "volume24h": (
                            pair.get("volume") or {}
                        ).get("h24"),
                        "url": safe_url(pair.get("url"))
                    })

                check(
                    "DEX Screener",
                    "Market record found"
                    if matched else "No matching records",
                    str(len(matched))
                    + " matching indexed trading pairs."
                )

            except Exception:
                check(
                    "DEX Screener",
                    "Unavailable",
                    "Market lookup failed."
                )

        if narrative:
            try:
                query = urllib.parse.urlencode({
                    "query": '"' + narrative + '"',
                    "mode": "ArtList",
                    "format": "json",
                    "maxrecords": 30,
                    "timespan": "7d",
                    "sort": "DateDesc"
                })

                news = fetch_json(
                    "https://api.gdeltproject.org"
                    "/api/v2/doc/doc?" + query
                )

                articles = news.get("articles", [])
                domains = set()
                seen = set()

                for article in articles:
                    url = safe_url(article.get("url"))

                    if not url or url in seen:
                        continue

                    seen.add(url)

                    domain = (
                        urllib.parse.urlparse(url).hostname
                        or "Unknown"
                    ).lower()

                    domains.add(domain.removeprefix("www."))

                    result["articles"].append({
                        "title": article.get("title"),
                        "domain": domain,
                        "date": article.get("seendate"),
                        "url": url
                    })

                result["domains"] = len(domains)

                check(
                    "GDELT News",
                    "Research leads found"
                    if seen else "No matches returned",
                    str(len(seen))
                    + " article matches across "
                    + str(len(domains))
                    + " domains in the past seven days."
                )

            except Exception:
                check(
                    "GDELT News",
                    "Unavailable",
                    "News search failed or was rate limited."
                )

        CACHE[key] = (time.monotonic(), result)

        while len(CACHE) > 100:
            CACHE.pop(next(iter(CACHE)))

        return result, 200

    finally:
        LOCK.release()


@evidence.get("/api/narrative-evidence")
def evidence_api():
    data, status = verify(
        request.args.get("mint", "").strip(),
        request.args.get("narrative", "").strip()
    )
    return jsonify(data), status


@evidence.get("/evidence")
def evidence_page():
    mint = request.args.get("mint", "").strip()
    narrative = request.args.get("narrative", "").strip()
    data = None

    if mint or narrative:
        data, status = verify(mint, narrative)

    return render_template_string("""
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport"
      content="width=device-width,initial-scale=1">
<title>SANCTION V | Evidence Intelligence</title>
<style>
*{box-sizing:border-box}
body{
    background:#0d131d;
    color:#dce9f5;
    font-family:system-ui,sans-serif;
    margin:0;
    padding:24px
}
main{max-width:1100px;margin:auto}
.panel{
    background:#15212d;
    border:1px solid #293d50;
    border-radius:12px;
    padding:20px;
    margin:18px 0
}
input,button{
    background:#1c2d3b;
    color:#dce9f5;
    border:1px solid #345169;
    padding:14px;
    border-radius:8px;
    margin:5px 0
}
input{width:100%}
button{cursor:pointer}
a{color:#b9d7f5;margin-right:14px}
p,small{color:#91a8bd;overflow-wrap:anywhere}
.status{color:#efc980}
.record{
    border-bottom:1px solid #293d50;
    padding:15px 0;
    overflow-wrap:anywhere
}
</style>
</head>
<body>
<main>
<a href="/">Dashboard</a>
<a href="/wallets">Wallet Intelligence</a>
<a href="/history">Market History</a>

<p>SANCTION V RESEARCH INTELLIGENCE</p>
<h1>Narrative Evidence Verification</h1>
<p>
    Cross-reference blockchain records,
    market activity and recent news coverage.
</p>

<div class="panel">
<form method="get">
    <input name="mint"
           maxlength="44"
           value="{{ mint }}"
           placeholder="Solana token mint address">
    <input name="narrative"
           maxlength="100"
           value="{{ narrative }}"
           placeholder="Narrative, e.g. AI agents">
    <button type="submit">
        Verify evidence
    </button>
</form>
</div>

{% if data %}
{% if data.error %}
<div class="panel">{{ data.error }}</div>
{% else %}

<div class="panel">
<h2>Evidence Assessment</h2>
<p class="status">{{ data.conclusion }}</p>

{% for item in data.checks %}
<div class="record">
<strong>{{ item.source }}</strong>
<p class="status">{{ item.status }}</p>
<p>{{ item.detail }}</p>
</div>
{% endfor %}
</div>

{% if data.mint_info %}
<div class="panel">
<h2>On-chain Mint Information</h2>
<p>Raw supply: {{ data.mint_info.supply }}</p>
<p>Decimals: {{ data.mint_info.decimals }}</p>
<p>Mint authority:
{{ data.mint_info.mint_authority }}</p>
<p>Freeze authority:
{{ data.mint_info.freeze_authority }}</p>
<a href="https://explorer.solana.com/address/{{ mint }}"
   target="_blank" rel="noopener noreferrer">
Inspect blockchain record
</a>
</div>
{% endif %}

<div class="panel">
<h2>Market Evidence</h2>
{% for pair in data.pairs %}
<div class="record">
<strong>{{ pair.dex }}</strong>
<p>Liquidity USD: {{ pair.liquidity }}</p>
<p>24h volume USD: {{ pair.volume24h }}</p>
{% if pair.url %}
<a href="{{ pair.url }}"
   target="_blank" rel="noopener noreferrer">
Inspect trading pair
</a>
{% endif %}
</div>
{% else %}
<p>No market records displayed.</p>
{% endfor %}
</div>

<div class="panel">
<h2>External Research Leads</h2>
<p>{{ data.domains }} distinct domains</p>

{% for article in data.articles %}
<div class="record">
<strong>{{ article.title }}</strong>
<p>{{ article.domain }} | {{ article.date }}</p>
<a href="{{ article.url }}"
   target="_blank" rel="noopener noreferrer">
Read original source
</a>
</div>
{% else %}
<p>No article matches displayed.</p>
{% endfor %}
</div>

{% endif %}
{% endif %}

<div class="panel">
<h2>Verification Standards</h2>
<p>
Blockchain records establish recorded facts,
not project legitimacy. Market activity does
not establish narrative authenticity.
News matches require manual source review.
Multiple domains may repeat the same report.
Missing information is not proof of fraud.
</p>
</div>
</main>
</body>
</html>
""", data=data, mint=mint, narrative=narrative)
