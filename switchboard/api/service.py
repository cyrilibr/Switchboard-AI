"""Connects stored evidence to the engine. The engine stays free of storage and HTTP."""
import hashlib
import json
from dataclasses import asdict, dataclass

from .. import __version__
from ..advisor import advise, intent
from ..catalogue import models as catalogue
from ..engine import economics
from ..engine.decide import FAILED, decide
from ..engine.explain import NOTES, TITLES, explain, pts
from ..engine.plan import plan_task
from ..engine.production import SafePrior, mismatch_reason
from ..engine.quality import count_pairs
from ..engine.scenario import summarise
from ..engine.types import Assumptions, ModelIdentity, PairedCounts, Policy, Price, Reason, TaskCost, Verdict, Workload
from ..evidence.history import from_row
from .schemas import AdviceRequest, DecisionRequest, SaveRequest

TOKEN_COVERAGE = 0.95
DISAGREE = 0.10  # a logged cost and a price this far apart are pointed out


class NotFound(LookupError):
    pass


class BadRequest(ValueError):
    pass


class Changed(RuntimeError):
    """The answer is no longer the one the visitor was looking at."""


@dataclass
class Case:
    """Everything a decision needs, read once from the store."""

    evidence: dict
    tasks: list[str]
    who: dict[str, ModelIdentity]
    run_of: dict[str, str]
    challenger: ModelIdentity
    counts: dict[str, PairedCounts]
    usage: dict[str, dict]  # task -> side -> tokens and logged cost, over items both runs scored
    mix: dict[str, float]  # every task in the file, 0 for one that is left out
    prior: SafePrior | None
    prior_info: dict


def gather(store, q: DecisionRequest) -> Case:
    ev = store.evidence(q.evidence_id)
    if ev is None:
        raise NotFound(f"There is no evidence {q.evidence_id}. Import a file first.")
    runs, every = store.runs(q.evidence_id), ev["report"]["tasks"]
    tasks = [t for t in every if q.shares is None or q.shares.get(t, 0) > 0]
    unknown = [t for t in [*(q.shares or {}), *q.incumbent_by_task] if t not in every]
    run_of = {t: q.incumbent_by_task.get(t, q.incumbent_run) for t in tasks}
    unknown += [r for r in {*q.prices, *q.cost_basis, q.challenger_run, q.incumbent_run, *run_of.values()} if r not in runs]
    if unknown:
        raise BadRequest(f"This evidence has no task or run called {unknown[0]!r}.")
    if q.challenger_run in run_of.values():
        raise BadRequest("The new model and the current model are the same run. Choose two different runs.")
    pairs = store.pairs(q.evidence_id, {t: runs[r]["id"] for t, r in run_of.items()}, runs[q.challenger_run]["id"])
    counts, new = count_pairs(pairs), runs[q.challenger_run]["id"]
    side = {r: (store.usage(runs[r]["id"], new), store.usage(new, runs[r]["id"])) for r in set(run_of.values())}
    usage = {t: {"incumbent": side[r][0].get(t), "challenger": side[r][1].get(t)} for t, r in run_of.items()}
    if q.shares is None:  # items both runs were given. A file without any still needs weights that can be divided
        mix = {t: float(counts[t].attempted) if t in counts else 0.0 for t in every}
        mix = mix if any(mix.values()) else dict.fromkeys(every, 1.0)
    else:
        mix = {t: q.shares.get(t, 0.0) for t in every}
    who, challenger = {t: store.identity(runs[r]) for t, r in run_of.items()}, store.identity(runs[q.challenger_run])
    prior, info = pick_prior(store, q, ev, who, challenger)
    return Case(ev, tasks, who, run_of, challenger, counts, usage, mix, prior, info)


def task_versions(ev) -> dict[str, str]:
    return ev["report"].get("task_versions", {})  # files imported by an earlier release have none


OUTDATED = "The history was checked with another engine version. Register it again."


def histories(store) -> list[dict]:
    """Registered histories as they are shown. One that would be refused for its engine version is not shown as usable."""
    return [r if r["engine_version"] == __version__ else {**r, "usable": False, "validation": {**r["validation"], "reason": OUTDATED}} for r in store.priors()]


def refusal(store, row, ev, who, challenger) -> str | None:
    """Why this history must not be used for this comparison."""
    body, checks = row["body"], row["validation"]
    if row["engine_version"] != __version__:
        return OUTDATED
    if not row["usable"]:
        return checks.get("reason") or "The registered history did worse than the plain rule in its own check, so it is not used."
    if body["synthetic"] != ev["synthetic"]:
        return "The registered history is invented example data, so it is used only with the example." if body["synthetic"] else "The registered history is real, so it is not used with the invented example."
    if not set(who) & set(body["tasks"]):
        return "The registered history covers other tasks."
    if challenger.name.casefold() in {m[0].casefold() for m in body["models"]}:  # a name is enough to refuse, although it is not enough to trust
        return "The new model is already part of the registered history. The history only says how a newcomer compares, so it would be counted twice."
    prior, versions = from_row(row), task_versions(ev)
    unfit = {mismatch_reason(prior, t, m, versions.get(t)) for t, m in who.items() if t in body["tasks"]}
    if None not in unfit:  # the reason of the task that came closest
        return NOTES[next(r for r in (Reason.PRIOR_OTHER_TASK, Reason.PRIOR_OTHER_VERSION, Reason.PRIOR_OTHER_INCUMBENT) if r in unfit)][1]
    if n := store.shared_items(row["evidence_id"], ev["id"]):
        return f"The registered history shares {n} items with this evidence. Counting them twice would overstate certainty."
    return None


def pick_prior(store, q, ev, who, challenger):
    """The chosen history, or else the newest one, if it may speak for this comparison. Otherwise the plain rule decides and the reason is shown."""
    none = lambda message: (None, {"id": None, "sha256": None, "message": message})
    if not q.use_history:
        return none("History was switched off for this decision.")
    rows = store.priors()
    if q.history_id is not None and not (rows := [r for r in rows if r["id"] == q.history_id]):
        raise BadRequest(f"There is no registered history {q.history_id}.")
    reasons = []
    for row in reversed(rows):
        why = refusal(store, row, ev, who, challenger)
        if why is None:
            v, k = row["validation"], row["body"]["known_models"]
            families = len(v["families_held_out"])
            message = f"{k} known models from {row['body']['source']}, checked on {families} {'family' if families == 1 else 'families'} left out in turn."
            if v["families_unknown"]:
                message += f" {len(v['families_unknown'])} of them state no family and were treated as unrelated, which can make that check too easy."
            return from_row(row), {"id": row["id"], "sha256": row["sha256"], "message": message}
        reasons.append(why)
    return none(reasons[0] if reasons else "No history of known models has been registered.")


UNKNOWN = {"input": None, "output": None, "basis": "unknown", "as_of": None, "source": None, "stale": False}


def quotes(q: DecisionRequest, case: Case) -> dict[str, dict]:
    """The price of each run. One model name can stand for two providers or versions, so nothing is shared between runs."""
    out = {}
    for run, who in {**{case.run_of[t]: case.who[t] for t in case.tasks}, q.challenger_run: case.challenger}.items():
        listed = catalogue.prices().get(who.name)
        if run in q.prices:
            p = q.prices[run]
            a, b = (p.input_per_million, p.output_per_million) if p else (None, None)
            quote = {**UNKNOWN, "input": a, "output": b, "basis": "unknown" if a is None and b is None else "partial" if a is None or b is None else "entered", "source": None if a is None and b is None else "Entered by you"}
        elif listed:
            quote = {"input": listed.input_per_million, "output": listed.output_per_million, "basis": "listed", "as_of": listed.as_of, "source": listed.source, "stale": catalogue.stale(listed)}
        else:
            quote = dict(UNKNOWN)
        side = "challenger" if run == q.challenger_run else "incumbent"
        use = [case.usage[t][side] for t in case.tasks if case.usage[t][side] and (run == q.challenger_run or case.run_of[t] == run)]
        out[run] = {**quote, "model": who.name, "logged": any(logged_cost(u) is not None for u in use), "choice": q.cost_basis.get(run)}
    return out


def logged_cost(use: dict | None) -> float | None:
    return use["cost"] if use and use["cost"] is not None and use["with_cost"] >= TOKEN_COVERAGE * use["n"] else None


def unit_cost(quote: dict, use: dict | None, entered: bool) -> tuple[float | None, str, bool]:
    """(USD per request, where it came from, whether log and price disagree). An entered price wins, then what was logged, then a list price."""
    priced = quote["input"] is not None and quote["output"] is not None and use and use["with_tokens"] >= TOKEN_COVERAGE * use["n"]
    by_price = economics.request_cost(Price(quote["input"], quote["output"], quote["as_of"] or "", quote["source"]), use["tin"], use["tout"]) if priced else None
    logged = logged_cost(use)
    apart = by_price is not None and logged is not None and abs(by_price - logged) > DISAGREE * max(by_price, logged)
    choice = quote["choice"] or ("price" if entered or logged is None else "logged")
    cost, basis = (logged, "logged") if choice == "logged" else (by_price, quote["basis"])
    return cost, "unknown" if cost is None else basis, apart


def judge(q: DecisionRequest, case: Case):
    """Verdicts and money for one set of settings. Nothing is read from or written to the store."""
    prices, costs, basis, doubts = quotes(q, case), {}, {}, {}
    for t in case.tasks:
        cost = lambda run, side: unit_cost(prices[run], case.usage[t][side], run in q.prices)
        (old, b1, x1), (new, b2, x2) = cost(case.run_of[t], "incumbent"), cost(q.challenger_run, "challenger")
        costs[t] = TaskCost(old, None if new is None else new * q.challenger_price_multiple / (1 - q.challenger_retry_rate))
        basis[t] = {"incumbent": b1, "challenger": b2}
        doubts[t] = [r for r, on in ((Reason.COST_DISAGREES, x1 or x2), (Reason.COST_MIXED, "unknown" not in (b1, b2) and (b1 == "logged") != (b2 == "logged"))) if on]
    policy = Policy(task_floor=q.task_floor, overall_floor=q.overall_floor)
    size = {t: case.counts[t].attempted if t in case.counts else 0 for t in case.tasks}
    work = Workload(q.monthly_requests, {t: case.mix[t] for t in case.tasks})
    money = Assumptions(q.error_cost, q.label_price, q.incumbent_graded)
    d = decide(case.counts, work, costs, policy, money, case.prior, case.who, case.challenger, task_versions=task_versions(case.evidence))
    labels = size if q.planned_labels is None else split_labels(q.planned_labels, case.tasks)
    return d, policy, money, doubts, basis, prices, summarise(d, work, money, labels, q.months, q.challenger_outage)


def split_labels(total: int, tasks: list[str]) -> dict[str, int]:
    return {t: total // len(tasks) + (i < total % len(tasks)) for i, t in enumerate(tasks)}


def headline(d, challenger: str) -> str:
    n, k = len(d.switched), len(d.tasks)
    wait = sum(t.verdict is Verdict.INSUFFICIENT for t in d.tasks)
    more = f" {wait} {'task needs' if wait == 1 else 'tasks need'} better evidence." if wait else ""
    if n == k:
        return f"Switch to {challenger}{'' if k == 1 else f' on all {k} tasks'}."
    if n:
        return f"Switch {n} of {k} tasks to {challenger}.{more}"
    return f"Keep the current model.{more}" if wait < k else "Not enough evidence to decide yet."


def sensitivity(q: DecisionRequest, case: Case) -> list[dict]:
    """One input moved at a time, everything else held."""
    moves = [("Monthly requests", "monthly_requests", q.monthly_requests / 2, q.monthly_requests * 2, "halved", "doubled"),
             ("New model's price", "challenger_price_multiple", q.challenger_price_multiple / 2, min(q.challenger_price_multiple * 2, 100), "halved", "doubled"),
             ("Quality limit per task", "task_floor", max(q.task_floor - 0.02, 0), min(q.task_floor + 0.02, 0.5), f"{pts(max(q.task_floor - 0.02, 0))}", f"{pts(min(q.task_floor + 0.02, 0.5))}")]
    if q.label_price is not None:
        moves.append(("Price per graded answer", "label_price", q.label_price / 2, min(q.label_price * 2, 1e6), "halved", "doubled"))
    if q.error_cost:
        moves.append(("Cost of a wrong answer", "error_cost", q.error_cost / 2, min(q.error_cost * 2, 1e6), "halved", "doubled"))
    out = []
    for name, field, low, high, a, b in moves:
        ends = []
        for value, label in ((low, a), (high, b)):
            d, *_, eco = judge(q.model_copy(update={field: value}), case)
            ends.append({"label": label, "net": eco["net_over_period"], "monthly_net": eco["monthly_net"], "switched": len(d.switched)})
        out.append({"input": name, "low": ends[0], "high": ends[1]})
    return out


def cost_sources(q: DecisionRequest, case: Case, basis) -> dict[str, set[str]]:
    """Where the cost of each run really came from, over the tasks it has a part in."""
    return {run: {basis[t][side] for t in case.tasks for side, x in (("incumbent", case.run_of[t]), ("challenger", q.challenger_run)) if x == run} for run in {*case.run_of.values(), q.challenger_run}}


def inputs(q: DecisionRequest, case: Case, prices, used, eco) -> list[dict]:
    yes = lambda x, f: "not stated" if x is None else f(x)
    rows = [("Quality limit per task", pts(q.task_floor), "policy"), ("Overall quality limit (warning only)", pts(q.overall_floor), "policy"), ("Requests per month", f"{q.monthly_requests:,.0f}", "assumed"),
            ("Task mix", "entered" if q.shares else "same as the evidence file", "assumed"), ("Price per graded answer", yes(q.label_price, lambda x: f"${x:g}"), "assumed"), ("Cost of one extra wrong answer", f"${q.error_cost:g}", "assumed"),
            ("Current model already graded", "yes" if q.incumbent_graded else "no", "assumed"), ("Graded items counted as testing cost", f"{eco['labels']:,}", "measured" if q.planned_labels is None else "assumed")]
    if q.challenger_price_multiple != 1:
        rows.append(("New model's price multiplied by", f"{q.challenger_price_multiple:g}", "assumed"))
    if q.challenger_outage:
        rows.append(("Time the new model is unavailable", f"{q.challenger_outage:.1%}", "assumed"))
    if q.challenger_retry_rate:
        rows.append(("New model's calls that must be repeated", f"{q.challenger_retry_rate:.1%}", "assumed"))
    for run, p in prices.items():
        name = p["model"] if p["model"] == run else f"{p['model']} ({run})"
        if used[run] == {"logged"}:
            rows.append((f"Cost of {name}", "as logged in the evidence file", "measured"))
            continue
        side = lambda x: "unknown" if x is None else f"${x:g}"
        value = "unknown" if p["input"] is None and p["output"] is None else f"{side(p['input'])} in, {side(p['output'])} out" + (f" (list price for this name, read {p['as_of']})" if p["as_of"] else "")
        rows.append((f"Price of {name}, per million tokens", value + ("; logged cost on some tasks" if "logged" in used[run] else ""), {"listed": "listed", "entered": "assumed"}.get(p["basis"], "unknown")))
    return [dict(zip(("name", "value", "kind"), r)) for r in rows]


def evaluate(store, q: DecisionRequest) -> tuple[dict, Case]:
    case = gather(store, q)
    d, policy, money, doubts, basis, prices, eco = judge(q, case)
    volume, tasks, used = q.monthly_requests * (1 - q.challenger_outage), [], cost_sources(q, case, basis)
    for t in d.tasks:
        why, change = explain(t, policy)
        i = case.prior.tasks.index(t.task) if t.pooled else None
        each = t.recurring_per_request if t.verdict is Verdict.SWITCH else None if t.cost.saving is None else max(t.cost.saving, 0.0)
        before = None if i is None else {"mean": case.prior.mean[i], "sd": (case.prior.var_shared + case.prior.var_task) ** 0.5}
        tasks.append({"task": t.task, "verdict": t.verdict, "reason": t.reason, "reason_title": TITLES[t.reason], "why": why, "change": change, "notes": [{"code": n, "title": NOTES[n][0], "text": NOTES[n][1]} for n in (*t.notes, *doubts[t.task])], "share": t.share,
                      "incumbent": case.who[t.task].name, "counts": asdict(t.counts), "used": t.used and asdict(t.used), "plain": t.plain and asdict(t.plain),
                      "pooled": t.pooled and asdict(t.pooled), "prior": before, "cost": {"incumbent": t.cost.incumbent, "challenger": t.cost.challenger, "saving": t.cost.saving, "basis": basis[t.task]}, "recurring": t.recurring_per_request,
                      "monthly": None if each is None else each * t.share * volume})  # what the switch earns, or would save if it were made
    ev = case.evidence
    general = [{"code": n, "title": NOTES[n][0], "text": NOTES[n][1]} for n in d.notes]
    for code in (Reason.COST_DISAGREES, Reason.COST_MIXED):  # said once for the whole decision as well, so that nobody has to open a task to learn it
        if where := [t for t in case.tasks if code in doubts[t]]:
            general.append({"code": code, "title": NOTES[code][0], "text": f"{NOTES[code][1]} This concerns {', '.join(where[:5])}{f' and {len(where) - 5} more' if len(where) > 5 else ''}."})
    if stale := sorted({p["model"] for r, p in prices.items() if p["stale"] and "listed" in used[r]}):
        general.append({"code": "price_stale", "title": "Price may be out of date", "text": f"The listed price of {', '.join(stale)} was read more than {catalogue.STALE_DAYS} days ago."})
    result = {
        "engine_version": __version__, "input_sha256": fingerprint(q, case), "headline": headline(d, case.challenger.name), "verdict": d.verdict, "challenger": asdict(case.challenger), "incumbents": sorted({m.name for m in case.who.values()}),
        "evidence": {"id": ev["id"], "filename": ev["filename"], "sha256": ev["sha256"], "synthetic": ev["synthetic"], "source": ev["source"]}, "prior": case.prior_info, "policy": asdict(policy), "tasks": tasks, "notes": general,
        "overall": {"quality_change": d.quality_change, "quality_change_low": d.quality_change_low, "limit": policy.overall_floor, "over_limit": bool(d.withdrawn), "switched_share": sum(t.share for t in d.tasks if t.task in d.switched)},
        "mix": case.mix, "economics": eco, "sensitivity": sensitivity(q, case), "prices": prices, "inputs": inputs(q, case, prices, used, eco), "settings": q.model_dump(mode="json"),
    }
    return json.loads(json.dumps(result)), case


def fingerprint(q: DecisionRequest, case: Case) -> str:
    return hashlib.sha256(json.dumps([q.model_dump(mode="json"), case.evidence["sha256"], case.prior_info["sha256"], __version__], sort_keys=True).encode()).hexdigest()


def save(store, q: SaveRequest) -> int:
    """Work the answer out again and store it, unless it differs from the one on screen."""
    asked = DecisionRequest(**q.model_dump(exclude={"expected_sha256"}))
    result, case = evaluate(store, asked)
    if q.expected_sha256 not in (None, result["input_sha256"]):
        raise Changed("The evidence history has changed since this answer was shown. Look at the new answer, then save it.")
    return store.save_decision(__version__, result["input_sha256"], case.prior_info["sha256"], asked.model_dump(mode="json"), result)


def plan(store, q: DecisionRequest) -> dict:
    """Forecast of what more labels would settle, starting from the estimate the decision uses."""
    case = gather(store, q)
    d, policy, money, *_ = judge(q, case)
    out = []
    for t in d.tasks:
        now, c, steps, message = t.used or d.beliefs.get(t.task), t.counts, None, None
        if t.reason in FAILED:
            message = "Fix the failed calls first. More answers do not repair a biased sample."
        elif now is None:
            message = "There is no starting estimate. Grade a first batch of about 64 shared items, then plan again."
        else:
            noise = float(case.prior.noise(c.n, c.sum_abs)[case.prior.tasks.index(t.task)]) if now.method == "pooled" else (c.sum_abs + 1) / (c.n + 2)
            yearly = t.share * q.monthly_requests * q.months
            steps = [{**asdict(s), "expected_net": None if s.spend is None or s.gain_per_request is None else s.gain_per_request * yearly - s.spend}
                     for s in plan_task(now, noise, t.cost, policy, money, 1 - q.challenger_outage)]
            if t.cost.saving is None and c.n == 0:
                message = "No item here has a graded answer from both models, so the cost of a request cannot be worked out yet, and no switch can be approved. Grade both models on the same items first. The chances are for your quality limit only."
            elif t.cost.saving is None:
                message = "A price is missing. Until both prices are known, no switch can be approved here, whatever the answers show. The chances are for your quality limit only."
        out.append({"task": t.task, "verdict": t.verdict, "reason": t.reason, "reason_title": TITLES[t.reason], "now": c.n, "share": t.share, "steps": steps, "message": message})
    return json.loads(json.dumps({"tasks": out, "label_price": q.label_price, "months": q.months}))


def advice(q: AdviceRequest) -> dict:
    """What the text says fills in only what the caller left open."""
    read, known = intent.suggest(q.text), {t["id"] for t in advise.snapshot()["tasks"]}
    tasks = [t["id"] for t in read["tasks"]] if q.tasks is None else q.tasks
    if wrong := [t for t in tasks if t not in known]:
        raise BadRequest(f"There is no kind of task called {wrong[0]}. Known: {', '.join(sorted(known))}.")
    needs = q.needs.model_dump() if q.needs else read["form"]
    asked = {"tasks": list(dict.fromkeys(tasks)), "priority": q.priority or read["priority"], "needs": needs, **q.model_dump(include={"stack", "give_up", "tokens_in", "tokens_out"}), "benchmarks": {k: x["id"] for k, x in read["tests"].items() if k in tasks} | q.benchmarks}
    return {"understood": read, "asked": asked, **advise.advise(asked)}
