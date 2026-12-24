"""From kinds of task and requirements to a short list of models, using only the public snapshot.

`web/src/advisor/advise.ts` holds the same rules for the browser. `web/tests/advisor.json` keeps the two equal, so change both together.
Public scores never reach the Decision Studio: they describe a public test, not the user's own work.
"""
import json
import math
from functools import lru_cache
from pathlib import Path

NEAR = 0.10  # a difference above this many points is never called close, however uncertain the scores are
GIVE_UP = 0.20  # what a low-cost choice may lose, unless the user or the test says otherwise
FILE = Path(__file__).resolve().parents[1] / "catalogue" / "snapshot.json"


@lru_cache(1)
def snapshot() -> dict:
    return json.loads(FILE.read_text(encoding="utf-8"))


def request_cost(model: dict, tokens_in: float, tokens_out: float) -> float | None:
    """List price of one request in US dollars. Hidden thinking is billed as output and is not known here."""
    p = model["price"]
    if not p or p["in"] is None or p["out"] is None:
        return None
    rate = p
    for t in p.get("tiers", []):
        if tokens_in > t["over"]:
            rate = t
    return (tokens_in * rate["in"] + tokens_out * rate["out"]) / 1e6


def error(score: dict, items: int) -> float:
    """Standard error of a score. A perfect score or a zero reports 0, which would claim certainty; then the rule of three gives its 95% limit, 3 / items."""
    return score["se"] or 3 / items / 1.96


def points(apart: float, unit: str) -> float:
    """A distance between two scores as a share of 1. For ratings made from votes it is how far above half the better one's share of the votes would be."""
    return apart if unit == "share" else 1 / (1 + 10 ** (-apart / 400)) - 0.5


def owned(model: dict, stack: dict) -> str:
    """'yes' if the user confirmed the model, 'maybe' if they only have the maker's app, else 'no'. An app does not say which models a plan includes."""
    return "yes" if model["id"] in stack["models"] else "maybe" if model["vendor"] in stack["apps"] else "no"


def refusal(model: dict, needs: dict, stack: dict, tokens_in: float, tokens_out: float) -> str | None:
    """The first requirement a model fails. A limit that is not known does not count as enough."""
    short = lambda limit, need: limit is None or limit < need
    if any(i not in model["inputs"] for i in needs["inputs"]):
        return "inputs"
    if needs["tools"] and not model["tools"]:
        return "tools"
    if needs["open_weights"] and not model["open_weights"]:
        return "open_weights"
    if short(model["context"], max(needs["context"], tokens_in + tokens_out)):
        return "context"
    if short(model["max_output"], tokens_out):
        return "output"
    if needs["only_mine"] and owned(model, stack) == "no":
        return "mine"
    if model["status"] == "beta" and owned(model, stack) != "yes":  # a test version can change or vanish, so the user has to have it already
        return "beta"
    return None


def shortlist(data: dict, task: dict, q: dict, benchmark: str | None = None) -> dict:
    needs, stack, size = q["needs"], q["stack"], (q["tokens_in"], q["tokens_out"])
    out, fit = {}, []
    for m in data["models"]:
        why = refusal(m, needs, stack, *size) or ("app" if needs.get("app") and not data["vendors"][m["vendor"]]["app_url"] else None)
        if why:
            out[why] = out.get(why, 0) + 1
        else:
            fit.append(m)
    lead = benchmark if benchmark in [task["lead"], *task["support"]] else task["lead"]
    listed = {m["id"]: request_cost(m, *size) for m in fit}
    result = {"task": task["id"], "benchmark": lead, "excluded": out, "eligible": len(fit), "unknown_price": sum(c is None for c in listed.values())}
    if lead is None:
        return result | {"give_up": None, "measured": 0, "not_measured": [], "ranked": [], "steps": [], "picks": spread(fit, listed)}
    test = next(b for b in data["benchmarks"] if b["id"] == lead)
    unit, items, limit = test["unit"], test.get("n"), test.get("give_up", GIVE_UP) if q["give_up"] is None else q["give_up"]
    head = {s["model"]: s for s in data["scores"] if s["benchmark"] == lead and s["headline"]}
    # The cost of the very runs that gave the scores, thinking included, if the test reports it. List prices would pair high-effort scores with low-effort costs.
    cost = {i: head[i]["cost"] if i in head and "cost" in head[i] else c for i, c in listed.items()}
    dear = lambda i: math.inf if cost[i] is None else cost[i]
    ranked = sorted((m["id"] for m in fit if m["id"] in head), key=lambda i: (-head[i]["score"], dear(i), i))
    result |= {"give_up": limit, "measured": len(ranked), "not_measured": sorted(m["id"] for m in fit if m["id"] not in head)}
    if not ranked:
        return result | {"ranked": [], "steps": [], "picks": []}
    best = head[ranked[0]]
    gap = {i: round(points(best["score"] - head[i]["score"], unit), 4) for i in ranked}
    near = {i: min(points(1.96 * math.sqrt(error(best, items) ** 2 + error(head[i], items) ** 2), unit), NEAR) for i in ranked}
    close = [i for i in ranked if gap[i] <= near[i]]
    cheapest = lambda ids: min((i for i in ids if cost[i] is not None and gap[i] <= limit), key=lambda i: (cost[i], -head[i]["score"], i), default=None)
    chosen = {"best": ranked[0], "balanced": cheapest(close), "economy": cheapest(ranked)}
    steps, last = [], math.inf
    for i in ranked:  # from the best score down, each model that is cheaper than all above it
        if cost[i] is not None and cost[i] < last:
            last = cost[i]
            steps.append({"model": i, "give_up": gap[i], "cost": cost[i]})
    first = {"quality": "best", "balanced": "balanced", "economy": "economy"}[q["priority"]]
    picks = []
    for role in (first, *(r for r in ("best", "balanced", "economy") if r != first)):
        i = chosen[role]
        old = next((p for p in picks if p["model"] == i), None)
        if old:
            old["roles"].append(role)
        elif i is not None:
            picks.append({"model": i, "roles": [role], "score": head[i]["score"], "gap": gap[i], "close": i in close, "cost": cost[i]})
    return result | {"ranked": [{"model": i, "score": head[i]["score"], "gap": gap[i], "close": i in close, "cost": cost[i]} for i in ranked], "steps": steps, "picks": picks}


def spread(fit: list[dict], cost: dict) -> list[dict]:
    """Without a fitting test: up to three models to try, one per third of the price range, the newest of each and from different makers. This says nothing about quality."""
    known = sorted((m for m in fit if cost[m["id"]] is not None), key=lambda m: (cost[m["id"]], m["id"]))
    n, picks, makers = len(known), [], set()
    for k, role in enumerate(("low", "middle", "high") if n > 2 else ("low", "high")[:n]):
        part = known[k * n // min(n, 3):(k + 1) * n // min(n, 3)]
        fresh = [m for m in part if m["vendor"] not in makers] or part
        newest = max(m["released"] for m in fresh)
        m = next(m for m in fresh if m["released"] == newest)
        makers.add(m["vendor"])
        picks.append({"model": m["id"], "roles": [role], "score": None, "gap": None, "close": False, "cost": cost[m["id"]]})
    return picks


def one_model(data: dict, q: dict, stages: list[dict]) -> str | None:
    """The model with the lowest list price that is close to the best in every measured stage, if several stages are measured. List prices, because tests report costs for different jobs."""
    measured = [s for s in stages if s["ranked"]]
    if len(measured) < 2:
        return None
    good = set.intersection(*({r["model"] for r in s["ranked"] if r["close"] and r["gap"] <= s["give_up"]} for s in measured))
    cost = {m["id"]: request_cost(m, q["tokens_in"], q["tokens_out"]) for m in data["models"] if m["id"] in good}
    return min((i for i in good if cost[i] is not None), key=lambda i: (cost[i], i), default=None)


def advise(q: dict, data: dict | None = None) -> dict:
    data = data or snapshot()
    tasks = {t["id"]: t for t in data["tasks"]}
    run = lambda query: [shortlist(data, tasks[t], query, q["benchmarks"].get(t)) for t in q["tasks"]]
    stages = run(q)
    # Nothing of the user's own fits: the same question without that limit, clearly marked, instead of an empty page.
    fallback = q["needs"]["only_mine"] and any(not s["picks"] for s in stages)
    if fallback:
        wide = run(q | {"needs": q["needs"] | {"only_mine": False}})
        stages = [s if s["picks"] else w | {"beyond_stack": True} for s, w in zip(stages, wide)]
    return {"built": data["built"], "stages": [{"beyond_stack": False} | s for s in stages], "one_model": one_model(data, q, stages)}
