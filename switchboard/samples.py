"""Build the two synthetic example files. Models, tasks and results are invented. Usage: python -m switchboard.samples"""
import csv
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent.parent / "samples"
FIELDS = ["item_id", "task", "task_version", "model", "run_id", "lineage", "provider", "checkpoint", "run_date", "status", "score", "input_tokens", "output_tokens"]
TASKS = {"Ticket triage": 0.86, "Order extraction": 0.84, "Policy answers": 0.80, "Call summaries": 0.82, "SQL drafts": 0.76}
SHAPE = {"Ticket triage": (420, 40), "Order extraction": (900, 160), "Policy answers": (2600, 340), "Call summaries": (3100, 420), "SQL drafts": (1500, 280)}


def outcomes(rng, base, gaps, n):
    """Correlated right/wrong answers for several models on the same items."""
    from scipy.stats import norm

    hard = rng.normal(size=(n, 1)) * 0.8
    cut = norm.ppf(np.clip(base + np.array(gaps), 0.02, 0.98))
    return (hard + rng.normal(size=(n, len(gaps))) * 0.6 < cut).astype(int)


def rows(rng, prefix, task, models, right, status=None):
    tin, tout = SHAPE[task]
    for i in range(len(right)):
        size = int(rng.normal(tin, tin * 0.15))
        for j, (name, lineage, wordy) in enumerate(models):
            st = status[i][j] if status is not None and status[i][j] else ("correct" if right[i][j] else "incorrect")
            failed = st == "failed_call"
            slug = name.split(" ")[0].lower()
            yield dict(zip(FIELDS, [f"{prefix}-{task.split()[0].lower()}-{i + 1:04d}", task, f"{task.split()[0].lower()}-rubric-1", name, f"{slug}-2026-11", lineage, "Example Labs", f"{slug}-rev-a", "2026-11-18", st,
                                    "" if failed else int(st == "correct"), size, 0 if failed else max(5, int(rng.normal(tout * wordy, tout * 0.2)))]))


def write(name, data):
    HERE.mkdir(exist_ok=True)
    with open(HERE / name, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, FIELDS, lineterminator="\n")
        w.writeheader()
        w.writerows(data)


def main():
    rng = np.random.default_rng(2026)
    known = [("Atlas-2 (example)", "atlas", 1.0), ("Atlas-1 (example)", "atlas", 1.1), ("Birch-L (example)", "birch", 0.9), ("Birch-S (example)", "birch", 0.8), ("Cedar-4 (example)", "cedar", 1.2), ("Dune-7 (example)", "dune", 0.9)]
    drift = [0.0, -0.05, -0.04, -0.12, -0.06, -0.09]
    history = []
    for t, base in TASKS.items():
        gaps = [d + (0 if j == 0 else rng.normal(0, 0.025)) for j, d in enumerate(drift)]
        history += rows(rng, "hist", t, known, outcomes(rng, base, gaps, 240))
    write("history.csv", history)
    # One task per situation a real team meets: a clear yes, a yes, not sure yet, a clear no, and unusable data.
    pair, data = [known[0], ("Comet-mini (example)", "comet", 0.8)], []
    for t, gap, n in (("Ticket triage", 0.03, 260), ("Order extraction", 0.0, 240), ("Policy answers", -0.12, 70), ("Call summaries", -0.17, 180), ("SQL drafts", 0.05, 150)):
        right, status = outcomes(rng, TASKS[t], [0, gap], n), None
        if t == "SQL drafts":
            status = [["failed_call" if rng.random() < 0.12 else "", ""] for _ in range(n)]
        elif t == "Order extraction":
            status = [["", "unparsed" if not r[1] and rng.random() < 0.5 else ""] for r in right]
        data += rows(rng, "eval", t, pair, right, status)
    write("evaluation.csv", data)


if __name__ == "__main__":
    main()
