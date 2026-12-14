(() => {
    "use strict";

    const valid = value =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value || "");

    const validSignature = value =>
        /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value || "");

    let records = [];
    let lastAttempt = 0;
    let lastSuccess = 0;
    let busy = false;
    let failed = false;
    let currentHost = null;
    let tracked = new Map();

    function element(tag, className, value) {
        const el = document.createElement(tag);

        if (className) el.className = className;
        if (value != null) el.textContent = value;

        return el;
    }

    function timestamp(value) {
        if (value == null) return "Unknown";

        const n = Number(value);

        if (!Number.isFinite(n) || n <= 0)
            return "Unknown";

        return new Date(n*1000).toLocaleString();
    }

    function paint() {

        const host = currentHost;

        if (!host?.isConnected) return;

        host.replaceChildren();

        host.append(element(
            "h3", "", "Verified Mint Intelligence"
        ));

        host.append(element(
            "p", "panel-subtitle",
            "Confirmed mint initialization · Sampled blockchain coverage"
        ));

        const status = failed
            ? "Refresh unavailable. Showing retained observations."
            : lastSuccess
                ? records.length+" retained mint observations"
                : "Loading mint observations...";

        host.append(element(
            "p", "vice-mint-status", status
        ));

        if (!records.length) {

            host.append(element(
                "div", "empty-state",
                "No confirmed mint initializations observed yet. " +
                "This does not mean no tokens have been created."
            ));

            return;
        }

        const grid = element("div", "sv-card-grid");

        for (const record of records.slice(0,30)) {

            const mint = record.address;

            if (!valid(mint)) continue;

            const token = tracked.get(mint);

            const card = element(
                "article", "vice-mint-card"
            );

            card.append(element(
                "div", "vice-mint-confirmed",
                "✓ Confirmed initialization"
            ));

            const title = element(
                "button", "vice-mint-name",
                token?.name || "Unidentified token"
            );

            title.type = "button";
            title.dataset.token = mint;

            card.append(title);

            card.append(element(
                "div", "vice-mint-address", mint
            ));

            const fields = [
                [
                    "Mint initialized",
                    timestamp(record.mint_initialized_at)
                ],
                [
                    "Observed",
                    timestamp(record.observed_at)
                ],
                [
                    "Token program",
                    record.token_program?.startsWith("Tokenz")
                        ? "Token-2022"
                        : "SPL Token"
                ],
                [
                    "Market coverage",
                    token?.pair_address
                        ? "Indexed pool observed"
                        : "Unverified"
                ],
                [
                    "Decimals",
                    record.decimals ?? "Unknown"
                ]
            ];

            for (const [label,value] of fields) {

                const row = element(
                    "div","vice-mint-row"
                );

                row.append(element("span","",label));
                row.append(element("strong","",value));

                card.append(row);
            }

            const links = element(
                "div","vice-mint-links"
            );

            if (validSignature(record.signature)) {

                const evidence = element(
                    "a","","Transaction evidence ↗"
                );

                evidence.href =
                    "https://solscan.io/tx/"+record.signature;

                evidence.target = "_blank";
                evidence.rel = "noopener noreferrer";

                links.append(evidence);
            }

            const copy = element(
                "button","","Copy address"
            );

            copy.type = "button";

            copy.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(mint);
                    copy.textContent = "Copied";
                } catch {
                    copy.textContent = "Copy unavailable";
                }
            };

            links.append(copy);
            card.append(links);
            grid.append(card);
        }

        host.append(grid);

        host.append(element(
            "p","panel-subtitle",
            "Mint initialization is not proof of trading, " +
            "liquidity, legitimacy or finalization."
        ));
    }

    async function refresh() {

        if (busy || Date.now()-lastAttempt < 15000)
            return;

        busy = true;
        lastAttempt = Date.now();

        try {

            const response = await fetch(
                "/api/discovery/mints",
                {
                    cache:"no-store",
                    signal:AbortSignal.timeout(8000)
                }
            );

            if (!response.ok)
                throw new Error("Unavailable");

            const result = await response.json();

            records = Array.isArray(result.records)
                ? result.records.filter(r =>
                    r && valid(r.address))
                : [];

            lastSuccess = Date.now();
            failed = false;

        } catch {
            failed = true;

        } finally {
            busy = false;
            paint();
        }
    }

    function render(root,tokens) {

        tracked = new Map(
            tokens.map(t => [t.address,t])
        );

        currentHost = element(
            "section",
            "workspace-panel vice-mint-board"
        );

        root.prepend(currentHost);

        paint();

        if (!document.hidden) refresh();
    }

    window.SanctionLaunchEvidence = {render};

})();
