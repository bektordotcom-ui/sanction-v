(() => {
    "use strict";

    let mode = "beginner";

    try {
        if (localStorage.getItem("sanction-mode") === "advanced") {
            mode = "advanced";
        }
    } catch {}

    function applyMode() {
        document.documentElement.dataset.researchMode = mode;

        document.querySelectorAll("[data-research-mode-button]")
            .forEach(button => {
                const active =
                    button.dataset.researchModeButton === mode;

                button.classList.toggle("active", active);
                button.setAttribute("aria-pressed", String(active));
            });
    }

    document.addEventListener("click", event => {
        const button = event.target.closest(
            "[data-research-mode-button]"
        );

        if (!button) return;

        mode = button.dataset.researchModeButton;

        try {
            localStorage.setItem("sanction-mode", mode);
        } catch {}

        applyMode();
    });

    window.SanctionMode = {
        current: () => mode,
        apply: applyMode
    };

    applyMode();
})();
