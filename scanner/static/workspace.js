(() => {
    "use strict";

    const $ = s => document.querySelector(s);

    const root = $("#page-content");
    const nav = $("#navigation");

    const esc = value => String(value ?? "")
        .replace(/[&<>"']/g, c => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[c]));

    const valid = address =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address || "");

    const num = value =>
        value == null || value === "" ||
        !Number.isFinite(Number(value))
            ? null : Number(value);

    const money = value => num(value) === null
        ? "—"
        : new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: "USD",
            notation: "compact",
            maximumFractionDigits: 2
        }).format(Number(value));

    const pct = value => {
        const n = num(value);

        return n === null ? "—" :
            `<span class="${n >= 0 ? "up" : "dn"}">
                ${n >= 0 ? "+" : ""}${n.toFixed(2)}%
            </span>`;
    };

    const age = value => {
        const n = num(value);
        if (n === null || n < 0) return "—";

        return n < 1
            ? `${Math.round(n * 60)}m`
            : `${n.toFixed(1)}h`;
    };

    function read(key, fallback) {
        try {
            return JSON.parse(localStorage.getItem(key))
                ?? fallback;
        } catch {
            return fallback;
        }
    }

    function save(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            console.warn("Local storage unavailable");
        }
    }

    let tokens = [];
    let view = "home";
    let marketSort = "vol_m5";
    let connected = false;
    let loading = false;
    let latency = 0;
    let lastUpdate = null;

    const watchlist = new Set(
        read("victr-watchlist", []).filter(valid)
    );

    let history = read("sanction-history", []);

    const pages = {
        home: ["Command Center", "A quick view of tracked market activity. Click any radar dot or coin to inspect it."],
        markets: ["Markets", "Browse all tracked coins. Sort by reported activity, liquidity or pool age."],
        launches: ["Launch Radar", "Recently created trading pools, with scorecards, market metrics and known risks."],
        narratives: ["Narratives", "Understand the stories behind the tokens."],
        scout: ["Narrative Scout", "Automatically groups tracked coins by possible shared themes. No search required."],
        explorer: ["Token explorer", "Investigate any supported Solana token address."],
        watchlist: ["Watchlist", "Your saved research subjects."],
        history: ["Research history", "Recently opened token reports."]
    };

    // NARRATIVE SCOUT NAVIGATION

    if (!nav.querySelector('[data-view="scout"]')) {
        const button = document.createElement("button");
        button.className = "nav-item";
        button.dataset.view = "scout";
        button.textContent = "◇  Narrative Scout";

        const reference = nav.querySelector(
            '[data-view="launches"]'
        );

        if (reference) reference.after(button);
        else nav.append(button);
    }

    function switchPage(next) {
        if (!pages[next]) return;

        view = next;

        nav.querySelectorAll("[data-view]").forEach(button => {
            button.classList.toggle("active", button.dataset.view === next);
            if(button.dataset.view===next) button.setAttribute("aria-current","page"); else button.removeAttribute("aria-current");
        });

        $("#page-title").textContent = pages[next][0];
        $("#page-description").textContent = pages[next][1];

        root.innerHTML = "";
        render();
    }

    function tokenButton(token) {
        return `
            <button class="token-name"
                    data-token="${esc(token.address)}">
                ${esc(token.symbol || "Inspect token")}
            </button>
            <div class="panel-subtitle">
                ${esc(token.name || "")}
            </div>
            ${window.SanctionUI.statusHTML(token)}
            ${window.SanctionUI.scoreHTML(token)}
        `;
    }

    function watchButton(address) {
        return `
            <button data-watch="${esc(address)}"
                    title="Toggle watchlist">
                ${watchlist.has(address) ? "★" : "☆"}
            </button>
        `;
    }

    function table(items) {
        if (!items.length) {
            return `<div class="empty-state">
                No matching tracked assets.
            </div>`;
        }

        return `
            <div class="table-container" style="overflow-x:auto">
                <table>
                    <thead>
                        <tr>
                            <th>Asset</th>
                            <th>Market cap</th>
                            <th>Liquidity</th>
                            <th>5m volume</th>
                            <th>5m change</th>
                            <th>1h change</th>
                            <th>Pool age</th>
                            <th>Watch</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.map(t => `
                            <tr data-card-address="${esc(t.address)}">
                                <td>${tokenButton(t)}</td>
                                <td>${money(t.market_cap)}</td>
                                <td>${money(t.liquidity)}</td>
                                <td>${money(t.vol_m5)}</td>
                                <td>${pct(t.chg_m5)}</td>
                                <td>${pct(t.chg_h1)}</td>
                                <td>${age(t.age_h)}</td>
                                <td>${watchButton(t.address)}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        `;
    }

    function markets() {
        const query = ($("#q")?.value || "")
            .trim().toLowerCase();

        const items = tokens.filter(t =>
            `${t.name} ${t.symbol} ${t.address}`
                .toLowerCase().includes(query)
        );

        items.sort((a, b) => {
            const x = num(a[marketSort]);
            const y = num(b[marketSort]);

            if (x === null) return y === null ? 0 : 1;
            if (y === null) return -1;

            return marketSort === "age_h"
                ? x - y : y - x;
        });

        root.innerHTML = `
            <div class="workspace-panel">
                <div class="performer-header">
                    <h3>Tracked markets</h3>
                    <select id="sv-market-sort">
                        ${[
                            ["vol_m5","Trending by volume"],
                            ["chg_m5","5m price change"],
                            ["chg_h1","1h price change"],
                            ["liquidity","Liquidity"],
                            ["market_cap","Market cap"],
                            ["age_h","Newest pools"]
                        ].map(([key,label]) => `
                            <option value="${key}"
                                ${key === marketSort
                                    ? "selected" : ""}>
                                ${label}
                            </option>
                        `).join("")}
                    </select>
                </div>
                <p class="panel-subtitle">
                    ${items.length} tracked assets.
                    Coverage is not the entire Solana market.
                </p>
                ${table(items)}
            </div>
        `;
    }


    function launches() {

        renderLaunchBoard();

        window.SanctionLaunchEvidence?.render(
            root, tokens
        );
    }

    function renderLaunchBoard() {

        // SANCTION_STAGE_BOARD_V1
        if (window.SanctionStages) { window.SanctionStages.render(root, tokens); return; }

        const groups = [["Under 15 minutes",0,.25],["15–60 minutes",.25,1],["1–6 hours",1,6],["6–24 hours",6,24]];
        root.innerHTML = `<div class="workspace-panel sv-page-help"><p>Pool age is not necessarily token age. Hover over each metric for its meaning. Amber indicates a possible shared narrative, blue means incomplete security data, and coral means a reported critical risk.</p></div>${groups.map(([label,min,max])=>{
            const list=tokens.filter(t=>num(t.age_h)!==null&&t.age_h>=min&&t.age_h<max).sort((a,b)=>a.age_h-b.age_h);
            return `<section class="sv-narrative-group"><div class="performer-header"><h3>${label}</h3><span class="panel-subtitle">${list.length} pools</span></div><div class="sv-card-grid">${list.map(t=>window.SanctionUI.card(t)).join('')||'<div class="empty-state">No tracked pools in this range.</div>'}</div></section>`;
        }).join('')}`;
    }

    function explorer() {
        root.innerHTML = `
            <section class="workspace-panel">
                <div class="section-label">
                    SOLANA TOKEN INTELLIGENCE
                </div>
                <h2>Investigate an asset</h2>
                <p class="panel-subtitle">
                    Enter its token mint address.
                    The inspector can look beyond the tracked list.
                </p>

                <form id="sv-explore-form" class="sv-search-form">
                    <input id="sv-address"
                           placeholder="Paste Solana token address"
                           required autocomplete="off">
                    <button type="submit">Inspect</button>
                </form>

                <p id="sv-explore-msg"
                   class="panel-subtitle"></p>
            </section>
        `;
    }

    function researchPage() { window.SanctionUI.scout(root); }

    function savedTokens(addresses) {
        return addresses.map(address =>
            tokens.find(t => t.address === address) ||
            { address, symbol: address.slice(0,8) + "…" }
        );
    }

    function render() {
        switch (view) {
            case "home":
                window.SanctionHome.render(root, tokens);
                break;

            case "markets":
                markets();
                break;

            case "launches":
                launches();
                break;

            case "explorer":
                if (!$("#sv-explore-form")) explorer();
                break;

            case "narratives":
            case "scout":
                researchPage();
                break;

            case "watchlist":
                root.innerHTML = `
                    <section class="workspace-panel">
                        <h3>Saved assets</h3>
                        ${table(savedTokens([...watchlist]))}
                    </section>`;
                break;

            case "history":
                root.innerHTML = `
                    <section class="workspace-panel">
                        <div class="performer-header">
                            <h3>Recently opened reports</h3>
                            <button data-clear-history>
                                Clear history
                            </button>
                        </div>
                        ${history.map(t => `
                            <div class="mini-token-row">
                                ${tokenButton(t)}
                                <span class="panel-subtitle">
                                    ${esc(new Date(t.time)
                                        .toLocaleString())}
                                </span>
                            </div>
                        `).join("") || `
                            <div class="empty-state">
                                No research history yet.
                            </div>
                        `}
                    </section>`;
                break;
        }

        root.querySelectorAll("[data-watch]").forEach(button => {
            button.textContent = watchlist.has(
                button.dataset.watch
            ) ? "★" : "☆";
        });
    }

    // NAVIGATION AND INTERACTION

    nav.addEventListener("click", event => {
        const button = event.target.closest("[data-view]");
        if (button) switchPage(button.dataset.view);
    });

    function inspect(address) {
        if (!valid(address)) return;

        const button = document.createElement("button");
        button.dataset.token = address;
        button.hidden = true;

        document.body.append(button);
        button.click();
        button.remove();
    }

    window.addEventListener("click", event => {
        const button = event.target.closest("[data-token]");
        if (!button || !valid(button.dataset.token)) return;

        const address = button.dataset.token;
        const token = tokens.find(t => t.address === address);

        history = [{
            address,
            name: token?.name || "",
            symbol: token?.symbol || address.slice(0,8) + "…",
            time: Date.now()
        }, ...history.filter(t => t.address !== address)]
            .slice(0, 100);

        save("sanction-history", history);
    }, true);

    root.addEventListener("click", event => {
        const watch = event.target.closest("[data-watch]");

        if (watch && valid(watch.dataset.watch)) {
            const address = watch.dataset.watch;

            if (watchlist.has(address)) {
                watchlist.delete(address);
            } else {
                watchlist.add(address);
            }

            save("victr-watchlist", [...watchlist]);
            render();
            return;
        }

        const go = event.target.closest("[data-go]");
        if (go) switchPage(go.dataset.go);

        if (event.target.closest("[data-clear-history]")) {
            if (confirm("Clear local research history?")) {
                history = [];
                save("sanction-history", history);
                render();
            }
        }

        const card = event.target.closest(".performer-card, .mini-token-row, tr[data-card-address]");

        if (card && !event.target.closest("button,a,input,select,textarea,label,summary")) {
            const button = card.querySelector("[data-token]");
            if (button) button.click();
        }
    });

    root.addEventListener("change", event => {
        if (event.target.id === "sv-market-sort") {
            marketSort = event.target.value;
            markets();
        }
    });

    root.addEventListener("submit", event => {
        if (event.target.id !== "sv-explore-form") return;

        event.preventDefault();

        const address = $("#sv-address").value.trim();

        if (!valid(address)) {
            $("#sv-explore-msg").textContent =
                "Enter a valid-format Solana mint address.";
            return;
        }

        $("#sv-explore-msg").textContent = "";
        inspect(address);
    });

    
    // VICE UNIVERSAL SEARCH

    
const searchInput = $("#q");

const searchMenu = document.createElement("div");

searchMenu.id = "vice-search-results";
searchMenu.hidden = true;

document.body.append(searchMenu);

let searchMatches = [];
let externalMatches = [];
let selectedResult = -1;
let searchTimer;
let searchController;
let searchGeneration = 0;
let searchStatus = "";

function positionSearch() {

    if (!searchInput || searchMenu.hidden) return;

    const rect = searchInput.getBoundingClientRect();

    searchMenu.style.position = "fixed";
    searchMenu.style.top = rect.bottom + 8 + "px";

    const width = Math.min(
        Math.max(rect.width,360),
        window.innerWidth-24
    );

    searchMenu.style.left = Math.max(
        12,
        Math.min(rect.left,window.innerWidth-width-12)
    ) + "px";

    searchMenu.style.width = width+"px";
}

function closeSearch() {

    clearTimeout(searchTimer);

    searchController?.abort();

    searchGeneration++;

    searchMenu.hidden = true;

    selectedResult = -1;
}

function openResult(address) {

    if (!valid(address)) return;

    closeSearch();

    searchInput.value = "";

    inspect(address);
}

function relevance(token,query) {

    const q = query.toLowerCase();

    const name = String(token.name || "").toLowerCase();
    const symbol = String(token.symbol || "").toLowerCase();

    if (token.address === query) return 100;

    if (name === q || symbol === q) return 90;

    if (name.startsWith(q) || symbol.startsWith(q)) {
        return 70;
    }

    if (name.includes(q) || symbol.includes(q)) {
        return 50;
    }

    if (String(token.address || "").startsWith(query)) {
        return 40;
    }

    return 0;
}

function drawSearch() {

    const query = searchInput.value.trim();

    if (!query) {
        closeSearch();
        return;
    }

    const merged = new Map();

    for (const token of tokens) {

        if (valid(token.address) &&
            relevance(token,query) > 0) {

            merged.set(token.address,{
                ...token,
                searchSource:"Locally tracked"
            });
        }
    }

    for (const token of externalMatches) {

        if (valid(token.address) &&
            relevance(token,query) > 0 &&
            !merged.has(token.address)) {

            merged.set(token.address,{
                ...token,
                searchSource:"External result"
            });
        }
    }

    if (valid(query) && !merged.has(query)) {

        merged.set(query,{
            address:query,
            name:"Inspect mint address",
            symbol:"",
            searchSource:"Direct address lookup"
        });
    }

    searchMatches = [...merged.values()]
        .sort((a,b) =>
            relevance(b,query)-relevance(a,query)
        ).slice(0,20);

    searchMenu.replaceChildren();

    const heading = document.createElement("div");

    heading.className = "vice-search-heading";

    heading.textContent = "SOLANA TOKEN SEARCH";

    searchMenu.append(heading);

    for (const [index,token] of searchMatches.entries()) {

        const button = document.createElement("button");

        button.type = "button";
        button.className = "vice-search-result";

        const name = document.createElement("strong");

        name.textContent = token.name || "Unknown token";

        const detail = document.createElement("small");

        detail.textContent = [
            token.symbol,
            token.address.slice(0,8)+"..."+
                token.address.slice(-5),
            token.searchSource
        ].filter(Boolean).join(" · ");

        button.append(name,detail);

        button.onclick = () => openResult(token.address);

        button.addEventListener("pointerenter",() => {
            selectedResult = index;
            highlightSearch();
        });

        searchMenu.append(button);
    }

    const note = document.createElement("div");

    note.className = "vice-search-heading";

    note.textContent = searchStatus ||
        (searchMatches.length
            ? "Select a result to inspect its evidence."
            : "No matching indexed tokens found.");

    searchMenu.append(note);

    searchMenu.hidden = false;

    positionSearch();
    highlightSearch();
}

function highlightSearch() {

    searchMenu.querySelectorAll(".vice-search-result")
        .forEach((button,index) => {

            button.classList.toggle(
                "active",
                index === selectedResult
            );
        });
}

async function globalLookup(query,id) {

    if (id !== searchGeneration) return;

    searchController = new AbortController();

    try {

        const response = await fetch(
            "/api/search?q="+encodeURIComponent(query),
            {
                cache:"no-store",
                signal:searchController.signal
            }
        );

        if (id !== searchGeneration) return;

        if (response.status === 429) {

            searchStatus =
                "External search busy. Local results remain available.";

            drawSearch();

            return;
        }

        if (!response.ok) {
            throw new Error("Search unavailable");
        }

        const result = await response.json();

        if (id !== searchGeneration) return;

        externalMatches = Array.isArray(result.results)
            ? result.results : [];

        selectedResult = -1;

        searchStatus = externalMatches.length
            ? "External results from indexed Solana pools."
            : "No additional external matches.";

        drawSearch();

    } catch(error) {

        if (id !== searchGeneration ||
            error.name === "AbortError") return;

        searchStatus =
            "External search unavailable. Local results preserved.";

        drawSearch();
    }
}

function scheduleSearch() {

    clearTimeout(searchTimer);
    searchController?.abort();

    const id = ++searchGeneration;

    const query = searchInput.value.trim();

    externalMatches = [];
    selectedResult = -1;

    searchStatus = valid(query)
        ? "Inspect directly by mint address."
        : query.length >= 2
            ? "Searching external Solana markets..."
            : "Enter at least two characters.";

    drawSearch();

    if (query.length >= 2 &&
        query.length <= 100 &&
        !valid(query)) {

        searchTimer = setTimeout(
            () => globalLookup(query,id),
            650
        );
    }
}

searchInput?.addEventListener("input",scheduleSearch);

searchInput?.addEventListener("focus",() => {
    if (searchInput.value.trim()) scheduleSearch();
});

searchInput?.addEventListener("keydown",event => {

    if (event.key === "Escape") {

        closeSearch();

        return;
    }

    if (searchMenu.hidden) return;

    if (event.key === "ArrowDown" ||
        event.key === "ArrowUp") {

        event.preventDefault();

        const length = searchMatches.length;

        if (!length) return;

        selectedResult = event.key === "ArrowDown"
            ? (selectedResult+1)%length
            : selectedResult < 0
                ? length-1
                : (selectedResult-1+length)%length;

        highlightSearch();

        searchMenu.querySelectorAll(
            ".vice-search-result"
        )[selectedResult]?.scrollIntoView({
            block:"nearest"
        });
    }

    if (event.key === "Enter") {

        event.preventDefault();

        const query = searchInput.value.trim();

        if (valid(query)) {

            openResult(query);

        } else if (searchMatches[selectedResult]) {

            openResult(
                searchMatches[selectedResult].address
            );

        } else if (searchMatches.length === 1) {

            openResult(searchMatches[0].address);
        }
    }
});

document.addEventListener("pointerdown",event => {

    if (event.target !== searchInput &&
        !searchMenu.contains(event.target)) {

        closeSearch();
    }
});

window.addEventListener("resize",positionSearch);
window.addEventListener("scroll",positionSearch,true);

document.addEventListener("keydown", event => {
        if ((event.metaKey || event.ctrlKey) &&
            event.key.toLowerCase() === "k") {

            event.preventDefault();
            $("#q")?.focus();
        }
    });

    // LIVE DATA

    // SANCTION_SMART_RENDER_V1

    let lastRenderedSignature = null;
    let lastRenderedView = null;
    let lastDashboardRender = 0;

    function dashboardSignature(records) {
        return JSON.stringify(records);
    }

    function canRefreshDashboard() {

        if (document.hidden) return false;

        if (document.querySelector("dialog[open]"))
            return false;

        const active = document.activeElement;

        if (active && root.contains(active) &&
            active.matches(
                "input,textarea,select,[contenteditable],button"
            )) {
            return false;
        }

        return true;
    }



    async function load() {
        if (loading) return;

        loading = true;
        const start = performance.now();

        try {
            const response = await window.SanctionData.fetch("/api/tokens", {
                cache: "no-store"
            });

            if (!response.ok) throw new Error("API unavailable");

            const data = await response.json();

            if (!Array.isArray(data)) {
                throw new Error("Invalid token response");
            }

            tokens = data.filter(t => valid(t?.address));
            window.SanctionUI.setTokens(tokens);

            connected = true;
            latency = Math.round(performance.now() - start);
            lastUpdate = new Date();

            window.SanctionHome.observe(tokens);

            
            // Redraw only when the underlying data changes.

            const signature = dashboardSignature(tokens);

            const changed =
                signature !== lastRenderedSignature ||
                view !== lastRenderedView;

            // Launch evidence can change independently.
            const launchRefresh =
                view === "launches" &&
                Date.now() - lastDashboardRender >= 15000;

            const refreshable = [
                "home",
                "markets",
                "launches",
                "scout",
                "narratives",
                "watchlist"
            ].includes(view);

            if (
                refreshable &&
                (changed || launchRefresh) &&
                canRefreshDashboard()
            ) {

                render();

                lastRenderedSignature = signature;
                lastRenderedView = view;
                lastDashboardRender = Date.now();
            }

        } catch (error) {
            connected = false;
            console.warn(error);
        } finally {
            loading = false;
            updateSystem();
        }
    }

    function updateSystem() {
        if ($("#status")) {
            $("#status").textContent = connected
                ? `API connected · ${tokens.length} assets`
                : "API disconnected";
        }

        document.querySelectorAll(".status-dot").forEach(dot => {
            dot.style.background = connected
                ? "#9ce8c9" : "#e88f99";
        });

        if ($("#system-details")) {
            $("#system-details").innerHTML = `
                <p>API: ${connected ? "Connected" : "Disconnected"}</p>
                <p>Local response time: ${latency}ms</p>
                <p>Tracked assets: ${tokens.length}</p>
                <p>Last refresh: ${
                    lastUpdate
                        ? esc(lastUpdate.toLocaleTimeString())
                        : "Unavailable"
                }</p>
                <p>Dashboard polling interval: 5 seconds</p>
                <p class="panel-subtitle">
                    API connectivity does not establish
                    upstream scanner health.
                </p>
            `;
        }
    }

    $("#refresh")?.addEventListener("click", async () => {
        await load();
        render();
    });

    // SETTINGS AND SYSTEM MONITOR

    const fields = [
        ["min_liquidity","Minimum liquidity (USD)"],
        ["min_market_cap","Minimum market cap (USD)"],
        ["max_market_cap","Maximum market cap (USD)"],
        ["min_volume","Minimum 5-minute volume (USD)"],
        ["min_score","Minimum scanner score"],
        ["max_age_hours","Maximum pool age (hours)"]
    ];

    if ($("#fields")) {
        $("#fields").innerHTML = fields.map(([key,label]) => `
            <label for="f_${key}">${label}</label>
            <input id="f_${key}" type="number"
                   min="0" step="any">
        `).join("");
    }

    async function loadSettings() {
        try {
            const response = await window.SanctionData.fetch("/api/settings");
            if (!response.ok) throw new Error();

            const settings = await response.json();

            fields.forEach(([key]) => {
                const input = $(`#f_${key}`);
                if (input) input.value = settings[key] ?? "";
            });

        } catch {
            if ($("#msg")) {
                $("#msg").textContent = "Settings unavailable.";
            }
        }
    }

    $("#filter-toggle")?.addEventListener("click", () => {
        loadSettings();
        $("#filter-dialog")?.showModal();
    });

    $("#system-toggle")?.addEventListener("click", () => {
        updateSystem();
        $("#system-dialog")?.showModal();
    });

    $("#save")?.addEventListener("click", async event => {
        event.preventDefault();

        const body = Object.fromEntries(
            fields.map(([key]) => [key, $(`#f_${key}`).value])
        );

        try {
            const response = await window.SanctionData.fetch("/api/settings", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body)
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.error || "Save failed");
            }

            $("#msg").textContent = "Settings saved.";
            await load();

        } catch (error) {
            $("#msg").textContent = error.message;
        }
    });

    document.querySelectorAll("[data-close]").forEach(button => {
        button.addEventListener("click", () => {
            button.closest("dialog")?.close();
        });
    });


    document.addEventListener("click", event => {

        const button = event.target.closest(
            "[data-find-similar]"
        );

        if (!button) return;

        button.closest("dialog")?.close();

        switchPage("scout");

        // Related groups are populated automatically from tracked tokens.
    });

    switchPage("home");
    load();
    setInterval(() => {
        if (!document.hidden) load();
    }, 5000);

    document.addEventListener("visibilitychange", () => {

        if (!document.hidden) load();

    });

})();
