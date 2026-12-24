"""Build the two release files in dist/ and their checksums. Run after both frontend builds. File names carry the version, so an
earlier release is never overwritten.

Usage: python scripts/package.py            build licences.md, the ZIP, the demo and the checksum file
       python scripts/package.py licences   only docs/licences.md, which the demo build embeds
"""
import hashlib
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from switchboard import __version__  # noqa: E402

OUT, NAME = ROOT / "dist", f"Switchboard-AI-{__version__}"
BUNDLED = {"React": "react", "React DOM": "react-dom", "Scheduler": "scheduler", "Newsreader": "@fontsource-variable/newsreader", "Hanken Grotesk": "@fontsource-variable/hanken-grotesk"}
# Only what is named here is packed. Research code, records and raw results stay out. The four report folders hold totals only.
FILES = [".gitignore", "README.md", "Switchboard.cmd", "requirements.txt", "pyproject.toml", "uv.lock", "scripts/start.ps1", "scripts/audit.py", "scripts/measure_scale.py", "scripts/package.py", "web/index.html", "web/package.json", "web/package-lock.json", "web/tsconfig.json", "web/vite.config.ts", "web/playwright.config.ts",
         "tests/test_api.py", "tests/test_challenge.py", "tests/test_ingest.py", "tests/test_engine_rules.py", "tests/test_engine_parity.py", "tests/test_remediation.py", "tests/decision_1.0.0.json", "tests/test_research_public.py", "tests/test_advisor.py", "tests/test_advisor_pipeline.py"]
FOLDERS = {"switchboard": {".py", ".json", ".sql", ".csv"}, "samples": {".csv"}, "docs": {".md", ".png"}, "pipeline": {".py", ".json", ".md", ".txt"}, "reports/v2/intent": {".json"}, "reports/v2/intent-2": {".json"}, "reports/v2/advice": {".json"}, "reports/v2/missing": {".json"}, "web/src": {".ts", ".tsx", ".css", ".json"}, "web/tests": {".ts", ".mjs", ".py", ".json"}, "web/dist": None}


def licences():
    parts = ["# Licences of bundled parts", "", "These fonts, libraries and data are inside the built pages. The Python packages are downloaded at first start and carry their own licences.", ""]
    for title, folder in BUNDLED.items():
        parts += [f"## {title}", "", "```", (ROOT / "web/node_modules" / folder / "LICENSE").read_text(encoding="utf-8").strip().replace("\r\n", "\n"), "```", ""]
    for title, file in {"models.dev, data on models and prices": "models.dev-LICENSE.txt", "Vectara, hallucination leaderboard": "vectara-LICENSE.txt"}.items():
        parts += [f"## {title}", "", "```", (ROOT / "pipeline" / file).read_text(encoding="utf-8").strip("\r\n").replace("\r\n", "\n"), "```", ""]
    parts += ["Changed here: eight rates divided by 100, a margin of error added, model names matched by hand. Source: https://github.com/vectara/hallucination-leaderboard.", "",
              "## Test results under CC BY 4.0", "", "Licence: https://creativecommons.org/licenses/by/4.0/. In all three, model names were matched by hand and one effort setting was marked as the main one.", "",
              "- Epoch AI, Capabilities & benchmarking, https://epoch.ai/benchmarks. Changed here: scores and standard errors rounded to four places.",
              "- LiveBench 2.0, https://livebench.ai/, 16 December 2026. Changed here: scores divided by 100, a margin of error added.",
              "- Arena, Leaderboard Dataset, https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset. Changed here: a part of the tables, ratings rounded to one place.", "",
              "## Word weights of the request reader", "", "`switchboard/advisor/reader.json` was trained on requests written for this project and on first messages of WildChat-1M by the Allen Institute for AI, https://huggingface.co/datasets/allenai/WildChat-1M. Contains information from WildChat-1M, which is made available under the ODC Attribution License, https://opendatacommons.org/licenses/by/1-0/. The file holds words and pieces of words with their weights, and no message.", "",
              "None of these organisations has reviewed or endorsed this application.", ""]
    (ROOT / "docs/licences.md").write_text("\n".join(parts), encoding="utf-8", newline="\n")


def chosen():
    for f in FILES:
        yield ROOT / f
    for folder, kinds in FOLDERS.items():
        for p in sorted((ROOT / folder).rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts and (kinds is None or p.suffix in kinds):
                yield p


def main():
    licences()
    OUT.mkdir(exist_ok=True)
    newest = max(p.stat().st_mtime for p in (ROOT / "web/src").rglob("*") if p.is_file())
    for built in ("web/dist/index.html", "web/dist-demo/index.html"):
        if (ROOT / built).stat().st_mtime < newest:
            sys.exit(f"{built} is older than the frontend source. Build it again first.")
    target = OUT / f"{NAME}.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in chosen():
            info = zipfile.ZipInfo(f"{NAME}/{p.relative_to(ROOT).as_posix()}", (2026, 12, 24, 0, 0, 0))  # fixed time, so equal content gives an equal file
            info.compress_type, info.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
            z.writestr(info, p.read_bytes())
    demo = OUT / f"Switchboard-AI-Demo-{__version__}.html"
    demo.write_bytes((ROOT / "web/dist-demo/index.html").read_bytes())
    (OUT / f"SHA256SUMS-{__version__}.txt").write_text("".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in (demo, target)), encoding="ascii", newline="\n")
    print(f"{target.name} {target.stat().st_size / 1e6:.1f} MB, {demo.name} {demo.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    licences() if sys.argv[1:] == ["licences"] else main()
