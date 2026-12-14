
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


    function identifyTopics(report) {

        const market = report.market || {};
        const narrative = report.narrative || {};

        const identity = [
            market.name || "",
            market.symbol || ""
        ].join(" ");

        const description =
            narrative.description_status === "project_claim"
                ? narrative.description || ""
                : "";

        const rules = [
            ["Artificial intelligence",
                /\b(ai|agent|agents|gpt|neural|llm)\b/i],

            ["Robotics",
                /\b(robot|robotics|android)\b/i],

            ["Internet memes",
                /\b(meme|memes|brainrot|wojak)\b/i],

            ["Pepe the Frog",
                /\bpepe\b/i],

            ["Dogecoin",
                /\b(dogecoin|doge)\b/i],

            ["Shiba Inu",
                /\bshiba\b/i],

            ["Space exploration",
                /\b(space|mars|rocket|cosmic)\b/i],

            ["Video games",
                /\b(gaming|game|gamer|arcade)\b/i],

            ["Cryptocurrency",
                /\b(crypto|blockchain|defi)\b/i],

            ["Social media",
                /\b(viral|influencer|social media)\b/i]
        ];

        const detected = [];

        for (const [topic, pattern] of rules) {

            const nameMatch = identity.match(pattern);
            const descriptionMatch = description.match(pattern);

            if (!nameMatch && !descriptionMatch) {
                continue;
            }

            detected.push({
                topic,
                keyword: (
                    descriptionMatch || nameMatch
                )[0],

                evidence: descriptionMatch
                    ? "Project description"
                    : "Token name or symbol"
            });
        }

        return detected;
    }

    function topicPanel(report) {

        const topics = identifyTopics(report);

        return `
            <div class="sv-topic-analysis">

                <h3>Possible narrative connections</h3>

                ${topics.map(item => `

                    <button type="button"
                            class="sv-topic-suggestion"
                            data-topic-suggestion="${safe(item.topic)}">

                        <strong>${safe(item.topic)}</strong>

                        <small>
                            ${safe(item.evidence)}:
                            "${safe(item.keyword)}"
                        </small>

                    </button>

                `).join("") || `
                    <p class="panel-subtitle">
                        No reliable topic suggestion.
                        Enter the subject manually.
                    </p>
                `}

                <p class="inspector-muted">
                    Keyword matches are research leads,
                    not confirmed token origins or affiliations.
                </p>

            </div>
        `;
    }

    function panel(report) {

        const name = report.market?.name || "";

        const subject = name === "Unknown token"
            ? "" : name.slice(0, 100);

        return `
            <section class="narrative-section sv-research">

                <div class="section-label">
                    INDEPENDENT INTELLIGENCE
                </div>

                <h3>Research the narrative</h3>

                <p class="inspector-muted">
                    Search the meme, person, event or
                    cultural concept behind this token.
                </p>

                ${topicPanel(report)}
<div class="sv-search-form">
                    <input data-research-query
                           maxlength="100"
                           value="${safe(subject)}"
                           placeholder="Enter narrative topic">

                    <button type="button"
                            data-research-search>
                        Research
                    </button>
                </div>

                <div data-research-results
                     aria-live="polite">

                    <p class="panel-subtitle">
                        Enter a specific subject for
                        more relevant results.
                    </p>

                </div>

            </section>
        `;
    }

    function validUrl(value) {
        try {
            const url = new URL(value);

            return url.protocol === "https:"
                && !url.username && !url.password;

        } catch {
            return false;
        }
    }

    function sources(items, empty) {

        return items.filter(
            item => validUrl(item.url)
        ).map(item => `

            <a class="sv-research-source"
               href="${safe(item.url)}"
               target="_blank"
               rel="noopener noreferrer">

                <strong>${safe(item.title)}</strong>

                ${item.extract ? `
                    <p class="sv-background-extract">
                        ${safe(item.extract)}
                    </p>

                    <small>
                        Wikipedia contributors · Source extract
                    </small>
                ` : ""}


                <span>
                    ${safe(item.source)}
                    ${
                        item.observed
                            ? " · Indexed " +
                              safe(item.observed)
                            : ""
                    }
                </span>

            </a>

        `).join("") || `
            <p class="inspector-muted">
                ${safe(empty)}
            </p>
        `;
    }

    async function run(section) {

        const input = section.querySelector(
            "[data-research-query]"
        );

        const button = section.querySelector(
            "[data-research-search]"
        );

        const output = section.querySelector(
            "[data-research-results]"
        );

        const query = input.value.trim();

        if (query.length < 3) {
            output.textContent =
                "Enter a more descriptive topic.";
            return;
        }

        if (button.disabled) return;

        button.disabled = true;
        button.textContent = "Researching…";

        output.textContent =
            "Searching independent research sources…";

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

            output.innerHTML = `

                <div class="sv-research-heading">
                    Research topic: ${safe(data.query)}
                </div>

                ${data.errors.map(error => `
                    <p class="inspector-muted">
                        ${safe(error)}
                    </p>
                `).join("")}

                

                <div class="sv-evidence-overview">

                    <h3>Evidence assessment</h3>

                    <p>
                        Background sources:
                        ${data.background.length}
                    </p>

                    <p>
                        Recent news results:
                        ${data.developments.length}
                    </p>

                    <p>
                        News domains represented:
                        ${new Set(
                            data.developments
                                .map(item => item.source)
                                .filter(Boolean)
                        ).size}
                    </p>

                    <p class="inspector-muted">
                        Topic coverage does not establish
                        a connection to this token.
                        Originality, affiliation and community
                        authenticity require further evidence.
                    </p>

                    <p class="inspector-muted">
                        PvP / PvE cannot be established
                        from search results alone.
                    </p>

                </div>

<h3>Cultural background</h3>

                ${sources(
                    data.background,
                    "No background sources retrieved."
                )}

                <h3>Recent developments</h3>

                <p class="panel-subtitle">
                    News indexed within the past 14 days
                </p>

                ${sources(
                    data.developments,
                    "No matching news retrieved."
                )}

                <div class="sv-research-notice">
                    These are search results, not verified
                    token affiliations or confirmed catalysts.
                    Review the original sources before
                    drawing conclusions.
                </div>
            `;

        } catch (error) {

            output.textContent = error.message;

        } finally {

            button.disabled = false;
            button.textContent = "Research";

        }
    }

    document.addEventListener("click", event => {

        const button = event.target.closest(
            "[data-research-search]"
        );

        if (button) {
            run(button.closest(".sv-research"));
        }

    });

    document.addEventListener("keydown", event => {

        if (
            event.key === "Enter" &&
            event.target.matches("[data-research-query]")
        ) {
            event.preventDefault();

            run(event.target.closest(".sv-research"));
        }

    });


    document.addEventListener("click", event => {

        const suggestion = event.target.closest("[data-topic-suggestion]");

        if (!suggestion) return;

        const section = suggestion.closest(".sv-research");

        const input = section.querySelector(
            "[data-research-query]"
        );

        input.value = suggestion.dataset.topicSuggestion;

        run(section);
    });

    window.SanctionResearch = {panel};

})();
