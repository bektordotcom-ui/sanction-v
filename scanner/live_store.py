"""Thread-safe, bounded cache for observed blockchain activity."""

import threading
import time
from collections import deque

LOCK = threading.RLock()
ACTIVITY = deque(maxlen=10000)


def record_activity(signature, records):
    with LOCK:
        for record in records:
            ACTIVITY.append({
                **record,
                "signature": signature,
                "observed_at": time.time()
            })


def token_activity(mint, limit=100):
    with LOCK:
        return [
            dict(record)
            for record in reversed(ACTIVITY)
            if record["mint"] == mint
        ][:limit]


def activity_stats(mint):
    records = token_activity(mint, 10000)
    recent = [
        r for r in records
        if r["observed_at"] >= time.time() - 300
    ]

    return {
        "observed_wallets": len({
            r["wallet"] for r in recent
        }),
        "observed_transactions": len({
            r["signature"] for r in recent
        }),
        "received_events": sum(
            r["activity"] == "received" for r in recent
        ),
        "sent_events": sum(
            r["activity"] == "sent" for r in recent
        ),
        "window_seconds": 300,
        "coverage": "sampled"
    }


def observed_addresses(max_age_seconds=600):
    cutoff = time.time() - max_age_seconds

    with LOCK:
        return list(dict.fromkeys(
            record["mint"]
            for record in reversed(ACTIVITY)
            if record["observed_at"] >= cutoff
        ))[:150]
