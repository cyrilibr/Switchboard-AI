"""Combine evidence checks, statistics, money and the workload limit into verdicts with one main reason each."""
from collections.abc import Mapping

import numpy as np

from . import economics, estimate, overall, quality
from .production import mismatch_reason
from .types import Assumptions, ModelIdentity, OverallDecision, PairedCounts, Policy, Reason, TaskCost, TaskDecision, Verdict, Workload

FAILED = {Reason.FAILURES_INCUMBENT, Reason.FAILURES_CHALLENGER}
FEW = 10  # with fewer differing answers than this, the normal approximation behind both rules is rough
STATISTICAL = {Verdict.SWITCH: Reason.CLEARS_FLOOR, Verdict.KEEP: Reason.BELOW_FLOOR, Verdict.INSUFFICIENT: Reason.RANGE_CROSSES_FLOOR}


def decide(counts: Mapping[str, PairedCounts], workload: Workload, costs: Mapping[str, TaskCost], policy: Policy = Policy(), assumptions: Assumptions = Assumptions(),
           prior: estimate.Prior | None = None, incumbent: ModelIdentity | Mapping[str, ModelIdentity] | None = None,
           challenger: ModelIdentity | None = None, enforce_overall: bool = False, task_versions: Mapping[str, str] | None = None) -> OverallDecision:
    shares, tasks = workload.normalised(), tuple(workload.shares)
    held = {t: quality.gate(counts.get(t, PairedCounts(t, 0, 0.0, 0.0)), policy) for t in tasks}
    # Evidence that failed a check must not leak into other tasks through pooling.
    clean = {t: counts[t] for t in tasks if t in counts and held[t] in (None, Reason.TOO_FEW_PAIRS)}
    general: list[Reason] = []
    who = {t: incumbent.get(t) if isinstance(incumbent, Mapping) else incumbent for t in tasks}
    # The prior describes "new model minus best known model", so it only speaks for the same task and only where that model is the incumbent.
    known = [t for t in tasks if prior is not None and t in prior.tasks]
    unfit = {t: mismatch_reason(prior, t, who[t], (task_versions or {}).get(t)) for t in known}
    pooled_tasks = [t for t in known if unfit[t] is None]
    if len(known) < len(tasks):
        general.append(Reason.NO_PRIOR)
    general += [r for r in (Reason.PRIOR_OTHER_INCUMBENT, Reason.PRIOR_OTHER_VERSION, Reason.PRIOR_OTHER_TASK) if r in unfit.values()]
    shared = {t: clean[t] for t in pooled_tasks if t in clean}
    if pooled_tasks and prior.mismatch(shared):
        pooled_tasks = []
        general.append(Reason.PRIOR_MISMATCH)
    pool, pool_cov = estimate.pooled(prior, shared, policy.pooled_caution, policy.task_floor) if pooled_tasks else ({}, None)
    if challenger is None or challenger.incomplete or any(m is None or m.incomplete for m in who.values()):
        general.append(Reason.IDENTITY_INCOMPLETE)

    rows = []
    for t in tasks:
        c, cost, notes = counts.get(t, PairedCounts(t, 0, 0.0, 0.0)), costs.get(t, TaskCost()), [unfit[t]] if unfit.get(t) else []
        simple = None if held[t] else estimate.plain(c, policy.plain_caution, policy.task_floor, policy.min_pairs)
        pool_t = pool.get(t) if t in pooled_tasks and not held[t] else None
        used = pool_t or simple
        money = economics.recurring(cost, used.mean if used else None, assumptions.error_cost)
        if held[t]:
            verdict, reason = Verdict.INSUFFICIENT, held[t]
        else:
            verdict, reason = used.verdict, STATISTICAL[used.verdict]
            if verdict is Verdict.SWITCH and money is None:
                verdict, reason = Verdict.INSUFFICIENT, Reason.PRICE_UNKNOWN
            elif verdict is Verdict.SWITCH and money <= 0:
                verdict, reason = Verdict.KEEP, Reason.NO_RECURRING_SAVING
            if pool_t and simple and pool_t.verdict is not simple.verdict:
                notes.append(Reason.RULES_DISAGREE)
            if c.better + c.worse < FEW:
                notes.append(Reason.FEW_DIFFERENCES)
        # Labels cannot help when even the optimistic end of the range would not repay the switch.
        best = used.high if used else None if assumptions.error_cost else 0.0
        if verdict is Verdict.INSUFFICIENT and cost.saving is not None and best is not None and cost.saving + assumptions.error_cost * best <= 0:
            if held[t] in FAILED:
                notes.append(Reason.NO_RECURRING_SAVING)  # bad data stays the reason; the price is worth knowing too
            else:
                verdict, reason = Verdict.KEEP, Reason.NO_RECURRING_SAVING
        if cost.saving is None and reason is not Reason.PRICE_UNKNOWN:
            notes.append(Reason.PRICE_UNKNOWN)
        if c.unparsed_challenger or c.unparsed_incumbent:
            notes.append(Reason.UNPARSED_ANSWERS)
        rows.append(TaskDecision(t, verdict, reason, tuple(notes), c, shares[t], used, simple, pool_t, cost, money))

    # Workload limit over the switches that survived every per-task rule.
    mean = np.array([r.used.mean if r.used else 0.0 for r in rows])
    share = np.array([r.share for r in rows])
    cov = np.diag([r.used.sd**2 if r.used else 0.0 for r in rows])
    here = [i for i, r in enumerate(rows) if r.pooled]
    if here:
        there = [prior.tasks.index(tasks[i]) for i in here]
        cov[np.ix_(here, here)] = pool_cov[np.ix_(there, there)]
    caution = policy.pooled_caution if len(here) == len(rows) else policy.plain_caution
    on = np.array([r.verdict is Verdict.SWITCH for r in rows])
    kept = overall.limit_switches(mean, cov, share, on, caution, policy.overall_floor)
    withdrawn = tuple(r.task for r, a, b in zip(rows, on, kept) if a and not b)
    if withdrawn and enforce_overall:
        rows = [TaskDecision(**{**r.__dict__, "verdict": Verdict.INSUFFICIENT, "reason": Reason.OVERALL_LIMIT}) if r.task in withdrawn else r for r in rows]
        on = kept
    elif withdrawn:
        general.append(Reason.OVERALL_WARNING)
    done = [r for r, o in zip(rows, on) if o]
    saving = sum(r.share * r.cost.saving for r in done)
    net = sum(r.share * r.recurring_per_request for r in done)
    unknown = tuple(r.task for r in rows if r.cost.saving is None)
    known_any = bool(done) or all(r.reason is not Reason.PRICE_UNKNOWN for r in rows)
    verdict = Verdict.SWITCH if done else Verdict.KEEP if all(r.verdict is Verdict.KEEP for r in rows) else Verdict.INSUFFICIENT
    return OverallDecision(verdict, tuple(rows), tuple(general), tuple(r.task for r in done), withdrawn, float(np.where(on, share, 0) @ mean),
                           -overall.pessimistic_loss(mean, cov, share, on, caution) if on.any() else 0.0, float(saving) if known_any else None, float(net) if known_any else None,
                           float(net * workload.monthly_requests) if known_any else None, unknown, {t: pool[t] for t in pooled_tasks if held[t] not in FAILED})
