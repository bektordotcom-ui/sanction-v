import logging, os, time
from .analysis import metrics, analyze_security, score_token, passes_market, matches
from .apiclient import ApiError
from .config import load_settings
from .notifier import format_alert

log = logging.getLogger(__name__)


class Scanner:
    def __init__(self, store, dex, rug, notifier=None, settings_loader=load_settings, now=time.time, rug_budget=20):
        self.store, self.dex, self.rug, self.notifier = store, dex, rug, notifier
        self.settings_loader, self.now, self.rug_budget = settings_loader, now, rug_budget
        self.cache = {}  # address -> (fetched_at, report | None)

    def _report(self, addr, allow_fetch, now):
        c = self.cache.get(addr)
        if c and now - c[0] < (600 if c[1] else 120):
            return c[1]
        if not allow_fetch or self._budget <= 0:
            return c[1] if c else None
        self._budget -= 1
        try:
            rep = self.rug.report(addr)
        except ApiError as e:
            log.warning("RugCheck failed for %s: %s", addr[:6], e)
            rep = None
        self.cache[addr] = (now, rep)
        return rep

    def process(self, addr, pair, s, now):
        m = metrics(pair, now)
        if m["age_h"] is None or m["age_h"] > s.max_age_hours:
            return None
        m["chg_1m"] = self.store.price_change(addr, m["price"], now, 60)
        m["chg_15m"] = self.store.price_change(addr, m["price"], now, 900)
        self.store.snapshot(addr, now, m["price"])
        sec = analyze_security(self._report(addr, passes_market(m, s), now), m)  # RugCheck only for market-eligible tokens
        sc = score_token(m, sec)
        t = {**m, "security": sec, "score": sc["score"], "breakdown": sc["breakdown"], "cap_reason": sc["cap_reason"]}
        self.store.upsert_token(addr, t, t["score"], now)
        return t

    def alert(self, t, now):
        if not self.notifier or not self.store.claim_alert(t["address"], now):
            return False
        try:
            self.notifier.send(format_alert(t))
            return True
        except ApiError as e:
            self.store.release_alert(t["address"])  # retry next cycle instead of losing the alert
            log.warning("Telegram send failed: %s", e)
            return False

    def cycle(self):
        s, now, self._budget = self.settings_loader(), self.now(), self.rug_budget
        addrs = set(self.dex.discover(s.max_age_hours)) | set(self.store.recent_addresses(now - s.max_age_hours * 3600))
        from .live_store import observed_addresses
        addrs.update(observed_addresses())
        pairs = self.dex.pairs(sorted(addrs))
        done = sent = 0
        for addr, pair in pairs.items():
            try:
                t = self.process(addr, pair, s, now)
                if t:
                    done += 1
                    if matches(t, s):
                        sent += self.alert(t, now)
            except Exception:
                log.exception("failed processing %s", addr)
        log.info("cycle: discovered=%d analyzed=%d alerts=%d", len(addrs), done, sent)
        return done, sent

    def run_forever(self, interval=None):
        import threading
        from .live import run_live, process_events

        threading.Thread(
            target=run_live,
            daemon=True,
            name="live-discovery"
        ).start()

        threading.Thread(
            target=process_events,
            daemon=True,
            name="live-transactions"
        ).start()

        log.info("SANCTION live workers started")

        interval = interval or float(os.getenv("SCAN_INTERVAL", "60"))
        while True:
            try:
                self.cycle()
            except Exception:
                log.exception("cycle failed")
            time.sleep(interval)
