"""Money over time for a set of verdicts. Unknown inputs give unknown outputs."""
from collections.abc import Mapping

from . import economics
from .types import Assumptions, OverallDecision, Verdict, Workload


def summarise(d: OverallDecision, w: Workload, a: Assumptions, labels: Mapping[str, int], months: float, outage: float = 0.0) -> dict:
    """`labels` are graded items per task. During an outage of the new model, traffic returns to the current one."""
    on, live = set(d.switched), 1 - outage
    spend = [economics.evaluation_cost(labels.get(t.task, 0), a.label_price, a.incumbent_graded, t.cost.incumbent, t.cost.challenger) for t in d.tasks]
    upfront = None if None in spend else sum(spend)
    known = d.recurring_per_request is not None
    rows = [t for t in d.tasks if t.task in on]
    per_request = sum(t.share * t.recurring_per_request for t in rows) * live if known else None
    monthly = None if per_request is None else per_request * w.monthly_requests
    ends = [None if monthly is None else live * w.monthly_requests * sum(t.share * (t.cost.saving + a.error_cost * x(t)) for t in rows) for x in (lambda t: t.used.low, lambda t: t.used.high)]

    def missed(verdict):
        saving = [t.share * t.cost.saving if t.cost.saving is not None else None for t in d.tasks if t.verdict is verdict]
        return None if None in saving else live * w.monthly_requests * sum(max(s, 0.0) for s in saving)

    bill = [t.cost.incumbent for t in d.tasks]
    now = None if None in bill else w.monthly_requests * sum(t.share * t.cost.incumbent for t in d.tasks)
    return {
        "monthly_cost_now": now, "monthly_net": monthly, "monthly_net_low": ends[0], "monthly_net_high": ends[1], "upfront": upfront, "labels": sum(labels.values()), "months": months,
        "unshared_calls": sum(t.counts.incumbent_calls + t.counts.challenger_calls - 2 * t.counts.attempted for t in d.tasks),
        "net_over_period": None if monthly is None or upfront is None else monthly * months - upfront,
        "break_even_requests": economics.break_even(upfront, per_request),
        "never_pays_back": upfront is not None and upfront > 0 and per_request is not None and per_request <= 0,
        "extra_errors_per_month": -d.quality_change * w.monthly_requests * live, "extra_errors_per_month_cautious": -d.quality_change_low * w.monthly_requests * live,
        "missed_undecided": missed(Verdict.INSUFFICIENT), "missed_rejected": missed(Verdict.KEEP),
    }
