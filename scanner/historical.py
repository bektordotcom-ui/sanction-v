import json
import math
import re
import time
import threading
import urllib.request
import urllib.parse
import urllib.error

from flask import Blueprint, jsonify, request

historical = Blueprint("historical", __name__)

cache = {}
lock = threading.Lock()

last_request = 0
blocked_until = 0

ADDRESS = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")

INTERVALS = {
    "1m": ("minute", 1),
    "5m": ("minute", 5),
    "15m": ("minute", 15),
    "1h": ("hour", 1),
    "4h": ("hour", 4),
    "1d": ("day", 1)
}

CACHE_SECONDS = 65
REQUEST_INTERVAL = 8
MAX_CANDLES = 300


@historical.get("/api/history/<pool>/<mint>")
def history(pool, mint):
    global last_request, blocked_until

    if not ADDRESS.fullmatch(pool):
        return jsonify(error="Invalid pool"), 400

    if not ADDRESS.fullmatch(mint):
        return jsonify(error="Invalid mint"), 400

    interval = request.args.get("interval", "1m").lower()

    if interval not in INTERVALS:
        return jsonify(error="Invalid timeframe"), 400

    timeframe, aggregate = INTERVALS[interval]

    key = (pool, mint, interval)

    if not lock.acquire(blocking=False):
        return jsonify(error="Provider busy"), 429

    try:
        now = time.monotonic()
        previous = cache.get(key)

        if previous and now - previous[0] < CACHE_SECONDS:
            return jsonify(previous[1])

        def stale_or_error(message, status):
            if previous:
                return jsonify({
                    **previous[1],
                    "stale": True,
                    "notice": message
                })

            return jsonify(error=message), status

        if now < blocked_until:
            return stale_or_error("Provider cooldown", 429)

        if now - last_request < REQUEST_INTERVAL:
            return stale_or_error("Rate limited", 429)

        last_request = now

        params = urllib.parse.urlencode({
            "aggregate": aggregate,
            "limit": MAX_CANDLES,
            "currency": "usd",
            "token": mint,
            "include_empty_intervals": "false"
        })

        url = (
            "https://api.geckoterminal.com/api/v2"
            f"/networks/solana/pools/{pool}"
            f"/ohlcv/{timeframe}?{params}"
        )

        req = urllib.request.Request(
            url,
            headers={
                "Accept": "application/json",
                "User-Agent": "SanctionV/3.0"
            }
        )

        try:
            with urllib.request.urlopen(
                req, timeout=12
            ) as response:
                payload = json.load(response)

            raw = payload["data"]["attributes"]["ohlcv_list"]

            candles = []

            for row in raw:
                if not isinstance(row, list) or len(row) < 6:
                    continue

                try:
                    t, o, h, l, c, v = map(float, row[:6])
                except (TypeError, ValueError, OverflowError):
                    continue

                if not all(
                    math.isfinite(x)
                    for x in (t, o, h, l, c, v)
                ):
                    continue

                if (
                    min(o, h, l, c) <= 0
                    or h < max(o, c, l)
                    or l > min(o, c, h)
                    or v < 0
                    or t <= 0
                    or t > time.time() + 60
                ):
                    continue

                candles.append([int(t), o, h, l, c, v])

            candles = sorted(
                {c[0]: c for c in candles}.values(),
                key=lambda c: c[0]
            )[-MAX_CANDLES:]

            result = {
                "source": "GeckoTerminal",
                "pool": pool,
                "mint": mint,
                "interval": interval,
                "currency": "USD",
                "candles": candles,
                "retrieved_at": time.time(),
                "stale": False
            }

            cache[key] = (time.monotonic(), result)

            while len(cache) > 300:
                cache.pop(next(iter(cache)))

            return jsonify(result)

        except urllib.error.HTTPError as error:
            if error.code == 429:
                try:
                    delay = float(
                        error.headers.get("Retry-After", 60)
                    )
                except (ValueError, TypeError):
                    delay = 60

                blocked_until = time.monotonic() + max(60, delay)

                return stale_or_error("Provider rate limit", 429)

            return stale_or_error(
                "Historical data unavailable", 503
            )

        except Exception:
            return stale_or_error(
                "Historical data unavailable", 503
            )

    finally:
        lock.release()
