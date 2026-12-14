"""Bounded, read-only wallet history research."""

import math
import re
import time
import threading
from collections import OrderedDict

from flask import Blueprint, jsonify, request
from .wallets import rpc

wallet_age = Blueprint("wallet_age", __name__)

ADDRESS = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")

LOCK = threading.Lock()
CACHE = OrderedDict()

CACHE_SECONDS = 600
MAX_CACHE = 500
PAGE_SIZE = 100
MAX_PAGES = 2

last_request = float("-inf")
blocked_until = 0


def inspect_history(address):

    before = None
    seen = set()
    oldest = None
    newest = None
    pages = 0
    exhausted = False
    partial = False

    for _ in range(MAX_PAGES):

        options = {
            "limit": PAGE_SIZE,
            "commitment": "finalized"
        }

        if before:
            options["before"] = before

        try:
            rows = rpc(
                "getSignaturesForAddress",
                [address, options]
            )
        except Exception:

            if not pages:
                raise

            partial = True
            break

        if not isinstance(rows, list):
            raise RuntimeError("Invalid RPC response")

        pages += 1

        if not rows:
            exhausted = True
            break

        for row in rows:

            signature = row.get("signature")

            if not signature or signature in seen:
                continue

            seen.add(signature)

            ts = row.get("blockTime")

            if not isinstance(ts, (int, float)):
                continue

            if not math.isfinite(ts):
                continue

            if not 0 < ts <= time.time()+60:
                continue

            if oldest is None or ts < oldest:
                oldest = ts

            if newest is None or ts > newest:
                newest = ts

        if len(rows) < PAGE_SIZE:
            exhausted = True
            break

        cursor = rows[-1].get("signature")

        if not cursor or cursor == before:
            partial = True
            break

        before = cursor

        if oldest and time.time()-oldest >= 7*86400:
            break

        time.sleep(1.5)

    age_days = (
        max(0, time.time()-oldest)/86400
        if oldest is not None else None
    )

    if age_days is None:
        classification = "unverified"

    elif age_days >= 7:
        classification = "history_at_least_7d"

    elif age_days >= 1:
        classification = "history_at_least_1d"

    else:
        classification = "recent_observations_only"

    return {
        "address": address,
        "oldest_observed_at": oldest,
        "latest_observed_at": newest,
        "minimum_history_days": age_days,
        "signatures_examined": len(seen),
        "pages_examined": pages,
        "provider_history_exhausted": exhausted,
        "partial": partial,
        "classification": classification,
        "actual_wallet_age_verified": False,
        "fresh_wallet_verified": False,
        "source": "Solana finalized RPC",
        "retrieved_at": time.time()
    }


@wallet_age.get("/api/wallet/age")
def wallet_age_lookup():

    global last_request, blocked_until

    address = request.args.get("address", "").strip()

    if not ADDRESS.fullmatch(address):
        return jsonify(error="Invalid address"), 400

    if not LOCK.acquire(blocking=False):
        return jsonify(error="Wallet research busy"), 429

    try:

        now = time.monotonic()
        cached = CACHE.get(address)

        if cached and now-cached[0] < CACHE_SECONDS:
            return jsonify(cached[1])

        if now < blocked_until or now-last_request < 5:
            return jsonify(error="Research cooldown"), 429

        last_request = now

        result = inspect_history(address)

        CACHE[address] = (time.monotonic(), result)
        CACHE.move_to_end(address)

        while len(CACHE) > MAX_CACHE:
            CACHE.popitem(last=False)

        return jsonify(result)

    except Exception:

        blocked_until = time.monotonic()+30

        return jsonify(
            error="Wallet history temporarily unavailable"
        ), 503

    finally:

        LOCK.release()
