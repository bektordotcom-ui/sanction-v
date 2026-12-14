
import json
import logging
import re
import time
import threading
import urllib.request

from datetime import datetime

log = logging.getLogger(__name__)

URL = (
    "https://api.geckoterminal.com/api/v2"
    "/networks/solana/new_pools"
    "?include=base_token&page=1"
)

ADDRESS = re.compile(
    r"[1-9A-HJ-NP-Za-km-z]{32,44}"
)

CACHE_SECONDS = 90
MAX_DISCOVERED = 150

known = {}
last_attempt = float("-inf")
lock = threading.Lock()


def parse_pools(payload):

    discovered = {}

    for pool in payload.get("data", []):

        if not isinstance(pool, dict):
            continue

        attributes = pool.get("attributes") or {}

        relationships = pool.get("relationships") or {}

        token = (
            (relationships.get("base_token") or {})
            .get("data") or {}
        )

        identifier = token.get("id", "")

        if not identifier.startswith("solana_"):
            continue

        address = identifier[len("solana_"):]

        if not ADDRESS.fullmatch(address):
            continue

        created = attributes.get("pool_created_at")

        if not created:
            continue

        try:
            parsed = datetime.fromisoformat(
                created.replace("Z", "+00:00")
            )

            if parsed.tzinfo is None:
                continue

            timestamp = parsed.timestamp()

        except (ValueError, TypeError, OverflowError):
            continue

        if timestamp > time.time() + 60:
            continue

        discovered[address] = max(
            timestamp,
            discovered.get(address, 0)
        )

    return discovered



# Alternate deeper discovery pages between primary refreshes.
last_primary = float("-inf")
last_secondary = float("-inf")
secondary_page = 2


def discover_recent(max_age_hours=24):

    import importlib
    import urllib.error

    global last_primary
    global last_secondary
    global secondary_page

    # Share the existing historical API rate limiter.
    history_api = importlib.import_module(
        ".historical", __package__
    )

    with lock:

        now = time.monotonic()
        page = None

        if now - last_primary >= CACHE_SECONDS:
            page = 1

        elif now - last_secondary >= 90:
            page = secondary_page

        if page is not None:

            acquired = history_api.lock.acquire(
                blocking=False
            )

            if acquired:

                try:
                    now = time.monotonic()

                    allowed = (
                        now >= history_api.blocked_until
                        and now - history_api.last_request
                        >= history_api.REQUEST_INTERVAL
                    )

                    if allowed:

                        history_api.last_request = now

                        if page == 1:
                            last_primary = now
                        else:
                            last_secondary = now

                        url = (
                            "https://api.geckoterminal.com/api/v2"
                            "/networks/solana/new_pools"
                            f"?include=base_token&page={page}"
                        )

                        req = urllib.request.Request(
                            url,
                            headers={
                                "Accept": "application/json",
                                "User-Agent": "SanctionV/3.0"
                            }
                        )

                        with urllib.request.urlopen(
                            req, timeout=10
                        ) as response:
                            payload = json.load(response)

                        fresh = parse_pools(payload)

                        for address, created in fresh.items():
                            known[address] = max(
                                created,
                                known.get(address, 0)
                            )

                        if page != 1:
                            secondary_page = (
                                3 if page == 2 else 2
                            )

                        log.info(
                            "SANCTION discovery: page=%s "
                            "observed=%s retained=%s",
                            page, len(fresh), len(known)
                        )

                except urllib.error.HTTPError as error:

                    if error.code == 429:

                        try:
                            delay = float(
                                error.headers.get(
                                    "Retry-After", 60
                                )
                            )
                        except (ValueError, TypeError):
                            delay = 60

                        history_api.blocked_until = (
                            time.monotonic() + max(60, delay)
                        )

                    log.warning(
                        "Discovery HTTP status: %s",
                        error.code
                    )

                except Exception as error:

                    log.warning(
                        "Discovery unavailable: %s",
                        type(error).__name__
                    )

                finally:
                    history_api.lock.release()

        cutoff = time.time() - max_age_hours * 3600

        for address in list(known):
            if known[address] < cutoff:
                known.pop(address, None)

        ordered = sorted(
            known,
            key=known.get,
            reverse=True
        )

        for address in ordered[MAX_DISCOVERED:]:
            known.pop(address, None)

        return ordered[:MAX_DISCOVERED]
