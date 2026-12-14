(() => {
    "use strict";

    const NS = "http://www.w3.org/2000/svg";

    const valid = value =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value || "");

    function node(tag, cls, value) {

        const el = document.createElement(tag);

        if (cls) el.className = cls;
        if (value != null) el.textContent = value;

        return el;
    }

    function shape(tag, attrs, value) {

        const el = document.createElementNS(NS,tag);

        for (const [key,val] of Object.entries(attrs)) {
            el.setAttribute(key,String(val));
        }

        if (value != null) el.textContent = value;

        return el;
    }

    function short(address) {

        return address.slice(0,6)+"..."+
            address.slice(-4);
    }

    function draw(output,data) {

        output.replaceChildren();

        const relationships = (
            data.repeated_relationships || []
        ).filter(r =>
            valid(r.wallet_a) &&
            valid(r.wallet_b) &&
            Number.isFinite(Number(r.shared_transactions)) &&
            Number(r.shared_transactions) >= 2
        );

        const stats = node(
            "div","vice-network-stats"
        );

        for (const [label,value] of [
            ["Observed wallets",data.observed_wallets],
            ["Observed transactions",data.observed_transactions],
            ["Reported relationships",relationships.length]
        ]) {

            const item = node(
                "div","vice-network-stat"
            );

            item.append(node("small","",label));
            item.append(node("strong","",value ?? "Unknown"));

            stats.append(item);
        }

        output.append(stats);

        if (!relationships.length) {

            output.append(node(
                "p","inspector-muted",
                "No repeated relationships detected in "+
                "the available sample. This does not "+
                "rule out undiscovered relationships."
            ));

            return;
        }

        const edges = relationships.slice(0,12);

        const addresses = [...new Set(
            edges.flatMap(r => [
                r.wallet_a,r.wallet_b
            ])
        )];

        const svg = shape("svg",{
            viewBox:"0 0 700 440",
            role:"img",
            "aria-label":"Observed wallet relationship network"
        });

        const positions = new Map();

        addresses.forEach((address,i) => {

            const angle =
                i/addresses.length*Math.PI*2-Math.PI/2;

            positions.set(address,{
                x:350+Math.cos(angle)*270,
                y:220+Math.sin(angle)*160
            });
        });

        for (const edge of edges) {

            const a = positions.get(edge.wallet_a);
            const b = positions.get(edge.wallet_b);

            const line = shape("line",{

                x1:a.x,y1:a.y,
                x2:b.x,y2:b.y,

                stroke:"#a855f7",

                "stroke-width":Math.min(
                    7,1+Number(edge.shared_transactions)*.4
                ),

                opacity:.65
            });

            line.append(shape("title",{},
                edge.shared_transactions+
                " shared observed transactions"
            ));

            svg.append(line);
        }

        const detail = node(
            "p","vice-network-detail",
            "Select a wallet node to reveal its address."
        );

        addresses.forEach(address => {

            const p = positions.get(address);

            const group = shape("g",{
                tabindex:0,
                role:"button",
                "aria-label":"Show wallet "+address,
                cursor:"pointer"
            });

            group.append(shape("circle",{
                cx:p.x,cy:p.y,r:22,
                fill:"#a855f7",opacity:.10
            }));

            group.append(shape("circle",{
                cx:p.x,cy:p.y,r:16,
                fill:"#281b3e",
                stroke:"#c49af5",
                "stroke-width":1.5
            }));

            group.append(shape("text",{
                x:p.x,y:p.y+30,
                "text-anchor":"middle",
                "font-size":10,
                fill:"#d4b9ef"
            },short(address)));

            group.append(shape("title",{},address));

            const reveal = () => {
                detail.textContent = address;
            };

            group.addEventListener("click",reveal);

            group.addEventListener("keydown",event => {

                if (event.key==="Enter" ||
                    event.key===" ") {

                    event.preventDefault();
                    reveal();
                }
            });

            svg.append(group);
        });

        output.append(svg,detail);

        const list = node(
            "div","vice-network-relationships"
        );

        for (const edge of edges) {

            const row = node(
                "div","vice-network-row"
            );

            row.append(node(
                "span","",
                short(edge.wallet_a)+" ↔ "+
                short(edge.wallet_b)
            ));

            row.append(node(
                "strong","",
                edge.shared_transactions+
                " shared transactions"
            ));

            list.append(row);
        }

        output.append(list);

        output.append(node(
            "p","inspector-muted",
            "Shared liquidity pools and ordinary transfers "+
            "can produce these relationships. "+
            "Coordination, insider activity and "+
            "common ownership are not verified."
        ));
    }

    function mount(content,address) {

        if (!valid(address)) return;

        if (content.querySelector(
            ".vice-network-panel"
        )) return;

        const panel = node(
            "section",
            "inspector-card vice-network-panel"
        );

        panel.append(node(
            "h3","","Wallet Relationship Intelligence"
        ));

        panel.append(node(
            "p","inspector-muted",
            "Repeated transaction relationships "+
            "within the sampled observation window."
        ));

        const button = node(
            "button",
            "vice-wallet-analyze",
            "Analyze observed relationships"
        );

        button.type = "button";

        const output = node(
            "div","vice-network-output"
        );

        button.onclick = async () => {

            if (button.disabled) return;

            button.disabled = true;

            output.textContent =
                "Analyzing recorded observations...";

            try {

                const response = await fetch(
                    "/api/relationships/"+
                    encodeURIComponent(address),
                    {
                        cache:"no-store",
                        signal:AbortSignal.timeout(8000)
                    }
                );

                if (!response.ok) {
                    throw new Error("Analysis unavailable");
                }

                const data = await response.json();

                if (panel.isConnected) draw(output,data);

            } catch {

                if (panel.isConnected) {
                    output.textContent =
                        "Relationship analysis temporarily unavailable.";
                }

            } finally {

                button.disabled = false;
            }
        };

        panel.append(button,output);

        const anchor = content.querySelector(
            ".vice-owner-intelligence"
        );

        if (anchor) anchor.after(panel);
        else content.append(panel);
    }

    window.SanctionWalletNetwork = {mount};

})();
