"""Local dark dashboard (Flask). Binds to 127.0.0.1 by default; it has no login, so don't expose it publicly."""
import time
import os
from datetime import timedelta
from dataclasses import asdict
from flask import Flask, Response, jsonify, request, render_template, session
from .analysis import matches
from .config import load_settings, save_settings, validate

HTML = r"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Solana Scanner</title>
<style>
:root{--bg:#0d1117;--panel:#141a22;--line:#222b36;--tx:#d6dde6;--mut:#7b8794;--acc:#8ab4ff;--ok:#4cc38a;--mid:#e5b84b;--bad:#ef6b6b;color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.45 "IBM Plex Sans","Segoe UI",system-ui,sans-serif}
header{display:flex;gap:16px;align-items:center;flex-wrap:wrap;padding:14px 20px;border-bottom:1px solid var(--line)}
h1{font-size:16px;margin:0;font-weight:600}h2{font-size:14px;margin:0 0 4px}
#status{color:var(--mut);margin-left:auto;font-size:12px}
input,button{font:inherit;color:var(--tx);background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:7px 10px}
button{cursor:pointer}button:hover,button.on{border-color:var(--acc);color:var(--acc)}
:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
main{display:grid;grid-template-columns:1fr 260px;gap:20px;padding:20px}
@media(max-width:900px){main{grid-template-columns:1fr}}
nav{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.wrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{width:100%;border-collapse:collapse;min-width:760px}
th,td{padding:9px 12px;text-align:right;border-bottom:1px solid var(--line);white-space:nowrap;font-variant-numeric:tabular-nums}
th:first-child,td:first-child{text-align:left;white-space:normal;max-width:360px}th{color:var(--mut);font-weight:500;font-size:12px}
tr:last-child td{border-bottom:0}
.sym{font-weight:600}.addr{color:var(--mut);font-size:12px;font-family:ui-monospace,monospace}
a{color:var(--acc);text-decoration:none}.score{font-weight:700;font-size:15px}
.flag{display:inline-block;margin:3px 4px 0 0;padding:1px 7px;border-radius:10px;font-size:11px;border:1px solid var(--line);color:var(--mut);white-space:normal}.flag.c{border-color:var(--bad);color:var(--bad)}
.up{color:var(--ok)}.dn{color:var(--bad)}.hit{box-shadow:inset 3px 0 var(--acc)}
aside{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:16px;align-self:start}
aside label{display:block;margin:10px 0 4px;color:var(--mut);font-size:12px}aside input{width:100%}aside button{margin-top:14px;width:100%}
#msg{margin-top:10px;font-size:12px}.empty{padding:28px;color:var(--mut);text-align:center;white-space:normal}
</style>
<header><h1>Solana Scanner</h1><input id="q" type="search" placeholder="Search name, ticker or address" size="30" aria-label="Search tokens">
<label><input id="only" type="checkbox"> Only tokens matching my filters</label><span id="status">Loading...</span></header>
<main><section><nav id="tabs"></nav><div class="wrap"><table><thead><tr><th>Token</th><th>Score</th><th>Market cap</th><th>Liquidity</th><th>5m volume</th><th>Buys / sells</th><th>1m / 5m / 15m</th><th>Age</th></tr></thead><tbody id="rows"></tbody></table></div></section>
<aside><h2>Alert filters</h2><div id="fields"></div><button id="save">Save filters</button><div id="msg" role="status"></div></aside></main>
<script>
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=x=>x>=1e6?'$'+(x/1e6).toFixed(2)+'M':x>=1e3?'$'+(x/1e3).toFixed(1)+'K':'$'+Math.round(x||0);
const pc=x=>x==null?'<span class="addr">n/a</span>':`<span class="${x>=0?'up':'dn'}">${x>=0?'+':''}${x.toFixed(1)}%</span>`;
const age=h=>h==null?'n/a':h<1?Math.round(h*60)+'m':h.toFixed(1)+'h';
const V={feed:['Live feed',t=>t.sort((a,b)=>b.updated-a.updated)],top:['Top scoring',t=>t.sort((a,b)=>b.score-a.score)],
trending:['Trending',t=>t.filter(x=>x.vol_m5>0).sort((a,b)=>b.vol_m5-a.vol_m5)],new:['Newly launched',t=>t.sort((a,b)=>(a.age_h??1e9)-(b.age_h??1e9))],
warnings:['Security warnings',t=>t.filter(x=>x.security.critical.length||x.security.warnings.length).sort((a,b)=>b.security.critical.length-a.security.critical.length)]};
const F=[['min_liquidity','Minimum liquidity (USD)'],['min_market_cap','Minimum market cap (USD)'],['max_market_cap','Maximum market cap (USD)'],['min_volume','Minimum 5-min volume (USD)'],['min_score','Minimum scanner score (0-100)'],['max_age_hours','Maximum token age (hours)']];
let view='feed',data=[];
$('#tabs').innerHTML=Object.entries(V).map(([k,[n]])=>`<button data-v="${k}">${n}</button>`).join('');
$('#fields').innerHTML=F.map(([k,l])=>`<label for="f_${k}">${l}</label><input id="f_${k}" type="number" min="0" step="any">`).join('');
function draw(){
 document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.v===view));
 const q=$('#q').value.trim().toLowerCase();let t=data.filter(x=>(!q||[x.name,x.symbol,x.address].some(v=>String(v).toLowerCase().includes(q)))&&(!$('#only').checked||x.matches));
 t=V[view][1](t).slice(0,100);
 $('#rows').innerHTML=t.length?t.map(x=>{const u=x.url&&x.url.startsWith('https://dexscreener.com/')?x.url:'#',sc=x.score>=70?'ok':x.score>=50?'mid':'bad',s=x.security;
  const fl=s.critical.map(w=>`<span class="flag c">${esc(w)}</span>`).concat(s.warnings.map(w=>`<span class="flag">${esc(w)}</span>`)).join('');
  const tip=Object.entries(x.breakdown).map(([k,v])=>k+' '+v).join(', ')+(x.cap_reason?' | '+x.cap_reason:'');
  return `<tr class="${x.matches?'hit':''}"><td><span class="sym">${esc(x.symbol)}</span> ${esc(x.name)} <a href="${esc(u)}" target="_blank" rel="noopener">chart</a><br><span class="addr">${esc(x.address)}</span><br>${fl}</td>
  <td><span class="score" style="color:var(--${sc})" title="${esc(tip)}">${x.score}</span></td><td>${usd(x.market_cap)}</td><td>${usd(x.liquidity)}</td><td>${usd(x.vol_m5)}</td>
  <td>${x.buys_m5} / ${x.sells_m5}</td><td>${pc(x.chg_1m)} / ${pc(x.chg_m5)} / ${pc(x.chg_15m)}</td><td>${age(x.age_h)}</td></tr>`}).join('')
  :'<tr><td colspan="8" class="empty">No tokens here yet. The scanner fills this in as it finds new pairs.</td></tr>';
}
async function load(){try{const r=await fetch('/api/tokens');data=await r.json();$('#status').textContent=data.length+' tokens tracked - updated '+new Date().toLocaleTimeString();draw()}catch(e){$('#status').textContent='Dashboard cannot reach the scanner'}}
async function settings(){const s=await (await fetch('/api/settings')).json();F.forEach(([k])=>$('#f_'+k).value=s[k])}
$('#tabs').onclick=e=>{if(e.target.dataset.v){view=e.target.dataset.v;draw()}};$('#q').oninput=draw;$('#only').onchange=draw;
$('#save').onclick=async()=>{const body={};F.forEach(([k])=>body[k]=$('#f_'+k).value);
 const r=await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),j=await r.json();
 $('#msg').style.color=r.ok?'var(--ok)':'var(--bad)';$('#msg').textContent=r.ok?'Filters saved. The next scan uses them.':j.error;if(r.ok)load()};
settings();load();setInterval(load,5000);
</script></html>"""


def create_app(store, settings_path=None):
    app = Flask(__name__)

    @app.get("/api/system/health")
    def system_health():

        from .system_health import collect_health

        try:
            return jsonify(collect_health(store))

        except Exception:

            app.logger.exception(
                "System diagnostics unavailable"
            )

            return jsonify(
                error="Diagnostics unavailable"
            ), 503


    from .early_activity import early_activity
    app.register_blueprint(early_activity)


    from .wallet_relationships import wallet_relationships
    app.register_blueprint(wallet_relationships)


    from .wallet_age import wallet_age
    app.register_blueprint(wallet_age)


    from .global_search import global_search
    app.register_blueprint(global_search)


    @app.get("/api/discovery/mints")
    def discovered_mints():

        from .mint_discovery import recent_mints

        return jsonify({
            "records": recent_mints(100),
            "source": "Solana confirmed RPC",
            "coverage": "sampled",
            "scope": "Observed Pump program transactions",
            "persistent": True,
            "retrieved_at": time.time()
        })

    # SANCTION PERSONAL FILTERS V1
    public_mode = os.getenv("SANCTION_PUBLIC_MODE", "0") == "1"
    if public_mode:
        secret = os.getenv("SANCTION_SESSION_SECRET", "")
        if len(secret) < 32:
            raise RuntimeError("Set a strong SANCTION_SESSION_SECRET before public mode.")
        app.config.update(SECRET_KEY=secret, SESSION_COOKIE_HTTPONLY=True,
                          SESSION_COOKIE_SECURE=True, SESSION_COOKIE_SAMESITE="Lax",
                          PERMANENT_SESSION_LIFETIME=timedelta(days=30),
                          SESSION_REFRESH_EACH_REQUEST=False, MAX_CONTENT_LENGTH=65536)

    def visitor_settings():
        defaults = load_settings(settings_path)
        if not public_mode:
            return defaults
        try:
            return validate({**asdict(defaults), **session.get("scanner_filters", {})})
        except (ValueError, TypeError):
            return defaults

    @app.after_request
    def no_personal_cache(response):
        if public_mode and request.path in ("/api/tokens", "/api/settings"):
            response.headers["Cache-Control"] = "private, no-store"
            response.vary.add("Cookie")
        return response

    @app.get("/")
    def index():
        return render_template("index.html")


    from .intelligence import IntelligenceEngine

    intelligence = IntelligenceEngine()

    @app.get("/api/intelligence/<address>")
    def token_intelligence(address):
        try:
            return jsonify(intelligence.inspect(address))
        except ValueError:
            return jsonify(error="Invalid token address"), 400
        except LookupError:
            return jsonify(error="Token data unavailable"), 404
        except Exception:
            app.logger.exception("Intelligence request failed")
            return jsonify(error="Intelligence temporarily unavailable"), 503

    from .historical import historical
    app.register_blueprint(historical)

    from .research import research
    app.register_blueprint(research)

    from .scout import scout
    app.register_blueprint(scout)

    from .history import history
    app.register_blueprint(history)

    from .wallets import wallets
    app.register_blueprint(wallets)

    from .evidence import evidence
    app.register_blueprint(evidence)

    from .navigation import install_navigation
    install_navigation(app)

    @app.get("/api/live/activity/<address>")
    def live_activity(address):
        import re
        from .live_store import token_activity, activity_stats

        if not re.fullmatch(
            r"[1-9A-HJ-NP-Za-km-z]{32,44}", address
        ):
            return jsonify(error="Invalid address"), 400

        return jsonify({
            "address": address,
            "statistics": activity_stats(address),
            "transactions": token_activity(address, 50),
            "source": "Solana RPC",
            "coverage": "sampled"
        })

    @app.get("/api/live/chart/<address>")
    def live_chart(address):
        import re

        if not re.fullmatch(
            r"[1-9A-HJ-NP-Za-km-z]{32,44}", address
        ):
            return jsonify(error="Invalid address"), 400

        with store.lock:
            rows = store.db.execute(
                "SELECT ts, price FROM snaps "
                "WHERE address=? AND ts>=? "
                "ORDER BY ts ASC",
                (address, time.time() - 7200)
            ).fetchall()

        return jsonify({
            "address": address,
            "source": "Recorded market snapshots",
            "available": len(rows) >= 2,
            "points": [
                {"time": ts, "price": price}
                for ts, price in rows
            ]
        })

    @app.get("/api/live/activity-chart/<address>")
    def activity_chart(address):
        import re
        from .live_store import token_activity

        if not re.fullmatch(
            r"[1-9A-HJ-NP-Za-km-z]{32,44}", address
        ):
            return jsonify(error="Invalid address"), 400

        records = token_activity(address, 10000)
        cutoff = time.time() - 900
        buckets = {}

        for record in records:
            ts = record.get("timestamp")

            if ts is None or ts < cutoff:
                continue

            minute = int(ts // 60) * 60

            bucket = buckets.setdefault(minute, {
                "time": minute,
                "transactions": set(),
                "wallets": set()
            })

            bucket["transactions"].add(
                record["signature"]
            )
            bucket["wallets"].add(
                record["wallet"]
            )

        points = [
            {
                "time": ts,
                "transactions": len(b["transactions"]),
                "wallets": len(b["wallets"])
            }
            for ts, b in sorted(buckets.items())
        ]

        return jsonify({
            "address": address,
            "available": bool(points),
            "coverage": "sampled",
            "source": "Solana RPC",
            "points": points
        })

    @app.get("/api/tokens")
    def tokens():
        s = visitor_settings()
        out = store.tokens(since=time.time() - 6 * 3600)
        for t in out:
            t["matches"] = bool(matches(t, s))
        return jsonify(out)

    @app.get("/api/settings")
    def get_settings():
        return jsonify(asdict(visitor_settings()))

    @app.post("/api/settings")
    def set_settings():
        raw = request.get_json(silent=True)
        if not isinstance(raw, dict):
            return jsonify(error="Send JSON"), 400
        try:
            s = validate({**asdict(visitor_settings()), **{k: v for k, v in raw.items() if v not in ("", None)}})
        except (ValueError, TypeError) as e:
            return jsonify(error=f"Invalid filters: {e}"), 400
        if public_mode:
            session.permanent = True
            session["scanner_filters"] = asdict(s)
        else:
            save_settings(s, settings_path)
        return jsonify(asdict(s))

    return app
