
import json
import re
import time
import threading
import urllib.request

from flask import Blueprint, jsonify, request

wallets = Blueprint("wallet_intelligence", __name__)

RPC = "https://api.mainnet.solana.com"

ADDRESS = re.compile(
    r"[1-9A-HJ-NP-Za-km-z]{32,44}"
)

CACHE = {}
LOCK = threading.Lock()
LAST_REQUEST = float("-inf")

def rpc(method, params):
    body = json.dumps({
        "jsonrpc": "2.0",
        "id": 1,
        "method": method,
        "params": params
    }).encode()

    req = urllib.request.Request(
        RPC,
        data=body,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "SanctionV/2.0"
        },
        method="POST"
    )

    with urllib.request.urlopen(
        req, timeout=12
    ) as response:
        data = json.load(response)

    if "error" in data:
        raise RuntimeError("RPC request failed.")

    return data["result"]


@wallets.get("/api/wallet")
def wallet_lookup():
    global LAST_REQUEST

    address = request.args.get(
        "address", ""
    ).strip()

    if not ADDRESS.fullmatch(address):
        return jsonify(
            error="Invalid Solana address."
        ), 400

    with LOCK:
        now = time.monotonic()
        cached = CACHE.get(address)

        if cached and now - cached[0] < 60:
            return jsonify(cached[1])

        if now - LAST_REQUEST < 3:
            return jsonify(
                error="Rate limited. Try again shortly."
            ), 429

        LAST_REQUEST = now

        result = {
            "address": address,
            "balance_sol": None,
            "transactions": [],
            "history_available": False,
            "errors": [],
            "source": "Solana Mainnet RPC"
        }

        try:
            balance = rpc(
                "getBalance",
                [
                    address,
                    {"commitment": "finalized"}
                ]
            )

            result["balance_sol"] = (
                balance["value"] / 1_000_000_000
            )

        except Exception:
            result["errors"].append(
                "SOL balance unavailable."
            )

        try:
            signatures = rpc(
                "getSignaturesForAddress",
                [
                    address,
                    {
                        "limit": 20,
                        "commitment": "finalized"
                    }
                ]
            )

            for item in signatures:
                result["transactions"].append({
                    "signature": item.get("signature"),
                    "timestamp": item.get("blockTime"),
                    "slot": item.get("slot"),
                    "successful": item.get("err") is None
                })

            result["history_available"] = True

        except Exception:
            result["errors"].append(
                "Transaction history unavailable."
            )

        result["retrieved_at"] = int(time.time())

        if len(result["errors"]) == 2:
            return jsonify(result), 503

        CACHE[address] = (
            time.monotonic(), result
        )

        while len(CACHE) > 100:
            CACHE.pop(next(iter(CACHE)))

        return jsonify(result)


@wallets.get("/wallets")
def wallet_page():
    return """
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport"
      content="width=device-width,initial-scale=1">
<title>SANCTION V | Wallet Intelligence</title>

<style>
* { box-sizing:border-box; }

body {
    background:#0d131d;
    color:#dce9f5;
    font-family:system-ui,sans-serif;
    margin:0;
    padding:24px;
}

main {
    max-width:1100px;
    margin:auto;
}

.panel {
    background:#15212d;
    border:1px solid #293d50;
    border-radius:12px;
    padding:20px;
    margin:20px 0;
}

input,button {
    background:#1c2d3b;
    color:#b9d7f5;
    border:1px solid #345169;
    border-radius:8px;
    padding:13px;
    margin:5px 0;
}

input {
    width:min(500px,100%);
}

button {
    cursor:pointer;
}

button:disabled {
    opacity:.5;
}

.metrics {
    display:grid;
    grid-template-columns:
        repeat(auto-fit,minmax(160px,1fr));
    gap:14px;
}

.metric,.transaction {
    background:#101c27;
    border:1px solid #293d50;
    border-radius:10px;
    padding:18px;
    overflow-wrap:anywhere;
}

.metric strong {
    display:block;
    font-size:24px;
    margin-top:10px;
}

.transaction {
    margin:12px 0;
}

.label,small,p {
    color:#91a8bd;
}

.label {
    font-size:11px;
    letter-spacing:1px;
}

a {
    color:#b9d7f5;
    margin-right:14px;
}
</style>
</head>

<body>
<main>

<a href="/">Dashboard</a>
<a href="/history">Market history</a>

<p class="label">
    SANCTION ON-CHAIN INTELLIGENCE
</p>

<h1>Wallet Intelligence</h1>

<p>
    Inspect public Solana account activity.
    No wallet connection or private key required.
</p>

<div class="panel">
    <form id="wallet-form">
        <input id="address"
               maxlength="44"
               autocomplete="off"
               placeholder="Public Solana wallet address">

        <button id="search" type="submit">
            Inspect wallet
        </button>
    </form>

    <p id="status">
        Enter a public address to begin.
    </p>

    <a id="explorer"
       target="_blank"
       rel="noopener noreferrer"
       hidden>
        Open in Solana Explorer
    </a>
</div>

<div class="metrics">

    <div class="metric">
        <span class="label">SOL BALANCE</span>
        <strong id="balance">--</strong>
    </div>

    <div class="metric">
        <span class="label">RECENT TRANSACTIONS</span>
        <strong id="total">--</strong>
    </div>

    <div class="metric">
        <span class="label">SUCCESSFUL IN SAMPLE</span>
        <strong id="success">--</strong>
    </div>

    <div class="metric">
        <span class="label">FAILED IN SAMPLE</span>
        <strong id="failed">--</strong>
    </div>

</div>

<div class="panel">
    <h2>Recent on-chain activity</h2>
    <div id="transactions"></div>
</div>

<div class="panel">
    <h2>Research limitations</h2>

    <p>
        Transactions may reference an address without
        being initiated by its owner.
        SOL balance is not total portfolio value.
        The latest 20 transactions are not complete history.
        Wallet ownership and profitability are unverified.
    </p>
</div>


<div class="panel" id="wallet-holdings">

    <p class="label">
        SANCTION ASSET INTELLIGENCE
    </p>

    <h2>Advanced Wallet Analytics</h2>

    <button id="holdings-load">
        Load token holdings
    </button>

    <p id="holdings-status">
        Enter a public wallet address above.
    </p>

    <div class="metrics">

        <div class="metric">
            <span class="label">
                NONZERO TOKEN HOLDINGS
            </span>

            <strong id="holdings-count">--</strong>
        </div>

        <div class="metric">
            <span class="label">
                TOKEN ACCOUNTS
            </span>

            <strong id="holdings-accounts">--</strong>
        </div>

    </div>

    <div id="holdings-results"></div>

    <p>
        Balances are recorded token quantities.
        They do not establish market value,
        profitability or token legitimacy.
    </p>

</div>

</main>

<script>

const el = id => document.getElementById(id);

function addText(root, tag, value, color) {
    const node = document.createElement(tag);

    node.textContent = value;

    if (color) {
        node.style.color = color;
    }

    root.appendChild(node);

    return node;
}

async function inspectWallet(event) {
    event.preventDefault();

    const address = el("address").value.trim();
    const status = el("status");
    const output = el("transactions");
    const button = el("search");

    if (button.disabled) return;

    output.replaceChildren();
    el("explorer").hidden = true;

    for (const id of [
        "balance","total","success","failed"
    ]) {
        el(id).textContent = "--";
    }

    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
        status.textContent =
            "Enter a valid public Solana address.";
        return;
    }

    button.disabled = true;

    status.textContent =
        "Retrieving blockchain records...";

    try {
        const response = await fetch(
            "/api/wallet?address=" +
            encodeURIComponent(address)
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error ||
                (data.errors || []).join(" ") ||
                "Blockchain provider unavailable."
            );
        }

        const items = data.transactions || [];

        el("balance").textContent =
            data.balance_sol == null
                ? "Unavailable"
                : Number(data.balance_sol)
                    .toLocaleString("en-US",{
                        maximumFractionDigits:9
                    }) + " SOL";

        el("total").textContent =
            data.history_available
                ? items.length
                : "Unavailable";

        el("success").textContent =
            data.history_available
                ? items.filter(t=>t.successful).length
                : "Unavailable";

        el("failed").textContent =
            data.history_available
                ? items.filter(t=>!t.successful).length
                : "Unavailable";

        el("explorer").href =
            "https://explorer.solana.com/address/" +
            encodeURIComponent(address);

        el("explorer").hidden = false;

        for (const item of items) {

            const card =
                document.createElement("article");

            card.className = "transaction";

            addText(
                card,
                "strong",
                item.successful
                    ? "Successful transaction"
                    : "Failed transaction",
                item.successful
                    ? "#9ce8c9"
                    : "#f1a0a0"
            );

            addText(
                card,
                "p",
                item.timestamp == null
                    ? "Timestamp unavailable"
                    : new Date(
                        item.timestamp * 1000
                    ).toLocaleString()
            );

            addText(
                card,
                "small",
                "Slot: " + (item.slot ?? "Unknown")
            );

            addText(
                card,
                "p",
                item.signature || "Unknown signature"
            );

            if (item.signature) {
                const link =
                    document.createElement("a");

                link.href =
                    "https://explorer.solana.com/tx/" +
                    encodeURIComponent(item.signature);

                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.textContent = "Inspect transaction";

                card.appendChild(link);
            }

            output.appendChild(card);
        }

        if (!items.length) {
            addText(
                output,
                "p",
                data.history_available
                    ? "No recent transactions returned."
                    : "Transaction history unavailable."
            );
        }

        status.textContent =
            "Retrieved: " +
            new Date(
                data.retrieved_at * 1000
            ).toLocaleString() +
            " | " + data.source +
            (
                data.errors.length
                    ? " | " + data.errors.join(" ")
                    : ""
            );

    } catch (error) {
        status.textContent = error.message;

    } finally {
        button.disabled = false;
    }
}

el("wallet-form").addEventListener(
    "submit",
    inspectWallet
);


let holdingsRequest = 0;

function clearHoldings() {
    holdingsRequest++;

    el("holdings-results").replaceChildren();
    el("holdings-count").textContent = "--";
    el("holdings-accounts").textContent = "--";

    el("holdings-status").textContent =
        "Select Load token holdings.";
}

async function loadHoldings() {

    const button = el("holdings-load");
    const address = el("address").value.trim();

    if (button.disabled) return;

    clearHoldings();

    const current = holdingsRequest;
    const status = el("holdings-status");
    const output = el("holdings-results");

    if (
        !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
    ) {
        status.textContent =
            "Enter a valid public Solana address.";
        return;
    }

    button.disabled = true;

    status.textContent =
        "Retrieving token account records...";

    try {

        const response = await fetch(
            "/api/wallet/holdings?address=" +
            encodeURIComponent(address)
        );

        const data = await response.json();

        if (current !== holdingsRequest) return;

        if (!response.ok) {
            throw new Error(
                data.error || "Holdings unavailable."
            );
        }

        el("holdings-count").textContent =
            data.distinct_tokens;

        el("holdings-accounts").textContent =
            data.total_accounts;

        status.textContent =
            (data.errors.length
                ? "Partial results. " : "") +
            "Retrieved: " +
            new Date(
                data.retrieved_at * 1000
            ).toLocaleString();

        for (const error of data.errors) {
            addText(output, "p", error);
        }

        for (const item of data.holdings) {

            const card =
                document.createElement("article");

            card.className = "transaction";

            addText(
                card,
                "small",
                item.program,
                "#b9d7f5"
            );

            addText(
                card,
                "h3",
                item.balance
            );

            addText(
                card,
                "p",
                "Mint: " + item.mint
            );

            addText(
                card,
                "small",
                "Nonzero accounts: " +
                item.accounts
            );

            const link =
                document.createElement("a");

            link.href =
                "https://explorer.solana.com/address/" +
                encodeURIComponent(item.mint);

            link.target = "_blank";
            link.rel = "noopener noreferrer";

            link.textContent = "Inspect token";

            card.appendChild(link);
            output.appendChild(card);
        }

        if (!data.holdings.length) {
            addText(
                output,
                "p",
                "No nonzero holdings returned."
            );
        }

        if (data.truncated) {
            addText(
                output,
                "p",
                "Displaying first 200 holdings."
            );
        }

    } catch (error) {

        if (current === holdingsRequest) {
            status.textContent = error.message;
        }

    } finally {
        button.disabled = false;
    }
}

el("holdings-load").addEventListener(
    "click",
    loadHoldings
);

el("address").addEventListener(
    "input",
    clearHoldings
);

</script>
</body>
</html>
"""


# SANCTION STEP 60

TOKEN_PROGRAMS = {
    "SPL Token":
        "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "Token-2022":
        "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
}

HOLDINGS_CACHE = {}
HOLDINGS_LOCK = threading.Lock()
HOLDINGS_LAST = float("-inf")


def exact_balance(amount, decimals):
    digits = str(amount).zfill(decimals + 1)

    if decimals == 0:
        return digits

    return (
        digits[:-decimals] + "." +
        digits[-decimals:]
    ).rstrip("0").rstrip(".")


@wallets.get("/api/wallet/holdings")
def wallet_holdings():
    global HOLDINGS_LAST

    address = request.args.get(
        "address", ""
    ).strip()

    if not ADDRESS.fullmatch(address):
        return jsonify(
            error="Invalid Solana address."
        ), 400

    with HOLDINGS_LOCK:
        now = time.monotonic()
        cached = HOLDINGS_CACHE.get(address)

        if cached and now - cached[0] < 120:
            return jsonify(cached[1])

        if now - HOLDINGS_LAST < 5:
            return jsonify(
                error="Rate limited. Try again shortly."
            ), 429

        HOLDINGS_LAST = now

        holdings = {}
        errors = []
        programs = {}
        total_accounts = 0

        for name, program in TOKEN_PROGRAMS.items():

            try:
                response = rpc(
                    "getTokenAccountsByOwner",
                    [
                        address,
                        {"programId": program},
                        {
                            "encoding": "jsonParsed",
                            "commitment": "finalized"
                        }
                    ]
                )

                accounts = response["value"]
                total_accounts += len(accounts)
                programs[name] = len(accounts)

                skipped = 0

                for account in accounts:

                    try:
                        info = (
                            account["account"]["data"]
                            ["parsed"]["info"]
                        )

                        mint = info["mint"]
                        amount = int(
                            info["tokenAmount"]["amount"]
                        )

                        decimals = int(
                            info["tokenAmount"]["decimals"]
                        )

                        if (
                            not ADDRESS.fullmatch(mint)
                            or amount < 0
                            or not 0 <= decimals <= 255
                        ):
                            skipped += 1
                            continue

                        if amount == 0:
                            continue

                        key = (name, mint)

                        if key not in holdings:
                            holdings[key] = {
                                "mint": mint,
                                "program": name,
                                "amount": 0,
                                "decimals": decimals,
                                "accounts": 0
                            }

                        item = holdings[key]

                        if item["decimals"] != decimals:
                            skipped += 1
                            continue

                        item["amount"] += amount
                        item["accounts"] += 1

                    except (
                        KeyError,
                        TypeError,
                        ValueError
                    ):
                        skipped += 1

                if skipped:
                    errors.append(
                        name + ": " +
                        str(skipped) +
                        " accounts could not be parsed."
                    )

            except Exception:
                errors.append(
                    name + " lookup unavailable."
                )

        items = []

        for item in holdings.values():

            item["balance"] = exact_balance(
                item["amount"],
                item["decimals"]
            )

            item["amount"] = str(item["amount"])
            items.append(item)

        items.sort(
            key=lambda item: (
                item["program"],
                item["mint"]
            )
        )

        result = {
            "address": address,
            "distinct_tokens": len(items),
            "total_accounts": total_accounts,
            "programs": programs,
            "holdings": items[:200],
            "truncated": len(items) > 200,
            "errors": errors,
            "retrieved_at": int(time.time())
        }

        if not programs:
            return jsonify(
                error="Token account lookups unavailable.",
                errors=errors
            ), 503

        HOLDINGS_CACHE[address] = (
            time.monotonic(),
            result
        )

        while len(HOLDINGS_CACHE) > 100:
            HOLDINGS_CACHE.pop(
                next(iter(HOLDINGS_CACHE))
            )

        return jsonify(result)
