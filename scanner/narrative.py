"""Evidence-based token narrative intelligence."""

import time
from urllib.parse import urlparse


def valid_url(url):
    if not isinstance(url, str):
        return False
    try:
        parsed = urlparse(url)
        return (
            parsed.scheme == "https"
            and bool(parsed.hostname)
            and not parsed.username
            and not parsed.password
        )
    except ValueError:
        return False


def analyze_narrative(pair, profile=None):
    pair = pair or {}
    profile = profile or {}

    base = pair.get("baseToken") or {}
    info = pair.get("info") or {}

    name = base.get("name") or "Unknown"
    symbol = base.get("symbol") or "Unknown"
    description = profile.get("description")

    sources = []
    seen = set()

    def add_source(label, url, category):
        if not valid_url(url) or url in seen:
            return

        seen.add(url)
        sources.append({
            "label": str(label),
            "url": url,
            "category": category,
            "verified": False
        })

    for website in info.get("websites") or []:
        add_source(
            website.get("label") or "Project website",
            website.get("url"),
            "website"
        )

    for social in info.get("socials") or []:
        add_source(
            social.get("type") or "Social account",
            social.get("url"),
            "social"
        )

    for link in profile.get("links") or []:
        add_source(
            link.get("label") or link.get("type") or "Project link",
            link.get("url"),
            "profile"
        )

    add_source(
        "DEX Screener",
        pair.get("url"),
        "market"
    )

    return {
        "name": name,
        "symbol": symbol,
        "address": base.get("address"),

        "description": description or
            "No project description available.",

        "description_status": "project_claim"
            if description else "unknown",

        "origin": {
            "text": "Coin origin has not been independently verified.",
            "status": "unknown"
        },

        "narrative": {
            "text": description or
                "Insufficient evidence to establish the narrative.",
            "status": "project_claim"
                if description else "unknown"
        },

        "cultural_context": {
            "text": "Additional research required.",
            "status": "unknown"
        },

        "catalysts": [],

        "affiliation": {
            "text": "No official affiliation has been established.",
            "status": "unknown"
        },

        "sources": sources,
        "updated_at": time.time(),

        "research_status": "metadata_only",

        "disclaimer": (
            "Project descriptions are self-reported claims. "
            "A token name or theme does not establish affiliation. "
            "Narrative catalysts require supporting evidence."
        )
    }
