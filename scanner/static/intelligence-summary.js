
(() => {
    "use strict";

    function node(tag, cls, value) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (value != null) el.textContent = value;
        return el;
    }

    function mount(content) {

        content.querySelector(
            ".vice-intelligence-summary"
        )?.remove();

        const findings = [];

        for (const block of content.querySelectorAll(
            ".vice-risk-block"
        )) {

            const status = block.querySelector(
                ".vice-risk-status"
            );

            const row = block.querySelector(
                ".vice-snapshot-row"
            );

            const label = block.querySelector(
                ".vice-stat-label"
            ) || row?.firstElementChild;

            const explanation = block.querySelector(
                ".vice-risk-explanation"
            ) || block.querySelector("p");

            if (!status || !label || !explanation)
                continue;

            const level = [
                "high","warning","positive","unknown"
            ].find(c => status.classList.contains(c));

            if (!level) continue;

            findings.push({
                label:label.textContent.trim(),
                value:row?.querySelector("strong")
                    ?.textContent.trim() || "",
                explanation:explanation.textContent.trim(),
                level
            });
        }

        if (!findings.length) return;

        const panel = node(
            "section",
            "inspector-card vice-intelligence-summary"
        );

        panel.append(node(
            "h3","","SANCTION Intelligence"
        ));

        panel.append(node(
            "p","vice-summary-eyebrow",
            "AUTOMATED EVIDENCE SUMMARY"
        ));

        function group(title,kind,items) {

            if (!items.length) return;

            const section = node(
                "div","vice-summary-group "+kind
            );

            section.append(node("h4","",title));

            const seen = new Set();

            for (const item of items) {

                if (seen.has(item.label)) continue;

                seen.add(item.label);

                const row = node(
                    "div","vice-summary-finding"
                );

                row.append(node(
                    "strong","",
                    item.label +
                    (item.value ? ": "+item.value : "")
                ));

                row.append(node(
                    "p","",item.explanation
                ));

                section.append(row);
            }

            panel.append(section);
        }

        const concerns = findings.filter(f =>
            ["high","warning"].includes(f.level)
        ).sort((a,b) =>
            Number(b.level === "high") -
            Number(a.level === "high")
        );

        group(
            "Key concerns",
            "concerns",
            concerns.slice(0,4)
        );

        const liquidity = concerns.filter(f =>
            /^liquidity$/i.test(f.label)
        );

        const concentration = concerns.filter(f =>
            /owner|holder|top 10|top reported/i.test(f.label)
        );

        const creator = concerns.filter(f =>
            /developer|creator/i.test(f.label)
        );

        const relativeLiquidity = concerns.filter(f =>
            /liquidity.*(?:cap|valuation)/i.test(f.label)
        );

        const insiders = concerns.filter(f =>
            /insider/i.test(f.label)
        );

        const combined = [];

        function combine(title,a,b,explanation) {

            if (!a.length || !b.length) return;

            const evidence = [...new Set(
                [...a,...b].map(f =>
                    f.label+(f.value ? ": "+f.value : "")
                )
            )];

            if (evidence.length < 2) return;

            combined.push({
                label:title,
                explanation:explanation+
                    " Observed evidence: "+
                    evidence.join("; ")+"."
            });
        }

        combine(
            "Concentrated selling exposure",
            liquidity,concentration,
            "Limited liquidity and concentrated ownership "+
            "could amplify the impact of large sales."
        );

        combine(
            "Limited market depth",
            liquidity,relativeLiquidity,
            "Market capitalization does not represent "+
            "cash available for sales or withdrawals."
        );

        combine(
            "Creator ownership exposure",
            liquidity,creator,
            "Concentrated creator holdings and limited "+
            "liquidity could amplify large balance changes."
        );

        combine(
            "Reported insider exposure",
            liquidity,insiders,
            "Reported insider holdings may be incomplete "+
            "and do not establish coordination."
        );

        combine(
            "Overlapping ownership",
            creator,concentration,
            "Creator and large-holder balances may overlap. "+
            "These percentages must not be added together."
        );

        group(
            "Combined risk intelligence",
            "combined",
            combined
        );

        group(
            "Lower observed concerns",
            "positive",
            findings.filter(f =>
                f.level === "positive"
            ).slice(0,3)
        );

        group(
            "Unverified information",
            "unknown",
            findings.filter(f =>
                f.level === "unknown"
            ).slice(0,3)
        );

        panel.append(node(
            "p","inspector-muted",
            "Rule-based interpretation of available evidence. "+
            "Missing warnings do not establish safety. "+
            "This is not a price prediction."
        ));

        const anchor =
            content.querySelector(".vice-priority-concerns") ||
            content.querySelector(".sv-inspector-history");

        if (anchor) anchor.after(panel);
        else content.prepend(panel);
    }

    window.SanctionIntelligenceSummary = {mount};

})();
