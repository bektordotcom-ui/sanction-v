import math
from .owner_intelligence import owner_intelligence
from urllib.parse import urlparse


def number(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        n = float(value)
        return n if math.isfinite(n) and n >= 0 else None
    except (ValueError, TypeError, OverflowError):
        return None


def percentage(value):
    n = number(value)
    return n if n is not None and n <= 100 else None


def market_fields(pair):
    liquidity = pair.get("liquidity") or {}
    volume = pair.get("volume") or {}
    txns = pair.get("txns") or {}

    return {
        "market_cap": number(pair.get("marketCap")),
        "fdv": number(pair.get("fdv")),
        "liquidity": number(liquidity.get("usd")),
        "vol_m5": number(volume.get("m5")),
        "vol_h1": number(volume.get("h1")),
        "vol_h24": number(volume.get("h24")),
        "buys_m5": number((txns.get("m5") or {}).get("buys")),
        "sells_m5": number((txns.get("m5") or {}).get("sells")),
        "buys_h1": number((txns.get("h1") or {}).get("buys")),
        "sells_h1": number((txns.get("h1") or {}).get("sells"))
    }


def holder_fields(report):
    r = report or {}

    pools = {
        p.get(k)
        for p in r.get("markets") or []
        if isinstance(p, dict)
        for k in ("pubkey", "liquidityA", "liquidityB")
        if p.get(k)
    }

    holders = []
    seen = set()

    for h in r.get("topHolders") or []:
        if not isinstance(h, dict):
            continue

        address = h.get("address")
        owner = h.get("owner")
        pct = percentage(h.get("pct"))

        if not address or address in seen:
            continue

        if address in pools or owner in pools or pct is None:
            continue

        seen.add(address)
        holders.append({
            "address": address,
            "owner": owner,
            "pct": pct,
            "insider": h.get("insider") is True
        })

    holders.sort(key=lambda h: h["pct"], reverse=True)

    top10 = holders[:10]

    creator = r.get("creator")

    developer = [
        h["pct"] for h in holders
        if creator and creator in (h["owner"], h["address"])
    ]

    insiders = [
        h["pct"] for h in holders if h["insider"]
    ]

    total = number(r.get("totalHolders"))

    return {
        "top_holders": holders[:10],
        "owner_intelligence": owner_intelligence(
            holders, creator
        ),

        "top10_observed_pct": sum(h["pct"] for h in top10)
            if top10 else None,
        "total_holders": int(total)
            if total is not None and total.is_integer() else None,
        "developer_observed_pct": sum(developer)
            if developer else None,
        "insider_observed_pct": sum(insiders)
            if insiders else None,
        "average_wallet_age": None,
        "fresh_wallets_1d_pct": None,
        "fresh_wallets_7d_pct": None,
        "source": "RugCheck",
        "coverage": "Reported holder accounts; potentially incomplete"
    }


def project_links(pair, profile):
    info = pair.get("info") or {}
    links = []
    seen = set()

    candidates = (
        (info.get("websites") or []) +
        (info.get("socials") or []) +
        ((profile or {}).get("links") or [])
    )

    for item in candidates:
        if not isinstance(item, dict):
            continue

        url = item.get("url")

        if not isinstance(url, str):
            continue

        try:
            parsed = urlparse(url)
            if parsed.scheme != "https" or not parsed.hostname:
                continue
            if parsed.username or parsed.password:
                continue
        except ValueError:
            continue

        if url in seen:
            continue

        seen.add(url)

        links.append({
            "label": str(item.get("type") or
                         item.get("label") or "Website")[:40],
            "url": url
        })

    return links[:8]
