
import json
import math
import re
import time
import threading
import urllib.request
import urllib.parse

from flask import Blueprint, jsonify, request

scout = Blueprint("scout", __name__)

cache = {}
lock = threading.Lock()
last_request = float("-inf")

ADDRESS = re.compile(
    r"[1-9A-HJ-NP-Za-km-z]{32,44}"
)


def number(value):
    try:
        value = float(value)
        return value if math.isfinite(value) else None
    except (TypeError, ValueError):
        return None


@scout.get("/api/scout")
def search():

    global last_request

    topic = " ".join(
        request.args.get("q", "").split()
    )

    if not 2 <= len(topic) <= 100:
        return jsonify(error="Enter a research topic."), 400

    key = topic.casefold()

    with lock:

        now = time.monotonic()
        previous = cache.get(key)

        if previous and now - previous[0] < 120:
            return jsonify(previous[1])

        if now - last_request < 3:
            return jsonify(error="Search rate limited."), 429

        last_request = now

        url = (
            "https://api.dexscreener.com/latest/dex/search?"
            + urllib.parse.urlencode({"q": topic})
        )

        try:
            req = urllib.request.Request(
                url,
                headers={
                    "Accept": "application/json",
                    "User-Agent": "SanctionV/2.0"
                }
            )

            with urllib.request.urlopen(
                req, timeout=10
            ) as response:
                payload = json.load(response)

        except Exception:
            return jsonify(
                error="Token search provider unavailable."
            ), 503

        best = {}

        for pair in payload.get("pairs") or []:

            if pair.get("chainId") != "solana":
                continue

            base = pair.get("baseToken") or {}
            address = base.get("address", "")

            if not ADDRESS.fullmatch(address):
                continue

            liquidity = number(
                (pair.get("liquidity") or {}).get("usd")
            )

            volume = pair.get("volume") or {}
            changes = pair.get("priceChange") or {}

            created = number(pair.get("pairCreatedAt"))

            age = (
                (time.time() - created / 1000) / 3600
                if created and created > 0 else None
            )

            if age is not None and age < 0:
                age = None

            result = {
                "address": address,
                "name": base.get("name") or "Unknown",
                "symbol": base.get("symbol") or "?",
                "pair_address": pair.get("pairAddress"),
                "age_h": age,
                "price": number(pair.get("priceUsd")),
                "market_cap": number(pair.get("marketCap")),
                "liquidity": liquidity,
                "vol_m5": number(volume.get("m5")),
                "chg_m5": number(changes.get("m5")),
                "chg_h1": number(changes.get("h1")),
                "evidence_status": "search_match_only"
            }

            old = best.get(address)

            if not old or (
                (liquidity or 0) >
                (old.get("liquidity") or 0)
            ):
                best[address] = result

        items = sorted(
            best.values(),
            key=lambda t: (
                t["name"].casefold(),
                t["address"]
            )
        )

        result = {
            "topic": topic,
            "tokens": items,
            "source": "DEX Screener",
            "retrieved_at": time.time()
        }

        cache[key] = (time.monotonic(), result)

        while len(cache) > 200:
            cache.pop(next(iter(cache)))

        return jsonify(result)
