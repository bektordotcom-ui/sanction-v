(() => {
    const dialog = document.querySelector('#token-dialog');
    const details = document.querySelector('#token-details');

    let report = null;
    let activeTab = 'Overview';
    let requestId = 0;

    const safe = value => String(value ?? '').replace(
        /[&<>"']/g,
        c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[c]
    );

    const money = value => {
        if (value == null || !Number.isFinite(Number(value)))
            return 'Unavailable';

        return '$' + Number(value).toLocaleString('en-US', {
            maximumFractionDigits: 2
        });
    };

    
const explanations = {
    "Price": "The reported price of one token.",
    "Market cap / FDV": "Estimated token valuation. This is not the amount of money invested.",
    "Liquidity": "Reported funds available in the trading pool.",
    "5m volume": "The value traded over the last five minutes.",
    "1h volume": "The value traded during the last hour.",
    "24h volume": "The value traded during the last day.",
    "5m buys": "Number of buy transactions in five minutes.",
    "5m sells": "Number of sell transactions in five minutes.",
    "5m change": "How much the reported price changed in five minutes.",
    "1h change": "How much the reported price changed in one hour.",
    "Pool age": "How long this trading pool has existed, not necessarily the token itself.",
    "Exchange": "The decentralized exchange reporting this market."
};

const technicalMetrics = new Set([
    "1m change",
    "15m change",
    "1h volume",
    "24h volume",
    "1h buys",
    "1h sells",
    "Raw supply",
    "Decimals"
]);

const metric = (label, value) => `
    <div class="inspector-card ${technicalMetrics.has(label)
        ? "vice-technical" : ""}">

        <div class="inspector-label">
            ${safe(label)}
        </div>

        <div class="inspector-value">
            ${safe(value)}
        </div>

        ${explanations[label] ? `
            <div class="vice-explanation">
                ${safe(explanations[label])}
            </div>
        ` : ""}

    </div>
`;



function quickSnapshot() {
    const m = report.market || {};
    const h = report.holders || {};

    const valid = v =>
        v != null && v !== "" &&
        Number.isFinite(Number(v));

    const compact = v => valid(v)
        ? new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: "USD",
            notation: "compact",
            maximumFractionDigits: 2
        }).format(Number(v))
        : null;

    const pct = v => valid(v)
        ? Number(v).toFixed(2) + "%"
        : null;

    const icon = name => `
        <img class="vice-neon-icon"
             src="/static/icons/${name}.svg"
             alt="">
    `;


    
const research = {
    gmgn: [
        "GMGN security documentation",
        "https://docs.gmgn.ai/index/ca-security-checks"
    ],
    wallets: [
        "GMGN wallet research",
        "https://docs.gmgn.ai/index/insider-traders-snipers-first-70-buyers"
    ],
    thresholds: [
        "GMGN screening conventions",
        "https://gmgn.ai/blog/what-to-check-after-finding-a-trending-memecoin/"
    ],
    liquidity: [
        "Uniswap price impact",
        "https://support.uniswap.org/hc/en-us/articles/8671539602317-What-is-price-impact"
    ],
    manipulation: [
        "Chainalysis manipulation research",
        "https://www.chainalysis.com/blog/crypto-market-manipulation-wash-trading-pump-and-dump-2025/"
    ],
    market: [
        "DEX Screener methodology",
        "https://docs.dexscreener.com/token-listing"
    ],
    solana: [
        "Solana token documentation",
        "https://solana.com/developers/docs/tokens"
    ]
};

const rules = {
    "Liquidity": {
        value: m.liquidity,
        caution: 10000,
        critical: 5000,
        lower: true,
        threshold: "Elevated below $10K; high below $5K",
        basis: "SANCTION convention",
        sources: ["liquidity"],
        positive: "Reported liquidity is above the thin-pool threshold. Greater depth can reduce price impact.",
        warning: "Reported pool liquidity is below $10K.",
        high: "Reported pool liquidity is below $5K."
    },

    "Liquidity / market cap": {
        value: valid(m.liquidity) &&
               valid(m.market_cap) &&
               m.market_cap > 0
            ? m.liquidity / m.market_cap * 100
            : null,
        caution: 10,
        critical: 5,
        lower: true,
        threshold: "Elevated below 10%; high below 5%",
        basis: "SANCTION convention",
        sources: ["liquidity", "market"],
        positive: "Reported liquidity is at least 10% of market cap. Absolute liquidity still matters.",
        warning: "Liquidity is below 10% of market cap.",
        high: "Liquidity is below 5% of market cap."
    },

    "Top reported accounts": {
        value: (h.top_holders || []).length
            ? Math.max(...h.top_holders
                .map(t => t.pct)
                .filter(valid)
                .map(Number))
            : null,
        caution: 5,
        critical: 10,
        threshold: "Elevated at 5%; high at 10%",
        basis: "SANCTION convention",
        sources: ["wallets", "manipulation"],
        positive: "No observed account reaches the 5% threshold. Ownership outside this sample remains unknown.",
        warning: "An observed account controls at least 5% of supply.",
        high: "An observed account controls at least 10% of supply."
    },

    "Top 10 observed": {
        value: h.top10_observed_pct,
        caution: 30,
        critical: 50,
        threshold: "Elevated at 30%; high at 50%",
        basis: "GMGN 30%; SANCTION 50%",
        sources: ["gmgn", "manipulation"],
        positive: "Observed concentration is below 30%. Related and unobserved accounts may still exist.",
        warning: "Observed concentration reaches 30%.",
        high: "At least half of supply is concentrated in the reported accounts."
    },

    "Observed developer holdings": {
        value: h.developer_observed_pct,
        caution: 5,
        critical: 10,
        threshold: "Elevated at 5%; high at 10%",
        basis: "SANCTION convention",
        sources: ["wallets", "thresholds"],
        positive: "Observed creator holdings are below 5%. Associated wallets may not be included.",
        warning: "Observed creator holdings reach 5%.",
        high: "Observed creator holdings reach 10%."
    },

    "Observed insider holdings": {
        value: h.insider_observed_pct,
        caution: 5,
        critical: 20,
        threshold: "Elevated at 5%; high at 20%",
        basis: "SANCTION convention informed by GMGN",
        sources: ["wallets", "thresholds"],
        positive: "Observed insider holdings are below the screening threshold. Undetected connections remain possible.",
        warning: "Observed insider holdings reach 5%.",
        high: "Observed insider holdings reach 20%."
    }
};

const contextual = {
    "USD price": [
        "Unit price alone cannot establish token value or risk.",
        ["market"]
    ],
    "Market cap": [
        "Estimated circulating valuation, not available cash.",
        ["market"]
    ],
    "FDV": [
        "Estimated full-supply valuation. A large difference from market cap may indicate dilution exposure.",
        ["market"]
    ],
    "24h volume": [
        "Reported trading activity. There is no universal excessive-volume threshold.",
        ["manipulation"]
    ],
    "1h volume": [
        "Volume can include artificial or automated trading.",
        ["manipulation"]
    ],
    "Pool age": [
        "Newer pools have less historical evidence. Age alone does not establish safety.",
        ["market"]
    ],
    "1h change": [
        "Historical volatility, not a prediction of future prices.",
        ["manipulation"]
    ],
    "1h buys": [
        "Buy transaction counts are not unique buyers.",
        ["manipulation"]
    ],
    "1h sells": [
        "Sell transaction counts are not unique sellers.",
        ["manipulation"]
    ],
    "Total holders": [
        "One entity may control multiple token accounts. No universal holder-count cutoff exists.",
        ["solana", "wallets"]
    ],
    "Average wallet age": [
        "No validated universal wallet-age threshold exists.",
        ["wallets"]
    ],
    "Fresh wallets 1D": [
        "Requires a verified wallet-age definition and denominator.",
        ["thresholds"]
    ],
    "Fresh wallets 7D": [
        "Fresh wallets alone do not prove coordinated activity.",
        ["thresholds"]
    ]
};

function riskFor(label) {
    const rule = rules[label];

    if (!rule) {
        return [
            "Informational",
            "context",
            contextual[label]?.[0] ||
                "Interpret alongside other evidence."
        ];
    }

    if (!valid(rule.value) ||
        Number(rule.value) < 0) {
        return [
            "Unverified",
            "unknown",
            "Insufficient usable evidence."
        ];
    }

    const value = Number(rule.value);

    const high = rule.lower
        ? value < rule.critical
        : value >= rule.critical;

    const warning = rule.lower
        ? value < rule.caution
        : value >= rule.caution;

    if (high) {
        return ["High concern", "high", rule.high];
    }

    if (warning) {
        return ["Elevated concern", "warning", rule.warning];
    }

    if (label === "Top 10 observed" &&
        (h.top_holders || []).length < 10) {
        return [
            "Partial evidence",
            "unknown",
            "Fewer than ten reported accounts are available."
        ];
    }

    return [
        "Lower observed concern",
        "positive",
        rule.positive
    ];
}

function researchFor(label) {
    const rule = rules[label];

    const sources = rule?.sources ||
        contextual[label]?.[1] || [];

    return `
        <div class="vice-research-reference">

            ${rule ? `
                <span>${safe(rule.threshold)}</span>
                <span>${safe(rule.basis)}</span>
            ` : ""}

            <div>
                ${sources.map(key => {
                    const source = research[key];

                    return source ? `
                        <a href="${safe(source[1])}"
                           target="_blank"
                           rel="noopener noreferrer">
                            ${safe(source[0])} ↗
                        </a>
                    ` : "";
                }).join("")}
            </div>

        </div>
    `;
}

const consequences = {
    "USD price":
        "Misleading impressions of affordability and potential returns.",

    "Market cap":
        "Inflated perceptions of project value and difficulty realizing the quoted valuation.",

    "FDV":
        "Misleading valuations or dilution if additional supply enters circulation.",

    "Liquidity":
        "Severe price slippage, difficulty selling and sharp price changes from relatively small transactions.",

    "Liquidity / market cap":
        "Disproportionately large price declines when holders attempt to sell.",

    "24h volume":
        "Artificial impressions of popularity if volume is generated through wash trading.",

    "1h volume":
        "Misleading demand signals and sudden activity declines when automated trading stops.",

    "Pool age":
        "Greater uncertainty about project history, reliability and historical price behavior.",

    "1h change":
        "Rapid losses, unstable valuations and unpredictable short-term price movements.",

    "1h buys":
        "Misleading impressions of demand when purchases originate from repeated or coordinated accounts.",

    "1h sells":
        "Downward price pressure when selling exceeds available buying demand and liquidity.",

    "Top reported accounts":
        "Large price declines if concentrated holders sell substantial portions of their supply.",

    "Top 10 observed":
        "Greater exposure to concentrated sell-offs, coordinated manipulation and abrupt price declines.",

    "Total holders":
        "False impressions of community size when one entity controls multiple accounts.",

    "Observed insider holdings":
        "Potential coordinated selling, information advantages and unequal distribution of supply.",

    "Observed developer holdings":
        "Large creator sell-offs and substantial losses for other holders.",

    "Average wallet age":
        "Misleading conclusions about organic participation if wallet age is interpreted without context.",

    "Fresh wallets 1D":
        "Possible artificial growth in holder counts or coordinated activity.",

    "Fresh wallets 7D":
        "Possible misleading adoption statistics when related wallets are counted independently.",

    "Bundled purchases":
        "Concealed ownership concentration and potential coordinated sell-offs.",

    "Sniper wallets":
        "Concentrated early ownership and abrupt selling pressure."
};



const row = (name, label, value) => {
    const [status, level, explanation] = riskFor(label);

    return `
        <div class="vice-risk-block">

            <div class="vice-snapshot-row">
                <span class="vice-stat-label">
                    ${icon(name)}
                    ${safe(label)}
                </span>
                <strong>${safe(value)}</strong>
            </div>

            <div class="vice-risk-status ${level}">
                ${safe(status)}
            </div>

            <p class="vice-risk-explanation">
                ${safe(explanation)}
            </p>

            ${consequences[label] &&
              ["warning","high"].includes(level) ? `
                <div class="vice-risk-impact">
                    <span>Potential consequences</span>
                    <p>${safe(consequences[label])}</p>
                </div>
            ` : ""}

            

        </div>
    `;
};

const rows = [
        ["price", "USD price",
            valid(m.price) ? "$" + m.price : null],

        ["fdv", "Market cap", compact(m.market_cap)],

        ["fdv", "FDV", compact(m.fdv)],

        ["liquidity", "Liquidity", compact(m.liquidity)],

        ["liquidity", "Liquidity / market cap",
            valid(m.liquidity) &&
            valid(m.market_cap) &&
            m.market_cap > 0
                ? pct(m.liquidity / m.market_cap * 100)
                : null],


        ["volume", "24h volume", compact(m.vol_h24)],

        ["age", "Pool age",
            valid(m.age_h)
                ? m.age_h < 1
                    ? Math.round(m.age_h * 60) + "m"
                    : Number(m.age_h).toFixed(1) + "h"
                : null],

        ["volume", "1h volume", compact(m.vol_h1)],

        ["radar", "1h change", pct(m.chg_h1)],

        ["buy", "1h buys",
            valid(m.buys_h1) ? m.buys_h1 : null],

        ["sell", "1h sells",
            valid(m.sells_h1) ? m.sells_h1 : null]

    ].filter(r => r[2] != null);

    const top = (h.top_holders || [])
        .filter(t => valid(t.pct))
        .slice(0, 5)
        .map(t => Number(t.pct).toFixed(1) + "%")
        .join(" · ");

    const holderRows = [
        ["holders", "Top reported accounts", top || null],

        ["bundle", "Top 10 observed",
            pct(h.top10_observed_pct)],

        ["holders", "Total holders", h.total_holders],

        ["insiders", "Observed insider holdings",
            pct(h.insider_observed_pct)],

        ["developer", "Observed developer holdings",
            pct(h.developer_observed_pct)],

        ["age", "Average wallet age",
            h.average_wallet_age],

        ["fresh", "Fresh wallets 1D",
            pct(h.fresh_wallets_1d_pct)],

        ["fresh", "Fresh wallets 7D",
            pct(h.fresh_wallets_7d_pct)]

    ].filter(r => r[2] != null && r[2] !== "");

    const address = report.address;

    const validAddress = a =>
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a || "");

    const links = [];

    if (validAddress(m.pair_address)) {
        links.push(["volume", "DEX",
            "https://dexscreener.com/solana/" + m.pair_address]);
    }

    if (validAddress(address)) {
        links.push(["evidence", "Solscan",
            "https://solscan.io/token/" + address]);
    }

    for (const link of report.project_links || []) {
        try {
            const url = new URL(link.url);

            if (url.protocol === "https:" &&
                !url.username && !url.password) {
                links.push([
                    "website",
                    link.label || "Project link",
                    url.href
                ]);
            }
        } catch {}
    }

    return `
        <section class="vice-snapshot">

            <div class="section-label">
                SANCTION INTELLIGENCE
            </div>

            <h3>Quick intelligence snapshot</h3>

            <div class="vice-snapshot-chain">
                ◎ Solana ${m.dex ? "@ " + safe(m.dex) : ""}
            </div>

            ${m.data_available === true ||
              report.market_available === true
                ? rows.map(r => row(...r)).join("")
                : '<p class="inspector-muted">Market data unavailable.</p>'}

            ${holderRows.length ? `
                <h4>Holder intelligence</h4>

                ${holderRows.map(r => row(...r)).join("")}

                <p class="inspector-muted">
                    Reported holder data may be incomplete.
                </p>
            ` : ""}

            ${links.length ? `
                <h4>Research shortcuts</h4>

                <div class="vice-snapshot-links">
                    ${links.map(([name,label,url]) => `
                        <a href="${safe(url)}"
                           target="_blank"
                           rel="noopener noreferrer">

                            ${icon(name)}
                            ${safe(label)}

                        </a>
                    `).join("")}
                </div>

                <p class="inspector-muted">
                    Project links are not independently verified.
                </p>
            ` : ""}

        </section>
    `;
}

function overview() {
    const m = report.market || {};
    const checks = report.security?.checks || [];
    const known = checks.filter(c => c.status !== "unknown");

    const values = [
        ["Price", m.price != null ? "$" + m.price : null],
        ["Market cap / FDV", m.market_cap == null ? null : money(m.market_cap)],
        ["Liquidity", m.liquidity == null ? null : money(m.liquidity)],
        ["5m volume", m.vol_m5 == null ? null : money(m.vol_m5)],
        ["1h volume", m.vol_h1 == null ? null : money(m.vol_h1)],
        ["24h volume", m.vol_h24 == null ? null : money(m.vol_h24)],
        ["5m buys", m.buys_m5],
        ["5m sells", m.sells_m5],
        ["1h buys", m.buys_h1],
        ["1h sells", m.sells_h1],
        ["1m change", m.chg_1m == null ? null : m.chg_1m + "%"],
        ["5m change", m.chg_m5 == null ? null : m.chg_m5 + "%"],
        ["15m change", m.chg_15m == null ? null : m.chg_15m + "%"],
        ["1h change", m.chg_h1 == null ? null : m.chg_h1 + "%"],
        ["Pool age", m.age_h == null ? null :
            Math.round(m.age_h * 60) + " min"],
        ["Exchange", m.dex],
        ["Raw supply", report.onchain?.supply],
        ["Decimals", report.onchain?.decimals]
    ].filter(([label, value]) =>
        value != null &&
        value !== "" &&
        value !== "Unavailable"
    );

    const order = {critical: 0, warning: 1, passed: 2};

    known.sort((a,b) =>
        (order[a.status] ?? 3) - (order[b.status] ?? 3)
    );

    const n = report.narrative || {};
    const unknown = checks.filter(
        c => c.status === "unknown"
    ).length;

    return `
        <style>
            .sv-inspector-history:not(:has(svg)) {
                display: none !important;
            }

            .sv-inspector-history {
                padding: 12px;
                margin-bottom: 10px;
                min-height: 0 !important;
            }

            .sv-inspector-history svg {
                width: 100%;
                height: 230px;
                display: block;
            }

            .security-check {
                padding: 10px 12px !important;
                min-height: 0 !important;
                margin-bottom: 5px !important;
            }

            .security-check p {
                margin: 3px 0 !important;
                font-size: 13px;
            }
        </style>

        <section class="inspector-card sv-inspector-history">
            <h3>Price chart</h3>
            ${window.SanctionInteractiveChart?.render({
                ...m,
                address: report.address
            }) || ""}
        </section>
${quickSnapshot()}

        <div class="inspector-card">
            <h3>Token summary</h3>
            <p>${safe(n.description ||
                "Project information not verified.")}</p>
        </div>

        ${values.length ? "<h3>Market information</h3>" : ""}

        ${values.length ? `
        <div class="inspector-grid">
            ${values.map(([label,value]) =>
                metric(label,value)).join("")}
        </div>` : ""}

        

        <h3>Security & holder intelligence</h3>

        ${known.map(c => `
            <div class="security-check">
                <div class="security-check-content">
                    <strong>${safe(c.name)}</strong>
                    <p>${safe(c.value)}</p>
                    <p>${safe(c.explanation)}</p>
                </div>
                <span class="security-status ${safe(c.status)}">
                    ${safe(c.status)}
                </span>
            </div>
        `).join("")}

        ${!known.length ?
            '<p class="inspector-muted">Security not verified.</p>'
            : ''}

        ${unknown ? `
            <details>
                <summary>${unknown} unverified security checks</summary>
                ${checks.filter(c => c.status === "unknown")
                    .map(c => `
                        <p>${safe(c.name)}: ${safe(c.explanation)}</p>
                    `).join("")}
            </details>
        ` : ''}

        <p class="inspector-muted">
            Available checks do not guarantee token safety.
        </p>

        <div class="sv-deep-links">
            ${m.data_available ? `
            <details style="margin:8px 0">
                <summary>Market history</summary>
                <div style="display:grid;
                    grid-template-columns:repeat(2,minmax(0,1fr));
                    gap:8px;padding:10px 0">

                    ${[
                        ["1m change", m.chg_1m],
                        ["5m change", m.chg_m5],
                        ["15m change", m.chg_15m],
                        ["1h change", m.chg_h1]
                    ].filter(([label,value]) =>
                        value != null
                    ).map(([label,value]) =>
                        metric(label, Number(value).toFixed(2) + "%")
                    ).join("")}

                </div>
                <p class="inspector-muted">
                    Recorded price history is displayed
                    in the Overview chart when available.
                </p>
            </details>` : ""}
            <details style="margin:8px 0">
                <summary>Evidence & data sources</summary>
                <p class="inspector-muted">
                    Sources used in this report:
                </p>
                ${m.data_available ? "<p>DEX Screener: market data</p>" : ""}
                ${known.length ? "<p>Security checks: available evidence</p>" : ""}
                ${report.wallet_activity?.observed_transactions > 0
                    ? "<p>Solana RPC: sampled blockchain activity</p>" : ""}
                ${(report.errors || []).map(e =>
                    `<p>${safe(e)}</p>`).join("")}
            </details>
        </div>
    `;
}

function overviewWithoutClassification()
 {
        const m = report.market;
        let chart = '';

        if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(m.pair_address || '')) {
            const url = 'https://dexscreener.com/solana/' + m.pair_address;

            chart = `
                <iframe
                    class="inspector-chart"
                    title="DEX Screener market chart"
                    src="${url}?embed=1&theme=dark&trades=0&info=0"
                    referrerpolicy="no-referrer"
                    loading="lazy">
                </iframe>
                <a class="inspector-source"
                   href="${url}"
                   target="_blank"
                   rel="noopener noreferrer">
                    Open chart on DEX Screener ↗
                </a>
            `;
        }

        return `
            <div class="inspector-grid">
                ${metric('Price', m.price == null
                    ? 'Unavailable' : '$' + m.price)}
                ${metric('Market Cap / FDV', money(m.market_cap))}
                ${metric('Liquidity', money(m.liquidity))}
                ${metric('5M Volume', money(m.vol_m5))}
                ${metric('1H Volume', money(m.vol_h1))}
                ${metric('24H Volume', money(m.vol_h24))}
                ${metric('5M Buys', m.buys_m5 ?? 'Unavailable')}
                ${metric('5M Sells', m.sells_m5 ?? 'Unavailable')}
                ${metric('5M Change', m.chg_m5 == null
                    ? 'Unavailable' : m.chg_m5 + '%')}
            </div>
            ${chart || '<p>Chart unavailable.</p>'}
        `;
    }

    function security() {
        const s = report.security;

        const order = {
            critical: 0,
            warning: 1,
            unknown: 2,
            passed: 3
        };

        const checks = [...s.checks].sort(
            (a, b) => order[a.status] - order[b.status]
        );

        return `
            <div class="inspector-grid">
                ${metric('Critical', s.summary.critical)}
                ${metric('Warnings', s.summary.warning)}
                ${metric('Passed', s.summary.passed)}
                ${metric('Unknown', s.summary.unknown)}
            </div>

            <p class="inspector-muted">
                Passed checks do not guarantee token safety.
                Unknown checks have insufficient evidence.
            </p>

            ${checks.map(c => `
                <div class="security-check">
                    <div class="security-check-content">
                        <strong>${safe(c.name)}</strong>
                        <p>${safe(c.value)}</p>
                        <p>${safe(c.explanation)}</p>
                    </div>
                    <span class="security-status ${safe(c.status)}">
                        ${safe(c.status)}
                    </span>
                </div>
            `).join('')}
        `;
    }

    
function narrative() {

    const independent = window.SanctionResearch;

    return (independent ? independent.panel(report) : "") + narrativeWithoutResearch() + (window.SanctionClassification?.panel(report.address,report.market?.symbol)||"");
}

function narrativeWithoutResearch()
 {
        const n = report.narrative;

        const section = (title, content, status) => `
            <div class="narrative-section">
                <h3>${safe(title)}</h3>
                <p>${safe(content)}</p>
                <span class="inspector-muted">
                    ${safe(status)}
                </span>
            </div>
        `;

        const sources = n.sources.filter(s => {
            try {
                return new URL(s.url).protocol === 'https:';
            } catch {
                return false;
            }
        });

        return `
            ${section(
                'What is this coin about?',
                n.description,
                n.description_status
            )}
            ${section(
                'Coin Origin',
                n.origin.text,
                n.origin.status
            )}
            ${section(
                'Core Narrative',
                n.narrative.text,
                n.narrative.status
            )}
            ${section(
                'Cultural Context',
                n.cultural_context.text,
                n.cultural_context.status
            )}
            ${section(
                'Narrative Catalysts',
                n.catalysts.length
                    ? n.catalysts.map(c => typeof c === 'string'
                        ? c : c.text || c.title || '').join(' | ')
                    : 'No independently verified narrative catalysts yet.',
                'Research status: ' + n.research_status
            )}
            ${section(
                'Official Affiliation',
                n.affiliation.text,
                n.affiliation.status
            )}

            <div class="narrative-section">
                <h3>Research Sources</h3>
                ${sources.map(s => `
                    <a class="inspector-source"
                       href="${safe(s.url)}"
                       target="_blank"
                       rel="noopener noreferrer">
                        ${safe(s.label)} ↗
                    </a>
                `).join('') || 'No sources available.'}
                <p class="inspector-muted">
                    Listed links are not independently authenticated.
                </p>
            </div>

            <p class="inspector-muted">${safe(n.disclaimer)}</p>
        `;
    }

    function wallets() {
        const names = [
            'Holder Concentration',
            'Developer Holdings',
            'Insider Network',
            'Sniper Wallets',
            'Bundled Purchases',
            'Developer History'
        ];

        return report.security.checks
            .filter(c => names.includes(c.name))
            .map(c => `
                <div class="inspector-card">
                    <h3>${safe(c.name)}</h3>
                    <div class="inspector-value">
                        ${safe(c.value)}
                    </div>
                    <p class="inspector-muted">
                        ${safe(c.explanation)}
                    </p>
                    <span class="security-status ${safe(c.status)}">
                        ${safe(c.status)}
                    </span>
                </div>
            `).join('');
    }

    function renderTab() {
        const content = details.querySelector('#inspector-content');

        details.querySelectorAll('.inspector-tab').forEach(b => {
            b.classList.toggle('active', b.dataset.tab === activeTab);
        });

        const renderers = {
            Overview: overview,
            Market: overviewWithoutClassification,
            Security: security,
            Narrative: narrative,
            Wallets: wallets
        };

        content.innerHTML = renderers[activeTab]();

        // SANCTION_OWNER_DISPLAY_V1

        (() => {

            if (activeTab !== "Overview") return;

            const o = report.holders?.owner_intelligence;

            if (!o?.available) return;

            const panel = document.createElement("section");

            panel.className =
                "inspector-card vice-owner-intelligence";

            function node(tag, cls, value) {

                const el = document.createElement(tag);

                if (cls) el.className = cls;

                if (value != null) el.textContent = value;

                return el;
            }

            panel.append(node(
                "h3", "", "Owner Intelligence"
            ));

            panel.append(node(
                "p", "inspector-muted",
                "Reported token accounts combined by owner address."
            ));

            function metric(label, value, caution,
                            critical, description,
                            consequence, partial=false) {

                if (value == null ||
                    !Number.isFinite(Number(value))) return;

                const n = Number(value);

                let level = "positive";
                let status = "Lower observed concern";

                if (n >= critical) {

                    level = "high";
                    status = "High concern";

                } else if (n >= caution) {

                    level = "warning";
                    status = "Elevated concern";

                } else if (partial) {

                    level = "unknown";
                    status = "Partial evidence";
                }

                const block = node(
                    "div", "vice-risk-block"
                );

                const row = node(
                    "div", "vice-snapshot-row"
                );

                row.append(node(
                    "span", "vice-stat-label", label
                ));

                row.append(node(
                    "strong", "",
                    n.toFixed(2)+"%"
                ));

                block.append(row);

                block.append(node(
                    "div",
                    "vice-risk-status "+level,
                    status
                ));

                block.append(node(
                    "p",
                    "vice-risk-explanation",
                    description
                ));

                if (["high","warning"].includes(level)) {

                    block.append(node(
                        "p",
                        "vice-risk-explanation",
                        consequence
                    ));

                } else {

                    block.append(node(
                        "p",
                        "vice-risk-explanation",
                        "The observed amount is below the warning "+
                        "threshold. Unobserved ownership remains possible."
                    ));
                }

                panel.append(block);
            }

            metric(
                "Largest observed owner",
                o.largest_observed_owner_pct,
                5, 10,
                "Combined supply percentage held by the largest "+
                "reported owner across its observed token accounts.",
                "Concentrated selling by this owner could "+
                "substantially affect the token price.",
                o.accounts_with_unknown_owner > 0
            );

            metric(
                "Top 10 observed owners",
                o.top10_observed_owners_pct,
                30, 50,
                "Combined ownership among the largest reported "+
                "owner addresses.",
                "Greater ownership concentration increases exposure "+
                "to large or coordinated sell-offs.",
                o.distinct_observed_owners < 10 ||
                o.accounts_with_unknown_owner > 0
            );

            metric(
                "Observed creator ownership",
                o.creator_owner_observed_pct,
                5, 10,
                "Reported holdings associated with the identified "+
                "creator address.",
                "Substantial creator holdings increase exposure "+
                "to concentrated creator selling."
            );

            const stats = [
                [
                    "Distinct observed owners",
                    o.distinct_observed_owners
                ],
                [
                    "Owners with multiple accounts",
                    o.owners_with_multiple_accounts
                ],
                [
                    "Accounts with unknown owners",
                    o.accounts_with_unknown_owner
                ],
                [
                    "Observed supply coverage",
                    o.observed_supply_pct == null
                        ? null
                        : Number(o.observed_supply_pct)
                            .toFixed(2)+"%"
                ]
            ];

            for (const [label,value] of stats) {

                if (value == null) continue;

                const row = node(
                    "div","vice-snapshot-row"
                );

                row.append(node("span","",label));
                row.append(node("strong","",value));

                panel.append(row);
            }

            panel.append(node(
                "p","inspector-muted",
                "Matching owner addresses establish account-level "+
                "relationships, not verified real-world identities."
            ));

            
            // SANCTION_WALLET_HISTORY_V1

            const historyPanel = node(
                "div", "vice-wallet-history"
            );

            historyPanel.append(node(
                "h3", "", "Wallet History Intelligence"
            ));

            historyPanel.append(node(
                "p", "inspector-muted",
                "Examine the observed history of a reported holder."
            ));

            const select = node(
                "select", "vice-wallet-select"
            );

            for (const owner of o.top_owners || []) {

                if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/
                    .test(owner.owner || "")) continue;

                const option = node("option", "",
                    owner.owner.slice(0,8) + "..." +
                    owner.owner.slice(-5) + " | " +
                    Number(owner.pct).toFixed(2) +
                    "% observed ownership"
                );

                option.value = owner.owner;

                select.append(option);
            }

            const button = node(
                "button",
                "vice-wallet-analyze",
                "Analyze wallet history"
            );

            button.type = "button";

            const output = node(
                "div", "vice-wallet-history-output"
            );

            let generation = 0;
            let controller;

            select.onchange = () => {

                generation++;
                controller?.abort();

                output.replaceChildren();

                button.disabled = false;
            };

            button.onclick = async () => {

                const address = select.value;

                if (!address || button.disabled) return;

                const current = ++generation;

                controller?.abort();

                controller = new AbortController();

                button.disabled = true;

                output.textContent =
                    "Retrieving observed blockchain history...";

                try {

                    const response = await fetch(
                        "/api/wallet/age?address=" +
                        encodeURIComponent(address),
                        {
                            cache:"no-store",
                            signal:AbortSignal.any([
                                controller.signal,
                                AbortSignal.timeout(35000)
                            ])
                        }
                    );

                    const data = await response.json();

                    if (current !== generation ||
                        !output.isConnected) return;

                    if (!response.ok) {

                        throw new Error(
                            data.error ||
                            "History unavailable"
                        );
                    }

                    output.replaceChildren();

                    const days = data.minimum_history_days;

                    let duration = "Unknown";

                    if (days != null &&
                        Number.isFinite(Number(days))) {

                        duration = days >= 1
                            ? Number(days).toFixed(1)+" days"
                            : (days*24).toFixed(1)+" hours";
                    }

                    output.append(node(
                        "small", "",
                        "Minimum observed history"
                    ));

                    output.append(node(
                        "strong", "vice-wallet-age",
                        duration
                    ));

                    const explanations = {

                        history_at_least_7d:
                            "This address has recorded activity "+
                            "dating back at least seven days.",

                        history_at_least_1d:
                            "This address has recorded activity "+
                            "dating back at least one day.",

                        recent_observations_only:
                            "Only recent history was retrieved. "+
                            "The actual wallet age remains unknown.",

                        unverified:
                            "Insufficient dated transaction evidence."
                    };

                    output.append(node(
                        "p", "vice-risk-explanation",
                        explanations[data.classification] ||
                        "History could not be classified."
                    ));

                    output.append(node(
                        "p", "inspector-muted",
                        "Signatures examined: " +
                        (data.signatures_examined ?? "Unknown")
                    ));

                    if (data.partial) {

                        output.append(node(
                            "p", "inspector-muted",
                            "Partial provider response."
                        ));
                    }

                    output.append(node(
                        "p", "inspector-muted",
                        "Wallet age alone does not establish "+
                        "risk, legitimacy or ownership identity."
                    ));

                } catch(error) {

                    if (current === generation &&
                        output.isConnected) {

                        output.textContent = error.message;
                    }

                } finally {

                    if (current === generation) {

                        button.disabled = false;
                    }
                }
            };

            if (select.options.length) {

                historyPanel.append(
                    select, button, output
                );

                panel.append(historyPanel);
            }

            const anchor = content
                .querySelector(".vice-risk-block")
                ?.closest(".inspector-card");

            if (anchor) {
                anchor.after(panel);
            } else {
                content.append(panel);
            }

        })();



        // SANCTION_PRIORITY_CONCERNS_V1

        const riskBlocks = Array.from(
            content.querySelectorAll(".vice-risk-block")
        );

        const severity = block => {
            const status = block.querySelector(
                ".vice-risk-status"
            );

            if (status?.classList.contains("high")) return 2;
            if (status?.classList.contains("warning")) return 1;

            return 0;
        };

        const concerns = riskBlocks
            .filter(block => severity(block) > 0)
            .sort((a,b) => severity(b)-severity(a));

        if (concerns.length) {

            const panel = document.createElement("section");

            panel.className =
                "inspector-card vice-priority-concerns";

            const heading = document.createElement("h3");

            heading.textContent = "Priority concerns";

            const subtitle = document.createElement("p");

            subtitle.className = "inspector-muted";

            subtitle.textContent =
                concerns.length +
                " flagged measurements, ordered by severity.";

            panel.append(heading, subtitle);

            const first = riskBlocks[0];

            const anchor =
                first.closest(".inspector-card") || first;

            anchor.before(panel);

            concerns.forEach(block => panel.append(block));
        }


        window.SanctionInteractiveChart?.mount(content);
        window.SanctionMode?.apply();

        if (['Overview', 'Market', 'Wallets'].includes(activeTab)) {
            attachLiveResearch(content, report.address);

            if (activeTab === "Overview") {

                window.SanctionIntelligenceSummary?.mount(
                    content
                );
            }


            if (activeTab === "Overview") {

                window.SanctionEarlyIntelligence?.mount(
                    content, report.address
                );
            }


            if (activeTab === "Overview") {

                window.SanctionWalletNetwork?.mount(
                    content, report.address
                );
            }


            const primaryChart = content.querySelector(
                ".sv-inspector-history"
            );

            if (primaryChart?.querySelector(
                ".vice-interactive-chart"
            )) {
                content.prepend(primaryChart);
            }

        }
    }

    function render() {
        const m = report.market;

        details.innerHTML = `
            <div class="inspector-header">
                <div class="inspector-logo">
                    ${safe((m.symbol || '?').slice(0, 2))}
                </div>
                <div style="flex:1;min-width:0">
                    <h2>${safe(m.name)} / ${safe(m.symbol)}</h2>
                    <p class="inspector-muted"
                       style="overflow-wrap:anywhere">
                        ${safe(report.address)}
                    </p>
                </div>
                <button id="inspector-copy">Copy CA</button>
            </div>

            
<div class="vice-inspector-mode">
    <span>Research mode</span>

    <div class="vice-mode-switch">
        <button type="button"
                data-research-mode-button="beginner">
            Beginner
        </button>

        <button type="button"
                data-research-mode-button="advanced">
            Advanced
        </button>
    </div>
</div>

<div class="inspector-tabs">
                ${['Overview', 'Narrative']
                    .map(t => `
                        <button class="inspector-tab"
                                data-tab="${t}">
                            ${t}
                        </button>
                    `).join('')}
            </div>

            <p class="inspector-muted">
                Data retrieved:
                ${safe(new Date(report.updated_at * 1000)
                    .toLocaleTimeString())}
            </p>

            ${(report.errors || []).map(e => `
                <p class="inspector-muted">${safe(e)}</p>
            `).join('')}

            <div id="inspector-content"></div>
        `;

        details.querySelectorAll('.inspector-tab').forEach(b => {
            b.onclick = () => {
                activeTab = b.dataset.tab;
                renderTab();
            };
        });

        details.querySelector('#inspector-copy').onclick = async e => {
            try {
                await navigator.clipboard.writeText(report.address);
                e.target.textContent = 'Copied!';
            } catch {
                e.target.textContent = 'Copy unavailable';
            }
        };

        renderTab();
    }

    async function openInspector(address) {
        const id = ++requestId;
        activeTab = 'Overview';

        details.innerHTML = `
            <div class="inspector-loading">
                <h2>Collecting token intelligence...</h2>
                <p>Retrieving market, security and narrative data.</p>
            </div>
        `;

        if (!dialog.open) dialog.showModal();

        try {
            const response = await fetch(
                '/api/intelligence/' + encodeURIComponent(address), {signal:AbortSignal.timeout(18000)}
            );

            const result = await response.json();

            if (!response.ok) throw new Error(result.error || 'Request failed');

            if (id !== requestId || !dialog.open) return;

            report = result;
            render();

        } catch (error) {
            if (id !== requestId || !dialog.open) return;

            const local = window.SanctionUI.lookup(address);
            let onchain = null;
            if (!local) {
                try {
                    const res=await fetch('/api/narrative-evidence?mint='+encodeURIComponent(address),{signal:AbortSignal.timeout(12000)});
                    if(res.ok) onchain=await res.json();
                } catch {}
            }
            if(id!==requestId||!dialog.open)return;
            const status=onchain?.checks?.find(c=>c.source==='Solana');
            report={address,market:{name:local?.name||'Unknown token',symbol:local?.symbol||'?',...(local||{})},market_available:!!local,security:{available:false,summary:{critical:local?.security?.critical?.length??null,warning:local?.security?.warnings?.length??null,unknown:null,passed:null},checks:[]},narrative:{description:'No verified project description available.',description_status:'unknown',origin:{text:'Origin not confirmed.',status:'unknown'},narrative:{text:'Narrative not established.',status:'unknown'},cultural_context:{text:'Requires research.',status:'unknown'},catalysts:[],affiliation:{text:'Affiliation not confirmed.',status:'unknown'},sources:[],research_status:'partial',disclaimer:'Limited evidence; no safety or return conclusion.'},updated_at:Date.now()/1000,errors:['Full intelligence lookup failed; displaying available information only.',...(status?[status.detail]:[])],onchain:onchain?.mint_info};
            render();
            if(onchain?.mint_info){const block=document.createElement('p');block.className='inspector-muted';block.textContent='On-chain raw supply: '+(onchain.mint_info.supply??'Unknown')+' · Decimals: '+(onchain.mint_info.decimals??'Unknown');details.querySelector('#inspector-content').prepend(block);}

        }
    }

    document.addEventListener('click', event => {
        const token = event.target.closest('[data-token]');

        if (!token) return;

        event.preventDefault();
        event.stopImmediatePropagation();

        openInspector(token.dataset.token);
    }, true);

    dialog.addEventListener('close', () => {
        requestId++;
        report = null;
        details.innerHTML = '';
    });
})();
