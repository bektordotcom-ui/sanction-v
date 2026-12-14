"""Read-only token intelligence aggregator."""

import os
import re
import time
import threading

from .sources import DexScreener, RugCheck
from .analysis import metrics
from .extended_intelligence import market_fields, holder_fields, project_links
from .security import inspect_security
from .narrative import analyze_narrative
from .apiclient import ApiError
from .live_store import activity_stats, token_activity


class IntelligenceEngine:

    def __init__(self):
        self.dex = DexScreener()
        self.rug = RugCheck(os.getenv("RUGCHECK_API_KEY"))
        self.cache = {}
        self.lock = threading.Lock()
        self.cache_seconds = 60

    def inspect(self, address):

        if not re.fullmatch(
            r"[1-9A-HJ-NP-Za-km-z]{32,44}", address
        ):
            raise ValueError("Invalid Solana token address")

        with self.lock:
            cached = self.cache.get(address)

            if cached and time.time() - cached[0] < self.cache_seconds:
                return cached[1]

            result = self.collect(address)

            self.cache[address] = (time.time(), result)

            if len(self.cache) > 500:
                oldest = min(
                    self.cache,
                    key=lambda key: self.cache[key][0]
                )
                self.cache.pop(oldest, None)

            return result

    def collect(self, address):

        errors = []

        pairs = self.dex.pairs([address])
        pair = pairs.get(address)

        if not pair:
            errors.append("Market data not yet available")
            pair = {
                "chainId": "solana",
                "baseToken": {
                    "address": address,
                    "name": "Unknown",
                    "symbol": "?"
                }
            }

        market = metrics(pair)
        market.update(market_fields(pair))

        market["data_available"] = bool(
            pair.get("pairAddress")
        )

        if not market["data_available"]:
            for key in (
                "price", "market_cap", "liquidity",
                "vol_m5", "vol_h1", "vol_h24",
                "chg_m5", "chg_h1",
                "buys_m5", "sells_m5",
                "buys_h1", "sells_h1"
            ):
                market[key] = None


        report = None
        profile = None

        try:
            report = self.rug.report(address)
        except ApiError:
            errors.append("RugCheck data unavailable")

        try:
            profiles = self.dex.c.get(
                "/token-profiles/latest/v1"
            ) or []

            if isinstance(profiles, dict):
                profiles = [profiles]

            profile = next(
                (
                    p for p in profiles
                    if p.get("chainId") == "solana"
                    and p.get("tokenAddress") == address
                ),
                None
            )

        except ApiError:
            errors.append("Project profile unavailable")

        return {
            "address": address,
            "market": market,
            "holders": holder_fields(report),
            "project_links": project_links(pair, profile),
            "wallet_activity": activity_stats(address),
            "recent_transactions": token_activity(address, 30),
            "activity_coverage": "sampled",
            "security": inspect_security(report, market),
            "narrative": analyze_narrative(pair, profile),
            "updated_at": time.time(),
            "errors": errors
        }
