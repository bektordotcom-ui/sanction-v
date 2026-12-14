"""Read-only Solana transaction analysis."""

from collections import defaultdict


def parse_transaction(result):
    meta = result.get("meta") or {}
    if meta.get("err") is not None:
        return []

    balances = defaultdict(int)
    decimals = {}

    for field, direction in (
        ("preTokenBalances", -1),
        ("postTokenBalances", 1)
    ):
        for entry in meta.get(field) or []:
            mint = entry.get("mint")
            owner = entry.get("owner")
            amount = entry.get("uiTokenAmount") or {}

            if not mint or not owner:
                continue

            key = (mint, owner)
            balances[key] += direction * int(
                amount.get("amount") or 0
            )
            decimals[key] = int(amount.get("decimals") or 0)

    return [
        {
            "mint": mint,
            "wallet": owner,
            "token_change": change / 10 ** decimals[(mint, owner)],
            "activity": "received" if change > 0 else "sent",
            "timestamp": result.get("blockTime")
        }
        for (mint, owner), change in balances.items()
        if change != 0
    ]
