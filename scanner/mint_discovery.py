"""Read-only detection of confirmed Solana mint initialization."""

import re
import time
import threading
from collections import OrderedDict

ADDRESS = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")

TOKEN_PROGRAMS = {
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
}

LOCK = threading.RLock()
MINTS = OrderedDict()
MAX_RECORDS = 5000


def parse_mints(result):

    meta = result.get("meta")

    if not isinstance(meta, dict):
        return []

    if "err" not in meta or meta["err"] is not None:
        return []

    transaction = result.get("transaction") or {}
    message = transaction.get("message") or {}

    instructions = list(
        message.get("instructions") or []
    )

    for group in meta.get("innerInstructions") or []:

        instructions.extend(
            group.get("instructions") or []
        )

    found = {}

    for instruction in instructions:

        if not isinstance(instruction, dict):
            continue

        program = instruction.get("programId")

        if program not in TOKEN_PROGRAMS:
            continue

        parsed = instruction.get("parsed")

        if not isinstance(parsed, dict):
            continue

        kind = parsed.get("type")

        if kind not in ("initializeMint", "initializeMint2"):
            continue

        info = parsed.get("info") or {}

        mint = info.get("mint")

        if not isinstance(mint, str):
            continue

        if not ADDRESS.fullmatch(mint):
            continue

        created = result.get("blockTime")

        if not isinstance(created, (int, float)):
            created = None

        elif created <= 0 or created > time.time() + 60:
            created = None

        found[mint] = {
            "address": mint,
            "mint_initialized_at": created,
            "observed_at": time.time(),
            "slot": result.get("slot"),
            "instruction": kind,
            "token_program": program,
            "decimals": info.get("decimals"),
            "initial_mint_authority": info.get("mintAuthority"),
            "initial_freeze_authority": info.get("freezeAuthority"),
            "source": "Solana confirmed RPC",
            "verification": "confirmed_mint_initialization",
            "market_status": "unknown"
        }

    return list(found.values())


def record_mints(signature, records):

    added = 0

    with LOCK:

        for record in records:

            mint = record["address"]

            if mint in MINTS:
                continue

            MINTS[mint] = {
                **record,
                "signature": signature
            }

            added += 1

        while len(MINTS) > MAX_RECORDS:
            MINTS.popitem(last=False)

    return added


def recent_mints(limit=100):

    limit = max(1, min(int(limit), 500))

    with LOCK:

        return [
            dict(record)
            for record in reversed(MINTS.values())
        ][:limit]


def mint_evidence(address):

    with LOCK:

        record = MINTS.get(address)

        return dict(record) if record else None


# SANCTION_PERSISTENCE_V1

from . import evidence_storage
import logging

log = logging.getLogger(__name__)

_memory_record_mints = record_mints
_memory_recent_mints = recent_mints
_memory_mint_evidence = mint_evidence


def record_mints(signature, records):

    records = list(records)

    added = _memory_record_mints(signature, records)

    try:
        evidence_storage.save_mints(signature, records)
    except Exception:
        log.exception("Persistent mint storage unavailable")

    return added


def recent_mints(limit=100):

    result = {
        r["address"]: r
        for r in _memory_recent_mints(limit)
    }

    try:

        for record in evidence_storage.load_mints(limit):

            result.setdefault(record["address"], record)

    except Exception:
        log.exception("Stored mint lookup unavailable")

    return sorted(
        result.values(),
        key=lambda r: r["observed_at"],
        reverse=True
    )[:max(1, min(int(limit), 500))]


def mint_evidence(address):

    record = _memory_mint_evidence(address)

    if record:
        return record

    try:
        return evidence_storage.load_mint(address)
    except Exception:
        log.exception("Stored mint evidence unavailable")
        return None
