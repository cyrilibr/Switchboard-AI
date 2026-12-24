"""Does a choice made from one test hold on another test of the same kind of task? PROTOCOL.md has the plan.

    python pipeline/advice/run.py    the test, once. Writes reports/v2/advice/result.json
"""
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from scipy.stats import rankdata

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from switchboard.advisor.advise import error, points, request_cost, shortlist, snapshot  # noqa: E402

OUT = ROOT / "reports/v2/advice/result.json"
GENERAL, LEAST = "arena-text", 10
SIZE = {"tokens_in": 1500, "tokens_out": 800}
QUESTION = SIZE | {"needs": {"inputs": [], "tools": False, "open_weights": False, "context": 0, "only_mine": False}, "stack": {"apps": [], "models": []}, "give_up": None, "priority": "balanced"}
ROLES = {"best": "main test, best", "balanced": "main test, balanced", "economy": "main test, low cost"}


def agreement(x, y):
    """Spearman's rank correlation. Not defined when one side is all the same."""
    a, b = rankdata(x), rankdata(y)
    return np.corrcoef(a, b)[0, 1] if a.std() and b.std() else np.nan


def pairs(data, head):
    tests, ready = {b["id"]: b for b in data["benchmarks"]}, {m["id"] for m in data["models"] if m["status"] == "available"}
    for t in data["tasks"]:
        for further in t["support"]:
            models = sorted(ready & head[t["lead"]].keys() & head[further].keys() & head[GENERAL].keys())
            if further != GENERAL and len(models) >= LEAST:
                yield {"task": t["id"], "main": t["lead"], "further": further, "fair": tests[further]["source"] not in (tests[t["lead"]]["source"], tests[GENERAL]["source"]), "unit": tests[further]["unit"], "models": models}


def given_up(data, head, p):
    """How far each rule's choice is from the best of the same models on the further test."""
    models = {m["id"]: m for m in data["models"] if m["id"] in p["models"]}
    there, price = head[p["further"]], {i: request_cost(m, *SIZE.values()) for i, m in models.items()}
    top = max(there[i] for i in models)
    lost = lambda ids: round(float(np.mean([points(top - there[i], p["unit"]) for i in ids])), 4)
    tied = lambda key: [i for i in models if key(i) == max(map(key, models))]
    picks = shortlist(data | {"models": list(models.values())}, next(t for t in data["tasks"] if t["id"] == p["task"]), QUESTION)["picks"]
    mine = {ROLES[r]: lost([k["model"]]) for r in ROLES for k in picks if r in k["roles"]}
    return mine | {"general ranking, best": lost(tied(head[GENERAL].get)), "dearest": lost(tied(lambda i: price[i] or 0)), "newest": lost(tied(lambda i: models[i]["released"])), "any, on average": lost(models)}


def compare(data, draws=2000, seed=20261224):
    head = {b["id"]: {} for b in data["benchmarks"]}
    for s in data["scores"]:
        if s["headline"]:
            head[s["benchmark"]][s["model"]] = s["score"]
    found = list(pairs(data, head))

    def gain(p, models):
        y = [head[p["further"]][i] for i in models]
        return [agreement([head[t][i] for i in models], y) for t in (p["main"], GENERAL)]
    rows = [{k: p[k] for k in ("task", "main", "further", "fair", "unit")} | {"models": len(p["models"])} | dict(zip(("main_agrees", "general_agrees"), (round(float(v), 3) for v in gain(p, p["models"])))) | {"given_up": given_up(data, head, p)} for p in found]
    fair = [p for p in found if p["fair"]]
    pool, rng, seen = sorted({i for p in fair for i in p["models"]}), np.random.default_rng(seed), []
    difference = lambda sets: float(np.mean([np.subtract(*gain(p, m)) for p, m in zip(fair, sets)]))
    while len(seen) < draws:
        drawn = Counter(rng.choice(pool, len(pool)).tolist())
        value = difference([[i for i in p["models"] for _ in range(drawn[i])] for p in fair])
        if not np.isnan(value):  # a draw with too few different models of a pair has no ranking
            seen.append(value)
    low, high = np.percentile(seen, [2.5, 97.5])
    return {"pairs": rows, "fair_pairs": {"pairs": len(fair), "models": len(pool), "main_minus_general": round(difference([p["models"] for p in fair]), 3), "low": round(float(low), 3), "high": round(float(high), 3)}}


def stability(data, draws=1000, seed=20261224):
    """How often the engine names the same model again when each score of the main test is drawn from its margin of error."""
    rng, tests, out = np.random.default_rng(seed), {b["id"]: b for b in data["benchmarks"]}, {}
    for t in data["tasks"]:
        if t["lead"] is None:
            continue
        test, scores = tests[t["lead"]], [s for s in data["scores"] if s["benchmark"] == t["lead"] and s["headline"]]
        noise = rng.normal([s["score"] for s in scores], [error(s, test.get("n")) for s in scores], (draws, len(scores)))
        if test["unit"] == "share":
            noise = noise.clip(0, 1)
        names = lambda d: {r: p["model"] for p in shortlist(d, t, QUESTION)["picks"] for r in p["roles"]}
        first = names(data)
        again = [names(data | {"scores": [s | {"score": float(v)} for s, v in zip(scores, row)]}) for row in noise]
        out[t["id"]] = {r: {"model": m, "named_again": round(float(np.mean([a.get(r) == m for a in again])), 3), "among_the_three": round(float(np.mean([m in a.values() for a in again])), 3)} for r, m in first.items()}
    return out


if __name__ == "__main__":
    if OUT.exists():
        sys.exit("The test was already used. See reports/v2/advice/result.json.")
    data = snapshot()
    result = {"snapshot": data["built"]} | compare(data) | {"stability": stability(data)}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(result["fair_pairs"]))
