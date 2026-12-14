
const $ = s => document.querySelector(s);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
}[c]));

const num = x => Number(x) || 0;

const usd = x => {
    if (x == null) return 'N/A';
    x = num(x);
    if (x >= 1e9) return '$' + (x / 1e9).toFixed(2) + 'B';
    if (x >= 1e6) return '$' + (x / 1e6).toFixed(2) + 'M';
    if (x >= 1e3) return '$' + (x / 1e3).toFixed(1) + 'K';
    return '$' + x.toFixed(2);
};

const percent = x => x == null
    ? 'N/A'
    : `<span class="${x >= 0 ? 'up' : 'dn'}">
        ${x >= 0 ? '+' : ''}${num(x).toFixed(2)}%
       </span>`;

const age = h => h == null
    ? 'N/A'
    : h < 1
        ? Math.round(h * 60) + 'm'
        : h.toFixed(1) + 'h';

let data = [];
let view = 'feed';
let latency = 0;
let lastUpdate = null;
let connected = false;
let loading = false;
let watchlist = new Set();

try {
    watchlist = new Set(
        JSON.parse(localStorage.getItem('victr-watchlist') || '[]')
    );
} catch {}

const security = x => ({
    critical: x.security?.critical || [],
    warnings: x.security?.warnings || []
});

const hasRisk = x => {
    const s = security(x);
    return s.critical.length || s.warnings.length;
};

const views = {
    feed: {
        title: 'Command Center',
        sort: t => t.sort((a, b) => num(b.updated) - num(a.updated))
    },
    new: {
        title: 'Launch Radar',
        sort: t => t.sort((a, b) =>
            (a.age_h ?? Infinity) - (b.age_h ?? Infinity))
    },
    trending: {
        title: 'Momentum Engine',
        sort: t => t.sort((a, b) => num(b.vol_m5) - num(a.vol_m5))
    },
    top: {
        title: 'Top Signals',
        sort: t => t.sort((a, b) => num(b.score) - num(a.score))
    },
    warnings: {
        title: 'Security Lab',
        sort: t => t.filter(hasRisk).sort((a, b) =>
            security(b).critical.length - security(a).critical.length)
    },
    watchlist: {
        title: 'Watchlist',
        sort: t => t.filter(x => watchlist.has(x.address))
    }
};

const fields = [
    ['min_liquidity', 'Minimum liquidity (USD)'],
    ['min_market_cap', 'Minimum market cap (USD)'],
    ['max_market_cap', 'Maximum market cap (USD)'],
    ['min_volume', 'Minimum 5-minute volume (USD)'],
    ['min_score', 'Minimum scanner score'],
    ['max_age_hours', 'Maximum token age (hours)']
];

$('#fields').innerHTML = fields.map(([key, label]) => `
    <label for="f_${key}">${label}</label>
    <input id="f_${key}" type="number" min="0" step="any">
`).join('');

function updateMetrics() {
    $('#total-tokens').textContent = data.length.toLocaleString();

    $('#total-volume').textContent = usd(
        data.reduce((sum, x) => sum + num(x.vol_m5), 0)
    );

    $('#total-signals').textContent =
        data.filter(x => x.matches).length;

    $('#total-risks').textContent =
        data.filter(hasRisk).length;
}

function drawTable() {
    const query = $('#q').value.trim().toLowerCase();

    let tokens = data.filter(x => {
        const matchesSearch = [
            x.name, x.symbol, x.address
        ].some(v => String(v ?? '').toLowerCase().includes(query));

        return matchesSearch &&
            (!$('#only').checked || x.matches);
    });

    tokens = views[view].sort(tokens).slice(0, 100);

    if (!tokens.length) {
        $('#rows').innerHTML = `
            <tr>
                <td colspan="9" class="empty">
                    No matching tokens available.
                    <br>
                    Waiting for scanner data or matching filters.
                </td>
            </tr>`;
        return;
    }

    $('#rows').innerHTML = tokens.map(x => {
        const s = security(x);

        const flags = s.critical.map(w =>
            `<span class="flag c">${esc(w)}</span>`
        ).concat(s.warnings.map(w =>
            `<span class="flag">${esc(w)}</span>`
        )).join('');

        return `
            <tr>
                <td>
                    <button class="token-name"
                        data-token="${esc(x.address)}"
                        style="background:none;border:0;padding:0">
                        ${esc(x.symbol || 'UNKNOWN')}
                    </button>
                    <br>
                    <span class="addr">${esc(x.name)}</span>
                    <br>${flags}
                </td>

                <td><span class="score">${num(x.score)}</span></td>
                <td>${usd(x.market_cap)}</td>
                <td>${usd(x.liquidity)}</td>
                <td>${usd(x.vol_m5)}</td>

                <td>
                    <span class="up">${num(x.buys_m5)}</span> /
                    <span class="dn">${num(x.sells_m5)}</span>
                </td>

                <td>${percent(x.chg_m5)}</td>
                <td>${age(x.age_h)}</td>

                <td>
                    <button
                        class="watch ${watchlist.has(x.address) ? 'active' : ''}"
                        data-watch="${esc(x.address)}"
                        aria-label="Toggle watchlist">
                        ${watchlist.has(x.address) ? '★' : '☆'}
                    </button>
                </td>
            </tr>`;
    }).join('');
}

function inspectToken(address) {
    const x = data.find(t => t.address === address);
    if (!x) return;

    const s = security(x);

    const rows = [
        ['Token', x.name],
        ['Symbol', x.symbol],
        ['Scanner score', x.score + '/100'],
        ['Market cap', usd(x.market_cap)],
        ['Liquidity', usd(x.liquidity)],
        ['5-minute volume', usd(x.vol_m5)],
        ['5-minute buys', x.buys_m5],
        ['5-minute sells', x.sells_m5],
        ['Age', age(x.age_h)]
    ];

    const safeURL = typeof x.url === 'string' &&
        x.url.startsWith('https://dexscreener.com/')
        ? x.url : null;

    $('#token-details').innerHTML = `
        <h2>${esc(x.symbol)} / ${esc(x.name)}</h2>
        <p class="addr" style="overflow-wrap:anywhere">
            ${esc(x.address)}
        </p>

        <button id="copy-address">Copy contract address</button>

        ${rows.map(([label, value]) => `
            <div class="detail-row">
                <span>${esc(label)}</span>
                <strong>${esc(value)}</strong>
            </div>
        `).join('')}

        <h3>Score breakdown</h3>

        ${Object.entries(x.breakdown || {}).map(([k, v]) => `
            <div class="detail-row">
                <span>${esc(k)}</span>
                <strong>${esc(v)}</strong>
            </div>
        `).join('')}

        <p>${esc(x.cap_reason || '')}</p>

        <h3>Security analysis</h3>

        ${s.critical.map(w =>
            `<p class="flag c">${esc(w)}</p>`
        ).join('')}

        ${s.warnings.map(w =>
            `<p class="flag">${esc(w)}</p>`
        ).join('')}

        ${!hasRisk(x)
            ? '<p>No security flags reported. Safety is not guaranteed.</p>'
            : ''}

        ${safeURL ? `
            <p><a href="${esc(safeURL)}"
                target="_blank" rel="noopener noreferrer">
                View external market chart ↗
            </a></p>` : ''}
    `;

    $('#copy-address').onclick = async () => {
        try {
            await navigator.clipboard.writeText(address);
            $('#copy-address').textContent = 'Copied!';
        } catch {
            $('#copy-address').textContent = 'Copy unavailable';
        }
    };

    $('#token-dialog').showModal();
}

function canvasContext(selector) {
    const canvas = $(selector);
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    return {
        ctx,
        w: rect.width,
        h: rect.height
    };
}

function drawMarketChart() {
    const {ctx, w, h} = canvasContext('#market-chart');

    const tokens = [...data]
        .sort((a, b) => num(b.vol_m5) - num(a.vol_m5))
        .slice(0, 8);

    ctx.clearRect(0, 0, w, h);
    ctx.font = '11px monospace';

    if (!tokens.length) {
        ctx.fillStyle = '#85859a';
        ctx.textAlign = 'center';
        ctx.fillText('Awaiting market data', w / 2, h / 2);
        return;
    }

    const max = Math.max(1, ...tokens.map(x => num(x.vol_m5)));
    const rowHeight = h / tokens.length;

    tokens.forEach((x, i) => {
        const y = i * rowHeight + 5;
        const barWidth = Math.max(0,
            num(x.vol_m5) / max * Math.max(0, w - 150));

        ctx.textAlign = 'left';
        ctx.fillStyle = '#b5b4c6';
        ctx.fillText(String(x.symbol || '?').slice(0, 8), 0, y + 12);

        ctx.fillStyle = '#242433';
        ctx.fillRect(65, y, Math.max(0, w - 150), 12);

        ctx.fillStyle = '#a78bfa';
        ctx.fillRect(65, y, barWidth, 12);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#f1f0fa';
        ctx.fillText(usd(x.vol_m5), w, y + 11);
    });
}

function drawRadar() {
    const {ctx, w, h} = canvasContext('#radar-chart');

    const cx = w / 2;
    const cy = h / 2;
    const radius = Math.max(0, Math.min(w, h) / 2 - 22);

    ctx.clearRect(0, 0, w, h);

    for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * i / 4, 0, Math.PI * 2);
        ctx.strokeStyle = '#303044';
        ctx.stroke();
    }

    for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(
            cx + Math.cos(a) * radius,
            cy + Math.sin(a) * radius
        );
        ctx.strokeStyle = '#242433';
        ctx.stroke();
    }

    const tokens = [...data]
        .sort((a, b) => num(b.score) - num(a.score))
        .slice(0, 30);

    tokens.forEach((x, i) => {
        const angle = i * 2.399963;
        const score = Math.max(0, Math.min(100, num(x.score)));
        const distance = radius * (1 - score / 100);

        ctx.beginPath();
        ctx.arc(
            cx + Math.cos(angle) * distance,
            cy + Math.sin(angle) * distance,
            3, 0, Math.PI * 2
        );

        ctx.fillStyle = hasRisk(x) ? '#fb7185' : '#34d399';
        ctx.shadowBlur = 8;
        ctx.shadowColor = ctx.fillStyle;
        ctx.fill();
        ctx.shadowBlur = 0;
    });

    ctx.fillStyle = '#85859a';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';

    ctx.fillText(
        tokens.length
            ? 'Higher scores nearer center'
            : 'Awaiting scanner data',
        cx, h - 4
    );
}

function draw() {
    updateMetrics();
    drawTable();
    drawMarketChart();
    drawRadar();
}

function updateSystem() {
    $('#system-details').innerHTML = `
        <div class="detail-row">
            <span>Dashboard API</span>
            <strong>${connected ? 'Connected' : 'Disconnected'}</strong>
        </div>

        <div class="detail-row">
            <span>Local API response time</span>
            <strong>${latency} ms</strong>
        </div>

        <div class="detail-row">
            <span>Tracked tokens</span>
            <strong>${data.length}</strong>
        </div>

        <div class="detail-row">
            <span>Last successful refresh</span>
            <strong>${lastUpdate || 'Never'}</strong>
        </div>

        <div class="detail-row">
            <span>Refresh interval</span>
            <strong>5 seconds</strong>
        </div>

        <p>API connectivity does not confirm that blockchain
        ingestion is running.</p>
    `;
}

async function load() {
    if (loading) return;
    loading = true;

    const start = performance.now();

    try {
        const response = await window.SanctionData.fetch('/api/tokens', {
            cache: 'no-store'
        });

        if (!response.ok) throw new Error('API unavailable');

        const result = await response.json();
        if (!Array.isArray(result)) throw new Error('Invalid data');

        data = result;
        latency = Math.round(performance.now() - start);
        connected = true;
        lastUpdate = new Date().toLocaleTimeString();

        $('#status').textContent = 'API connected · ' + lastUpdate;
        $('.status-dot').classList.add('online');

        draw();
    } catch {
        connected = false;
        $('#status').textContent = 'Connection unavailable';
        $('.status-dot').classList.remove('online');
    } finally {
        loading = false;
        updateSystem();
    }
}

async function loadSettings() {
    try {
        const response = await window.SanctionData.fetch('/api/settings');
        if (!response.ok) throw new Error();

        const settings = await response.json();

        fields.forEach(([key]) => {
            $('#f_' + key).value = settings[key] ?? '';
        });
    } catch {
        $('#msg').textContent = 'Unable to load filters.';
    }
}

$('#navigation').addEventListener('click', e => {
    const button = e.target.closest('[data-view]');
    if (!button) return;

    view = button.dataset.view;

    document.querySelectorAll('[data-view]').forEach(b =>
        b.classList.toggle('active', b === button)
    );

    $('#page-title').textContent = views[view].title;
    drawTable();
});

$('#rows').addEventListener('click', e => {
    const watch = e.target.closest('[data-watch]');
    const token = e.target.closest('[data-token]');

    if (watch) {
        const address = watch.dataset.watch;

        if (watchlist.has(address)) {
            watchlist.delete(address);
        } else {
            watchlist.add(address);
        }

        try {
            localStorage.setItem(
                'victr-watchlist',
                JSON.stringify([...watchlist])
            );
        } catch {}

        drawTable();
    }

    if (token) inspectToken(token.dataset.token);
});

$('#filter-toggle').onclick = () => {
    $('#filter-dialog').showModal();
    loadSettings();
};

$('#system-toggle').onclick = () => {
    updateSystem();
    $('#system-dialog').showModal();
};

document.querySelectorAll('[data-close]').forEach(button => {
    button.onclick = () =>
        document.getElementById(button.dataset.close).close();
});

$('#save').onclick = async () => {
    const body = {};

    fields.forEach(([key]) => {
        body[key] = $('#f_' + key).value;
    });

    try {
        const response = await window.SanctionData.fetch('/api/settings', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)
        });

        const result = await response.json();

        $('#msg').textContent = response.ok
            ? 'Configuration saved.'
            : result.error || 'Unable to save filters.';

        if (response.ok) load();
    } catch {
        $('#msg').textContent = 'Connection error.';
    }
};

$('#q').oninput = drawTable;
$('#only').onchange = drawTable;
$('#refresh').onclick = load;

document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        $('#q').focus();
    }
});

window.addEventListener('resize', () => {
    drawMarketChart();
    drawRadar();
});

loadSettings();
load();
setInterval(() => { if (!document.hidden) load(); }, 5000);
