"""Read-only early token activity analysis."""

import re
import time
import math

from flask import Blueprint, jsonify
from .mint_discovery import mint_evidence
from .live_store import token_activity

early_activity = Blueprint("early_activity", __name__)

ADDRESS = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")

WINDOW_SECONDS = 300


def analyze_early_activity(creation, records):

    created = (creation or {}).get("mint_initialized_at")

    if (
        not isinstance(created, (int, float))
        or not math.isfinite(created)
        or not 0 < created <= time.time()
    ):
        return {
            "available": False,
            "reason": "Mint initialization time unverified",
            "coverage": "sampled"
        }

    events = []
    seen = set()

    for record in records:

        timestamp = record.get("timestamp")
        wallet = record.get("wallet")
        signature = record.get("signature")

        if not isinstance(timestamp, (int, float)):
            continue

        if not math.isfinite(timestamp):
            continue

        if not isinstance(wallet, str):
            continue

        if not ADDRESS.fullmatch(wallet):
            continue

        if not isinstance(signature, str) or not signature:
            continue

        elapsed = timestamp - created

        if not 0 <= elapsed < WINDOW_SECONDS:
            continue

        key = (signature, wallet)

        if key in seen:
            continue

        seen.add(key)

        events.append({
            "wallet": wallet,
            "signature": signature,
            "timestamp": timestamp,
            "seconds_after_initialization": elapsed,
            "activity": record.get("activity"),
            "token_change": record.get("token_change")
        })

    events.sort(key=lambda event: event["timestamp"])

    wallets = {e["wallet"] for e in events}

    signatures = {e["signature"] for e in events}

    first_minute = {
        e["wallet"] for e in events
        if e["seconds_after_initialization"] < 60
    }

    return {
        "available": True,
        "mint_initialized_at": created,
        "initialization_signature": creation.get("signature"),
        "window_seconds": WINDOW_SECONDS,
        "window_elapsed":
            time.time() >= created + WINDOW_SECONDS,
        "observed_wallets": len(wallets),
        "observed_transactions": len(signatures),
        "first_minute_wallets": len(first_minute),
        "first_observed_activity_seconds":
            events[0]["seconds_after_initialization"]
            if events else None,
        "events": events[:50],
        "events_truncated": len(events) > 50,
        "coverage": "sampled",
        "sniper_activity_verified": False,
        "bundling_verified": False,
        "retrieved_at": time.time()
    }


@early_activity.get("/api/early-activity/<address>")
def early_activity_lookup(address):

    if not ADDRESS.fullmatch(address):
        return jsonify(error="Invalid mint address"), 400

    creation = mint_evidence(address)

    records = token_activity(address, 10000)

    try:

        from . import evidence_storage

        records.extend(
            evidence_storage.load_early_events(address)
        )

    except Exception:

        import logging

        logging.getLogger(__name__).exception(
            "Stored activity lookup unavailable"
        )


    return jsonify(
        analyze_early_activity(creation, records)
    )
