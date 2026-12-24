"""Plain sentences for every verdict. Fixed templates filled with computed values; no language model is involved."""
from .types import Policy, Reason, TaskDecision

TITLES = {
    Reason.CLEARS_FLOOR: "Within your limit", Reason.BELOW_FLOOR: "Worse than your limit", Reason.RANGE_CROSSES_FLOOR: "Too close to call",
    Reason.NO_LABELS: "No graded answers", Reason.TOO_FEW_PAIRS: "Too few shared answers", Reason.FAILURES_INCUMBENT: "Current model has failed calls",
    Reason.FAILURES_CHALLENGER: "New model has failed calls", Reason.PRICE_UNKNOWN: "Price missing", Reason.NO_RECURRING_SAVING: "Nothing to save", Reason.OVERALL_LIMIT: "Overall limit reached",
}
NOTES = {
    Reason.NO_PRIOR: ("No usable history", "There is no checked history of known models for every task, so the plain rule decides there."),
    Reason.PRIOR_MISMATCH: ("Unlike the models we know", "The new model's results fall outside what the history predicts. The history is ignored and the plain rule decides."),
    Reason.PRIOR_OTHER_INCUMBENT: ("History describes another model", "The history compares newcomers with the best known model on each task. Where your current model is a different one, the plain rule decides."),
    Reason.PRIOR_OTHER_VERSION: ("History may describe another version", "The history has a model with this name, but the provider and checkpoint are missing or different. The plain rule decides, because a name alone does not show that it is the same model."),
    Reason.PRIOR_OTHER_TASK: ("History may describe other work", "The history has a task with this name, but its task version is missing or different. The plain rule decides, because a name alone does not show that the work and the grading are the same."),
    Reason.RULES_DISAGREE: ("The two rules disagree", "Pooling and the plain rule give different verdicts here. Treat this one as close."),
    Reason.IDENTITY_INCOMPLETE: ("Model identity incomplete", "At least one run does not record its provider, checkpoint and date. A later run under the same name may behave differently."),
    Reason.UNPARSED_ANSWERS: ("Some answers were unreadable", "Answers that could not be read count as wrong. Check that the grader is not at fault."),
    Reason.PRICE_UNKNOWN: ("Price missing", "The saving on this task is unknown and is left out of the totals."),
    Reason.NO_RECURRING_SAVING: ("Nothing to save here", "The new model would not save money on this task at these prices, so repairing the data would not make a switch pay."),
    Reason.FEW_DIFFERENCES: ("Few answers tell the models apart", "Fewer than 10 shared answers differ here, so the range is rough and a rare kind of mistake can be missed. A model that is 5.1 points worse still gives 25 equal answers in a row about 27% of the time, and that passes a 5-point limit."),
    Reason.COST_DISAGREES: ("Logged cost and price disagree", "The cost logged in the file differs by more than 10% from tokens times price for at least one of the models. Choose which one applies to you."),
    Reason.COST_MIXED: ("Costs come from different places", "One model's cost was logged and the other's is worked out from a price. Check that both cover the same things."),
    Reason.OVERALL_WARNING: ("Overall quality could slip", "Each switch is within its own limit, but in the cautious case the whole workload would lose more than your overall limit. This is a warning. In our tests, enforcing it did not prevent enough harm to justify the savings it blocked."),
}


def pts(x: float) -> str:
    value = round(abs(x) * 100, 1)
    return f"{value:g} point{'' if value == 1 else 's'}"


def share(x: float) -> str:
    """A rate with enough digits to tell 2% from just over 2%."""
    return f"{x * 100:.4g}%"


def side(x: float) -> str:
    return "level with the current one" if abs(x) < 0.0005 else f"{pts(x)} {'better' if x > 0 else 'worse'}"


def explain(d: TaskDecision, policy: Policy) -> tuple[str, str]:
    """(why, what would change it)"""
    c, e, limit = d.counts, d.used, f"{pts(policy.task_floor)} worse"
    if e:
        basis = f"With {c.n} shared answers here, your other tasks and earlier models taken together" if e.method == "pooled" else f"On {c.n} shared answers"
        looks = f"{basis}, the new model looks {side(e.mean)}, and the decision range runs from {side(e.low)} to {side(e.high)}."
    match d.reason:
        case Reason.CLEARS_FLOOR:
            return f"{looks} All of that range is inside your limit of {limit}.", "A stricter limit, a price rise or new failures would reopen this."
        case Reason.BELOW_FLOOR:
            return f"{looks} All of that range is past your limit of {limit}.", "More answers are unlikely to help. Accepting a larger loss would."
        case Reason.RANGE_CROSSES_FLOOR:
            return f"{looks} Your limit of {limit} falls inside that range, so either answer could be right.", "More graded answers would narrow the range. The evidence planner estimates how many."
        case Reason.NO_LABELS:
            return "No item on this task has a graded answer from both models.", "Grade both models on the same items."
        case Reason.TOO_FEW_PAIRS:
            return f"Only {c.n} item{'' if c.n == 1 else 's'} on this task {'has' if c.n == 1 else 'have'} a graded answer from both models. At least {policy.min_pairs} are needed.", "Grade both models on more of the same items."
        case Reason.FAILURES_INCUMBENT | Reason.FAILURES_CHALLENGER:
            mine = d.reason is Reason.FAILURES_INCUMBENT
            k, calls = (c.incumbent_failed, c.incumbent_calls) if mine else (c.challenger_failed, c.challenger_calls)
            risk = "make it look weaker than it is, which is how harmful switches get approved" if mine else "hide a good option"
            return f"{k} of {calls} calls by the {'current' if mine else 'new'} model failed ({share(k / calls)}). Your data may no longer be representative, and scoring failures as wrong would {risk}.", "Rerun the failed calls and import the file again."
        case Reason.PRICE_UNKNOWN:
            return f"{looks} Quality is acceptable, but a price is missing, so the saving is unknown.", "Enter both prices."
        case Reason.NO_RECURRING_SAVING:
            why = "costs at least as much per request" if d.cost.saving is not None and d.cost.saving <= 0 else "would cost more in extra errors than it saves"
            return f"The new model {why} on this task, so more evidence cannot make the switch pay.", "A lower price for the new model would."
        case Reason.OVERALL_LIMIT:
            return f"{looks} This switch was withdrawn because the whole workload could lose more than {pts(policy.overall_floor)}.", "A larger overall limit, or more evidence on the biggest tasks."
