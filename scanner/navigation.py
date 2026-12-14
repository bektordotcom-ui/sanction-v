
import re
from html import escape
from flask import request

PAGES = [
    ("/", "Command Center"),
    ("/history", "Market History"),
    ("/wallets", "Wallet Intelligence"),
    ("/evidence", "Evidence Intelligence"),
]

STYLE = """
<style id="sanction-navigation-style">
#sanction-global-nav {
    position: fixed;
    bottom: 14px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 999;
    display: flex;
    gap: 6px;
    padding: 8px;
    background: #0d131d;
    border: 1px solid #345169;
    border-radius: 14px;
    box-shadow: 0 8px 32px #0006;
    font-family: system-ui, sans-serif;
    width: max-content;
    max-width: calc(100vw - 28px);
    box-sizing: border-box;
}
#sanction-global-nav a {
    display: block;
    text-align: center;
    color: #91a8bd;
    text-decoration: none;
    font-size: 12px;
    font-weight: 600;
    padding: 12px 16px;
    margin: 0;
    border-radius: 8px;
}
#sanction-global-nav a:hover,
#sanction-global-nav a:focus-visible {
    background: #1c2d3b;
    color: #ffffff;
}
#sanction-global-nav a[aria-current="page"] {
    color: #b9d7f5;
    background: #203447;
}
@media (max-width: 680px) {
    #sanction-global-nav {
        display: grid;
        grid-template-columns: 1fr 1fr;
        width: calc(100vw - 28px);
    }
    #sanction-global-nav a {
        padding: 9px;
        font-size: 11px;
    }
}
</style>
"""

def install_navigation(app):

    @app.after_request
    def inject_navigation(response):
        current = request.path.rstrip("/") or "/"
        if current == "/":
            return response
        paths = {path for path, _ in PAGES}

        if (
            current not in paths
            or request.method != "GET"
            or response.status_code != 200
            or response.mimetype != "text/html"
            or response.direct_passthrough
            or response.is_streamed
            or response.headers.get("Content-Encoding")
        ):
            return response

        html = response.get_data(as_text=True)

        if 'id="sanction-global-nav"' in html:
            return response

        if not re.search(r"</body\s*>", html, re.I):
            return response

        registered = {
            rule.rule
            for rule in app.url_map.iter_rules()
            if "GET" in rule.methods
        }

        links = []

        for path, label in PAGES:
            if path not in registered:
                continue

            active = (
                ' aria-current="page"'
                if current == path else ""
            )

            links.append(
                f'<a href="{escape(path)}"{active}>'
                f'{escape(label)}</a>'
            )

        nav = (
            STYLE
            + '<nav id="sanction-global-nav" '
            + 'aria-label="SANCTION V Navigation">'
            + "".join(links)
            + "</nav>"
        )

        html = re.sub(
            r"</body\s*>",
            lambda match: nav + match.group(0),
            html,
            count=1,
            flags=re.I
        )

        response.set_data(html)
        response.headers.pop("ETag", None)
        response.headers.pop("Content-MD5", None)
        return response
