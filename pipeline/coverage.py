"""Write docs/coverage.md, the table of what was measured, from the snapshot. Usage: python pipeline/coverage.py [--check]"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs/coverage.md"
STRENGTH = {"direct": "Direct test", "partial": "Related test", "none": "No fitting test"}


def build() -> str:
    s = json.loads((ROOT / "switchboard/catalogue/snapshot.json").read_text(encoding="utf-8"))
    marks = {b["id"]: b for b in s["benchmarks"]}
    head = {(x["model"], x["benchmark"]): x for x in s["scores"] if x["headline"]}
    priced = [m for m in s["models"] if m["price"]["in"] is not None and m["price"]["out"] is not None]
    lines = ["# Coverage", "", "Written by `pipeline/coverage.py` from `switchboard/catalogue/snapshot.json`. Do not edit by hand.", "",
             f"Snapshot of {s['built']}: {len(s['models'])} models from {len({m['vendor'] for m in s['models']})} makers. {len({m for m, _ in head})} have at least one score. {len(s['scores'])} scores in {len(marks)} tests, counting every effort setting. "
             f"{len(priced)} models have a price, and {sum(m['price']['check'] == 'confirmed' for m in priced)} of those prices were confirmed on the maker's own page.", "",
             "## Tasks", "", "| Task | Evidence | Tests, main one first | Models measured in the main test | Why |", "|---|---|---|---|---|"]
    for t in s["tasks"]:
        tests = [t["lead"], *t["support"]] if t["lead"] else []
        lines.append(f"| {t['label']} | {STRENGTH[t['strength']]} | {'; '.join(marks[b]['name'] for b in tests) or 'none'} | {marks[t['lead']]['measured'] if t['lead'] else 0} | {t['why']} |")
    lines += ["", "## Tests", "", "| Test | Version | Size | Measured | Limits |", "|---|---|---|---|---|"]
    lines += [f"| [{b['name']}]({b['url']}) | {b['version']} | {b['items']} | {b['measured']} | {b['limits']} |" for b in marks.values()]
    cell = lambda x: "" if x is None else f"{x['score']:.0f}" if marks[x["benchmark"]]["unit"] == "rating" else f"{x['score'] * 100:.1f}"
    lines += ["", "## Models", "", "At the highest effort that was measured: a score out of 100, or for tests whose name begins with \"Votes\" a rating. 100 points more in a rating mean about 64 of 100 votes. A blank means not measured. It does not mean low.", "",
              "| Model | " + " | ".join(b["short"] for b in marks.values()) + " |", "|---|" + "---:|" * len(marks)]
    lines += [f"| {m['name']} | " + " | ".join(cell(head.get((m["id"], b))) for b in marks) + " |" for m in s["models"]]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    if "--check" in sys.argv:
        sys.exit(OUT.read_text(encoding="utf-8") != build())
    OUT.write_text(build(), encoding="utf-8", newline="\n")
