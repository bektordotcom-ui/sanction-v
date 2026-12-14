"""Read-only analysis of observed wallet co-occurrence."""

import re
import time

from collections import defaultdict, Counter
from itertools import combinations
from flask import Blueprint, jsonify

from .live_store import token_activity

wallet_relationships = Blueprint(
    "wallet_relationships", __name__
)

ADDRESS = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")

WINDOW_SECONDS = 3600


def analyze_relationships(records):

    transactions = defaultdict(set)
    cutoff = time.time() - WINDOW_SECONDS

    for record in records:

        wallet = record.get("wallet")
        signature = record.get("signature")
        observed = record.get("observed_at")

        if not isinstance(wallet, str):
            continue

        if not ADDRESS.fullmatch(wallet):
            continue

        if not signature:
            continue

        if not isinstance(observed, (int, float)):
            continue

        if observed < cutoff:
            continue

        transactions[signature].add(wallet)

    relationships = Counter()
    activity = Counter()

    skipped = 0

    for signature, participants in transactions.items():

        for wallet in participants:
            activity[wallet] += 1

        if len(participants) > 10:
            skipped += 1
            continue

        for pair in combinations(sorted(participants), 2):
            relationships[pair] += 1

    repeated = []

    for (a, b), count in relationships.most_common(100):

        if count < 2:
            continue

        repeated.append({
            "wallet_a": a,
            "wallet_b": b,
            "shared_transactions": count,
            "wallet_a_transactions": activity[a],
            "wallet_b_transactions": activity[b],
            "relationship": "observed_co_occurrence",
            "common_ownership_verified": False
        })

    return {
        "observed_wallets": len(activity),
        "observed_transactions": len(transactions),
        "repeated_relationships": repeated[:20],
        "large_transactions_excluded": skipped,
        "window_seconds": WINDOW_SECONDS,
        "coverage": "sampled",
        "coordination_verified": False,
        "bundling_verified": False,
        "retrieved_at": time.time()
    }


@wallet_relationships.get("/api/relationships/<address>")
def relationship_lookup(address):

    if not ADDRESS.fullmatch(address):
        return jsonify(error="Invalid mint address"), 400

    records = token_activity(address, 10000)

    return jsonify(analyze_relationships(records))
