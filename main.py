"""Solana memecoin scanner. Read-only: it never touches wallets, keys, or trades.
  python main.py run            scanner + Telegram alerts + dashboard
  python main.py scan           scanner + alerts only
  python main.py once           one scan cycle, then exit
  python main.py dashboard      dashboard only (reads data/scanner.db)
  python main.py test-telegram  send a test message"""
import argparse, logging, os, sys, threading
from scanner.config import load_env, data_dir
from scanner.dashboard import create_app
from scanner.notifier import TelegramNotifier
from scanner.scanner import Scanner
from scanner.sources import DexScreener, RugCheck
from scanner.storage import Store


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["run", "scan", "once", "dashboard", "test-telegram"])
    cmd = ap.parse_args().cmd
    load_env()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    notifier = TelegramNotifier.from_env()
    if cmd == "test-telegram":
        if not notifier:
            sys.exit("Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env first.")
        notifier.send("✅ Solana scanner connected. Alerts will arrive here.")
        return print("Test message sent.")
    store = Store(data_dir() / "scanner.db")
    if not notifier and cmd != "dashboard":
        logging.warning("Telegram not configured - tokens are scored and shown on the dashboard, but no alerts are sent.")
    scanner = Scanner(store, DexScreener(), RugCheck(os.getenv("RUGCHECK_API_KEY")), notifier)
    host, port = os.getenv("DASHBOARD_HOST", "127.0.0.1"), int(os.getenv("DASHBOARD_PORT", "8080"))
    if cmd == "once":
        scanner.cycle()
    elif cmd == "scan":
        scanner.run_forever()
    elif cmd == "dashboard":
        create_app(store).run(host, port)
    else:
        threading.Thread(target=scanner.run_forever, daemon=True).start()
        logging.info("Dashboard: http://%s:%d", host, port)
        create_app(store).run(host, port, use_reloader=False)


if __name__ == "__main__":
    main()
