import logging
import os
import threading

from scanner.config import load_env, data_dir
from scanner.dashboard import create_app
from scanner.notifier import TelegramNotifier
from scanner.scanner import Scanner
from scanner.sources import DexScreener, RugCheck
from scanner.storage import Store

load_env()
logging.basicConfig(level=logging.INFO)

store = Store(data_dir() / "scanner.db")
app = create_app(store)

@app.get("/healthz")
def healthz():
    return {"status": "ok"}, 200

scanner = Scanner(
    store,
    DexScreener(),
    RugCheck(os.getenv("RUGCHECK_API_KEY")),
    TelegramNotifier.from_env()
)

threading.Thread(
    target=scanner.run_forever,
    daemon=True
).start()


# SANCTION ACCESS PROTECTION
import hmac
from flask import request, Response

password = os.environ.get("SANCTION_ACCESS_PASSWORD", "")

if len(password) < 16:
    raise RuntimeError("A strong access password is required.")

@app.before_request
def protect_dashboard():
    if request.path == "/healthz":
        return None

    auth = request.authorization

    if (
        auth
        and auth.type == "basic"
        and hmac.compare_digest(
            (auth.username or "").encode(), b"sanction"
        )
        and hmac.compare_digest(
            (auth.password or "").encode(),
            password.encode()
        )
    ):
        return None

    return Response(
        "Authentication required",
        401,
        {"WWW-Authenticate": 'Basic realm="SANCTION V"'}
    )
