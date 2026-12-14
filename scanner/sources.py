"""Read-only data sources: DEX Screener (market data) and RugCheck (security)."""
import logging, os, time
from .apiclient import ApiClient, ApiError

log = logging.getLogger(__name__)


def _liq(p):
    return float((p.get("liquidity") or {}).get("usd") or 0)


class DexScreener:
    DISCOVERY = ("/token-profiles/latest/v1", "/token-boosts/latest/v1", "/token-boosts/top/v1")

    def __init__(self, client=None, queries=None):
        self.c = client or ApiClient("https://api.dexscreener.com", 1.1)  # documented limit: 60 req/min on these endpoints
        self.queries = queries if queries is not None else [
            q.strip() for q in os.getenv("DISCOVERY_QUERIES", "pump,pumpswap").split(",") if q.strip()]

    def discover(self, max_age_hours=24):
        found = {}
        for path in self.DISCOVERY:
            try:
                data = self.c.get(path) or []
            except ApiError as e:
                log.warning("discovery %s failed: %s", path, e)
                continue
            for it in [data] if isinstance(data, dict) else data:
                if it.get("chainId") == "solana" and it.get("tokenAddress"):
                    found[it["tokenAddress"]] = 1
        cutoff = (time.time() - max_age_hours * 3600) * 1000
        for q in self.queries:
            try:
                data = self.c.get("/latest/dex/search", params={"q": q}) or {}
            except ApiError as e:
                log.warning("search %r failed: %s", q, e)
                continue
            for p in data.get("pairs") or []:
                if p.get("chainId") == "solana" and (p.get("pairCreatedAt") or 0) >= cutoff:
                    found[p["baseToken"]["address"]] = 1

        # Secondary Solana discovery source.

        from .discovery import discover_recent

        try:
            additional = discover_recent(max_age_hours)

            for address in additional:
                found[address] = 1

        except Exception as error:
            log.warning(
                "Secondary discovery skipped: %s",
                type(error).__name__
            )

        return list(found)

    def pairs(self, addresses):
        """Best (highest-liquidity) Solana pair per token address."""
        best = {}
        for i in range(0, len(addresses), 30):  # API accepts up to 30 addresses per call
            try:
                data = self.c.get(f"/tokens/v1/solana/{','.join(addresses[i:i + 30])}") or []
            except ApiError as e:
                log.warning("pair lookup failed: %s", e)
                continue
            for p in data:
                a = (p.get("baseToken") or {}).get("address")
                if a and p.get("chainId") == "solana" and (a not in best or _liq(p) > _liq(best[a])):
                    best[a] = p
        return best


class RugCheck:
    def __init__(self, api_key=None, client=None):
        h = {"X-API-KEY": api_key} if api_key else None
        self.c = client or ApiClient("https://api.rugcheck.xyz", 1.5, h)

    def report(self, mint):
        return self.c.get(f"/v1/tokens/{mint}/report")  # None if RugCheck doesn't know the token
