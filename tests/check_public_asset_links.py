"""Check local HTML references, static module imports and CSS URLs in dist."""
from html.parser import HTMLParser
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = (Path(__file__).resolve().parents[1] / "dist").resolve()
if not ROOT.is_dir():
    raise SystemExit("Build the public release first.")


class References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs = []

    def handle_starttag(self, tag, attrs):
        self.refs.extend(v for k, v in attrs if k in ("href", "src", "poster") and v)


missing = []
count = 0
for file in ROOT.rglob("*"):
    if not file.is_file() or file.suffix not in (".html", ".mjs", ".js", ".css"):
        continue
    text = file.read_text(encoding="utf-8")
    refs = []
    if file.suffix == ".html":
        parser = References()
        parser.feed(text)
        refs.extend(parser.refs)
    if file.suffix in (".html", ".mjs", ".js"):
        refs.extend(re.findall(r"""\b(?:from\s*|import\s*\(\s*|import\s+)["'](\.{1,2}/[^"']+)["']""", text))
    if file.suffix == ".css":
        refs.extend(re.findall(r"""url\(\s*["']?([^)"']+)""", text))
    for ref in refs:
        url = urlsplit(ref)
        if url.scheme or url.netloc or not url.path:
            continue
        count += 1
        target = (ROOT / url.path.lstrip("/") if url.path.startswith("/") else file.parent / url.path).resolve()
        if not target.is_relative_to(ROOT) or not target.is_file():
            missing.append(f"{file.relative_to(ROOT)} -> {ref}")

if not count or missing:
    raise SystemExit("Missing or invalid local references:\n" + "\n".join(missing))
print(f"Verified {count} local asset references in public release.")
