
(() => {
    "use strict";

    const cache = new Map();
    const queue = new Map();

    let busy = false;

    const valid = value =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
            .test(value || "");

    function poolAddress(token) {
        if (valid(token.pair_address)) {
            return token.pair_address;
        }

        try {
            const url = new URL(token.url);

            if (url.hostname !== "dexscreener.com") {
                return null;
            }

            const parts = url.pathname.split("/");
            const address = parts[2];

            return parts[1] === "solana" &&
                valid(address) ? address : null;

        } catch {
            return null;
        }
    }

    function draw(result) {
        const candles = result?.candles || [];

        if (candles.length < 2) {
            return `<div class="chart-unavailable">
                Insufficient historical candles
            </div>`;
        }

        const W = 320;
        const H = 100;

        const low = Math.min(
            ...candles.map(c => c[3])
        );

        const high = Math.max(
            ...candles.map(c => c[2])
        );

        const range = high - low || high * .01;

        const first = candles[0][0];
        const last = candles.at(-1)[0];

        const y = price => high === low
            ? H / 2
            : H - 8 - (price - low) /
                range * (H - 16);

        const x = timestamp =>
            5 + (timestamp - first) /
                (last - first || 1) * (W - 10);

        const width = Math.min(
            8,
            (W - 10) /
            Math.max(2, (last - first) / 60 + 1) * .65
        );

        const shapes = candles.map(candle => {
            const [t,o,h,l,c] = candle;

            const color = c >= o
                ? "#9ce8c9" : "#e88f99";

            const position = x(t);

            return `
                <g>
                    <line
                        x1="${position}"
                        x2="${position}"
                        y1="${y(h)}"
                        y2="${y(l)}"
                        stroke="${color}"/>

                    <rect
                        x="${position-width/2}"
                        y="${Math.min(y(o),y(c))}"
                        width="${width}"
                        height="${Math.max(
                            1, Math.abs(y(o)-y(c))
                        )}"
                        fill="${color}"
                        rx=".5"/>

                    <title>
${new Date(t*1000).toLocaleString()}
Open: $${o.toPrecision(6)}
High: $${h.toPrecision(6)}
Low: $${l.toPrecision(6)}
Close: $${c.toPrecision(6)}
                    </title>
                </g>
            `;
        }).join("");

        const date = new Date(last * 1000);

        return `
            <svg viewBox="0 0 ${W} ${H}"
                 class="sv-candle-chart"
                 role="img"
                 aria-label="Historical USD candlesticks">

                ${[20,40,60,80].map(v => `
                    <line x1="0" y1="${v}"
                          x2="${W}" y2="${v}"
                          stroke="#2a4052"
                          stroke-dasharray="3 4"/>
                `).join("")}

                ${shapes}
            </svg>

            <div class="sv-chart-meta">
                <span>1m · ${candles.length} candles</span>
                <span>$${candles.at(-1)[4]
                    .toPrecision(5)}</span>
            </div>

            <div class="panel-subtitle">
                GeckoTerminal · Latest candle:
                ${date.toLocaleTimeString()}
            </div>
        `;
    }

    function update(key, html) {
        document.querySelectorAll(
            "[data-history-key]"
        ).forEach(element => {
            if (element.dataset.historyKey === key) {
                element.innerHTML = html;
            }
        });
    }


    let queueTimer = null;
    let inFlight = null;

    function inspectorOpen() {

        return !!document.getElementById(
            "token-dialog"
        )?.open;
    }

    function scheduleQueue(delay=0) {

        if (queueTimer !== null) return;

        queueTimer = setTimeout(() => {

            queueTimer = null;
            processQueue();

        }, delay);
    }

    function visibleKeys() {

        return new Set(
            Array.from(
                document.querySelectorAll("[data-history-key]")
            )
            .filter(el => el.getClientRects().length > 0)
            .map(el => el.dataset.historyKey)
        );
    }

    async function processQueue() {

        if (busy || !queue.size) return;

        if (document.hidden || inspectorOpen()) {

            scheduleQueue(2500);

            return;
        }

        const visible = visibleKeys();

        for (const key of queue.keys()) {

            if (!visible.has(key)) {
                queue.delete(key);
            }
        }

        if (!queue.size) return;

        const [key,item] = queue.entries().next().value;

        queue.delete(key);

        busy = true;
        inFlight = key;

        let delay = 8500;

        try {

            const response = await fetch(
                `/api/history/${item.pool}/${item.mint}`,
                {
                    cache:"no-store",
                    signal:AbortSignal.timeout(16000)
                }
            );

            if (response.status === 429) {

                queue.set(key,item);

                delay = 12000;

                return;
            }

            if (!response.ok) {

                throw new Error("History unavailable");
            }

            const result = await response.json();

            cache.set(key,{
                time:Date.now(),
                result
            });

            update(key,draw(result));

        } catch {

            const previous = cache.get(key);

            if (previous?.result) {

                previous.time = Date.now();

                update(key,draw(previous.result));

            } else {

                cache.set(key,{
                    time:Date.now(),
                    result:null
                });

                update(key,`
                    <div class="chart-unavailable">
                        Historical data unavailable
                    </div>
                `);
            }

        } finally {

            while (cache.size > 200) {

                cache.delete(cache.keys().next().value);
            }

            setTimeout(() => {

                busy = false;
                inFlight = null;

                scheduleQueue();

            },delay);
        }
    }

    document.addEventListener(
        "visibilitychange",
        () => {

            if (!document.hidden) scheduleQueue();
        }
    );

    function render(token) {
        const pool = poolAddress(token);
        const mint = token.address;

        if (!pool || !valid(mint)) {
            return `<div class="chart-unavailable">
                Pool address unavailable
            </div>`;
        }

        const key = `${pool}:${mint}`;
        const stored = cache.get(key);

        const expiry = stored?.result ? 120000 : 60000;

        if (!stored ||
            Date.now() - stored.time >= expiry) {

            if (inFlight !== key) {

                queue.set(key, {pool,mint});

                while (queue.size > 100) {

                    queue.delete(
                        queue.keys().next().value
                    );
                }
            }
            scheduleQueue();
        }

        const content = stored
            ? stored.result
                ? draw(stored.result)
                : `<div class="chart-unavailable">
                    Historical data unavailable
                   </div>`
            : `<div class="chart-unavailable">
                Loading historical candles…
               </div>`;

        return `
            <div data-history-key="${key}">
                ${content}
            </div>
        `;
    }

    window.SanctionCharts = {render};

})();
