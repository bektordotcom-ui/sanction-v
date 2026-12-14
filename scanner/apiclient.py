"""HTTP client with per-host throttling, Retry-After handling and bounded retries."""
import logging, threading, time
import requests

log = logging.getLogger(__name__)


class ApiError(Exception):
    pass



from urllib.parse import urlsplit

PROVIDERS = {}
PROVIDER_LOCK = threading.Lock()


def provider_state(base):
    host = urlsplit(base).hostname or base

    with PROVIDER_LOCK:
        if host not in PROVIDERS:
            PROVIDERS[host] = {
                "lock": threading.Lock(),
                "next_request": 0.0,
                "blocked_until": 0.0
            }

        return PROVIDERS[host]


def reserve_request(base, interval):
    state = provider_state(base)

    with state["lock"]:
        now = time.monotonic()

        allowed_at = max(
            state["next_request"],
            state["blocked_until"]
        )

        if now < allowed_at:
            return False, allowed_at - now

        state["next_request"] = now + max(0, interval)

        return True, 0


def provider_cooldown(base, seconds):
    state = provider_state(base)

    with state["lock"]:
        state["blocked_until"] = max(
            state["blocked_until"],
            time.monotonic() + max(0, seconds)
        )


class ApiClient:
    def __init__(self, base, min_interval=1.0, headers=None, session=None, retries=3, sleep=time.sleep):
        self.base, self.min_interval, self.headers = base.rstrip("/"), min_interval, headers or {}
        self.session, self.retries, self.sleep = session or requests.Session(), retries, sleep
        self._last, self._lock = 0.0, threading.Lock()


    def _throttle(self):
        deadline = time.monotonic() + 20

        while True:
            allowed, wait = reserve_request(
                self.base, self.min_interval
            )

            if allowed:
                return

            if time.monotonic() + wait > deadline:
                raise ApiError("Provider cooldown active")

            self.sleep(max(.01, wait))

    def request(self, method, path, **kw):
        last = "no response"
        for attempt in range(self.retries + 1):
            self._throttle()
            try:
                r = self.session.request(method, self.base + path, headers=self.headers, timeout=15, **kw)
            except requests.RequestException as e:
                last = type(e).__name__
                self.sleep(2 ** attempt)
                continue
            if r.status_code == 429 or r.status_code >= 500:
                last = f"HTTP {r.status_code}"
                try:
                    delay = float(r.headers.get("Retry-After", 2 ** (attempt + 1)))
                except ValueError:
                    delay = 2 ** (attempt + 1)
                delay = min(delay, 60)

                if r.status_code == 429:
                    provider_cooldown(
                        self.base, max(2, delay)
                    )

                    if delay > 20:
                        raise ApiError(
                            "Provider rate limited"
                        )

                log.warning("%s %s (attempt %d); waiting %.0fs", self.base, last, attempt + 1, delay)
                self.sleep(delay)
                continue
            if r.status_code == 404:
                return None
            if r.status_code >= 400:
                raise ApiError(f"{self.base}: HTTP {r.status_code}")  # never log the path: Telegram's holds a secret
            try:
                return r.json()
            except ValueError:
                raise ApiError(f"{self.base}: invalid JSON")
        raise ApiError(f"{self.base}: gave up after {self.retries + 1} attempts ({last})")

    def get(self, path, **kw):
        return self.request("GET", path, **kw)
