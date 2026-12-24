"""Evidence checks that run before any statistics."""
from collections import defaultdict
from collections.abc import Iterable

from .types import FAILURES, SCORED, PairedCounts, PairedObservation, Policy, Reason, Status


class DuplicateObservation(ValueError):
    """The same item appears twice, which would count one piece of evidence as two."""


def count_pairs(observations: Iterable[PairedObservation]) -> dict[str, PairedCounts]:
    """Reduce observations to counts. A pair with a failed or missing side is dropped, never scored as wrong.

    Pass only items that at least one of the two runs was given, so a third run in the same file cannot change anything.
    """
    seen, rows = set(), defaultdict(list)
    for o in observations:
        if o.item_id in seen:
            raise DuplicateObservation(f"item {o.item_id!r} appears more than once")
        seen.add(o.item_id)
        rows[o.task].append(o)
    out = {}
    for task, obs in rows.items():
        tried = lambda side: sum(getattr(o, side).status is not Status.MISSING for o in obs)
        d = [o.challenger.score - o.incumbent.score for o in obs if o.incumbent.status in SCORED and o.challenger.status in SCORED]
        out[task] = PairedCounts(
            task, len(d), float(sum(d)), float(sum(map(abs, d))), sum(Status.MISSING not in (o.incumbent.status, o.challenger.status) for o in obs),
            sum(o.incumbent.status in FAILURES for o in obs), sum(o.challenger.status in FAILURES for o in obs),
            sum(Status.MISSING in (o.incumbent.status, o.challenger.status) for o in obs),
            sum(o.incumbent.status is Status.UNPARSED for o in obs), sum(o.challenger.status is Status.UNPARSED for o in obs),
            tried("incumbent"), tried("challenger"), sum(x > 0 for x in d), sum(x < 0 for x in d))
    return out


def gate(c: PairedCounts, policy: Policy) -> Reason | None:
    """The reason this evidence cannot support a verdict, or None. The incumbent is checked first: its failures cause harm."""
    if c.incumbent_calls and c.incumbent_failed / c.incumbent_calls > policy.max_failure_rate:
        return Reason.FAILURES_INCUMBENT
    if c.challenger_calls and c.challenger_failed / c.challenger_calls > policy.max_failure_rate:
        return Reason.FAILURES_CHALLENGER
    if c.n == 0:
        return Reason.NO_LABELS
    return Reason.TOO_FEW_PAIRS if c.n < policy.min_pairs else None
