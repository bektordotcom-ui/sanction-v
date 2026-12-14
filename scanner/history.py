
import math
import re
import time
import sqlite3
import threading

from pathlib import Path
from contextlib import closing
from flask import Blueprint, jsonify, request

history = Blueprint("market_history", __name__)

DB = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "market_history.sqlite3"
)

LOCK = threading.Lock()
LAST_BUCKET = None
RETENTION = 30 * 86400

ADDRESS = re.compile(
    r"[1-9A-HJ-NP-Za-km-z]{32,44}"
)

def connect():
    DB.parent.mkdir(
        parents=True,
        exist_ok=True
    )

    db = sqlite3.connect(DB, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")

    db.execute("""
        CREATE TABLE IF NOT EXISTS market_snapshots (
            address TEXT NOT NULL,
            timestamp INTEGER NOT NULL,
            symbol TEXT,
            price REAL,
            market_cap REAL,
            liquidity REAL,
            volume_m5 REAL,
            change_m5 REAL,
            score REAL,
            PRIMARY KEY (address, timestamp)
        )
    """)

    db.execute("""
        CREATE INDEX IF NOT EXISTS history_timestamp
        ON market_snapshots(timestamp)
    """)

    db.commit()
    return db

def number(value):
    try:
        value = float(value)
        return value if math.isfinite(value) else None
    except (TypeError, ValueError):
        return None

def field(token, *names):
    for name in names:
        value = token.get(name)
        if value is not None:
            return value
    return None

def capture(tokens):
    global LAST_BUCKET

    bucket = int(time.time()) // 60 * 60

    with LOCK:
        if LAST_BUCKET == bucket:
            return

        rows = []

        for token in tokens:
            if not isinstance(token, dict):
                continue

            address = field(
                token,
                "address",
                "mint",
                "token_address"
            )

            if not ADDRESS.fullmatch(
                str(address or "")
            ):
                continue

            rows.append((
                address,
                bucket,
                str(token.get("symbol") or "?"),
                number(field(
                    token, "price", "price_usd", "priceUsd"
                )),
                number(field(
                    token, "market_cap", "marketCap", "mcap"
                )),
                number(field(
                    token, "liquidity", "liquidity_usd"
                )),
                number(field(
                    token, "vol_m5", "volume_m5"
                )),
                number(field(
                    token, "chg_m5", "change_m5"
                )),
                number(token.get("score"))
            ))

        if not rows:
            return

        with closing(connect()) as db:
            with db:
                db.executemany("""
                    INSERT OR IGNORE INTO market_snapshots
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, rows)

                db.execute("""
                    DELETE FROM market_snapshots
                    WHERE timestamp < ?
                """, (bucket - RETENTION,))

        LAST_BUCKET = bucket

@history.after_app_request
def record_market_data(response):
    if (
        request.path.rstrip("/") != "/api/tokens"
        or request.method != "GET"
        or response.status_code != 200
    ):
        return response

    try:
        payload = response.get_json(silent=True)

        if isinstance(payload, list):
            tokens = payload

        elif isinstance(payload, dict):
            tokens = payload.get("tokens")

            if not isinstance(tokens, list):
                tokens = payload.get("data")

        else:
            tokens = None

        if isinstance(tokens, list):
            capture(tokens)

    except Exception as error:
        print(
            "[Market History]",
            type(error).__name__,
            str(error)
        )

    return response

@history.get("/api/history")
def token_history():
    address = request.args.get(
        "address", ""
    ).strip()

    if not ADDRESS.fullmatch(address):
        return jsonify(
            error="Invalid token address."
        ), 400

    hours = request.args.get(
        "hours", default=24, type=int
    )

    hours = max(1, min(720, hours))
    cutoff = int(time.time()) - hours * 3600

    with closing(connect()) as db:
        rows = db.execute("""
            SELECT *
            FROM market_snapshots
            WHERE address = ?
            AND timestamp >= ?
            ORDER BY timestamp ASC
        """, (address, cutoff)).fetchall()

    return jsonify(
        address=address,
        hours=hours,
        count=len(rows),
        snapshots=[dict(row) for row in rows]
    )

@history.get("/api/history/status")
def history_status():
    with closing(connect()) as db:
        row = db.execute("""
            SELECT
                COUNT(*) AS snapshots,
                COUNT(DISTINCT address) AS tokens,
                MIN(timestamp) AS first_snapshot,
                MAX(timestamp) AS last_snapshot
            FROM market_snapshots
        """).fetchone()

    return jsonify(
        **dict(row),
        retention_days=30,
        interval_seconds=60
    )

@history.get("/history")
def history_page():
    return """
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport"
      content="width=device-width, initial-scale=1">
<title>SANCTION V | Market History</title>
<style>
* { box-sizing: border-box; }
body {
    background: #0d131d;
    color: #dce9f5;
    font-family: system-ui, sans-serif;
    padding: 24px;
    margin: 0;
}
main {
    max-width: 1100px;
    margin: auto;
}
.panel {
    background: #15212d;
    border: 1px solid #293d50;
    border-radius: 12px;
    padding: 20px;
    margin: 20px 0;
    overflow-x: auto;
}
input, select, button {
    background: #1c2d3b;
    color: #b9d7f5;
    border: 1px solid #345169;
    border-radius: 7px;
    padding: 12px;
    margin: 4px;
}
input { width: min(420px, 95%); }
button { cursor: pointer; }
a { color: #b9d7f5; }
small, p { color: #91a8bd; }
table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
}
td, th {
    padding: 12px;
    text-align: right;
    border-bottom: 1px solid #293d50;
    white-space: nowrap;
}
td:first-child, th:first-child {
    text-align: left;
}
</style>
</head>
<body>
<main>
<a href="/">Back to dashboard</a>
<p>SANCTION V / MARKET INTELLIGENCE</p>
<h1>Market history</h1>
<div class="panel" id="amber-pulse">
    <h2 style="color:#e8bf82">
        Amber Priority Pulse
    </h2>

    <p>
        Unusual changes in recorded market conditions.
        These observations are not trading signals.
    </p>

    <button id="pulse-refresh">
        Refresh Pulse
    </button>

    <p id="pulse-status">
        Loading market observations...
    </p>

    <div id="pulse-results"></div>
</div>

<div class="panel">
    <p id="status">Loading database status...</p>
    <input id="address"
           placeholder="Solana token address">
    <select id="hours">
        <option value="1">1 hour</option>
        <option value="6">6 hours</option>
        <option value="24" selected>24 hours</option>
        <option value="168">7 days</option>
        <option value="720">30 days</option>
    </select>
    <button id="load">Load history</button>
</div>

<div class="panel">
    <h2>Market change detection</h2>
    <p id="change-status">
        Load a token to compare recorded snapshots.
    </p>
    <table>
        <thead>
            <tr>
                <th>Metric</th>
                <th>5m</th>
                <th>1h</th>
                <th>24h</th>
            </tr>
        </thead>
        <tbody id="change-rows"></tbody>
    </table>
    <p><small>
        Percent changes use observed snapshots near each interval.
        The 5m volume row compares rolling five-minute volumes,
        not total volume over each interval.
        Changes do not establish a cause.
    </small></p>
</div>

<!-- SANCTION STEP 57 -->
<div class="panel" id="narrative-thesis">
    <p style="color:#b9d7f5">
        SANCTION NARRATIVE INTELLIGENCE
    </p>

    <h2>Narrative Research Thesis</h2>

    <p>
        Investigate cultural context before
        interpreting market behavior.
    </p>

    <input id="thesis-topic"
           maxlength="100"
           placeholder="Enter a narrative or research topic">

    <button id="thesis-generate">
        Generate Research Thesis
    </button>

    <p id="thesis-status">
        Select a token address above and enter a topic.
    </p>

    <div id="thesis-output"></div>
</div>

<!-- SANCTION STEP 58 -->
<div class="panel" id="classification-panel">
    <p style="color:#b9d7f5">
        SANCTION CLASSIFICATION INTELLIGENCE
    </p>

    <h2>PvP / PvE Classification</h2>

    <p>
        Classification is based on supplied evidence,
        not price movement alone.
    </p>

    <div id="classification-result"
         style="background:#101c27;
                border:1px solid #293d50;
                border-radius:10px;
                padding:20px;
                margin:15px 0">
        Unclassified
    </div>

    <select id="classification-type">
        <option value="pvp">
            Trader-driven participation
        </option>

        <option value="pve">
            Externally supported participation
        </option>
    </select>

    <input id="classification-source"
           placeholder="HTTPS evidence source">

    <input id="classification-note"
           maxlength="500"
           placeholder="Describe what the evidence supports">

    <button id="classification-add">
        Add evidence
    </button>

    <button id="classification-clear">
        Clear evidence
    </button>

    <p id="classification-status"></p>

    <div id="classification-evidence"></div>

    <small>
        Sources and descriptions are researcher supplied.
        Classification is provisional and does not predict
        future performance or establish legitimacy.
    </small>
</div>
<div class="panel">
    <p id="message">Enter a token address.</p>
    <table>
        <thead>
        <tr>
            <th>Time</th>
            <th>Price</th>
            <th>Market cap</th>
            <th>Liquidity</th>
            <th>5m volume</th>
            <th>5m change</th>
            <th>Score</th>
        </tr>
        </thead>
        <tbody id="rows"></tbody>
    </table>
</div>

<small>
History reflects observed dashboard snapshots.
Missing values are unavailable, not zero.
</small>
</main>

<script>
const el = id => document.getElementById(id);

const money = value =>
    value == null
        ? "Unavailable"
        : "$" + Number(value).toLocaleString(
            "en-US",
            {maximumSignificantDigits: 6}
        );

async function status() {
    try {
        const response = await fetch(
            "/api/history/status"
        );

        if (!response.ok) {
            throw new Error("Database unavailable");
        }

        const data = await response.json();

        el("status").textContent =
            data.snapshots + " stored snapshots | " +
            data.tokens + " recorded tokens";
    } catch (error) {
        el("status").textContent = error.message;
    }
}


let changeRequest = 0;

async function loadChanges(address) {
    const current = ++changeRequest;

    el("change-rows").replaceChildren();
    el("change-status").textContent =
        "Comparing recorded snapshots...";

    try {
        const response = await fetch(
            "/api/history/changes?address=" +
            encodeURIComponent(address)
        );

        const data = await response.json();

        if (current !== changeRequest) return;

        if (!response.ok) {
            throw new Error(
                data.error || "History unavailable"
            );
        }

        if (data.latest == null) {
            el("change-status").textContent =
                "No snapshots recorded yet.";
            return;
        }

        const available = data.windows.filter(
            w => w.baseline != null
        );

        el("change-status").textContent =
            (data.stale ? "Stale snapshot. " : "") +
            "Last observation: " +
            new Date(data.latest * 1000).toLocaleString() +
            " | " + available.length +
            "/3 comparison windows available.";

        for (const [key, label] of [
            ["price", "Price"],
            ["market_cap", "Market cap"],
            ["liquidity", "Liquidity"],
            ["volume_m5", "5m volume"]
        ]) {
            const row = document.createElement("tr");
            const name = document.createElement("td");

            name.textContent = label;
            row.appendChild(name);

            for (const w of data.windows) {
                const cell = document.createElement("td");
                const value = w.changes[key];

                cell.textContent = value == null
                    ? "Unavailable"
                    : (value > 0 ? "+" : "") +
                      value.toFixed(2) + "%";

                if (value != null) {
                    cell.style.color = value > 0
                        ? "#9ce8c9"
                        : value < 0
                            ? "#f1a0a0"
                            : "#dce9f5";

                    cell.title =
                        "Actual comparison: " +
                        (w.elapsed_seconds / 60).toFixed(1) +
                        " minutes";
                }

                row.appendChild(cell);
            }

            el("change-rows").appendChild(row);
        }

    } catch (error) {
        if (current === changeRequest) {
            el("change-status").textContent = error.message;
        }
    }
}

async function load() {
    const address = el("address").value.trim();
    const hours = el("hours").value;
    loadChanges(address);

    el("rows").replaceChildren();
    el("message").textContent = "Loading history...";

    try {
        const response = await fetch(
            "/api/history?address=" +
            encodeURIComponent(address) +
            "&hours=" + encodeURIComponent(hours)
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Request failed");
        }

        el("message").textContent = data.count
            ? data.count + " recorded snapshots"
            : "No history recorded for this token yet.";

        for (const snapshot of data.snapshots.reverse()) {
            const row = document.createElement("tr");

            const values = [
                new Date(
                    snapshot.timestamp * 1000
                ).toLocaleString(),
                money(snapshot.price),
                money(snapshot.market_cap),
                money(snapshot.liquidity),
                money(snapshot.volume_m5),
                snapshot.change_m5 == null
                    ? "Unavailable"
                    : snapshot.change_m5.toFixed(2) + "%",
                snapshot.score ?? "Unavailable"
            ];

            for (const value of values) {
                const cell = document.createElement("td");
                cell.textContent = value;
                row.appendChild(cell);
            }

            el("rows").appendChild(row);
        }
    } catch (error) {
        el("message").textContent = error.message;
    }
}

el("load").addEventListener("click", load);
status();

const params = new URLSearchParams(location.search);

if (params.has("address")) {
    el("address").value = params.get("address");
    load();
}

let pulseBusy = false;

async function refreshPulse() {
    if (pulseBusy) return;
    pulseBusy = true;

    const output = el("pulse-results");
    const status = el("pulse-status");

    try {
        const response = await fetch(
            "/api/history/pulse"
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error || "Pulse unavailable"
            );
        }

        output.replaceChildren();

        status.textContent =
            data.fresh_tokens + " recently observed tokens | " +
            data.compared_tokens + " with comparison history | " +
            data.total_alerts + " observations";

        if (!data.alerts.length) {
            const empty = document.createElement("p");

            empty.textContent = data.compared_tokens
                ? "No threshold changes detected."
                : "Collecting sufficient market history.";

            output.appendChild(empty);
            return;
        }

        for (const item of data.alerts) {
            const card = document.createElement("div");

            card.style.cssText = `
                background:#101c27;
                border:1px solid #34404e;
                border-left:3px solid #e8bf82;
                border-radius:8px;
                padding:14px;
                margin:12px 0;
            `;

            const title = document.createElement("strong");

            title.style.color = "#e8bf82";

            title.textContent =
                (item.symbol || "Unknown") +
                " | " + item.metric +
                " " + item.direction;

            const change = document.createElement("p");

            change.textContent =
                (item.change > 0 ? "+" : "") +
                item.change.toFixed(2) + "%";

            const evidence = document.createElement("small");

            evidence.textContent =
                money(item.before) + " to " +
                money(item.after) + " | " +
                (item.elapsed_seconds / 60).toFixed(1) +
                " minute comparison";

            const address = document.createElement("p");

            address.style.fontSize = "11px";
            address.style.overflowWrap = "anywhere";
            address.textContent = item.address;

            const button = document.createElement("button");

            button.textContent = "View recorded history";

            button.addEventListener("click", () => {
                el("address").value = item.address;
                load();
            });

            card.append(
                title,
                change,
                evidence,
                address,
                button
            );

            output.appendChild(card);
        }

    } catch (error) {
        output.replaceChildren();
        status.textContent = error.message;

    } finally {
        pulseBusy = false;
    }
}

el("pulse-refresh").addEventListener(
    "click",
    refreshPulse
);

refreshPulse();

setInterval(() => {
    if (!document.hidden) {
        refreshPulse();
    }
}, 60000);


let thesisRequest = 0;

function thesisSection(root, title) {
    const section = document.createElement("section");

    section.style.cssText = `
        background:#101c27;
        border:1px solid #293d50;
        border-radius:9px;
        padding:16px;
        margin:14px 0;
    `;

    const heading = document.createElement("h3");

    heading.textContent = title;
    heading.style.color = "#b9d7f5";

    section.appendChild(heading);
    root.appendChild(section);

    return section;
}

function thesisText(root, value) {
    const p = document.createElement("p");
    p.textContent = value;
    p.style.lineHeight = "1.7";
    root.appendChild(p);
}

function thesisSource(root, item) {
    const article = document.createElement("div");

    article.style.cssText = `
        padding:12px 0;
        border-bottom:1px solid #293d50;
    `;

    const title = document.createElement("strong");
    title.textContent = item.title || "Untitled source";

    article.appendChild(title);

    if (item.extract) {
        thesisText(article, item.extract);
    }

    if (item.source) {
        thesisText(article, "Source: " + item.source);
    }

    try {
        const url = new URL(item.url);

        if (url.protocol === "https:") {
            const link = document.createElement("a");
            link.href = url.href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "View original source";
            article.appendChild(link);
        }
    } catch {}

    root.appendChild(article);
}

async function thesisFetch(url) {
    const response = await fetch(url);
    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.error || "Research request failed."
        );
    }

    return data;
}

async function generateThesis() {
    const requestId = ++thesisRequest;

    const topic = el("thesis-topic").value.trim();
    const address = el("address").value.trim();

    const output = el("thesis-output");
    const status = el("thesis-status");

    output.replaceChildren();

    if (topic.length < 2) {
        status.textContent = "Enter a research topic.";
        return;
    }

    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
        status.textContent = "Enter a valid token address.";
        return;
    }

    status.textContent = "Retrieving research evidence...";

    const [research, market] = await Promise.allSettled([
        thesisFetch(
            "/api/research?q=" +
            encodeURIComponent(topic)
        ),
        thesisFetch(
            "/api/history/changes?address=" +
            encodeURIComponent(address)
        )
    ]);

    if (requestId !== thesisRequest) return;

    const overview = thesisSection(
        output,
        "01 / Research subject"
    );

    thesisText(overview, "Topic: " + topic);
    thesisText(overview, "Token: " + address);

    thesisText(
        overview,
        "The topic was supplied by the researcher. " +
        "Its affiliation with the token is unverified."
    );

    const background = thesisSection(
        output,
        "02 / Cultural background"
    );

    const developments = thesisSection(
        output,
        "03 / Real-world developments"
    );

    let backgroundCount = 0;
    let developmentCount = 0;

    if (research.status === "fulfilled") {
        const data = research.value;

        const sources = Array.isArray(data.background)
            ? data.background : [];

        const news = Array.isArray(data.developments)
            ? data.developments : [];

        backgroundCount = sources.length;
        developmentCount = news.length;

        for (const item of sources.slice(0, 5)) {
            thesisSource(background, item);
        }

        for (const item of news.slice(0, 8)) {
            thesisSource(developments, item);
        }

        if (!sources.length) {
            thesisText(
                background,
                "No background sources retrieved."
            );
        }

        if (!news.length) {
            thesisText(
                developments,
                "No recent developments retrieved."
            );
        }

        for (const error of data.errors || []) {
            thesisText(
                developments,
                "Provider limitation: " + error
            );
        }

    } else {
        thesisText(
            background,
            "Background lookup unavailable."
        );

        thesisText(
            developments,
            "News lookup unavailable."
        );
    }

    const behavior = thesisSection(
        output,
        "04 / Observed market behavior"
    );

    let windowsAvailable = 0;
    let stale = false;

    if (market.status === "fulfilled") {
        const data = market.value;
        stale = data.stale === true;

        if (data.latest != null) {
            thesisText(
                behavior,
                "Last snapshot: " +
                new Date(
                    data.latest * 1000
                ).toLocaleString()
            );
        }

        if (stale) {
            thesisText(
                behavior,
                "Warning: market snapshots are stale."
            );
        }

        for (const window of data.windows || []) {
            if (window.baseline == null) continue;

            const changes = Object.entries(
                window.changes || {}
            ).filter(
                ([key, value]) =>
                    typeof value === "number" &&
                    Number.isFinite(value)
            );

            if (!changes.length) continue;

            windowsAvailable++;

            const heading = document.createElement("h4");

            heading.textContent = window.label;
            behavior.appendChild(heading);

            thesisText(
                behavior,
                "Actual elapsed time: " +
                (window.elapsed_seconds / 60).toFixed(1) +
                " minutes."
            );

            const labels = {
                price: "Price",
                market_cap: "Market cap",
                liquidity: "Liquidity",
                volume_m5: "Rolling 5m volume"
            };

            for (const [key, value] of changes) {
                thesisText(
                    behavior,
                    (labels[key] || key) + ": " +
                    (value > 0 ? "+" : "") +
                    value.toFixed(2) + "%"
                );
            }
        }

        if (!windowsAvailable) {
            thesisText(
                behavior,
                "Insufficient recorded comparison history."
            );
        }

    } else {
        thesisText(
            behavior,
            "Market history unavailable."
        );
    }

    const evidence = thesisSection(
        output,
        "05 / Evidence assessment"
    );

    thesisText(
        evidence,
        "Background sources retrieved: " +
        backgroundCount
    );

    thesisText(
        evidence,
        "News results retrieved: " +
        developmentCount
    );

    thesisText(
        evidence,
        "Market comparison windows: " +
        windowsAvailable + "/3"
    );

    thesisText(
        evidence,
        "Source counts measure coverage, not credibility " +
        "or confirmation of token affiliation."
    );

    const conclusion = thesisSection(
        output,
        "06 / Research thesis"
    );

    thesisText(
        conclusion,
        "The proposed narrative concerns " + topic +
        ". Its relationship to this token remains " +
        "an unverified research hypothesis."
    );

    if (backgroundCount || developmentCount) {
        thesisText(
            conclusion,
            "Retrieved sources provide material for " +
            "investigating the subject independently."
        );
    }

    if (windowsAvailable && !stale) {
        thesisText(
            conclusion,
            "Recorded market changes describe recent " +
            "observations but do not establish their cause."
        );
    }

    thesisText(
        conclusion,
        "No causal relationship between news and token " +
        "performance has been established."
    );

    const questions = thesisSection(
        output,
        "07 / Unresolved questions"
    );

    for (const question of [
        "Is the token genuinely connected to this topic?",
        "Are project claims independently supported?",
        "Is community participation authentic?",
        "Are the retrieved sources relevant and reliable?",
        "What alternative explanations exist for market changes?"
    ]) {
        thesisText(questions, question);
    }

    thesisText(
        questions,
        "PvP / PvE classification: Unverified."
    );

    status.textContent =
        research.status === "fulfilled" &&
        market.status === "fulfilled"
            ? "Research report generated."
            : "Partial report generated. Some sources unavailable.";
}

el("thesis-generate").addEventListener(
    "click",
    generateThesis
);


const classificationRecords = new Map();

function classificationAddress() {
    return el("address").value.trim();
}

function classificationItems() {
    return classificationRecords.get(
        classificationAddress()
    ) || [];
}

function classifyEvidence(items) {
    const pvp = new Set();
    const pve = new Set();

    for (const item of items) {
        if (item.type === "pvp") {
            pvp.add(item.domain);
        }

        if (item.type === "pve") {
            pve.add(item.domain);
        }
    }

    let label = "Unclassified";
    let color = "#91a8bd";
    let explanation =
        "Insufficient supporting evidence.";

    if (pvp.size && pve.size) {
        label = "Mixed evidence";
        color = "#e8bf82";

        explanation =
            "Evidence has been supplied for both categories.";

    } else if (pvp.size >= 2) {
        label = "Provisional PvP";
        color = "#f1a0a0";

        explanation =
            "Multiple source domains have been supplied " +
            "for trader-driven participation.";

    } else if (pve.size >= 2) {
        label = "Provisional PvE";
        color = "#9ce8c9";

        explanation =
            "Multiple source domains have been supplied " +
            "for externally supported participation.";
    }

    return {
        label,
        color,
        explanation,
        pvp: pvp.size,
        pve: pve.size
    };
}

function renderClassification() {
    const address = classificationAddress();

    const valid =
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);

    const items = valid ? classificationItems() : [];

    const result = classifyEvidence(items);

    const output = el("classification-result");

    output.replaceChildren();

    const heading = document.createElement("h2");

    heading.textContent = result.label;
    heading.style.color = result.color;

    const explanation = document.createElement("p");

    explanation.textContent = valid
        ? result.explanation
        : "Select a valid token address first.";

    const counts = document.createElement("small");

    counts.textContent =
        "PvP source domains: " + result.pvp +
        " | PvE source domains: " + result.pve;

    output.append(
        heading,
        explanation,
        counts
    );

    const evidence = el("classification-evidence");

    evidence.replaceChildren();

    items.forEach((item, index) => {
        const card = document.createElement("div");

        card.style.cssText = `
            background:#101c27;
            border:1px solid #293d50;
            border-radius:8px;
            padding:15px;
            margin:12px 0;
        `;

        const title = document.createElement("strong");

        title.textContent =
            item.type.toUpperCase() +
            " | " + item.domain;

        title.style.color = "#b9d7f5";

        const note = document.createElement("p");

        note.textContent = item.note;

        const source = document.createElement("a");

        source.href = item.url;
        source.target = "_blank";
        source.rel = "noopener noreferrer";
        source.textContent = "Inspect evidence source";

        const remove = document.createElement("button");

        remove.textContent = "Remove";

        remove.addEventListener("click", () => {
            const updated = items.filter(
                (_, i) => i !== index
            );

            classificationRecords.set(
                address,
                updated
            );

            renderClassification();
        });

        card.append(
            title,
            note,
            source,
            remove
        );

        evidence.appendChild(card);
    });
}

function addClassificationEvidence() {
    const address = classificationAddress();

    const status = el("classification-status");

    if (
        !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
    ) {
        status.textContent =
            "Enter a valid token address first.";
        return;
    }

    const type = el("classification-type").value;

    if (!["pvp", "pve"].includes(type)) {
        status.textContent = "Invalid evidence type.";
        return;
    }

    const note = el(
        "classification-note"
    ).value.trim();

    if (note.length < 10 || note.length > 500) {
        status.textContent =
            "Describe the evidence in 10 to 500 characters.";
        return;
    }

    let url;

    try {
        url = new URL(
            el("classification-source").value.trim()
        );

        if (
            url.protocol !== "https:" ||
            url.username ||
            url.password
        ) {
            throw new Error("Invalid URL");
        }

    } catch {
        status.textContent =
            "Enter a valid HTTPS evidence source.";
        return;
    }

    const items = classificationItems();

    if (items.some(item => item.url === url.href)) {
        status.textContent =
            "This source has already been added.";
        return;
    }

    if (items.length >= 100) {
        status.textContent =
            "Evidence limit reached.";
        return;
    }

    items.push({
        type,
        url: url.href,
        domain: url.hostname.replace(/^www\./i, ""),
        note
    });

    classificationRecords.set(
        address,
        items
    );

    el("classification-source").value = "";
    el("classification-note").value = "";

    status.textContent =
        "Evidence added. Classification updated.";

    renderClassification();
}

el("classification-add").addEventListener(
    "click",
    addClassificationEvidence
);

el("classification-clear").addEventListener(
    "click",
    () => {
        classificationRecords.delete(
            classificationAddress()
        );

        el("classification-status").textContent =
            "Evidence cleared.";

        renderClassification();
    }
);

el("address").addEventListener(
    "input",
    renderClassification
);

el("load").addEventListener(
    "click",
    renderClassification
);

document.addEventListener("click", event => {
    if (
        event.target.textContent ===
        "View recorded history"
    ) {
        renderClassification();
    }
});

renderClassification();

</script>
</body>
</html>
"""


# SANCTION STEP 55: MARKET CHANGES
@history.get("/api/history/changes")
def market_changes():
    address = request.args.get("address", "").strip()

    if not ADDRESS.fullmatch(address):
        return jsonify(error="Invalid token address."), 400

    with closing(connect()) as db:
        latest = db.execute("""
            SELECT * FROM market_snapshots
            WHERE address = ?
            ORDER BY timestamp DESC LIMIT 1
        """, (address,)).fetchone()

        if latest is None:
            return jsonify(latest=None, stale=None, windows=[])

        windows = []

        for label, seconds, tolerance in [
            ("5 minutes", 300, 120),
            ("1 hour", 3600, 600),
            ("24 hours", 86400, 3600)
        ]:
            target = latest["timestamp"] - seconds

            old = db.execute("""
                SELECT * FROM market_snapshots
                WHERE address = ? AND timestamp <= ?
                    AND timestamp >= ?
                ORDER BY timestamp DESC LIMIT 1
            """, (
                address,
                target,
                target - tolerance
            )).fetchone()

            changes = {}

            if old is not None:
                for key in (
                    "price",
                    "market_cap",
                    "liquidity",
                    "volume_m5"
                ):
                    a = number(old[key])
                    b = number(latest[key])
                    delta = None

                    if (
                        a is not None
                        and b is not None
                        and a > 0
                        and b >= 0
                    ):
                        delta = number((b / a - 1) * 100)

                    changes[key] = delta

            windows.append({
                "label": label,
                "baseline": old["timestamp"] if old else None,
                "elapsed_seconds":
                    latest["timestamp"] - old["timestamp"]
                    if old else None,
                "changes": changes
            })

    return jsonify(
        latest=latest["timestamp"],
        stale=time.time() - latest["timestamp"] > 180,
        windows=windows
    )


# SANCTION STEP 56: AMBER PULSE

@history.get("/api/history/pulse")
def amber_pulse():
    now = int(time.time())

    with closing(connect()) as db:
        rows = db.execute("""
            WITH latest AS (
                SELECT address, MAX(timestamp) AS ts
                FROM market_snapshots
                WHERE timestamp >= ?
                GROUP BY address
            )
            SELECT
                n.address,
                n.symbol,
                n.timestamp,
                n.liquidity,
                n.volume_m5,
                o.timestamp AS baseline,
                o.liquidity AS old_liquidity,
                o.volume_m5 AS old_volume
            FROM latest l
            JOIN market_snapshots n
                ON n.address = l.address
                AND n.timestamp = l.ts
            LEFT JOIN market_snapshots o
                ON o.address = n.address
                AND o.timestamp = (
                    SELECT MAX(s.timestamp)
                    FROM market_snapshots s
                    WHERE s.address = n.address
                    AND s.timestamp BETWEEN
                        n.timestamp - 420
                        AND n.timestamp - 300
                )
            ORDER BY n.address
        """, (now - 180,)).fetchall()

    alerts = []
    compared = 0

    for row in rows:
        if row["baseline"] is None:
            continue

        compared += 1

        metrics = [
            (
                "Liquidity",
                row["old_liquidity"],
                row["liquidity"],
                1000,
                20,
                -20
            ),
            (
                "Rolling 5m volume",
                row["old_volume"],
                row["volume_m5"],
                100,
                100,
                -50
            )
        ]

        for label, before, after, minimum, upper, lower in metrics:
            before = number(before)
            after = number(after)

            if (
                before is None
                or after is None
                or before < minimum
                or after < 0
            ):
                continue

            change = number(
                (after / before - 1) * 100
            )

            if change is None:
                continue

            if lower < change < upper:
                continue

            alerts.append({
                "address": row["address"],
                "symbol": row["symbol"],
                "metric": label,
                "direction": (
                    "Expansion"
                    if change > 0
                    else "Contraction"
                ),
                "change": round(change, 2),
                "before": before,
                "after": after,
                "timestamp": row["timestamp"],
                "baseline": row["baseline"],
                "elapsed_seconds":
                    row["timestamp"] - row["baseline"]
            })

    alerts.sort(
        key=lambda item: (
            -item["timestamp"],
            item["address"],
            item["metric"]
        )
    )

    return jsonify(
        alerts=alerts[:100],
        total_alerts=len(alerts),
        fresh_tokens=len(rows),
        compared_tokens=compared,
        generated_at=now,
        classification="observed_market_changes"
    )
