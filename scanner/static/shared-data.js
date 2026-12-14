(() => {
    "use strict";

    const cache = new Map();
    const pending = new Map();

    const ttl = {
        "/api/tokens": 4000,
        "/api/settings": 15000
    };

    let generation = 0;

    function invalidate() {
        generation++;
        cache.clear();
        pending.clear();
    }

    async function request(path, options = {}) {

        const method = String(
            options.method || "GET"
        ).toUpperCase();

        if (method !== "GET") {

            invalidate();

            try {
                return await fetch(path, options);
            } finally {
                invalidate();
            }
        }

        if (!(path in ttl) || options.signal) {
            return fetch(path, options);
        }

        const stored = cache.get(path);

        if (stored && Date.now() < stored.expires) {
            return stored.response.clone();
        }

        cache.delete(path);

        if (pending.has(path)) {
            const response = await pending.get(path);
            return response.clone();
        }

        const current = generation;

        const task = fetch(path, {
            ...options,
            cache: "no-store"
        }).then(response => {

            if (response.ok && current === generation) {

                cache.set(path, {
                    response,
                    expires: Date.now() + ttl[path]
                });
            }

            return response;
        });

        pending.set(path, task);

        try {

            const response = await task;

            return response.clone();

        } finally {

            if (pending.get(path) === task) {
                pending.delete(path);
            }
        }
    }

    window.SanctionData = {
        fetch: request,
        invalidate
    };

})();
