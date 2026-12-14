(() => {
    "use strict";

    const valid = value =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value || "");

    const intervals = ["1m","5m","15m","1h","4h","1d"];

    function render(token) {
        const pool = token.pair_address;
        const mint = token.address;

        if (!valid(pool) || !valid(mint)) return "";

        return `
            <div class="vice-interactive-chart"
                 data-pool="${pool}" data-mint="${mint}">

                <div class="vice-chart-toolbar">
                    <div class="vice-timeframes">
                        ${intervals.map(t => `
                            <button type="button"
                                    data-timeframe="${t}">
                                ${t.toUpperCase()}
                            </button>
                        `).join("")}
                    </div>

                    <button type="button" data-reset>
                        Reset
                    </button>

                    <button type="button" data-fullscreen>
                        ⛶
                    </button>
                </div>

                <div class="vice-chart-ohlc"></div>

                <svg class="vice-chart-svg"
                     viewBox="0 0 800 380"
                     tabindex="0"
                     aria-label="Interactive USD candlestick chart">
                </svg>

                <div class="vice-chart-status">
                    Loading historical candles...
                </div>

                <div class="inspector-muted">
                    Scroll or pinch to zoom · Drag to pan
                </div>
            </div>
        `;
    }

    function mount(root) {
        const el = root.querySelector(".vice-interactive-chart");

        if (!el || el.dataset.mounted) return;

        el.dataset.mounted = "true";

        const svg = el.querySelector("svg");
        const status = el.querySelector(".vice-chart-status");
        const ohlc = el.querySelector(".vice-chart-ohlc");

        let timeframe = "1m";
        let candles = [];
        let count = 60;
        let end = 0;
        let follow = true;
        let cursor = null;
        let timer;
        let controller;
        let generation = 0;

        const W = 800, H = 380;
        const left = 12, right = 690;
        const top = 12, bottom = 280;

        const clamp = (n,a,b) => Math.max(a,Math.min(b,n));

        const price = n =>
            "$" + Number(n).toPrecision(7);

        const alive = () =>
            el.isConnected &&
            !!el.closest("dialog")?.open;

        function normalizeView() {
            if (!candles.length) return;

            count = clamp(count, Math.min(8,candles.length),
                candles.length);

            end = follow ? candles.length :
                clamp(end,count,candles.length);
        }

        function draw() {
            normalizeView();

            if (!candles.length) {
                svg.innerHTML = `
                    <text x="400" y="180"
                          fill="#b0a5c0"
                          text-anchor="middle"
                          font-size="14">
                        No candles available
                    </text>`;
                ohlc.textContent = "";
                return;
            }

            const visible = candles.slice(end-count,end);

            if (!visible.length) return;

            const high = Math.max(...visible.map(c => c[2]));
            const low = Math.min(...visible.map(c => c[3]));

            const padding = (high-low || high*.02)*.09;
            const max = high+padding;
            const min = Math.max(0,low-padding);

            const y = v => bottom-(v-min)/(max-min)*
                (bottom-top);

            const step = (right-left)/visible.length;

            const x = i => left+(i+.5)*step;

            const width = Math.max(1,Math.min(15,step*.7));

            const maxVolume = Math.max(
                1,...visible.map(c => c[5])
            );

            let html = "";

            for (let i=0;i<=5;i++) {
                const value = max-(max-min)*i/5;
                const Y = y(value);

                html += `
                    <line x1="${left}" x2="${right}"
                          y1="${Y}" y2="${Y}"
                          stroke="#30243e"
                          stroke-dasharray="3 5"/>

                    <text x="${right+8}" y="${Y+4}"
                          fill="#b0a5c0" font-size="10">
                        ${price(value)}
                    </text>`;
            }

            visible.forEach((c,i) => {
                const [t,o,h,l,close,v] = c;

                const color = close >= o
                    ? "#35dfa1" : "#f16b91";

                const X = x(i);
                const body = Math.max(1,Math.abs(y(o)-y(close)));
                const volume = v/maxVolume*50;

                html += `
                    <line x1="${X}" x2="${X}"
                          y1="${y(h)}" y2="${y(l)}"
                          stroke="${color}"/>

                    <rect x="${X-width/2}"
                          y="${Math.min(y(o),y(close))}"
                          width="${width}" height="${body}"
                          fill="${color}"/>

                    <rect x="${X-width/2}"
                          y="${340-volume}"
                          width="${width}" height="${volume}"
                          fill="${color}" opacity=".4"/>`;
            });

            const labelCount = Math.min(5,visible.length);

            for (let i=0;i<labelCount;i++) {
                const index = Math.floor(
                    i*(visible.length-1)/
                    Math.max(1,labelCount-1)
                );

                const date = new Date(visible[index][0]*1000);

                html += `
                    <text x="${clamp(x(index),45,right-42)}"
                          y="365" font-size="10"
                          text-anchor="middle" fill="#a99abb">
                        ${date.toLocaleDateString("en-US",
                            {month:"short",day:"numeric"})}
                        ${date.toLocaleTimeString("en-US",
                            {hour:"2-digit",minute:"2-digit",
                             hour12:false})}
                    </text>`;
            }

            const latest = candles.at(-1)[4];

            if (latest >= min && latest <= max) {
                html += `
                    <line x1="${left}" x2="${right}"
                          y1="${y(latest)}"
                          y2="${y(latest)}"
                          stroke="#c49af5"
                          stroke-dasharray="5 4"/>

                    <rect x="${right}" y="${y(latest)-10}"
                          width="110" height="20" rx="3"
                          fill="#39205c"/>

                    <text x="${right+5}"
                          y="${y(latest)+4}"
                          fill="white" font-size="10">
                        ${price(latest)}
                    </text>`;
            }

            let selected = visible.at(-1);

            if (cursor && cursor.x >= left &&
                cursor.x <= right) {

                const index = clamp(
                    Math.floor((cursor.x-left)/step),
                    0,visible.length-1
                );

                selected = visible[index];

                html += `
                    <path d="M${x(index)} ${top}V340"
                          stroke="#b28cd3"
                          stroke-dasharray="4 4"/>

                    <path d="M${left}
                          ${clamp(cursor.y,top,bottom)}
                          H${right}"
                          stroke="#b28cd3"
                          stroke-dasharray="4 4"/>`;
            }

            const [t,o,h,l,c,v] = selected;

            ohlc.textContent =
                `O ${price(o)} · H ${price(h)} · `+
                `L ${price(l)} · C ${price(c)} · `+
                `Vol $${v.toLocaleString("en-US",
                    {maximumFractionDigits:2})}`;

            svg.innerHTML = html;
        }

        async function load() {
            if (!alive()) return;

            clearTimeout(timer);

            const id = ++generation;

            controller?.abort();
            controller = new AbortController();

            let retry = 65000;

            try {
                const url = `/api/history/${el.dataset.pool}/`+
                    `${el.dataset.mint}?interval=${timeframe}`;

                const response = await fetch(url,{
                    signal:controller.signal,
                    cache:"no-store"
                });

                if (response.status === 429) {
                    retry = 12000;
                    throw new Error("Provider busy; retrying");
                }

                if (!response.ok) {
                    throw new Error("Historical data unavailable");
                }

                const result = await response.json();

                if (id !== generation || !alive()) return;

                const previousEnd = candles[end-1]?.[0];

                candles = (result.candles || []).filter(c =>
                    Array.isArray(c) && c.length >= 6 &&
                    c.slice(0,6).every(Number.isFinite)
                ).sort((a,b)=>a[0]-b[0]);

                if (!follow && previousEnd) {
                    const index = candles.findIndex(
                        c => c[0] > previousEnd
                    );
                    end = index < 0 ? candles.length : index;
                }

                const updated = new Date(
                    result.retrieved_at*1000
                ).toLocaleTimeString();

                status.textContent =
                    `${timeframe.toUpperCase()} · `+
                    `${candles.length} candles · GeckoTerminal · `+
                    `Retrieved ${updated}`+
                    (result.stale ? " · Cached / stale" : "");

                draw();

            } catch(error) {
                if (id !== generation || !alive()) return;

                status.textContent = candles.length
                    ? "Showing previous candles · "+error.message
                    : error.message;

            } finally {
                if (id === generation && alive()) {
                    timer = setTimeout(load,retry);
                }
            }
        }

        function reset() {
            count = 60;
            follow = true;
            cursor = null;
            draw();
        }

        function zoom(factor) {
            if (!candles.length) return;

            count = Math.round(count*factor);
            normalizeView();
            draw();
        }

        el.querySelectorAll("[data-timeframe]").forEach(b => {
            b.addEventListener("click",() => {
                timeframe = b.dataset.timeframe;

                el.querySelectorAll("[data-timeframe]")
                    .forEach(button => {
                        button.classList.toggle(
                            "active",button===b
                        );
                    });

                candles = [];
                reset();

                status.textContent = "Loading "+timeframe+" candles...";

                load();
            });
        });

        el.querySelector('[data-timeframe="1m"]')
            .classList.add("active");

        el.querySelector("[data-reset]").onclick = reset;

        el.querySelector("[data-fullscreen]").onclick = async () => {
            try {
                if (document.fullscreenElement) {
                    await document.exitFullscreen();
                } else {
                    await el.requestFullscreen();
                }
            } catch {
                status.textContent = "Fullscreen unavailable";
            }
        };

        svg.addEventListener("wheel",event => {
            event.preventDefault();

            zoom(event.deltaY>0 ? 1.18 : .85);

        },{passive:false});

        const pointers = new Map();

        let drag = null;
        let pinch = null;

        function position(event) {
            const point = svg.createSVGPoint();

            point.x = event.clientX;
            point.y = event.clientY;

            return point.matrixTransform(
                svg.getScreenCTM().inverse()
            );
        }

        svg.addEventListener("pointerdown",event => {
            if (event.button !== 0) return;

            svg.setPointerCapture(event.pointerId);

            pointers.set(event.pointerId,position(event));

            drag = {
                x:position(event).x,
                end
            };

            if (pointers.size === 2) {
                const [a,b] = [...pointers.values()];

                pinch = {
                    distance:Math.hypot(a.x-b.x,a.y-b.y),
                    count
                };
            }
        });

        svg.addEventListener("pointermove",event => {
            cursor = position(event);

            if (pointers.has(event.pointerId)) {
                pointers.set(event.pointerId,cursor);
            }

            if (pointers.size === 2 && pinch) {
                const [a,b] = [...pointers.values()];

                const distance = Math.hypot(
                    a.x-b.x,a.y-b.y
                );

                count = Math.round(
                    pinch.count*pinch.distance/
                    Math.max(1,distance)
                );

            } else if (drag && pointers.size === 1) {
                follow = false;

                end = drag.end + Math.round(
                    (drag.x-cursor.x)/(right-left)*count
                );

                normalizeView();

                if (end === candles.length) follow = true;
            }

            draw();
        });

        function release(event) {
            pointers.delete(event.pointerId);
            drag = null;
            pinch = null;
        }

        svg.addEventListener("pointerup",release);
        svg.addEventListener("pointercancel",release);

        svg.addEventListener("pointerleave",() => {
            cursor = null;
            draw();
        });

        svg.addEventListener("keydown",event => {
            if (event.key === "+" || event.key === "=") {
                event.preventDefault();
                zoom(.85);
            }

            if (event.key === "-") {
                event.preventDefault();
                zoom(1.18);
            }
        });

        el.closest("dialog")?.addEventListener("close",() => {
            generation++;
            clearTimeout(timer);
            controller?.abort();
        },{once:true});

        load();
    }

    window.SanctionInteractiveChart = {render,mount};

})();
