"""Verify standalone offline HTML bundle has zero external CDN links, zero ESM syntax, and valid JS."""

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OFFLINE = ROOT / "dist" / "马克思主义基本原理期末复习离线版.html"


def test_offline_bundle_exists_and_self_contained():
    assert OFFLINE.exists(), "Offline bundle not built yet"
    html = OFFLINE.read_text(encoding="utf-8")
    assert "window.__OFFLINE_DATA__" in html
    assert "szl" not in html.lower()
    assert '<meta name="robots" content="noindex, nofollow"' in html
    assert '<link rel="stylesheet" href=' not in html
    assert '<script type="module"' not in html
    assert not re.search(r'<script[^>]+src=["\']https?://', html)
    assert not re.search(r'<link[^>]+href=["\']https?://', html)
    assert not re.search(r'@import\s+url\(["\']?https?://', html)

    # Extract bundled JS script and syntax-check with node --check
    scripts = re.findall(r"<script>([\s\S]*?)</script>", html)
    assert len(scripts) == 2
    app_js = scripts[1]
    assert not re.search(r"(?m)^\s*import\s+", app_js), "Leftover ESM import found"
    assert not re.search(r"(?m)^\s*export\s+", app_js), "Leftover ESM export found"

    tmp_js = ROOT / "build" / "_check_offline.js"
    tmp_js.parent.mkdir(exist_ok=True)
    tmp_js.write_text(app_js, encoding="utf-8")
    proc = subprocess.run(["node", "--check", str(tmp_js)], capture_output=True, text=True)
    assert proc.returncode == 0, f"JS syntax error in offline bundle: {proc.stderr}"
