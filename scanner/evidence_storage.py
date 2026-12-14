"""Persistent storage of sampled blockchain evidence."""

import json
import math
import sqlite3
import time
import threading

from contextlib import contextmanager
from .config import data_dir

LOCK = threading.RLock()

RETENTION_SECONDS = 7 * 86400
MAX_MINTS = 5000
MAX_EVENTS = 100000


def database_path():
    return data_dir() / "blockchain_evidence.db"


@contextmanager
def database():

    with LOCK:

        path = database_path()
        path.parent.mkdir(parents=True, exist_ok=True)

        db = sqlite3.connect(path, timeout=5)

        try:

            db.execute("PRAGMA journal_mode=WAL")
            db.execute("PRAGMA foreign_keys=ON")

            db.executescript("""
                CREATE TABLE IF NOT EXISTS mints (
                    address TEXT PRIMARY KEY,
                    observed_at REAL NOT NULL,
                    initialized_at REAL,
                    data TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS early_events (
                    mint TEXT NOT NULL,
                    signature TEXT NOT NULL,
                    wallet TEXT NOT NULL,
                    timestamp REAL NOT NULL,
                    data TEXT NOT NULL,
                    PRIMARY KEY (mint, signature, wallet),
                    FOREIGN KEY (mint)
                        REFERENCES mints(address)
                        ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS mint_time
                    ON mints(observed_at);

                CREATE INDEX IF NOT EXISTS event_time
                    ON early_events(timestamp);
            """)

            yield db

            db.commit()

        except Exception:

            db.rollback()
            raise

        finally:

            db.close()


def prune(db):

    db.execute(
        "DELETE FROM mints WHERE observed_at < ?",
        (time.time() - RETENTION_SECONDS,)
    )

    db.execute("""
        DELETE FROM mints WHERE address IN (
            SELECT address FROM mints
            ORDER BY observed_at DESC
            LIMIT -1 OFFSET ?
        )
    """, (MAX_MINTS,))

    db.execute("""
        DELETE FROM early_events WHERE rowid IN (
            SELECT rowid FROM early_events
            ORDER BY timestamp DESC
            LIMIT -1 OFFSET ?
        )
    """, (MAX_EVENTS,))


def save_mints(signature, records):

    if not records:
        return

    with database() as db:

        for record in records:

            item = {
                **record,
                "signature": signature
            }

            db.execute("""
                INSERT OR IGNORE INTO mints
                (address, observed_at, initialized_at, data)
                VALUES (?, ?, ?, ?)
            """, (
                item["address"],
                item["observed_at"],
                item.get("mint_initialized_at"),
                json.dumps(item)
            ))

        prune(db)


def load_mints(limit=100):

    limit = max(1, min(int(limit), 500))

    with database() as db:

        rows = db.execute("""
            SELECT data FROM mints
            WHERE observed_at >= ?
            ORDER BY observed_at DESC
            LIMIT ?
        """, (
            time.time() - RETENTION_SECONDS,
            limit
        )).fetchall()

        return [json.loads(row[0]) for row in rows]


def load_mint(address):

    with database() as db:

        row = db.execute("""
            SELECT data FROM mints
            WHERE address = ?
            AND observed_at >= ?
        """, (
            address,
            time.time() - RETENTION_SECONDS
        )).fetchone()

        return json.loads(row[0]) if row else None


def save_early_events(signature, records):

    if not records:
        return

    with database() as db:

        for record in records:

            mint = record.get("mint")
            wallet = record.get("wallet")
            timestamp = record.get("timestamp")

            if not mint or not wallet or not signature:
                continue

            if not isinstance(timestamp, (int, float)):
                continue

            if not math.isfinite(timestamp):
                continue

            creation = db.execute("""
                SELECT initialized_at FROM mints
                WHERE address = ?
            """, (mint,)).fetchone()

            if not creation or creation[0] is None:
                continue

            elapsed = timestamp - creation[0]

            if not 0 <= elapsed < 300:
                continue

            item = {
                **record,
                "signature": signature
            }

            db.execute("""
                INSERT OR IGNORE INTO early_events
                (mint, signature, wallet, timestamp, data)
                VALUES (?, ?, ?, ?, ?)
            """, (
                mint,
                signature,
                wallet,
                timestamp,
                json.dumps(item)
            ))

        prune(db)


def load_early_events(address):

    with database() as db:

        rows = db.execute("""
            SELECT e.data FROM early_events e
            JOIN mints m ON m.address = e.mint
            WHERE e.mint = ?
            AND m.observed_at >= ?
            ORDER BY e.timestamp ASC
        """, (
            address,
            time.time() - RETENTION_SECONDS
        )).fetchall()

        return [json.loads(row[0]) for row in rows]
