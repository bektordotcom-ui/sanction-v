(() => {
    "use strict";

    const quotes = `
What others overlook, we seek to understand.
Every decision inherits the consequences of previous decisions.
Information is abundant. Understanding is rare.
Perception shapes judgment, but evidence refines it.
Emotion creates movement. Understanding gives it meaning.
The unknown is not empty; it is unexplored.
Certainty often begins where curiosity ends.
Understanding requires more than observation.
Time reveals what excitement conceals.
The obvious is not always the essential.
Patience allows complexity to reveal itself.
Every conclusion begins with an assumption.
Knowledge without reflection becomes noise.
Perspective changes the meaning of the same reality.
What we notice depends on what we understand.
Clarity begins when assumptions are questioned.
The crowd can agree without being correct.
Attention is valuable because it is finite.
A question can reveal more than an answer.
Understanding grows through uncertainty.
The present carries the weight of the past.
Not every movement represents progress.
A belief deserves examination before conviction.
Observation precedes interpretation.
The loudest truth is not necessarily the deepest.
What feels certain may simply feel familiar.
Every choice closes one possibility and opens another.
Wisdom begins with recognizing limitations.
The unseen often shapes the visible.
Time does not guarantee understanding.
Complexity deserves patience rather than fear.
A different perspective can change an entire conclusion.
Meaning emerges through connection.
The desire for certainty can distort perception.
Reality exists beyond our interpretation of it.
Knowledge expands when curiosity survives.
Emotion influences what reason attempts to explain.
Understanding is earned through examination.
The future remains indifferent to our expectations.
Confidence is not a substitute for evidence.
Silence can reveal what noise disguises.
Every judgment contains a perspective.
The familiar can hide the extraordinary.
Questions are the architecture of discovery.
Possibility is not the same as probability.
Attention determines which details become significant.
The mind seeks patterns even where none exist.
Truth does not require popularity.
Progress begins with an honest question.
Understanding another perspective need not mean accepting it.
What appears simple may contain immense complexity.
Awareness precedes meaningful change.
The absence of evidence is not evidence of certainty.
Perspective is shaped by experience.
Human judgment is rarely free from emotion.
The desire to know must exceed the desire to be right.
Uncertainty deserves recognition rather than invention.
Knowledge becomes useful through context.
A conclusion should remain open to correction.
What we believe influences what we notice.
Every interpretation has boundaries.
The strongest conviction can contain the weakest assumption.
Reflection gives experience its meaning.
The world is larger than our understanding of it.
A moment of clarity can overturn years of assumption.
The past explains without determining everything.
Evidence deserves more attention than expectation.
Not everything measurable is meaningful.
Meaning cannot always be reduced to numbers.
The pursuit of understanding has no final destination.
Emotion is part of judgment, not proof of truth.
Curiosity challenges the limits of familiarity.
A possibility remains a possibility until supported.
The mind often mistakes repetition for truth.
Understanding requires the courage to reconsider.
Every observation is incomplete.
Knowledge grows when uncertainty is acknowledged.
The appearance of order does not establish its cause.
A narrative can explain without proving.
What is popular may still be misunderstood.
Reality does not change to accommodate conviction.
Perspective can illuminate and obscure simultaneously.
A thoughtful question interrupts an easy assumption.
The value of knowledge depends on its application.
Change exposes the fragility of certainty.
Understanding is deeper than recognition.
No conclusion exists independently of its premises.
The pursuit of truth requires intellectual humility.
What we expect can influence what we perceive.
Time offers evidence that anticipation cannot.
A clear explanation should survive examination.
Uncertainty is a condition of discovery.
Wisdom is knowing when knowledge is insufficient.
The desire for simplicity can conceal important details.
Perception is personal; evidence can be examined collectively.
An explanation is only as strong as its foundation.
The future cannot be remembered, only imagined.
Understanding evolves when evidence changes.
Curiosity gives uncertainty a purpose.
Clarity is not certainty; it is knowing what remains unknown.
    `.trim().split("\n");

    const esc = value => String(value ?? "")
        .replace(/[&<>"']/g, c => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[c]));

    const number = value =>
        value === null || value === undefined ||
        value === "" || !Number.isFinite(Number(value))
            ? null : Number(value);

    const money = value => number(value) === null
        ? "Unavailable"
        : new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: "USD",
            notation: "compact",
            maximumFractionDigits: 2
        }).format(Number(value));

    const validAddress = value =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value || "");

    const percent = value => {
        const n = number(value);
        if (n === null) return "—";

        return `<span class="${n >= 0 ? "up" : "dn"}">
            ${n >= 0 ? "+" : ""}${n.toFixed(2)}%
        </span>`;
    };

    // PHILOSOPHY ENGINE

    const shuffled = [...quotes];

    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));

        [shuffled[i], shuffled[j]] =
            [shuffled[j], shuffled[i]];
    }

    const quoteInterval = 300000;

    let quoteIndex = 0;
    let quoteDeadline = Date.now() + quoteInterval;

    function updateQuote() {
        const element = document.querySelector("#sv-quote");
        const progress = document.querySelector("#sv-quote-progress");
        const countdown = document.querySelector("#sv-quote-countdown");

        if (element && element.textContent !==
            `“${shuffled[quoteIndex]}”`) {

            element.textContent =
                `“${shuffled[quoteIndex]}”`;

            element.animate([
                { opacity: 0, transform: "translateY(5px)" },
                { opacity: 1, transform: "translateY(0)" }
            ], { duration: 450, easing: "ease-out" });
        }

        const remaining = Math.max(
            0, quoteDeadline - Date.now()
        );

        if (progress) {
            progress.style.width =
                `${remaining / quoteInterval * 100}%`;
        }

        if (countdown) {
            const seconds = Math.ceil(remaining / 1000);

            countdown.textContent =
                `${Math.floor(seconds / 60)}:` +
                `${String(seconds % 60).padStart(2, "0")}`;
        }
    }

    function nextQuote(direction = 1) {
        quoteIndex = (
            quoteIndex + direction + shuffled.length
        ) % shuffled.length;

        quoteDeadline = Date.now() + quoteInterval;

        updateQuote();
    }

    setInterval(() => {
        if (Date.now() >= quoteDeadline) {
            nextQuote();
        }

        updateQuote();
    }, 1000);

    // REAL PRICE HISTORY

    const samples = new Map();

    function observe(tokens) {
        for (const token of tokens) {
            const price = number(token.price);

            if (!validAddress(token.address) ||
                price === null || price <= 0) continue;

            const raw = token.updated;
            let time = number(raw);

            if (time !== null) {
                if (time >= 1e9 && time < 1e12) {
                    time *= 1000;
                }
            } else {
                time = Date.parse(raw);
            }

            if (!Number.isFinite(time) ||
                time < 1e12) continue;

            const history = samples.get(token.address) || [];

            if (!history.some(point => point.time === time)) {
                history.push({ time, price });
                history.sort((a, b) => a.time - b.time);

                if (history.length > 120) {
                    history.shift();
                }
            }

            samples.set(token.address, history);
        }

        while (samples.size > 1000) {
            samples.delete(samples.keys().next().value);
        }
    }


    function chart(token) {
        return window.SanctionCharts.render(token);
    }

    // MARKET RADAR

    function radar(tokens) {
        const active = tokens
            .filter(t =>
                number(t.vol_m5) > 0 &&
                number(t.buys_m5) !== null &&
                number(t.sells_m5) !== null &&
                Number(t.buys_m5) + Number(t.sells_m5) > 0
            )
            .sort((a, b) => b.vol_m5 - a.vol_m5)
            .slice(0, 35);

        const maximum = Math.max(
            1, ...active.map(t => Number(t.vol_m5))
        );

        return `
            <div class="sv-radar"
                 style="position:relative;
                        aspect-ratio:1;
                        max-width:390px;
                        margin:20px auto;">

                <svg viewBox="0 0 400 400"
                     style="width:100%;height:100%">

                    <defs>
                        <radialGradient id="sv-radar-glow">
                            <stop offset="0%"
                                  stop-color="#a855f7"
                                  stop-opacity=".15"/>
                            <stop offset="100%"
                                  stop-color="#a855f7"
                                  stop-opacity=".01"/>
                        </radialGradient>
                    </defs>

                    <circle cx="200" cy="200" r="185"
                            fill="url(#sv-radar-glow)"/>

                    ${[45,90,135,185].map(r => `
                        <circle cx="200" cy="200" r="${r}"
                                stroke="#654184"
                                stroke-width="1"
                                fill="none"/>
                    `).join("")}

                    <path d="M15 200H385 M200 15V385
                             M70 70L330 330
                             M70 330L330 70"
                          stroke="#422954"
                          fill="none"/>

                    <circle cx="200" cy="200" r="4"
                            fill="#f3c9ff"/>

                </svg>

                ${active.map(t => {
                    const buys = Number(t.buys_m5);
                    const sells = Number(t.sells_m5);

                    const share = buys / (buys + sells);

                    const angle =
                        (225 + share * 270) * Math.PI / 180;

                    const radius =
                        175 - Math.log1p(t.vol_m5) /
                        Math.log1p(maximum) * 140;

                    const x = 50 +
                        Math.cos(angle) * radius / 4;

                    const y = 50 +
                        Math.sin(angle) * radius / 4;

                    const change = number(t.chg_m5);

                    const color = change === null
                        ? "#ad91d0"
                        : change < 0
                            ? "#f16b91"
                            : "#35dfa1";

                    return `
                        <button
                            data-token="${esc(t.address)}"
                            aria-label="Inspect ${esc(t.symbol)}"
                            title="${esc(t.symbol)}
                            | 5m volume: ${money(t.vol_m5)}"
                            style="
                                position:absolute;
                                left:${x}%;
                                top:${y}%;
                                transform:translate(-50%,-50%);
                                width:10px;
                                height:10px;
                                padding:0;
                                border:0;
                                border-radius:50%;
                                background:${color};
                                box-shadow:0 0 8px ${color},0 4px 18px ${color}66;
                                cursor:pointer;">
                        </button>
                    `;
                }).join("")}

            </div>

            <div class="panel-subtitle">
                Center proximity: relative 5m volume<br>
                Angle: buy-to-total transaction ratio<br>
                Dot color: 5m price movement
            </div>

            ${active.length === 0 ? `
                <div class="empty-state">
                    Awaiting market activity
                </div>` : ""}
        `;
    }

    // HOME PAGE

    let period = "chg_h1";
    let latest = [];
    const bound = new WeakSet();

    function render(root, tokens) {
        latest = Array.isArray(tokens)
            ? tokens.filter(t => validAddress(t.address))
            : [];

        observe(latest);

        if (!root.querySelector("#sv-home-body")) {
            root.innerHTML = `
                <section class="quote-banner">
                    <div class="section-label">
                        THE SANCTION PHILOSOPHY
                    </div>

                    <h2 id="sv-quote"></h2>

                    <div style="
                        height:3px;
                        background:#304457;
                        border-radius:4px;
                        overflow:hidden;
                        margin:16px 0;">

                        <div id="sv-quote-progress"
                             style="
                                height:100%;
                                background:#9ce8c9;
                                transition:width 1s linear;">
                        </div>
                    </div>

                    <div class="performer-footer">
                        <span>Original SANCTION V philosophy</span>

                        <span>
                            <button data-quote="-1">‹</button>
                            <span id="sv-quote-countdown"></span>
                            <button data-quote="1">›</button>
                        </span>
                    </div>
                </section>

                <div id="sv-home-body"></div>
            `;
        }

        if (!bound.has(root)) {
            root.addEventListener("click", event => {
                const quote =
                    event.target.closest("[data-quote]");

                if (quote) {
                    nextQuote(Number(quote.dataset.quote));
                }

                const control =
                    event.target.closest("[data-home-period]");

                if (control) {
                    period = control.dataset.homePeriod;
                    render(root, latest);
                }
            });

            bound.add(root);
        }

        updateQuote();

        const volume = latest.reduce(
            (sum, t) => sum + (number(t.vol_m5) || 0), 0
        );

        const recent = latest.filter(t =>
            number(t.age_h) !== null &&
            t.age_h >= 0 && t.age_h <= 1
        );

        const measured = latest.filter(t =>
            number(t.chg_m5) !== null
        );

        const rising = measured.filter(t =>
            Number(t.chg_m5) > 0
        );

        const performers = latest
            .filter(t => number(t[period]) > 0)
            .sort((a, b) => b[period] - a[period])
            .slice(0, 4);

        const stats = [
            ["Tracked assets", latest.length],
            ["Tracked 5m volume", money(volume)],
            ["Pools under 1h", recent.length],
            ["Rising assets", measured.length
                ? `${Math.round(
                    rising.length / measured.length * 100
                )}%`
                : "—"]
        ];

        root.querySelector("#sv-home-body").innerHTML = `
            <section class="home-main-grid">

                <div class="workspace-panel">
                    <h3>Market radar</h3>
                    <div class="panel-subtitle">
                        Tracked Solana market activity
                    </div>
                    ${radar(latest)}
                </div>

                <div class="workspace-panel">

                    <div class="performer-header">
                        <h3>Top performers</h3>

                        <div class="period-control">
                            ${[
                                ["chg_m5", "5M"],
                                ["chg_h1", "1H"]
                            ].map(([key, label]) => `
                                <button
                                    data-home-period="${key}"
                                    class="${period === key
                                        ? "active" : ""}">
                                    ${label}
                                </button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="performer-list">
                        ${performers.map(t => window.SanctionUI.card(t,{compact:true,chart:chart(t)})).join("") || `
                            <div class="empty-state">
                                No positive movers in this period.
                            </div>
                        `}
                    </div>
                </div>
            </section>

            <p class="panel-subtitle">
                Overview covers scanner-tracked assets,
                not the entire Solana market.
                Historical candles are supplied by GeckoTerminal when available.
            </p>
        `;
    }

    window.SanctionHome = {
        render,
        observe,
        quoteCount: quotes.length
    };

})();
