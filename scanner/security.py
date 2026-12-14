"""Detailed security checks with plain-English explanations."""

def inspect_security(report, market=None):
    r = report or {}
    m = market or {}
    checks = []

    def add(name, status, value, explanation):
        checks.append({
            "name": name,
            "status": status,
            "value": value,
            "explanation": explanation
        })

    def number(value):
        try:
            return float(value)
        except (TypeError, ValueError):
            return None

    # Token authorities
    for field, name, explanation in [
        ("mintAuthority", "Mint Authority",
         "An active mint authority can create additional tokens."),
        ("freezeAuthority", "Freeze Authority",
         "An active freeze authority can freeze token accounts.")
    ]:
        if field not in r:
            add(name, "unknown", "Unverified",
                "Authority information is unavailable.")
        elif r[field] is None:
            add(name, "passed", "Revoked",
                "The reported authority has been removed.")
        else:
            add(name, "critical", "Active", explanation)

    # Reported rug status
    rugged = r.get("rugged")
    add(
        "Rug History",
        "critical" if rugged is True else
        "passed" if rugged is False else "unknown",
        "Reported rugged" if rugged is True else
        "Not reported rugged" if rugged is False else "Unverified",
        "Based on RugCheck records, not a guarantee of safety."
    )

    # Liquidity locks
    markets = r.get("markets") or []
    locks = []

    for pool in markets:
        pct = number((pool.get("lp") or {}).get("lpLockedPct"))
        if pct is not None and 0 <= pct <= 100:
            locks.append(pct)

    if locks:
        low = min(locks)
        add(
            "Liquidity Protection",
            "critical" if low < 10 else
            "warning" if low < 90 or len(locks) < len(markets)
            else "passed",
            f"{low:.1f}% minimum reported lock",
            "Unlocked liquidity may be withdrawn. "
            "This uses the lowest reported pool lock percentage, "
            "not the overall percentage of locked liquidity."
        )
    else:
        add("Liquidity Protection", "unknown", "Unverified",
            "No usable liquidity lock information was returned.")

    # Holder concentration
    holders = r.get("topHolders") or []
    pools = {
        p.get(k) for p in markets
        for k in ("pubkey", "liquidityA", "liquidityB")
        if p.get(k)
    }

    filtered = [
        h for h in holders
        if h.get("address") not in pools
        and h.get("owner") not in pools
    ]

    percentages = [
        number(h.get("pct")) for h in filtered
    ]

    percentages = sorted(
        [p for p in percentages if p is not None and 0 <= p <= 100],
        reverse=True
    )

    if percentages:
        top10 = sum(percentages[:10])
        add(
            "Holder Concentration",
            "critical" if top10 >= 80 else
            "warning" if top10 >= 50 else "unknown",
            f"{top10:.1f}% observed",
            "Large holders may significantly influence price. "
            "Reported accounts may not represent unique owners."
        )
    else:
        add("Holder Concentration", "unknown", "Unverified",
            "Holder distribution is unavailable.")

    # Creator holdings
    creator = r.get("creator")
    owned = [
        number(h.get("pct")) for h in holders
        if creator and creator in (h.get("owner"), h.get("address"))
    ]
    owned = [p for p in owned if p is not None]

    if owned:
        pct = sum(owned)
        add(
            "Developer Holdings",
            "critical" if pct >= 25 else
            "warning" if pct >= 10 else "unknown",
            f"{pct:.1f}% observed",
            "The identified creator controls this reported supply. "
            "Other associated wallets may not be included."
        )
    else:
        add("Developer Holdings", "unknown", "Unverified",
            "Complete creator holdings could not be established.")

    # Insider network
    insiders = number(r.get("graphInsidersDetected"))

    add(
        "Insider Network",
        "warning" if insiders and insiders > 0 else "unknown",
        "Potential connections detected" if insiders and insiders > 0
        else "Not established",
        "Connected wallets may coordinate activity. "
        "Wallet connections alone do not prove manipulation."
    )

    # Transfer fees
    fee = number((r.get("transferFee") or {}).get("pct"))

    add(
        "Transfer Fees",
        "unknown" if fee is None else
        "critical" if fee >= 10 else
        "warning" if fee > 0 else "passed",
        "Unverified" if fee is None else f"{fee:.2f}%",
        "Transfer fees can reduce the amount received during transactions."
    )

    # Trading activity
    buys = number(m.get("buys_m5"))
    sells = number(m.get("sells_m5"))
    suspicious = buys is not None and buys >= 25 and sells == 0

    add(
        "Sell Activity",
        "warning" if suspicious else "unknown",
        "Many buys, no sells" if suspicious else "Inconclusive",
        "Unusual buy-only activity may indicate restrictions, "
        "but transaction counts cannot prove a honeypot."
    )

    # Metadata authority
    mutable = (r.get("tokenMeta") or {}).get("mutable")

    add(
        "Metadata Mutability",
        "warning" if mutable is True else
        "passed" if mutable is False else "unknown",
        "Mutable" if mutable is True else
        "Immutable" if mutable is False else "Unverified",
        "Mutable metadata may allow authorized changes "
        "to the token name, image or description."
    )

    # Additional provider findings
    for risk in r.get("risks") or []:
        if not isinstance(risk, dict):
            continue

        add(
            risk.get("name") or "Provider finding",
            {"danger": "critical", "warn": "warning"}.get(
                risk.get("level"), "unknown"
            ),
            "RugCheck finding",
            risk.get("description") or
            "Additional risk reported by RugCheck."
        )

    # Checks requiring additional data
    for name in [
        "Sniper Wallets",
        "Bundled Purchases",
        "Wash Trading",
        "Developer History",
        "Permanent Delegate",
        "Transfer Restrictions"
    ]:
        add(name, "unknown", "Additional data required",
            "This check requires further on-chain verification.")

    summary = {
        status: sum(c["status"] == status for c in checks)
        for status in ("passed", "warning", "critical", "unknown")
    }

    return {
        "available": bool(report),
        "checks": checks,
        "summary": summary,
        "source": "RugCheck and DEX Screener"
    }
