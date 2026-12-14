
import json
import time
import threading
import urllib.request
import urllib.parse

from flask import Blueprint, jsonify, request

research = Blueprint("research", __name__)

cache = {}
lock = threading.Lock()
last_attempt = float("-inf")


def retrieve(url, params):
    endpoint = url + "?" + urllib.parse.urlencode(params)

    req = urllib.request.Request(
        endpoint,
        headers={
            "Accept": "application/json",
            "User-Agent": "SanctionV/2.0 (local research tool)"
        }
    )

    with urllib.request.urlopen(req, timeout=10) as response:
        return json.loads(response.read(2000000))


def safe_url(value):
    try:
        url = urllib.parse.urlparse(value)

        return (
            url.scheme == "https"
            and bool(url.hostname)
            and not url.username
            and not url.password
        )

    except (TypeError, ValueError):
        return False



def background(query):

    payload = retrieve(
        "https://en.wikipedia.org/w/api.php",
        {
            "action": "query",
            "generator": "search",
            "gsrsearch": query,
            "gsrlimit": 5,
            "prop": "extracts|pageprops",
            "exintro": 1,
            "explaintext": 1,
            "exchars": 700,
            "format": "json",
            "formatversion": 2
        }
    )

    if "error" in payload:
        raise RuntimeError("Background lookup failed")

    results = []

    pages = payload.get("query", {}).get("pages", [])

    for item in sorted(
        pages,
        key=lambda p: p.get("index", 999)
    ):

        page = item.get("pageid")

        if not isinstance(page, int):
            continue

        properties = item.get("pageprops") or {}

        if "disambiguation" in properties:
            continue

        results.append({
            "title": item.get("title", ""),
            "extract": item.get("extract", ""),
            "url": (
                "https://en.wikipedia.org/"
                f"?curid={page}"
            ),
            "source": "Wikipedia",
            "type": "background"
        })

    return results



def developments(query):

    payload = retrieve(
        "https://api.gdeltproject.org/api/v2/doc/doc",
        {
            "query": f'"{query}"',
            "mode": "artlist",
            "format": "json",
            "maxrecords": 15,
            "timespan": "14d",
            "sort": "DateDesc"
        }
    )

    results = []
    seen = set()

    for article in payload.get("articles", []):

        url = article.get("url")
        title = article.get("title", "").strip()

        if not safe_url(url) or not title:
            continue

        if title.casefold() in seen:
            continue

        seen.add(title.casefold())

        results.append({
            "title": title,
            "url": url,
            "source": article.get("domain", ""),
            "observed": article.get("seendate"),
            "type": "news"
        })

    return results


@research.get("/api/research")
def search():

    global last_attempt

    query = " ".join(
        request.args.get("q", "").split()
    )

    if (
        len(query) < 3
        or len(query) > 100
        or not all(
            c.isalnum() or c in " '-"
            for c in query
        )
    ):
        return jsonify(
            error="Enter a descriptive research topic."
        ), 400

    key = query.casefold()

    if not lock.acquire(blocking=False):
        return jsonify(error="Research engine busy"), 429

    try:

        now = time.monotonic()

        previous = cache.get(key)

        if previous:
            ttl = 600 if not previous[1]["errors"] else 60

            if now - previous[0] < ttl:
                return jsonify(previous[1])

        if now - last_attempt < 6:
            return jsonify(
                error="Research rate limit. Try again shortly."
            ), 429

        last_attempt = now

        result = {
            "query": query,
            "background": [],
            "developments": [],
            "errors": [],
            "retrieved_at": time.time(),
            "verification": "search_results_only"
        }

        try:
            result["background"] = background(query)

        except Exception:
            result["errors"].append(
                "Background information provider unavailable."
            )

        try:
            result["developments"] = developments(query)

        except Exception:
            result["errors"].append(
                "Recent news provider unavailable."
            )

        cache[key] = (time.monotonic(), result)

        while len(cache) > 200:
            cache.pop(next(iter(cache)))

        return jsonify(result)

    finally:
        lock.release()
