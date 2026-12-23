"""Bundle the static web app + all JSON datasets into a single standalone offline HTML file.

Eliminates ES module `file://` CORS issues so students can double-click the HTML file offline in any browser.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
DIST.mkdir(exist_ok=True)
OUT_FILE = DIST / "马克思主义基本原理期末复习离线版.html"


def _strip_esm(js_code: str) -> str:
    # Remove single-line and multi-line import statements
    code = re.sub(r"(?ms)^\s*import\s+[\s\S]*?from\s+['\"][^'\"]+['\"];?\s*\n?", "", js_code)
    # Strip `export ` keywords
    code = re.sub(r"(?m)^(\s*)export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)", r"\1", code)
    return code


def build_offline_html() -> Path:
    index_html = (ROOT / "index.html").read_text(encoding="utf-8")
    css_code = (ROOT / "css" / "styles.css").read_text(encoding="utf-8")

    data_bundle = {
        "meta": json.loads((ROOT / "data" / "meta.json").read_text(encoding="utf-8")),
        "singles": json.loads((ROOT / "data" / "single.json").read_text(encoding="utf-8")),
        "multis": json.loads((ROOT / "data" / "multi.json").read_text(encoding="utf-8")),
        "essays": json.loads((ROOT / "data" / "essays.json").read_text(encoding="utf-8")),
        "knowledge": json.loads((ROOT / "data" / "knowledge.json").read_text(encoding="utf-8")),
    }
    # Escape closing script tags safely inside JSON
    data_json = json.dumps(data_bundle, ensure_ascii=False).replace("</", "<\\/")

    js_order = ["store.js", "engine.js", "quiz.js", "essays.js", "knowledge.js", "print.js", "app.js"]
    combined_js_parts = []
    for name in js_order:
        raw_js = (ROOT / "js" / name).read_text(encoding="utf-8")
        combined_js_parts.append(f"// --- {name} ---\n" + _strip_esm(raw_js))

    bundled_js = "(function(){\n'use strict';\n" + "\n\n".join(combined_js_parts) + "\n})();"
    bundled_js = bundled_js.replace("</script>", "<\\/script>")

    html = index_html.replace(
        '<link rel="stylesheet" href="./css/styles.css" />',
        f"<style>\n{css_code}\n</style>",
    )
    html = html.replace(
        '<script type="module" src="./js/app.js"></script>',
        f"<script>window.__OFFLINE_DATA__ = {data_json};</script>\n<script>\n{bundled_js}\n</script>",
    )

    OUT_FILE.write_text(html, encoding="utf-8")
    return OUT_FILE


if __name__ == "__main__":
    out = build_offline_html()
    size_kb = out.stat().st_size / 1024
    print(f"Built offline bundle: {out} ({size_kb:.1f} KB)")
