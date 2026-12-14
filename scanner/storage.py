import json, sqlite3, threading


class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(str(path), check_same_thread=False)
        self.lock = threading.RLock()
        with self.lock, self.db:
            self.db.executescript("""
              CREATE TABLE IF NOT EXISTS tokens(address TEXT PRIMARY KEY, first_seen REAL, updated REAL,
                                                score REAL, data TEXT, alerted_at REAL);
              CREATE TABLE IF NOT EXISTS snaps(address TEXT, ts REAL, price REAL);
              CREATE INDEX IF NOT EXISTS snaps_a ON snaps(address, ts);""")

    def upsert_token(self, addr, data, score, now):
        with self.lock, self.db:
            self.db.execute(
                """INSERT INTO tokens(address, first_seen, updated, score, data) VALUES(?,?,?,?,?)
                   ON CONFLICT(address) DO UPDATE SET updated=excluded.updated, score=excluded.score, data=excluded.data""",
                (addr, now, now, score, json.dumps(data)))

    def snapshot(self, addr, ts, price):
        if price:
            with self.lock, self.db:
                self.db.execute("INSERT INTO snaps VALUES(?,?,?)", (addr, ts, price))
                self.db.execute("DELETE FROM snaps WHERE ts < ?", (ts - 7200,))

    def price_change(self, addr, price, now, seconds):
        """% change vs our latest snapshot at least `seconds` old (None until enough history exists)."""
        if not price:
            return None
        with self.lock:
            row = self.db.execute("SELECT price FROM snaps WHERE address=? AND ts<=? AND ts>=? ORDER BY ts DESC LIMIT 1",
                                  (addr, now - seconds, now - seconds * 2.5)).fetchone()
        return (price / row[0] - 1) * 100 if row and row[0] else None

    def claim_alert(self, addr, now):
        """Atomic: True only for the first caller, so a token is alerted at most once."""
        with self.lock, self.db:
            return self.db.execute("UPDATE tokens SET alerted_at=? WHERE address=? AND alerted_at IS NULL",
                                   (now, addr)).rowcount == 1

    def release_alert(self, addr):
        with self.lock, self.db:
            self.db.execute("UPDATE tokens SET alerted_at=NULL WHERE address=?", (addr,))

    def recent_addresses(self, since):
        with self.lock:
            return [r[0] for r in self.db.execute("SELECT address FROM tokens WHERE first_seen>=?", (since,))]

    def tokens(self, since=0, limit=500):
        with self.lock:
            rows = self.db.execute("SELECT data, first_seen, updated, alerted_at FROM tokens WHERE updated>=? "
                                   "ORDER BY updated DESC LIMIT ?", (since, limit)).fetchall()
        return [{**json.loads(d), "first_seen": fs, "updated": up, "alerted": al is not None} for d, fs, up, al in rows]
