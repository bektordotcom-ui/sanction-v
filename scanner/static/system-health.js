(() => {
    "use strict";

    const dialog = document.getElementById(
        "system-dialog"
    );

    if (!dialog) return;

    const panel = document.createElement("section");

    panel.className = "vice-health-panel";

    dialog.append(panel);

    let busy = false;
    let timer = null;

    function node(tag, cls, value) {

        const el = document.createElement(tag);

        if (cls) el.className = cls;
        if (value != null) el.textContent = value;

        return el;
    }

    function duration(value) {

        if (value == null) return "Unknown";

        const n = Math.max(0,Math.floor(value));

        if (n < 60) return n+"s";
        if (n < 3600) return Math.floor(n/60)+"m";

        return (n/3600).toFixed(1)+"h";
    }

    function paint(data) {

        panel.replaceChildren();

        panel.append(node(
            "h3","","SANCTION System Diagnostics"
        ));

        const grid = node(
            "div","vice-health-grid"
        );

        const q = data.queue || {};

        const measurements = [
            ["Backend","Responding"],
            ["Market observation age",
                duration(data.market_observation_age)],
            ["Blockchain observation age",
                duration(data.blockchain_observation_age)],
            ["Monitor uptime",
                duration(data.monitor_uptime_seconds)],
            ["Pending events",
                `${q.pending ?? "?"} / ${q.capacity ?? "?"}`],
            ["Duplicate events",q.duplicates],
            ["Dropped events",q.dropped],
            ["Expired events",q.expired],
            ["Sampling exclusions",q.sampled_out],
            ["Retained balance changes",
                data.retained_balance_changes]
        ];

        for (const [label,value] of measurements) {

            const tile = node(
                "div","vice-health-tile"
            );

            tile.append(node("small","",label));
            tile.append(node(
                "strong","",value ?? "Unknown"
            ));

            grid.append(tile);
        }

        panel.append(grid);

        panel.append(node(
            "h4","","Provider diagnostics"
        ));

        for (const [name,state] of Object.entries(
            data.providers || {}
        )) {

            const row = node(
                "div","vice-health-provider"
            );

            row.append(node("span","",name));

            const blocked =
                Number(state.cooldown_seconds) > 0;

            row.append(node(
                "strong",
                blocked ? "cooldown" : "ready",
                blocked
                    ? "Cooldown: "+
                        Math.ceil(state.cooldown_seconds)+"s"
                    : "No active cooldown"
            ));

            panel.append(row);
        }

        panel.append(node(
            "h4","","Blockchain queue utilization"
        ));

        const utilization = q.capacity > 0
            ? Math.min(100,q.pending/q.capacity*100)
            : 0;

        const track = node(
            "div","vice-health-track"
        );

        const bar = node(
            "div","vice-health-bar"
        );

        bar.style.width = utilization+"%";

        track.append(bar);
        panel.append(track);

        panel.append(node(
            "p","inspector-muted",
            utilization.toFixed(1)+"% queue utilization."
        ));

        panel.append(node(
            "p","inspector-muted",
            "No active cooldown does not guarantee provider "+
            "connectivity. Blockchain observations are sampled."
        ));
    }

    async function refresh() {

        if (busy || !dialog.open || document.hidden)
            return;

        busy = true;

        try {

            const response = await fetch(
                "/api/system/health",
                {
                    cache:"no-store",
                    signal:AbortSignal.timeout(8000)
                }
            );

            if (!response.ok)
                throw new Error("Unavailable");

            const data = await response.json();

            if (dialog.open) paint(data);

        } catch {

            if (dialog.open) {

                panel.textContent =
                    "System diagnostics temporarily unavailable.";
            }

        } finally {

            busy = false;
        }
    }

    function synchronize() {

        clearInterval(timer);

        if (dialog.open && !document.hidden) {

            refresh();

            timer = setInterval(refresh,5000);
        }
    }

    new MutationObserver(synchronize).observe(
        dialog,
        {
            attributes:true,
            attributeFilter:["open"]
        }
    );

    document.addEventListener(
        "visibilitychange",synchronize
    );

    synchronize();

})();
