(() => {
    const title = document.getElementById("page-title");
    const search = document.getElementById("q");

    if (!title || document.querySelector(".vice-banner")) return;

    const palm = `
        <svg viewBox="0 0 100 120" class="vice-palm"
             aria-hidden="true">
            <g fill="none" stroke="currentColor"
               stroke-width="1.6" stroke-linecap="round">
                <path d="M46 115 Q43 75 54 43
                         M53 115 Q50 75 57 43"/>
                <path d="M55 43 Q22 9 6 44
                         Q29 28 55 43"/>
                <path d="M55 43 Q28 1 45 4
                         Q60 15 55 43"/>
                <path d="M55 43 Q76 0 92 18
                         Q72 21 55 43"/>
                <path d="M55 43 Q85 20 98 56
                         Q78 36 55 43"/>
                <path d="M55 43 Q22 38 16 75
                         Q32 54 55 43"/>
                <path d="M55 43 Q87 43 86 80
                         Q72 56 55 43"/>
            </g>
        </svg>`;

    const banner = document.createElement("section");

    banner.className = "vice-banner";

    banner.innerHTML = `
        <div class="vice-decoration">
            ${palm}
            <div class="vice-sunset"></div>
        </div>

        <div class="vice-brand-center">
            <div class="vice-wordmark">Sanction V</div>
            <div class="vice-creator">CREATED BY VICTOR</div>
            <p class="vice-dedication">
                What once existed only as a thought
                took form through countless unseen hours.
            </p>
        </div>

        <div class="vice-decoration vice-right">
            ${palm}
        </div>

        <div class="vice-lightbar"></div>
    `;

    let anchor = title;

    if (search) {
        let parent = search.parentElement;

        while (parent && !parent.contains(title)) {
            parent = parent.parentElement;
        }

        if (parent && parent !== document.body &&
            parent !== document.documentElement) {
            anchor = search;

            while (anchor.parentElement !== parent) {
                anchor = anchor.parentElement;
            }
        }
    }

    anchor.before(banner);
})();

(() => {
    const nav = document.getElementById("navigation");

    if (!nav || document.querySelector(".vice-sidebar-brand"))
        return;

    const brand = document.createElement("div");
    brand.className = "vice-sidebar-brand";

    brand.innerHTML = `
        <svg viewBox="0 0 100 90"
             class="vice-sidebar-palm"
             aria-hidden="true">
            <g fill="none"
               stroke="currentColor"
               stroke-width="1.8"
               stroke-linecap="round">
                <path d="M45 85 Q43 56 52 32
                         M50 85 Q48 56 55 32"/>
                <path d="M53 32 Q25 4 8 30
                         Q31 20 53 32"/>
                <path d="M53 32 Q32 0 44 2
                         Q56 12 53 32"/>
                <path d="M53 32 Q72 0 90 12
                         Q70 16 53 32"/>
                <path d="M53 32 Q85 12 96 43
                         Q73 26 53 32"/>
                <path d="M53 32 Q21 28 17 59
                         Q34 43 53 32"/>
                <path d="M53 32 Q82 32 84 62
                         Q70 44 53 32"/>
            </g>
        </svg>

        <div class="vice-sidebar-v">V</div>
        <div class="vice-sidebar-name">SANCTION V</div>
        <div class="vice-sidebar-divider"></div>
    `;

    nav.before(brand);
})();

(() => {
    const nav = document.getElementById("navigation");
    const brand = document.querySelector(".vice-sidebar-brand");

    if (!nav || !brand) return;

    const sidebar = nav.closest(".sidebar") ||
                    nav.parentElement;

    const candidates = [...sidebar.querySelectorAll("*")]
        .filter(el => {
            const text = el.textContent
                .toUpperCase()
                .replace(/\s+/g, " ");

            return text.includes("SANCTION V") &&
                   text.includes("INTELLIGENCE TERMINAL") &&
                   !el.contains(nav) &&
                   !el.contains(brand);
        });

    candidates.sort(
        (a, b) => b.querySelectorAll("*").length -
                  a.querySelectorAll("*").length
    );

    if (candidates.length) {
        const old = candidates[0];
        old.before(brand);
        old.classList.add("vice-old-brand");
    }
})();

(() => {
    const nav = document.getElementById("navigation");
    const tools = document.getElementById("vice-tools");

    if (!nav || !tools) return;

    function organize() {
        for (const item of [...nav.children]) {
            if (item.matches(".nav-item") &&
                /priority radar/i.test(item.textContent)) {
                tools.append(item);
            }
        }
    }

    organize();

    new MutationObserver(organize).observe(nav, {
        childList: true
    });
})();
