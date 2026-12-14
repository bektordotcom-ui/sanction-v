"""Run: python -m unittest discover -s tests -v
Payloads below are hand-written TEST FIXTURES shaped like the APIs' responses; the bot itself only uses live data."""
import os, tempfile, unittest
from scanner.analysis import metrics, analyze_security, score_token, matches
from scanner.apiclient import ApiClient, ApiError
from scanner.config import Settings, validate, load_settings, save_settings
from scanner.notifier import format_alert, TelegramNotifier
from scanner.scanner import Scanner
from scanner.storage import Store

NOW = 1_800_000_000


def pair(**kw):
    p = {"chainId": "solana", "pairAddress": "PAIR", "dexId": "pumpswap", "url": "https://dexscreener.com/solana/PAIR",
         "baseToken": {"address": "MINT1", "name": "Good Coin", "symbol": "GOOD"}, "priceUsd": "0.001",
         "marketCap": 300000, "liquidity": {"usd": 60000}, "volume": {"m5": 8000, "h1": 30000, "h24": 90000},
         "txns": {"m5": {"buys": 80, "sells": 30}, "h1": {"buys": 400, "sells": 250}},
         "priceChange": {"m5": 4.2, "h1": 20.0}, "pairCreatedAt": (NOW - 1800) * 1000}
    p.update(kw)
    return p


CLEAN = {"mintAuthority": None, "freezeAuthority": None, "creator": "DEV", "rugged": False,
         "topHolders": [{"address": "POOLACC", "pct": 30}] + [{"address": f"H{i}", "pct": 1.5} for i in range(10)] +
                       [{"address": "DEV", "pct": 1}],
         "markets": [{"pubkey": "P", "liquidityA": "POOLACC", "lp": {"lpLockedPct": 100}}], "risks": []}


class FakeResp:
    def __init__(self, code, body=None, headers=None):
        self.status_code, self.body, self.headers = code, body, headers or {}
    def json(self): return self.body


class FakeSession:
    def __init__(self, *resps): self.resps, self.calls = list(resps), 0
    def request(self, *a, **k):
        self.calls += 1
        return self.resps.pop(0)


class ApiClientTests(unittest.TestCase):
    def test_retries_on_429_then_succeeds(self):
        sleeps = []
        c = ApiClient("http://x", 0, session=FakeSession(FakeResp(429, headers={"Retry-After": "3"}), FakeResp(200, {"ok": 1})),
                      sleep=sleeps.append)
        self.assertEqual(c.get("/a"), {"ok": 1})
        self.assertIn(3.0, sleeps)

    def test_404_is_none_and_persistent_failure_raises(self):
        self.assertIsNone(ApiClient("http://x", 0, session=FakeSession(FakeResp(404)), sleep=lambda s: None).get("/a"))
        c = ApiClient("http://x", 0, retries=1, session=FakeSession(FakeResp(500), FakeResp(500)), sleep=lambda s: None)
        with self.assertRaises(ApiError):
            c.get("/a")


class AnalysisTests(unittest.TestCase):
    def test_metrics(self):
        m = metrics(pair(), NOW)
        self.assertEqual((m["buys_m5"], m["sells_m5"], m["market_cap"], round(m["age_h"], 2)), (80, 30, 300000, 0.5))

    def test_clean_token_scores_high_and_pool_excluded_from_concentration(self):
        sec = analyze_security(CLEAN, metrics(pair(), NOW))
        self.assertEqual(sec["critical"], [])
        self.assertLess(sec["top10_pct"], 20)  # 30% pool account is not counted
        self.assertGreaterEqual(score_token(metrics(pair(), NOW), sec)["score"], 85)

    def test_critical_warnings_cap_score(self):
        m = metrics(pair(), NOW)
        for rep in ({**CLEAN, "mintAuthority": "X"}, {**CLEAN, "freezeAuthority": "X"}, {**CLEAN, "rugged": True}):
            sec = analyze_security(rep, m)
            self.assertTrue(sec["critical"])
            self.assertLessEqual(score_token(m, sec)["score"], 30)

    def test_honeypot_bundle_and_dev_flags(self):
        m = metrics(pair(txns={"m5": {"buys": 40, "sells": 0}}), NOW)
        self.assertTrue(any("honeypot" in c for c in analyze_security(CLEAN, m)["critical"]))
        rep = {**CLEAN, "topHolders": [{"address": "A", "pct": 25, "insider": True}, {"address": "DEV", "pct": 12}]}
        w = " ".join(analyze_security(rep, metrics(pair(), NOW))["warnings"])
        self.assertIn("bundled", w); self.assertIn("Developer", w)

    def test_unverified_security_is_capped(self):
        m = metrics(pair(), NOW)
        sec = analyze_security(None, m)
        self.assertFalse(sec["available"])
        self.assertLessEqual(score_token(m, sec)["score"], 55)

    def test_filters(self):
        t = {**metrics(pair(), NOW), "security": analyze_security(CLEAN), "score": 90}
        self.assertTrue(matches(t, Settings()))
        self.assertFalse(matches(t, Settings(min_liquidity=1e6)))
        self.assertFalse(matches(t, Settings(max_age_hours=0.1)))


class SettingsTests(unittest.TestCase):
    def test_validation_and_roundtrip(self):
        with self.assertRaises(ValueError): validate({"min_liquidity": -1})
        with self.assertRaises(ValueError): validate({"min_market_cap": 10, "max_market_cap": 5})
        with self.assertRaises(ValueError): validate({"min_score": "abc"})
        p = os.path.join(tempfile.mkdtemp(), "s.json")
        save_settings(validate({"min_score": 70}), p)
        self.assertEqual(load_settings(p).min_score, 70)


class FakeDex:
    def __init__(self, p): self.p = p
    def discover(self, hours=24): return ["MINT1"]
    def pairs(self, addrs): return {"MINT1": self.p}

class FakeRug:
    def __init__(self, rep): self.rep = rep
    def report(self, mint): return self.rep

class FakeNotifier:
    def __init__(self, fail_first=False): self.sent, self.fail = [], fail_first
    def send(self, text):
        if self.fail:
            self.fail = False
            raise ApiError("boom")
        self.sent.append(text)


class ScannerTests(unittest.TestCase):
    def make(self, rep=CLEAN, notifier=None, p=None):
        store = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
        return store, Scanner(store, FakeDex(p or pair()), FakeRug(rep), notifier, settings_loader=Settings, now=lambda: NOW)

    def test_alert_sent_once_despite_repeated_cycles(self):
        n = FakeNotifier()
        _, sc = self.make(notifier=n)
        sc.cycle(); sc.cycle(); sc.cycle()
        self.assertEqual(len(n.sent), 1)
        self.assertIn("MINT1", n.sent[0]); self.assertIn("dexscreener.com", n.sent[0])

    def test_failed_send_is_retried_not_lost(self):
        n = FakeNotifier(fail_first=True)
        _, sc = self.make(notifier=n)
        sc.cycle(); sc.cycle()
        self.assertEqual(len(n.sent), 1)

    def test_no_alert_for_critical_token_but_it_is_stored_with_warning(self):
        n = FakeNotifier()
        store, sc = self.make(rep={**CLEAN, "mintAuthority": "X"}, notifier=n)
        sc.cycle()
        self.assertEqual(n.sent, [])
        t = store.tokens()[0]
        self.assertTrue(t["security"]["critical"]); self.assertLessEqual(t["score"], 30)

    def test_old_tokens_skipped(self):
        n = FakeNotifier()
        store, sc = self.make(notifier=n, p=pair(pairCreatedAt=(NOW - 72 * 3600) * 1000))
        sc.cycle()
        self.assertEqual((store.tokens(), n.sent), ([], []))

    def test_price_change_from_snapshots(self):
        store = Store(os.path.join(tempfile.mkdtemp(), "t.db"))
        store.snapshot("A", NOW - 60, 1.0)
        self.assertAlmostEqual(store.price_change("A", 1.1, NOW, 60), 10.0)
        self.assertIsNone(store.price_change("A", 1.1, NOW, 900))


class TelegramTests(unittest.TestCase):
    def test_message_contains_required_fields_and_escapes_html(self):
        m = metrics(pair(baseToken={"address": "MINT1", "name": "<b>Evil&Co", "symbol": "EV"}), NOW)
        t = {**m, "security": analyze_security(None), "score": 42, "breakdown": {}, "cap_reason": None}
        msg = format_alert(t)
        for needle in ("MINT1", "$300.0K", "$60.0K", "$8.0K", "80/30", "42/100", "dexscreener.com/solana/PAIR", "&lt;b&gt;Evil&amp;Co"):
            self.assertIn(needle, msg)

    def test_notifier_posts_to_telegram(self):
        class C:
            def request(self, method, path, **kw): self.last = (method, path, kw); return {"ok": True}
        c = C(); TelegramNotifier("TOK", "123", client=c).send("hi")
        self.assertEqual((c.last[0], c.last[1], c.last[2]["json"]["chat_id"]), ("POST", "/botTOK/sendMessage", "123"))


if __name__ == "__main__":
    unittest.main()
