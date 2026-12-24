"""Blind migration challenge. Original synthetic cases: nothing here comes from a benchmark item.

Rebuild the cases with: python -m switchboard.replay.challenge
"""
import json
import secrets
from functools import lru_cache
from pathlib import Path

import numpy as np

from ..engine.estimate import Prior, plain, pooled
from ..engine.production import SafePrior
from ..engine.types import PairedCounts, Policy, Verdict

FILE = Path(__file__).with_name("cases.json")
LONGEST, STEPS = 512, (16, 32, 64, 128, 256, 512)
# What an invented history of known models would suggest. True gaps below were set by hand, not drawn from it.
PRIOR = SafePrior.of(Prior(("t",), (-0.05,), 0.0025, 0.0025, (0.22,), 6, "synthetic", ("current",)))
DECK = [  # id, task, situation, true gap, disagreement, cost now, cost new, price per graded answer
    ("refunds", "Refund requests", "Reads a customer's message and decides whether a refund applies.", -0.02, 0.22, 0.012, 0.003, 0.15),
    ("contracts", "Contract clauses", "Finds clauses that need a lawyer's attention.", -0.11, 0.30, 0.041, 0.009, 1.50),
    ("search", "Product search", "Rewrites shoppers' queries into catalogue filters.", 0.03, 0.18, 0.004, 0.001, 0.05),
    ("coding", "Expense coding", "Assigns each receipt to an accounting code.", -0.062, 0.24, 0.009, 0.002, 0.20),
    ("meetings", "Meeting notes", "Lists the decisions made in a transcript.", -0.04, 0.26, 0.030, 0.008, 0.80),
    ("incidents", "Incident reports", "Grades how severe a reported outage is.", -0.16, 0.34, 0.018, 0.002, 0.60),
    ("routing", "Email routing", "Sends each message to the right team.", 0.0, 0.10, 0.002, 0.0006, 0.04),
    ("reviews", "Code review", "Flags changes that could break production.", -0.08, 0.28, 0.055, 0.021, 2.00),
]


def build():
    cases = []
    for i, (cid, task, about, gap, dis, old, new, label) in enumerate(DECK):
        draw = np.random.default_rng([2026, i]).choice(list("+=-"), size=LONGEST, p=[(dis + gap) / 2, 1 - dis, (dis - gap) / 2])
        cases.append({"id": cid, "task": task, "about": about, "true_gap": gap, "cost_now": old, "cost_new": new, "label_price": label, "sequence": "".join(draw)})
    FILE.write_text(json.dumps({"note": "Original synthetic cases. True gaps were set by hand and answers drawn at random from them.", "cases": cases}, indent=1) + "\n", encoding="utf-8")


@lru_cache
def cases() -> dict[str, dict]:
    return {c["id"]: c for c in json.loads(FILE.read_text(encoding="utf-8"))["cases"]}


def public(c) -> dict:
    return {k: c[k] for k in ("id", "task", "about", "cost_now", "cost_new", "label_price")}


def counts(c, n) -> PairedCounts:
    s = c["sequence"][:n]
    return PairedCounts("t", n, s.count("+") - s.count("-"), s.count("+") + s.count("-"))


def estimates(c, n, tolerance):
    """(plain, pooled) for the first n graded answers."""
    p, k = Policy(), counts(c, n)
    return plain(k, p.plain_caution, tolerance), pooled(PRIOR, {"t": k}, p.pooled_caution, tolerance)[0]["t"]


def looks(n):
    """Moments at which the range is drawn: every 16 answers up to n."""
    return list(range(16, n + 1, 16))


def view(c, settings, spent) -> dict:
    """All a player may see before committing. No verdict from either rule and nothing about the truth."""
    k, trail = counts(c, spent), []
    for n in looks(spent):
        e = estimates(c, n, settings["tolerance"])[0]
        trail.append({"n": n, "mean": e.mean, "low": e.low, "high": e.high})
    return {"case": public(c), "settings": settings, "spent": spent, "remaining": settings["budget"] - spent, "better": k.better, "worse": k.worse, "same": int(k.n - k.sum_abs),
            "answers": c["sequence"][:spent], "trail": trail}


def judge(choice, safe):
    if choice == Verdict.SWITCH:
        return "good_switch" if safe else "harmful_switch"
    if choice == Verdict.KEEP:
        return "missed_saving" if safe else "good_keep"
    return "held_back" if safe else "avoided_harm"


def reveal(c, settings, spent, choice) -> dict:
    tol, volume = settings["tolerance"], settings["monthly_requests"]
    safe = c["true_gap"] >= -tol
    rules = [v.verdict if v else Verdict.INSUFFICIENT for v in (estimates(c, spent, tol) if spent else (None, None))]
    trail = [{"n": n, "plain": vars(a), "pooled": vars(b)} for n in looks(spent) for a, b in [estimates(c, n, tol)]]
    saving = volume * (c["cost_now"] - c["cost_new"])
    calls = {"you": choice, "plain": str(rules[0]), "pooled": str(rules[1])}
    return {**view(c, settings, spent), "choice": choice, "true_gap": c["true_gap"], "safe": safe, "calls": calls, "outcomes": {k: judge(v, safe) for k, v in calls.items()}, "rule_trail": trail,
            "monthly_saving": saving, "testing_cost": spent * (c["label_price"] + c["cost_new"]), "extra_errors_per_month": max(0.0, -c["true_gap"]) * volume}


class RoundError(ValueError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


class Rounds:
    """Round state in the store. Purchases and commitments are single conditional updates, so they cannot be raced."""

    def __init__(self, store):
        self.db, self.now = store.db, store.now

    def start(self, case_id, settings):
        if case_id not in cases():
            raise RoundError("not_found", "There is no such case.")
        rid = secrets.token_urlsafe(12)
        with self.db as db:
            db.execute("DELETE FROM challenge_round WHERE id NOT IN (SELECT id FROM challenge_round ORDER BY created DESC, rowid DESC LIMIT 500)")
            db.execute("INSERT INTO challenge_round (id, created, case_id, settings) VALUES (?,?,?,?)", (rid, self.now(), case_id, json.dumps(settings)))
        return self.show(rid)

    def _get(self, rid):
        r = self.db.execute("SELECT * FROM challenge_round WHERE id = ?", (rid,)).fetchone()
        if r is None:
            raise RoundError("not_found", "This round no longer exists. Start a new one.")
        return cases()[r["case_id"]], json.loads(r["settings"]), r["spent"], r["choice"]

    def show(self, rid):
        c, s, spent, choice = self._get(rid)
        return {"id": rid, "committed": choice is not None, **(reveal(c, s, spent, choice) if choice else view(c, s, spent))}

    def probe(self, rid, labels):
        budget = self._get(rid)[1]["budget"]
        with self.db as db:
            done = db.execute("UPDATE challenge_round SET spent = spent + ? WHERE id = ? AND choice IS NULL AND spent + ? <= ?", (labels, rid, labels, budget)).rowcount
        if not done:
            _, _, spent, choice = self._get(rid)
            raise RoundError("committed", "You have already committed to an answer.") if choice else RoundError("over_budget", f"Only {budget - spent} answers are left in your budget.")
        return self.show(rid)

    def commit(self, rid, choice):
        self._get(rid)
        with self.db as db:
            if not db.execute("UPDATE challenge_round SET choice = ? WHERE id = ? AND choice IS NULL", (choice, rid)).rowcount:
                raise RoundError("committed", "You have already committed to an answer.")
        return self.show(rid)


if __name__ == "__main__":
    build()
