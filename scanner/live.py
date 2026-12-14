"""Read-only blockchain event listener."""

import asyncio
import json
import logging
from .event_queue import RecentEventQueue
import os
import websockets

log = logging.getLogger(__name__)

EVENTS = RecentEventQueue(
    maxsize=12,
    max_age=120,
    min_interval=5
)

PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"

async def listen():
    delay = 2

    while True:
        try:
            async with websockets.connect(
                os.getenv(
                    "SOLANA_WS_URL",
                    "wss://api.mainnet-beta.solana.com"
                ),
                ping_interval=20,
                ping_timeout=20,
                open_timeout=15
            ) as ws:

                await ws.send(json.dumps({
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "logsSubscribe",
                    "params": [
                        {"mentions": [PROGRAM]},
                        {"commitment": "confirmed"}
                    ]
                }))

                reply = json.loads(await asyncio.wait_for(
                    ws.recv(), timeout=20
                ))

                if "error" in reply or "result" not in reply:
                    raise RuntimeError("Subscription failed")

                log.info("SANCTION live feed connected")

                async for raw in ws:
                    event = json.loads(raw)

                    if event.get("method") != "logsNotification":
                        continue

                    delay = 2
                    value = event["params"]["result"]["value"]

                    if value.get("err") is not None:
                        continue

                    EVENTS.offer(value["signature"])

        except Exception as error:
            log.warning(
                "Live feed disconnected: %s",
                type(error).__name__
            )
            await asyncio.sleep(delay)
            delay = min(delay * 2, 60)


def run_live():
    asyncio.run(listen())


def process_events():
    import time
    import requests
    from .onchain import parse_transaction
    from .mint_discovery import parse_mints, record_mints
    from .live_store import record_activity

    url = os.getenv(
        "SOLANA_RPC_URL",
        "https://api.mainnet-beta.solana.com"
    )

    session = requests.Session()

    while True:
        signature = EVENTS.get()

        try:
            response = session.post(url, json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "getTransaction",
                "params": [
                    signature,
                    {
                        "encoding": "jsonParsed",
                        "commitment": "confirmed",
                        "maxSupportedTransactionVersion": 0
                    }
                ]
            }, timeout=10)

            if response.status_code == 429:
                time.sleep(30)
                continue

            response.raise_for_status()
            result = response.json().get("result")

            if result:
                new_mints = parse_mints(result)

                added = record_mints(signature, new_mints)

                if added:
                    log.info(
                        "SANCTION: %d mint initializations detected",
                        added
                    )

                activity = parse_transaction(result)
                record_activity(signature, activity)

                try:
                    from . import evidence_storage

                    evidence_storage.save_early_events(
                        signature, activity
                    )

                except Exception:
                    log.exception(
                        "Persistent activity storage unavailable"
                    )


                log.info(
                    "Live transaction: %d balance changes",
                    len(activity)
                )

        except Exception as error:
            log.warning(
                "Transaction retrieval failed: %s",
                type(error).__name__
            )

        finally:
            EVENTS.task_done()
            time.sleep(3)

