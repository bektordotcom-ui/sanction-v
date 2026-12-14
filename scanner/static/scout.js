
(() => {
    "use strict";

    const safe = value => String(value ?? "")
        .replace(/[&<>"']/g, c => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[c]));

    const valid = address =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
            .test(address || "");

    const topics = [
        ["Artificial intelligence",
            /\b(ai|agent|agents|neural|gpt|llm)\b/i],

        ["Robotics",
            /\b(robot|robots|robotics|android)\b/i],

        ["Animals",
            /\b(dog|cat|frog|shiba|pepe|penguin|monkey)\b/i],

        ["Space",
            /\b(space|moon|mars|orbit|cosmic|galaxy)\b/i],

        ["Internet culture",
            /\b(meme|viral|brainrot|chill|wojak)\b/i],

        ["Gaming",
            /\b(game|gaming|gamer|arcade|pixel)\b/i]
    ];

    let tracked = [];
    let topic = "";
    let results = [];
    let searchId = 0;

    const money = value =>
        value == null || !Number.isFinite(Number(value))
            ? "Unavailable"
            : new Intl.NumberFormat("en-US", {
                style: "currency",
                currency: "USD",
                notation: "compact",
                maximumFractionDigits: 2
            }).format(Number(value));

    function age(value) {

        if (value == null || value < 0) {
            return "Unknown";
        }

        return value < 1
            ? `${Math.round(value * 60)}m`
            : `${Number(value).toFixed(1)}h`;
    }

    function change(value) {

        if (value == null) return "Unavailable";

        return `
            <span class="${value >= 0 ? "up" : "dn"}">
                ${value >= 0 ? "+" : ""}
                ${Number(value).toFixed(2)}%
            </span>
        `;
    }

    function suggestions() {

        return topics.map(([name, pattern]) => ({
            name,

            count: tracked.filter(token =>
                pattern.test(
                    `${token.name || ""} ${token.symbol || ""}`
                )
            ).length

        })).filter(group => group.count > 0);
    }

    function tokenCard(token) {

        if (!valid(token.address)) return "";

        const local = tracked.find(
            t => t.address === token.address
        );

        const score = local?.score;

        return `
            <article class="performer-card">

                <div class="performer-header">

                    <div>
                        <button class="token-name"
                                data-token="${safe(token.address)}">
                            ${safe(token.symbol)}
                        </button>

                        <div class="performer-name">
                            ${safe(token.name)}
                        </div>
                    </div>

                    <span class="panel-subtitle">
                        ${age(token.age_h)}
                    </span>

                </div>

                <div class="sv-early-metrics">

                    <div>
                        <span>Liquidity</span>
                        <strong>${money(token.liquidity)}</strong>
                    </div>

                    <div>
                        <span>Market cap</span>
                        <strong>${money(token.market_cap)}</strong>
                    </div>

                    <div>
                        <span>5m volume</span>
                        <strong>${money(token.vol_m5)}</strong>
                    </div>

                    <div>
                        <span>5m change</span>
                        <strong>${change(token.chg_m5)}</strong>
                    </div>

                    <div>
                        <span>Scanner score</span>
                        <strong>
                            ${score == null
                                ? "Unavailable"
                                : safe(score) + "/100"}
                        </strong>
                    </div>

                    <div>
                        <span>Narrative status</span>
                        <strong>Unverified</strong>
                    </div>

                </div>

                <div class="performer-footer">
                    <span>Search match only</span>
                    <span>Inspect ↗</span>
                </div>

            </article>
        `;
    }

    function drawResults() {

        const grid = document.querySelector(
            "#sv-scout-results"
        );

        if (!grid) return;

        const recent = document.querySelector(
            "#sv-scout-recent"
        )?.checked;

        const items = recent
            ? results.filter(t =>
                t.age_h != null &&
                t.age_h >= 0 &&
                t.age_h <= 24
            )
            : results;

        grid.innerHTML = items.map(tokenCard).join("")
            || `<div class="empty-state">
                No matching assets returned.
            </div>`;
    }

    async function search(query) {

        const input = document.querySelector(
            "#sv-scout-topic"
        );

        const status = document.querySelector(
            "#sv-scout-status"
        );

        if (!input || !status) return;

        topic = String(query || input.value).trim();
        input.value = topic;

        if (topic.length < 2) {
            status.textContent = "Enter a research topic.";
            return;
        }

        const current = ++searchId;

        results = [];
        drawResults();

        status.textContent = "Searching Solana assets…";

        try {

            const response = await fetch(
                "/api/scout?q=" + encodeURIComponent(topic)
            );

            const data = await response.json();

            if (current !== searchId) return;

            if (!response.ok) {
                throw new Error(
                    data.error || "Search unavailable"
                );
            }

            results = data.tokens || [];

            status.textContent =
                `${results.length} possible matches · DEX Screener`;

            drawResults();

        } catch (error) {

            if (current === searchId) {
                status.textContent = error.message;
            }
        }
    }

    async function researchTopic() {

        const output = document.querySelector(
            "#sv-scout-research"
        );

        const input = document.querySelector(
            "#sv-scout-topic"
        );

        if (!output || !input) return;

        const query = input.value.trim();

        output.textContent = "Retrieving research sources…";

        try {

            const response = await fetch(
                "/api/research?q=" +
                encodeURIComponent(query)
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.error || "Research unavailable"
                );
            }

            const sources = [
                ...(data.background || []),
                ...(data.developments || [])
            ];

            output.innerHTML = `
                <h3>Independent research: ${safe(query)}</h3>

                ${(data.errors || []).map(error => `
                    <p class="panel-subtitle">
                        ${safe(error)}
                    </p>
                `).join("")}

                ${sources.filter(item => {
                    try {
                        return new URL(item.url).protocol
                            === "https:";
                    } catch {
                        return false;
                    }
                }).map(item => `
                    <a class="sv-research-source"
                       href="${safe(item.url)}"
                       target="_blank"
                       rel="noopener noreferrer">

                        <strong>${safe(item.title)}</strong>
                        <span>${safe(item.source)}</span>
                    </a>
                `).join("") || "No sources retrieved."}

                <p class="panel-subtitle">
                    These sources concern the topic.
                    They do not establish token affiliation.
                </p>
            `;

        } catch (error) {
            output.textContent = error.message;
        }
    }

    function render(root, tokens) {

        tracked = Array.isArray(tokens) ? tokens : [];

        root.innerHTML = `
            <section class="quote-banner">

                <div class="section-label">
                    SANCTION NARRATIVE INTELLIGENCE
                </div>

                <h2>Explore the story.</h2>

                <p class="panel-subtitle">
                    Discover possible thematic connections
                    and investigate their supporting evidence.
                </p>

                <form id="sv-scout-form"
                      class="sv-search-form">

                    <input id="sv-scout-topic"
                           value="${safe(topic)}"
                           maxlength="100"
                           placeholder="Search a meme, event or topic">

                    <button type="submit">
                        Scout
                    </button>

                    <button type="button"
                            data-scout-research>
                        Research sources
                    </button>

                </form>
            </section>

            <section class="workspace-panel">

                <h3>Suggested narratives</h3>

                <p class="panel-subtitle">
                    Keyword-based suggestions from tracked
                    asset names, not verified narratives.
                </p>

                <div class="sv-topic-grid">

                    ${suggestions().map(group => `
                        <button
                            data-scout-topic="${safe(group.name)}">

                            ${safe(group.name)}
                            <small>${group.count}</small>

                        </button>
                    `).join("") || `
                        <p>No topic suggestions available.</p>
                    `}

                </div>

            </section>

            <div class="performer-header"
                 style="margin:20px 0">

                <span id="sv-scout-status"
                      class="panel-subtitle">
                    ${results.length} possible matches
                </span>

                <label class="panel-subtitle">
                    <input type="checkbox"
                           id="sv-scout-recent">
                    Pools under 24h only
                </label>
            </div>

            <div id="sv-scout-results"
                 class="sv-early-grid"></div>

            <div id="sv-scout-research"
                 class="workspace-panel"
                 style="margin-top:20px">

                Research sources will appear here.

            </div>
        `;

        drawResults();
    }

    document.addEventListener("submit", event => {

        if (event.target.id !== "sv-scout-form") return;

        event.preventDefault();
        search();
    });

    document.addEventListener("click", event => {

        const chip = event.target.closest(
            "[data-scout-topic]"
        );

        if (chip) {
            search(chip.dataset.scoutTopic);
        }

        if (event.target.closest("[data-scout-research]")) {
            researchTopic();
        }
    });

    document.addEventListener("change", event => {

        if (event.target.id === "sv-scout-recent") {
            drawResults();
        }
    });

    window.SanctionScout = {render, search};

})();
