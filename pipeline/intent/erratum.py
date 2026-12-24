"""Erratum to the first round of the request reader. Usage: python pipeline/intent/erratum.py

reports/v2/intent/test.json gives the keyword rules a "strongest_right" that is too high. It took the largest of ten counts per request. Without any keyword
all counts are zero, and the largest of ten zeros is the first task, "writing": every request for writing that the rules had not understood counted as right.
This runs the frozen code of 2.0.0-rc.1 on the same labels and writes the corrected figures beside the original, which stays as it was published.
"""
import json
import sys
import tempfile
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
REPORT = ROOT / "reports/v2/intent"


def strongest_right(y, strength):
    """Shares of the requests with a task whose strongest guess is right: as published, and with "no guess" counted as wrong."""
    asks, right = y.sum(1) > 0, y[np.arange(len(y)), strength.argmax(1)] == 1
    return float(right[asks].mean()), float((right & (strength.max(1) > 0))[asks].mean())


def main():
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(ROOT / "reports/v2/baseline-rc1/source_2.0.0-rc.1.zip") as z:
            z.extractall(tmp, [n for n in z.namelist() if n.startswith(("switchboard/advisor/", "switchboard/__init__", "pipeline/intent/"))])
        old = Path(tmp) / "pipeline/intent/train.py"
        code = {"__name__": "rc1", "__file__": str(old)}
        exec(compile(old.read_text(encoding="utf-8").rsplit("\n{", 1)[0], str(old), "exec"), code)  # without its last line, which runs a step
        code["PRIVATE"] = ROOT / "data/private/v2/intent"
        sys.modules["learned"].FILE = code["PRIVATE"] / "learned_model.json"
        published, cut = json.loads((REPORT / "test.json").read_text(encoding="utf-8")), sys.modules["learned"].model()["cut"]
        en, tags = code["labelled"]("wildchat_english.json", ["labels_c.txt"])
        fr, tags_fr = code["labelled"]("wildchat_french.json", ["labels_fr.txt"])
        parts = {"first_test": code["data"]()[3], "unread_test": ([en[i] for i in sorted(tags)], code["matrix"]([tags[i] for i in sorted(tags)])), "french": (fr, code["matrix"]([tags_fr[i] for i in range(len(fr))]))}
        out = {"corrects": "strongest_right of the keyword rules in test.json", "why": "a request without any keyword counted as a guess for the first task, writing", "found_by": "independent audit of 2.0.0-rc.1, SB2-01",
               "effect": "The decision of the first round compared macro-F1, which is not affected.", "parts": {}}
        for name, (texts, y) in parts.items():
            hits, prob = code["rules_of"](texts), np.array([[code["scores"](t)[k] for k in code["TASKS"]] for t in texts])
            was, now = strongest_right(y, hits)
            at_cut = strongest_right(y, prob * (prob.max(1) >= cut)[:, None])[1]
            if round(was, 3) != published[name]["rules"]["strongest_right"]:
                sys.exit(f"{name}: the published figure was not reproduced, {was:.4f}")
            asks, some = y.sum(1) > 0, hits.max(1) > 0
            out["parts"][name] = {"requests": len(y), "with_a_task": int(asks.sum()), "rules_published": round(was, 3), "rules_corrected": round(now, 3), "counted_right_without_a_guess": int(round((was - now) * asks.sum())),
                                  "rules_right_when_they_guess": round(now * asks.sum() / (asks & some).sum(), 3), "learned_published": published[name]["learned"]["strongest_right"], "learned_with_its_cut": round(at_cut, 3)}
    (REPORT / "erratum.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(out["parts"], indent=1))


if __name__ == "__main__":
    main()
