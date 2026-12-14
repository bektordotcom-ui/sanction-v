# Solana Memecoin Scanner

Read-only scanner: discovers new Solana tokens (DEX Screener), checks security (RugCheck), scores them 0-100,
alerts you on Telegram, and shows everything on a local dark dashboard.
**It never asks for wallet keys or seed phrases and never buys or sells anything.**

## Install
```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                   # then edit it
```
**Telegram setup:** message @BotFather -> `/newbot` -> put the token in `TELEGRAM_BOT_TOKEN`. Send your new bot any
message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id` into `TELEGRAM_CHAT_ID`.
`RUGCHECK_API_KEY` is optional.

## Run
| Command | What it does |
|---|---|
| `python main.py test-telegram` | Sends a test message (do this first) |
| `python main.py once` | One scan cycle, then exit (good first live test) |
| `python main.py run` | Scanner + alerts + dashboard at http://127.0.0.1:8080 |
| `python main.py scan` / `dashboard` | Run the halves separately |

## Test
```bash
python -m unittest discover -s tests -v      # no network or API keys needed
```
Tests use hand-written fixtures shaped like the API responses; the bot itself only ever uses live data.

## How it works
1. **Discovery** - DEX Screener latest profiles, latest/top boosts, and searches in `DISCOVERY_QUERIES`, Solana only; tokens already seen are re-scanned until older than your max age.
2. **Analysis** - best (highest-liquidity) pair per token: market cap, liquidity, volume, 5m/1h changes, buys/sells. RugCheck is called only for tokens that pass your market filters (cached 10 min, max 20 calls/cycle) to respect rate limits.
3. **Alerts** - sent once per token (atomic claim in SQLite; a failed send is released and retried). Critical-warning tokens never alert.

### Score (0-100, visible by hovering a score on the dashboard)
Volume 20 (5m volume vs. hourly average + absolute) - Liquidity 15 - Buyer activity 15 - Holders 15 (top-10 share excluding pool accounts, insider share) - Security 15 (-20% per warning) - Market cap 10 (sweet spot $100K-$1M) - Age 10 (best 5 min-6 h).
**Caps:** any critical warning -> max 30. Security data unavailable -> max 55 (so the default minimum score of 60 means unverified tokens don't alert).

Critical: mint or freeze authority not revoked, rugged flag, transfer fee >= 10%, top-10 >= 80%, insiders >= 40%, dev wallet >= 25%, many buys with zero sells, any RugCheck "danger" risk.

## Honest limitations
- **Not tested against the live APIs in the build environment** (no internet there); run `python main.py once` yourself and check the logs. Endpoint paths and field names follow the public docs, and parsing is defensive, but if either API changes, fix `scanner/sources.py` / `analysis.py`.
- DEX Screener provides 5m/1h/6h/24h changes, not 1m/15m. 1m and 15m are computed from this bot's own price snapshots and show `n/a` until enough history exists.
- **New-wallet activity is not available** from these APIs, so it is not shown.
- Honeypot, bundle and dev-wallet flags are heuristics built on RugCheck data and trade counts. They reduce risk, not remove it; most memecoins still go to zero. This is not financial advice.
- The dashboard has no login. Keep `DASHBOARD_HOST=127.0.0.1`.
- Data lives in `data/` (SQLite + `settings.json`). Settings can also be edited on the dashboard and apply on the next cycle.
