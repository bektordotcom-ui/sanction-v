"""Read-only global Solana token search."""

import json
from .apiclient import reserve_request, provider_cooldown
import math
import re
import time
import threading
import urllib.request
import urllib.parse
import urllib.error

from collections import OrderedDict
from flask import Blueprint, jsonify, request

global_search = Blueprint("global_search", __name__)

ADDRESS = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")

CACHE = OrderedDict()
LOCK = threading.Lock()

CACHE_SECONDS = 90
MAX_CACHE = 200
last_request = 0
blocked_until = 0


def numeric(value):

    try:
        n = float(value)
        return n if math.isfinite(n) else None
    except (ValueError, TypeError, OverflowError):
        return None


def parse_results(payload, query):

    found = {}
    q = query.casefold()

    for pair in payload.get("pairs") or []:

        if not isinstance(pair, dict):
            continue

        if pair.get("chainId") != "solana":
            continue

        token = pair.get("baseToken") or {}

        address = token.get("address", "")

        if not ADDRESS.fullmatch(address):
            continue

        name = str(token.get("name") or "Unknown")[:150]
        symbol = str(token.get("symbol") or "Unknown")[:40]

        liquidity = numeric(
            (pair.get("liquidity") or {}).get("usd")
        )

        if address == query:
            relevance = 5
        elif symbol.casefold() == q:
            relevance = 4
        elif name.casefold() == q:
            relevance = 4
        elif name.casefold().startswith(q):
            relevance = 3
        elif q in name.casefold() or q in symbol.casefold():
            relevance = 2
        else:
            relevance = 0

        if not relevance:
            continue

        result = {
            "address": address,
            "name": name,
            "symbol": symbol,
            "pair_address": pair.get("pairAddress"),
            "liquidity": liquidity,
            "market_cap": numeric(pair.get("marketCap")),
            "price": numeric(pair.get("priceUsd")),
            "source": "DEX Screener",
            "relevance": relevance,
            "security_verified": False
        }

        previous = found.get(address)

        if previous is None or (
            liquidity or 0
        ) > (previous["liquidity"] or 0):

            found[address] = result

    return sorted(
        found.values(),
        key=lambda t: (
            -t["relevance"],
            t["name"].casefold(),
            t["address"]
        )
    )[:20]


@global_search.get("/api/search")
def search_tokens():

    global last_request, blocked_until

    query = request.args.get("q", "").strip()

    if not 2 <= len(query) <= 100:
        return jsonify(error="Invalid search query"), 400

    key = query if ADDRESS.fullmatch(query) else query.casefold()

    if not LOCK.acquire(blocking=False):
        return jsonify(error="Search busy"), 429

    try:

        now = time.monotonic()

        cached = CACHE.get(key)

        if cached and now-cached[0] < CACHE_SECONDS:
            return jsonify(cached[1])

        if now < blocked_until or now-last_request < 1.5:
            return jsonify(error="Search cooldown"), 429


        allowed, wait = reserve_request(
            "https://api.dexscreener.com",
            1.5
        )

        if not allowed:
            return jsonify(
                error="Shared provider cooldown",
                retry_after=round(wait, 2)
            ), 429

        last_request = time.monotonic()


        url = (
            "https://api.dexscreener.com/latest/dex/search?"
            + urllib.parse.urlencode({"q": query})
        )

        req = urllib.request.Request(
            url,
            headers={
                "Accept": "application/json",
                "User-Agent": "SanctionV/3.0"
            }
        )

        with urllib.request.urlopen(req, timeout=8) as response:
            payload = json.load(response)

        results = parse_results(payload, query)

        result = {
            "query": query,
            "results": results,
            "source": "DEX Screener",
            "coverage": "Indexed Solana pools",
            "retrieved_at": time.time()
        }

        CACHE[key] = (time.monotonic(), result)
        CACHE.move_to_end(key)

        while len(CACHE) > MAX_CACHE:
            CACHE.popitem(last=False)

        return jsonify(result)

    except urllib.error.HTTPError as error:

        if error.code == 429:

            try:
                delay = float(error.headers.get("Retry-After",60))
            except (ValueError, TypeError):
                delay = 60

            blocked_until = time.monotonic() + max(60,delay)

            provider_cooldown(
                "https://api.dexscreener.com",
                max(60, delay)
            )


            return jsonify(error="Provider rate limit"), 429

        return jsonify(error="Search unavailable"), 503

    except Exception:

        return jsonify(error="Search unavailable"), 503

    finally:

        LOCK.release()
