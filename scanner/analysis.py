"""Metrics extraction, security analysis and the transparent 0-100 score."""
import math, re, time

WEIGHTS = {"volume": 20, "liquidity": 15, "buyers": 15, "market_cap": 10, "holders": 15, "security": 15, "age": 10}
CRITICAL_CAP, UNVERIFIED_CAP = 30, 55


def _f(x, d=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return d


def clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


def metrics(pair, now=None):
    now = now or time.time()
    g = lambda k: pair.get(k) or {}
    tx, vol, ch, base = g("txns"), g("volume"), g("priceChange"), g("baseToken")
    t = lambda w, k: int(_f((tx.get(w) or {}).get(k)))
    created = pair.get("pairCreatedAt")
    return dict(
        address=base.get("address"), name=base.get("name") or "?", symbol=base.get("symbol") or "?",
        pair_address=pair.get("pairAddress"), dex=pair.get("dexId"),
        url=pair.get("url") or f"https://dexscreener.com/solana/{pair.get('pairAddress')}",
        price=_f(pair.get("priceUsd"), None), market_cap=_f(pair.get("marketCap") or pair.get("fdv")),
        liquidity=_f(g("liquidity").get("usd")),
        vol_m5=_f(vol.get("m5")), vol_h1=_f(vol.get("h1")), vol_h24=_f(vol.get("h24")),
        buys_m5=t("m5", "buys"), sells_m5=t("m5", "sells"), buys_h1=t("h1", "buys"), sells_h1=t("h1", "sells"),
        chg_m5=_f(ch.get("m5"), None), chg_h1=_f(ch.get("h1"), None), chg_1m=None, chg_15m=None,  # 1m/15m: from our own snapshots
        age_h=(now - created / 1000) / 3600 if created else None)


def analyze_security(rep, m=None):
    sec = dict(available=bool(rep), critical=[], warnings=[], top10_pct=None, insider_pct=None,
               lp_locked_pct=None, creator_pct=None, mint_revoked=None, freeze_revoked=None)
    crit, warn = sec["critical"], sec["warnings"]
    if m and m["buys_m5"] >= 25 and m["sells_m5"] == 0:
        crit.append("Possible honeypot: many buys, zero sells in 5m")
    if not rep:
        warn.append("Security data unavailable - not verified")
        return sec
    sec["mint_revoked"], sec["freeze_revoked"] = not rep.get("mintAuthority"), not rep.get("freezeAuthority")
    if not sec["mint_revoked"]:
        crit.append("Mint authority NOT revoked (supply can be inflated)")
    if not sec["freeze_revoked"]:
        crit.append("Freeze authority NOT revoked (wallets can be frozen - honeypot risk)")
    if rep.get("rugged"):
        crit.append("RugCheck reports this token as rugged")
    fee = _f((rep.get("transferFee") or {}).get("pct"))
    if fee >= 10:
        crit.append(f"Transfer fee {fee:.0f}% (honeypot-like)")
    elif fee > 0:
        warn.append(f"Transfer fee {fee:.1f}%")
    markets = rep.get("markets") or []
    pools = {mk.get(k) for mk in markets for k in ("pubkey", "liquidityA", "liquidityB")} - {None}
    allh = rep.get("topHolders") or []
    holders = [h for h in allh if h.get("address") not in pools and h.get("owner") not in pools]
    if holders:
        sec["top10_pct"] = top10 = sum(_f(h.get("pct")) for h in holders[:10])
        sec["insider_pct"] = ins = sum(_f(h.get("pct")) for h in holders if h.get("insider"))
        if top10 >= 80: crit.append(f"Extreme holder concentration: top 10 hold {top10:.0f}%")
        elif top10 >= 50: warn.append(f"High holder concentration: top 10 hold {top10:.0f}%")
        if ins >= 40: crit.append(f"Likely bundled/insider supply: {ins:.0f}%")
        elif ins >= 20: warn.append(f"Possible bundled/insider supply: {ins:.0f}%")
    if _f(rep.get("graphInsidersDetected")) > 0:
        warn.append("Insider wallet network detected")
    creator = rep.get("creator")
    if creator:
        pct = sum(_f(h.get("pct")) for h in allh if creator in (h.get("address"), h.get("owner")))
        sec["creator_pct"] = pct
        if pct >= 25: crit.append(f"Developer wallet holds {pct:.0f}%")
        elif pct >= 10: warn.append(f"Developer wallet holds {pct:.0f}%")
    locks = [_f((mk.get("lp") or {}).get("lpLockedPct"), None) for mk in markets]
    locks = [x for x in locks if x is not None]
    if locks:
        sec["lp_locked_pct"] = lp = max(locks)
        if lp < 10: warn.append(f"Liquidity not locked/burned ({lp:.0f}%) - rug-pull risk")
        elif lp < 50: warn.append(f"Only {lp:.0f}% of liquidity locked/burned")
    else:
        warn.append("Liquidity lock status unknown")
    for r in rep.get("risks") or []:
        name, lvl = r.get("name") or "", r.get("level")
        if not name or name in crit or name in warn:
            continue
        if lvl == "danger" and not re.search(r"mint|freeze", name, re.I):
            crit.append(name)
        elif lvl == "warn":
            warn.append(name)
    return sec


def _mcap(mc):
    if mc < 10_000: return 0.0
    if mc < 100_000: return (mc - 10_000) / 90_000
    if mc <= 1_000_000: return 1.0
    return clamp(1 - 0.8 * (mc - 1e6) / 9e6, 0.2, 1.0)


def _age(h):
    if h is None: return 0.0
    if h < 5 / 60: return 0.5  # first minutes: too early to trust
    return 1.0 if h <= 6 else clamp(1 - (h - 6) / 42)


def score_token(m, sec):
    """Each component is 0..1 x its weight; hard caps keep risky tokens from ranking high."""
    base = m["vol_h1"] / 12  # average 5-minute volume over the last hour
    growth = m["vol_m5"] / base if base else (3.0 if m["vol_m5"] > 0 else 0.0)
    n = m["buys_m5"] + m["sells_m5"]
    ratio = m["buys_m5"] / n if n else 0.0
    top10, ins = sec.get("top10_pct"), sec.get("insider_pct") or 0
    holders = 0.0 if top10 is None else clamp((70 - top10) / 50 - ins / 50)
    secf = 0.0 if (not sec["available"] or sec["critical"]) else clamp(1 - 0.2 * len(sec["warnings"]))
    f = {"volume": 0.6 * clamp(growth / 3) + 0.4 * clamp(m["vol_m5"] / 10_000),
         "liquidity": clamp(math.log10(max(m["liquidity"], 1) / 5000)),
         "buyers": 0.7 * clamp((ratio - 0.4) / 0.3) + 0.3 * clamp(n / 100),
         "market_cap": _mcap(m["market_cap"]), "holders": holders, "security": secf, "age": _age(m["age_h"])}
    parts = {k: round(f[k] * w, 1) for k, w in WEIGHTS.items()}
    total, cap = sum(parts.values()), None
    if sec["critical"]:
        total, cap = min(total, CRITICAL_CAP), f"capped at {CRITICAL_CAP}: critical security warning"
    elif not sec["available"]:
        total, cap = min(total, UNVERIFIED_CAP), f"capped at {UNVERIFIED_CAP}: security unverified"
    return {"score": int(round(total)), "breakdown": parts, "cap_reason": cap}


def passes_market(m, s):
    return (m["age_h"] is not None and m["age_h"] <= s.max_age_hours and m["liquidity"] >= s.min_liquidity
            and s.min_market_cap <= m["market_cap"] <= s.max_market_cap and m["vol_m5"] >= s.min_volume)


def matches(t, s):
    return passes_market(t, s) and t["score"] >= s.min_score and not t["security"]["critical"]
