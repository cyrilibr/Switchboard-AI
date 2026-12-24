"""Data for the offline demo, and reference answers that hold its TypeScript engine to this one.

Writes web/src/demo.json and web/tests/parity.json. Usage: python -m switchboard.replay.build_demo
"""
import json
import tempfile
from contextlib import closing
from dataclasses import asdict
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from scipy.stats import chi2

from .. import __version__
from ..api import main, service
from ..api.schemas import DecisionRequest
from ..engine.economics import break_even
from ..engine.estimate import Prior, pooled
from ..engine.explain import NOTES, TITLES
from ..engine.plan import plan_task
from ..engine.production import SafePrior
from ..engine.types import Assumptions, Estimate, PairedCounts, Policy, TaskCost, Verdict
from ..evidence.store import Store
from .challenge import PRIOR, cases

WEB = Path(__file__).parent.parent.parent / "web"
DROP = ("inputs", "input_sha256")  # only a saved record needs these, and the demo saves nothing


def settings(rng, base, tasks, runs) -> dict:
    """Random settings inside the ranges the controls allow."""
    pick = lambda *options: options[rng.integers(len(options))]
    s = {**base, "task_floor": round(rng.integers(0, 31) * 0.005, 3), "overall_floor": pick(0.0, 0.01, 0.02, 0.05), "monthly_requests": pick(0, 1000, 250_000, 7_300_000),
         "challenger_price_multiple": round(float(rng.uniform(0.25, 9)), 2), "label_price": pick(None, 0.0, 0.05, 0.5, 8.0), "error_cost": pick(0.0, 0.0, 0.02, 0.5, 5.0), "incumbent_graded": bool(rng.integers(2)),
         "planned_labels": pick(None, None, 0, 7, 640), "months": pick(1, 12, 30), "challenger_outage": pick(0.0, 0.05, 0.2, 1.0), "challenger_retry_rate": pick(0.0, 0.1, 0.5), "use_history": bool(rng.integers(4))}
    if rng.integers(2):
        shares = {t: int(rng.integers(0, 5)) for t in tasks}
        s["shares"] = shares if sum(shares.values()) else None
    if not rng.integers(3):
        s["prices"] = {r: pick(None, {"input_per_million": 0.0, "output_per_million": 0.0}, {"input_per_million": 3.5, "output_per_million": 9.0}, {"input_per_million": 1.0, "output_per_million": None}, {"input_per_million": None, "output_per_million": 2.0}) for r in runs if rng.integers(2)}
    if not rng.integers(6):
        s["cost_basis"] = {r: pick("price", "logged") for r in runs if rng.integers(2)}
    return s


def units() -> dict:
    """Situations the bundled example cannot produce, taken straight from the Python engine."""
    counts = lambda n, s, a: PairedCounts("t", n, float(s), float(a))
    zero = SafePrior.of(Prior(("t", "u"), (0.0, -0.02), 1e-4, 1e-4, (0.0, 0.0), 4, "test", ("m", "m")))
    pooled_cases = [{"prior": {"tasks": p.tasks, "mean": p.mean, "var_shared": p.var_shared, "var_task": p.var_task, "disagreement": p.disagreement, "reference": p.reference}, "counts": {"t": asdict(counts(*c))}, "floor": 0.05,
                     "out": asdict(pooled(p, {"t": counts(*c)}, 1.0, 0.05)[0]["u"])} for p in (zero, PRIOR) for c in ((80, 0, 0), (4, 1, 2), (25, 0, 0)) if "u" in p.tasks]
    plans = []
    for method, mean, sd, noise in (("plain", -0.0167, 0.046, 0.129), ("pooled", -0.0256, 0.0311, 0.2), ("plain", 0.0, 0.0196, 0.0385), ("pooled", -0.2, 0.03, 0.3)):
        for old, new in ((0.01, 0.002), (0.002, 0.01), (0.01, None), (None, 0.002), (0.0, 0.0)):
            for error, label, outage in ((0.0, 0.5, 0.0), (0.05, None, 0.2), (2.0, 0.5, 1.0), (0.3, 0.0, 0.1)):
                now = Estimate(method, mean, sd, 0.0, 0.0, Verdict.INSUFFICIENT)
                plans.append({"now": asdict(now), "noise": noise, "cost": {"incumbent": old, "challenger": new}, "settings": {"error_cost": error, "label_price": label, "incumbent_graded": error != 2.0, "challenger_outage": outage},
                              "out": [asdict(x) for x in plan_task(now, noise, TaskCost(old, new), Policy(), Assumptions(error, label, error != 2.0), 1 - outage)]})
    pay = [(0.07, 0.01), (0.0700001, 0.01), (0.3, 0.1), (0.29, 0.1), (0.0, None), (0.0, -1.0), (None, 0.1), (5.0, None), (5.0, 0.0), (5.0, -0.1), (1e-9, 1.0), (128 * 0.502, 0.008), (1e6, 1e-6)]
    return {"pooled": pooled_cases, "plans": plans, "break_even": [{"spend": a, "gain": b, "out": break_even(a, b)} for a, b in pay]}


def build(folder):
    path = Path(folder) / "demo.db"
    client = TestClient(main.create_app(path), base_url="http://127.0.0.1")
    eid = client.post("/api/evidence/example").json()["evidence_id"]
    summary = next(e for e in client.get("/api/evidence").json() if e["id"] == eid)
    old, new = (r["run"] for r in summary["runs"])
    base = {"evidence_id": eid, "incumbent_run": old, "challenger_run": new, "monthly_requests": 250_000, "label_price": 0.5}
    first = client.post("/api/scenarios", json=base).json()
    rng = np.random.default_rng(2026)
    asked = [DecisionRequest(**base)] + [DecisionRequest(**settings(rng, base, summary["tasks"], [r["run"] for r in summary["runs"]])) for _ in range(150)]
    with closing(Store(path)) as store:
        case = service.gather(store, asked[0])
        renamed = store.evidence(eid)["report"]
        renamed["task_versions"]["Policy answers"] = "another rubric"
        store.db.execute("UPDATE evidence SET report = ? WHERE id = ?", (json.dumps(renamed), eid))
        other = [{"settings": q.model_dump(mode="json"), "result": {k: v for k, v in service.evaluate(store, q)[0].items() if k not in DROP}, "plan": service.plan(store, q)} for q in asked[:40]]
        store.db.rollback()  # everything below is about the example as it is
        checks = [{"settings": q.model_dump(mode="json"), "result": {k: v for k, v in service.evaluate(store, q)[0].items() if k not in DROP}, "plan": service.plan(store, q)} for q in asked]
        p = case.prior
        prior = {"tasks": p.tasks, "mean": p.mean, "var_shared": p.var_shared, "var_task": p.var_task, "disagreement": p.disagreement, "reference": p.reference, "task_versions": p.task_versions}
        data = {"engine_version": __version__, "summary": summary, "full": client.get(f"/api/evidence/{eid}").json(), "evidence": first["evidence"], "prior": prior, "prior_info": case.prior_info,
                "counts": {t["task"]: t["counts"] for t in first["tasks"]}, "usage": case.usage, "task_versions": service.task_versions(case.evidence), "mix": case.mix, "listed": first["prices"], "challenger": first["challenger"],
                "titles": TITLES, "notes": {k: list(v) for k, v in NOTES.items()}, "chi2": [float(chi2.ppf(0.95, d)) for d in range(1, len(p.tasks) + 1)],
                "challenge_prior": {"tasks": PRIOR.tasks, "mean": PRIOR.mean, "var_shared": PRIOR.var_shared, "var_task": PRIOR.var_task, "disagreement": PRIOR.disagreement, "reference": PRIOR.reference}}
    rounds = []
    for i, c in enumerate(cases()):
        for tolerance, spend, choice in ((0.05, [16, 32], "switch"), (round(0.01 + 0.02 * i, 2), [256, 64, 16], "keep"), (0.1, [], "insufficient")):
            r = client.post("/api/challenge", json={"case": c, "tolerance": tolerance, "monthly_requests": 40_000, "budget": 512}).json()
            seen = [r] + [client.post(f"/api/challenge/{r['id']}/probe", json={"labels": n}).json() for n in spend]
            rounds.append({"case": c, "spend": spend, "choice": choice, "views": [*seen, client.post(f"/api/challenge/{r['id']}/commit", json={"choice": choice}).json()]})
    write = lambda where, x: where.write_text(json.dumps(x, separators=(",", ":")) + "\n", encoding="utf-8")
    write(WEB / "src" / "demo.json", data)
    write(WEB / "tests" / "parity.json", {"decisions": checks, "other_task": other, "rounds": rounds, "units": units()})
    print(f"{len(checks)} decisions and {len(rounds)} rounds")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        build(folder)
