
(() => {
    "use strict";

    const KEY = "sanction-classifications";

    const types = {
        PvP: {
            color: "#e88f99",
            description:
                "Competing for attention within a crowded narrative."
        },
        PvE: {
            color: "#9ce8c9",
            description:
                "Evidence of broader external interest in the narrative."
        },
        Mixed: {
            color: "#b9d7f5",
            description:
                "External interest and substantial internal competition."
        },
        Unknown: {
            color: "#91a8bd",
            description:
                "Insufficient evidence to establish a classification."
        }
    };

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

    function records() {
        try {
            const data = JSON.parse(
                localStorage.getItem(KEY)
            );

            return data && typeof data === "object"
                ? data : {};
        } catch {
            return {};
        }
    }

    function get(address) {
        const entry = records()[address];

        if (entry && Object.hasOwn(types, entry.type)) {
            return entry;
        }

        return {
            type: "Unknown",
            reason: "",
            source: ""
        };
    }

    function badge(address) {
        const item = get(address);
        const definition = types[item.type];

        return `
            <span class="sv-classification"
                  data-classification="${safe(address)}"
                  style="--classification-color:${definition.color}"
                  title="${safe(
                      item.reason ||
                      definition.description
                  )}">
                ${safe(item.type)}
            </span>
        `;
    }

    function decorate() {
        document.querySelectorAll(
            ".token-name[data-token]"
        ).forEach(button => {
            const address = button.dataset.token;

            if (!valid(address)) return;

            const current = button.querySelector(
                ".sv-classification"
            );

            if (!current) {
                button.insertAdjacentHTML(
                    "beforeend",
                    " " + badge(address)
                );
            }
        });
    }

    function refreshBadges(address) {
        document.querySelectorAll(
            "[data-classification]"
        ).forEach(element => {
            if (
                element.dataset.classification === address
            ) {
                element.outerHTML = badge(address);
            }
        });
    }

    function panel(address, symbol) {
        const item = get(address);

        return `
            <section class="narrative-section
                            sv-classification-panel">

                <div class="performer-header">
                    <h3>
                        ${safe(symbol || "Token")}
                        ${badge(address)}
                    </h3>
                </div>

                <p class="panel-subtitle">
                    Narrative environment classification
                </p>

                <p>${safe(
                    types[item.type].description
                )}</p>

                <p class="inspector-muted">
                    ${
                        item.type === "Unknown"
                            ? "Awaiting supporting evidence."
                            : "User-saved research classification."
                    }
                </p>

                <form data-classification-form
                      data-address="${safe(address)}">

                    <label>Classification</label>

                    <select name="type">
                        ${Object.keys(types).map(type => `
                            <option value="${type}"
                                ${item.type === type
                                    ? "selected" : ""}>
                                ${type}
                            </option>
                        `).join("")}
                    </select>

                    <label>Supporting evidence</label>

                    <textarea
                        name="reason"
                        maxlength="2000"
                        placeholder="Explain the narrative,
                        external attention and competition."
                    >${safe(item.reason)}</textarea>

                    <label>Research source</label>

                    <input
                        name="source"
                        type="url"
                        placeholder="https://..."
                        value="${safe(item.source)}">

                    <button type="submit">
                        Save classification
                    </button>

                    <p class="sv-classification-message"
                       role="status"></p>

                </form>

                <p class="inspector-muted">
                    PvP and PvE are informal research labels,
                    not safety ratings or price forecasts.
                </p>
            </section>
        `;
    }

    document.addEventListener("submit", event => {
        const form = event.target.closest(
            "[data-classification-form]"
        );

        if (!form) return;

        event.preventDefault();

        const address = form.dataset.address;
        const data = new FormData(form);

        const type = String(data.get("type"));
        const reason = String(
            data.get("reason") || ""
        ).trim();

        const source = String(
            data.get("source") || ""
        ).trim();

        const message = form.querySelector(
            ".sv-classification-message"
        );

        if (
            !valid(address) ||
            !Object.hasOwn(types, type)
        ) {
            message.textContent = "Invalid classification.";
            return;
        }

        if (type !== "Unknown") {
            let sourceValid = false;

            try {
                sourceValid =
                    new URL(source).protocol === "https:";
            } catch {}

            if (!reason || !sourceValid) {
                message.textContent =
                    "Add supporting evidence and an HTTPS source.";

                return;
            }
        }

        const dataStore = records();

        if (type === "Unknown") {
            delete dataStore[address];
        } else {
            dataStore[address] = {
                type,
                reason,
                source,
                updated: Date.now(),
                origin: "user_research"
            };
        }

        try {
            localStorage.setItem(
                KEY,
                JSON.stringify(dataStore)
            );

            refreshBadges(address);

            message.textContent =
                "Research classification saved.";

        } catch {
            message.textContent =
                "Unable to save classification.";
        }
    });

    function start() {
        const root = document.querySelector(
            "#page-content"
        );

        if (root) {
            const observer = new MutationObserver(
                decorate
            );

            observer.observe(root, {
                childList: true,
                subtree: true
            });
        }

        decorate();
    }

    window.SanctionClassification = {
        get,
        badge,
        panel
    };

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded", start
        );
    } else {
        start();
    }

})();
