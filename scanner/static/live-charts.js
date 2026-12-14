(() => {
    "use strict";

    function drawChart(canvas, points, key) {
        const ctx = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;

        ctx.clearRect(0, 0, w, h);

        const data = points.filter(p =>
            p[key] != null &&
            Number.isFinite(Number(p[key])) &&
            Number.isFinite(Number(p.time))
        ).sort((a, b) => a.time - b.time);

        if (data.length < 2) {
            ctx.fillStyle = "#8993a5";
            ctx.font = "13px sans-serif";
            ctx.fillText("Not enough recorded data yet", 20, h / 2);
            return;
        }

        const values = data.map(p => Number(p[key]));
        const min = Math.min(...values);
        const max = Math.max(...values);
        const range = max - min || Math.abs(max) || 1;
        const start = data[0].time;
        const duration = data[data.length - 1].time - start || 1;
        const pad = 20;

        ctx.strokeStyle = "#293343";
        ctx.lineWidth = 1;

        for (let i = 0; i <= 4; i++) {
            const y = pad + i * (h - pad * 2) / 4;
            ctx.beginPath();
            ctx.moveTo(pad, y);
            ctx.lineTo(w - pad, y);
            ctx.stroke();
        }

        ctx.strokeStyle = key === "price"
            ? "#45d6a0" : "#6495ed";

        ctx.lineWidth = 2;
        ctx.beginPath();

        data.forEach((point, i) => {
            const x = pad +
                (point.time - start) / duration * (w - pad * 2);

            const y = h - pad -
                (Number(point[key]) - min) / range * (h - pad * 2);

            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });

        ctx.stroke();
    }

    window.SanctionLiveCharts = { drawChart };
})();


async function attachLiveResearch(content, address) {
    const chart = document.createElement("section");
    const wallets = document.createElement("section");

    for (const panel of [chart, wallets]) {
        panel.className = "inspector-card";
        panel.style.cssText =
            "display:none;min-height:0!important;" +
            "height:auto!important;padding:12px;margin:8px 0";
    }

    chart.innerHTML = `
        <h3 style="margin:0 0 8px">Price history</h3>
        <canvas width="900" height="240"
            style="display:block;width:100%;height:180px">
        </canvas>
        <p class="inspector-muted" style="margin:4px 0">
            Recorded USD price observations
        </p>
    `;

    wallets.innerHTML = `
        <h3 style="margin:0 0 8px">Wallet activity</h3>
        <div class="live-statistics"></div>
        <div class="live-transactions"></div>
    `;

    content.prepend(chart);
    content.append(wallets);

    const mint = encodeURIComponent(address);

    async function get(path) {
        const response = await fetch(path, {
            cache: "no-store",
            signal: AbortSignal.timeout(8000)
        });

        if (!response.ok) {
            throw new Error("HTTP " + response.status);
        }

        return response.json();
    }

    async function refresh() {
        if (!chart.isConnected) return;

        const [priceResult, activityResult] =
            await Promise.allSettled([
                get("/api/live/chart/" + mint),
                get("/api/live/activity/" + mint)
            ]);

        if (!chart.isConnected) return;

        try {
            const points = (
                priceResult.value?.points || []
            ).map(p => ({
                time: Number(p.time ?? p.ts),
                price: p.price == null
                    ? null : Number(p.price)
            })).filter(p =>
                Number.isFinite(p.time) &&
                Number.isFinite(p.price) &&
                p.price > 0
            );

            if (points.length >= 2) {
                const canvas = chart.querySelector("canvas");

                window.SanctionLiveCharts.drawChart(
                    canvas, points, "price"
                );

                chart.style.display = "block";
            } else {
                chart.style.display = "none";
            }

        } catch (error) {
            chart.style.display = "none";
            console.warn("SANCTION chart:", error);
        }

        try {
            const activity = activityResult.value || {};
            const stats = activity.statistics || {};
            const txs = Array.isArray(activity.transactions)
                ? activity.transactions : [];

            const entries = [
                ["Observed wallets", stats.observed_wallets],
                ["Transactions", stats.observed_transactions],
                ["Received", stats.received_events],
                ["Sent", stats.sent_events]
            ].filter(([label, value]) => value != null);

            const hasActivity =
                txs.length > 0 ||
                entries.some(([label, value]) =>
                    Number(value) > 0
                );

            wallets.style.display =
                hasActivity ? "block" : "none";

            wallets.querySelector(
                ".live-statistics"
            ).textContent = entries.map(
                ([label, value]) => label + ": " + value
            ).join(" | ");

            const list = wallets.querySelector(
                ".live-transactions"
            );

            list.replaceChildren();

            for (const tx of txs.slice(0, 5)) {
                const row = document.createElement("p");

                row.className = "inspector-muted";
                row.style.margin = "4px 0";

                row.textContent = [
                    tx.wallet
                        ? String(tx.wallet).slice(0, 8) + "..."
                        : null,
                    tx.activity,
                    tx.token_change == null
                        ? null
                        : Number(tx.token_change).toLocaleString()
                ].filter(v => v != null).join(" | ");

                list.append(row);
            }

            if (hasActivity) {
                const note = document.createElement("p");
                note.className = "inspector-muted";
                note.style.margin = "4px 0";
                note.textContent =
                    "Sampled activity, not complete wallet history.";
                list.append(note);
            }

        } catch (error) {
            wallets.style.display = "none";
            console.warn("SANCTION wallets:", error);
        }

        if (chart.isConnected) {
            setTimeout(refresh, 1000);
        }
    }

    refresh();
}
