import html, os
from .apiclient import ApiClient


def usd(x):
    x = x or 0
    return f"${x / 1e6:.2f}M" if x >= 1e6 else f"${x / 1e3:.1f}K" if x >= 1e3 else f"${x:.0f}"


def pct(x):
    return "n/a" if x is None else f"{x:+.1f}%"


def format_alert(t):
    e, sec = html.escape, t["security"]
    flags = [f"🔴 {e(w)}" for w in sec["critical"]] + [f"⚠️ {e(w)}" for w in sec["warnings"]]
    n = t["buys_m5"] + t["sells_m5"]
    ratio = f"{t['buys_m5'] / n:.0%} buys" if n else "no trades"
    age = "n/a" if t["age_h"] is None else f"{t['age_h'] * 60:.0f}m" if t["age_h"] < 1 else f"{t['age_h']:.1f}h"
    return "\n".join([
        f"🚨 <b>{e(t['name'])}</b> (${e(t['symbol'])})  -  Score <b>{t['score']}/100</b>",
        f"<code>{e(t['address'])}</code>", "",
        f"Market cap: {usd(t['market_cap'])}   Liquidity: {usd(t['liquidity'])}",
        f"5m volume: {usd(t['vol_m5'])}   Age: {age}",
        f"5m buys/sells: {t['buys_m5']}/{t['sells_m5']} ({ratio})",
        f"Price: 1m {pct(t['chg_1m'])} | 5m {pct(t['chg_m5'])} | 15m {pct(t['chg_15m'])}", "",
        "Security: " + ("\n" + "\n".join(flags) if flags else "✅ no warnings from RugCheck"), "",
        f'<a href="{e(t["url"], quote=True)}">DEX Screener</a>'])


class TelegramNotifier:
    def __init__(self, token, chat_id, client=None):
        self.path, self.chat_id = f"/bot{token}/sendMessage", chat_id
        self.c = client or ApiClient("https://api.telegram.org", 1.1)

    @classmethod
    def from_env(cls):
        tok, chat = os.getenv("TELEGRAM_BOT_TOKEN"), os.getenv("TELEGRAM_CHAT_ID")
        return cls(tok, chat) if tok and chat else None

    def send(self, text):
        r = self.c.request("POST", self.path, json={"chat_id": self.chat_id, "text": text, "parse_mode": "HTML",
                                                    "disable_web_page_preview": True})
        return r
