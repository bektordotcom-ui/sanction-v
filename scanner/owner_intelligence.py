"""Aggregate reported token accounts by observed owner."""

import re
import math
from collections import defaultdict

ADDRESS = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")


def owner_intelligence(holders, creator=None):

    owners = defaultdict(lambda: {
        "pct": 0.0,
        "accounts": 0,
        "insider_reported": False
    })

    seen = set()
    unknown_owners = 0
    unknown_pct = 0.0

    for holder in holders:

        address = holder.get("address")
        owner = holder.get("owner")

        if not isinstance(address, str):
            continue

        if address in seen:
            continue

        try:
            pct = float(holder.get("pct"))
        except (ValueError, TypeError, OverflowError):
            continue

        if not math.isfinite(pct) or not 0 <= pct <= 100:
            continue

        seen.add(address)

        if not isinstance(owner, str) or not ADDRESS.fullmatch(owner):
            unknown_owners += 1
            unknown_pct += pct
            continue

        entry = owners[owner]

        entry["pct"] += pct
        entry["accounts"] += 1

        if holder.get("insider") is True:
            entry["insider_reported"] = True

    ranked = sorted(
        [
            {
                "owner": owner,
                **entry,
                "creator_match": owner == creator
            }
            for owner, entry in owners.items()
        ],
        key=lambda item: item["pct"],
        reverse=True
    )

    observed_supply = sum(
        entry["pct"] for entry in ranked
    ) + unknown_pct

    consistent = observed_supply <= 100.01

    def measured(value):
        if not consistent:
            return None
        return round(value, 4)

    return {
        "available": bool(ranked) and consistent,

        "distinct_observed_owners": len(ranked),

        "accounts_with_unknown_owner": unknown_owners,

        "unknown_owner_supply_pct":
            measured(unknown_pct) if seen else None,

        "largest_observed_owner_pct":
            measured(ranked[0]["pct"]) if ranked else None,

        "top10_observed_owners_pct":
            measured(sum(r["pct"] for r in ranked[:10]))
            if ranked else None,

        "owners_with_multiple_accounts":
            sum(r["accounts"] > 1 for r in ranked),

        "creator_owner_observed_pct":
            measured(owners[creator]["pct"])
            if creator and creator in owners else None,

        "observed_supply_pct":
            measured(observed_supply) if seen else None,

        "top_owners": ranked[:10] if consistent else [],

        "consistent": consistent,

        "coverage": "Reported holder sample only",

        "method": "Exact reported owner address matching"
    }
