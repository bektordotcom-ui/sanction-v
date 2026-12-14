"""Read-only system diagnostics."""

import time
import importlib

from .apiclient import provider_state
from .live import EVENTS
from . import live_store

STARTED_AT = time.time()


def age(timestamp):

    if timestamp is None:
        return None

    return max(0, time.time()-timestamp)


def collect_health(store):

    providers = {}

    for name, url in [
        ("DEX Screener", "https://api.dexscreener.com"),
        ("RugCheck", "https://api.rugcheck.xyz")
    ]:

        state = provider_state(url)

        with state["lock"]:

            cooldown = max(
                0,
                state["blocked_until"]-time.monotonic()
            )

        providers[name] = {
            "cooldown_seconds": round(cooldown,1)
        }

    history = importlib.import_module(
        ".historical", __package__
    )

    providers["GeckoTerminal"] = {
        "cooldown_seconds": round(
            max(
                0,
                history.blocked_until-time.monotonic()
            ),1
        )
    }

    with EVENTS.lock:

        queue = {
            "pending": EVENTS.qsize(),
            "capacity": EVENTS.queue.maxsize,
            "duplicates": EVENTS.duplicates,
            "dropped": EVENTS.dropped,
            "expired": EVENTS.expired,
            "sampled_out": EVENTS.sampled_out
        }

    with live_store.LOCK:

        retained = len(live_store.ACTIVITY)

        latest_activity = max(
            (
                r["observed_at"]
                for r in live_store.ACTIVITY
            ),
            default=None
        )

    with store.lock:

        latest_market = store.db.execute(
            "SELECT MAX(ts) FROM snaps"
        ).fetchone()[0]

    return {
        "backend": "responding",
        "monitor_uptime_seconds": int(
            time.time()-STARTED_AT
        ),
        "market_observation_age": age(latest_market),
        "blockchain_observation_age": age(latest_activity),
        "retained_balance_changes": retained,
        "queue": queue,
        "providers": providers,
        "coverage": "sampled",
        "retrieved_at": time.time()
    }
