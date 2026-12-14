(() => {
    "use strict";

    const valid = value =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value || "");

    function node(tag, cls, value) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (value != null) el.textContent = value;
        return el;
    }

    async function mount(content,address) {

        if (!valid(address)) return;

        if (content.querySelector(".vice-early-panel")) return;

        const panel = node(
            "section",
            "inspector-card vice-early-panel"
        );

        panel.hidden = true;

        const anchor = content.querySelector(
            ".vice-network-panel, .vice-owner-intelligence"
        );

        if (anchor) anchor.after(panel);
        else content.append(panel);

        try {

            const response = await fetch(
                "/api/early-activity/" +
                encodeURIComponent(address),
                {
                    cache:"no-store",
                    signal:AbortSignal.timeout(8000)
                }
            );

            if (!response.ok) return;

            const data = await response.json();

            if (!panel.isConnected || !data.available) return;

            panel.append(node(
                "h3","","Early Activity Intelligence"
            ));

            panel.append(node(
                "p","inspector-muted",
                "Sampled activity during the first five minutes "+
                "after confirmed mint initialization."
            ));

            const grid = node("div","vice-early-grid");

            const fields = [
                [
                    "First observed activity",
                    data.first_observed_activity_seconds == null
                        ? null
                        : data.first_observed_activity_seconds+"s"
                ],
                ["First-minute wallets",data.first_minute_wallets],
                ["Observed wallets",data.observed_wallets],
                ["Observed transactions",data.observed_transactions]
            ];

            for (const [label,value] of fields) {

                if (value == null) continue;

                const tile = node(
                    "div","vice-early-tile"
                );

                tile.append(node("small","",label));
                tile.append(node("strong","",value));

                grid.append(tile);
            }

            panel.append(grid);

            const events = Array.isArray(data.events)
                ? data.events : [];

            if (events.length) {

                panel.append(node(
                    "h4","","Observed activity timeline"
                ));

                for (const event of events.slice(0,12)) {

                    if (!valid(event.wallet)) continue;

                    const row = node(
                        "div","vice-early-event"
                    );

                    row.append(node(
                        "span","vice-early-time",
                        "+"+event.seconds_after_initialization+"s"
                    ));

                    const wallet = node(
                        "span","",
                        event.wallet.slice(0,8)+"..."+
                        event.wallet.slice(-4)
                    );

                    wallet.title = event.wallet;

                    row.append(wallet);

                    const direction =
                        event.activity === "received"
                            ? "received"
                            : event.activity === "sent"
                                ? "sent"
                                : "unknown";

                    row.append(node(
                        "strong",
                        "vice-early-direction "+direction,
                        direction
                    ));

                    panel.append(row);
                }

            } else {

                panel.append(node(
                    "p","inspector-muted",
                    "No early balance changes retained "+
                    "in the available sample."
                ));
            }

            panel.append(node(
                "p","inspector-muted",
                data.window_elapsed
                    ? "Five-minute observation window elapsed."
                    : "Observation window still in progress."
            ));

            panel.append(node(
                "p","inspector-muted",
                "Early participation does not establish "+
                "sniping, buying, insider activity or bundling. "+
                "Events sharing a block timestamp may not "+
                "be in exact execution order."
            ));

            panel.hidden = false;

        } catch {

            panel.remove();

        } finally {

            if (panel.hidden) panel.remove();
        }
    }

    window.SanctionEarlyIntelligence = {mount};

})();
