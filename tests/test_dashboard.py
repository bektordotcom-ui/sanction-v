import os, tempfile, time, unittest
from scanner.dashboard import create_app
from scanner.storage import Store
from scanner.analysis import analyze_security
from tests.test_scanner import pair, CLEAN, NOW
from scanner.analysis import metrics, score_token


class DashboardTests(unittest.TestCase):
    def setUp(self):
        d = tempfile.mkdtemp()
        self.store = Store(os.path.join(d, "t.db"))
        self.client = create_app(self.store, os.path.join(d, "s.json")).test_client()

    def add(self, name, **sec_kw):
        m = metrics(pair(baseToken={"address": "M-" + name, "name": name, "symbol": name[:3]}), NOW)
        sec = analyze_security(CLEAN, m)
        sc = score_token(m, sec)
        self.store.upsert_token(m["address"], {**m, "security": sec, "score": sc["score"], "breakdown": sc["breakdown"],
                                               "cap_reason": sc["cap_reason"]}, sc["score"], time.time())

    def test_page_and_tokens(self):
        self.assertIn(b"Solana Scanner", self.client.get("/").data)
        self.add("Alpha")
        j = self.client.get("/api/tokens").get_json()
        self.assertEqual(len(j), 1)
        self.assertIn("matches", j[0])

    def test_settings_update_and_validation(self):
        r = self.client.post("/api/settings", json={"min_score": "75", "min_volume": ""})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.client.get("/api/settings").get_json()["min_score"], 75)
        bad = self.client.post("/api/settings", json={"min_market_cap": 9e9})
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.client.post("/api/settings", data="x").status_code, 400)


if __name__ == "__main__":
    unittest.main()
