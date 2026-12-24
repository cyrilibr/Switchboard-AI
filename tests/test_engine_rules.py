"""Production safeguards, tested independently of the research parity."""
import numpy as np
import pytest

from switchboard.engine import economics as M
from switchboard.engine.decide import decide
from switchboard.engine.estimate import Prior, fit_prior, plain, pooled
from switchboard.engine.overall import limit_switches, pessimistic_loss
from switchboard.engine.plan import plan_task
from switchboard.engine.quality import DuplicateObservation, count_pairs
from switchboard.engine.types import Assumptions, ModelIdentity, Outcome, PairedCounts, PairedObservation, Policy, Price, Reason, Status, TaskCost, Verdict, Workload

CHEAPER = TaskCost(0.010, 0.002)
KNOWN = ModelIdentity("m", "p", "c", "2026-12-01")


def counts(task="a", n=400, better=60, worse=40, **k):
    return PairedCounts(task, n, better - worse, better + worse, k.pop("attempted", n), **k)


def one(c, cost=CHEAPER, prior=None, **k):
    return decide({c.task: c}, Workload(1000, {c.task: 1}), {c.task: cost}, prior=prior, incumbent=KNOWN, challenger=KNOWN, **k)


def prior(mean=-0.05, tasks=("a", "b")):
    return Prior(tasks, (mean,) * len(tasks), 0.004, 0.004, (0.25,) * len(tasks), 6, "test", ("m",) * len(tasks))


def test_good_cheaper_model_switches():
    d = one(counts())
    assert d.verdict is Verdict.SWITCH and d.tasks[0].reason is Reason.CLEARS_FLOOR and d.monthly_net == pytest.approx(8.0)


def test_unknown_price_blocks_a_switch_and_is_never_zero():
    d = one(counts(), TaskCost(0.010, None))
    assert d.verdict is Verdict.INSUFFICIENT and d.tasks[0].reason is Reason.PRICE_UNKNOWN
    assert d.tasks[0].recurring_per_request is None and d.monthly_net is None and d.unknown_price_tasks == ("a",)
    assert M.request_cost(None, 100, 100) is None and M.request_cost(Price(1, 1, "2026-12-01", "x"), None, 5) is None


def test_unknown_price_does_not_hide_a_bad_model():
    d = one(counts(better=10, worse=150), TaskCost())
    assert d.verdict is Verdict.KEEP and Reason.PRICE_UNKNOWN in d.tasks[0].notes


@pytest.mark.parametrize("cost", [TaskCost(0.002, 0.010), TaskCost(0.002, 0.002)])
def test_negative_or_zero_saving_keeps(cost):
    d = one(counts(better=45, worse=45), cost)
    assert d.verdict is Verdict.KEEP and d.tasks[0].reason is Reason.NO_RECURRING_SAVING


def test_error_cost_can_reverse_the_money_side():
    c = counts(n=4000, better=400, worse=440)
    assert one(c).verdict is Verdict.SWITCH
    assert one(c, assumptions=Assumptions(error_cost=1.0)).tasks[0].reason is Reason.NO_RECURRING_SAVING


def test_no_switch_without_labels_even_with_an_optimistic_prior():
    d = decide({}, Workload(1000, {"a": 1, "b": 1}), {"a": CHEAPER, "b": CHEAPER}, prior=prior(mean=0.4), incumbent=KNOWN, challenger=KNOWN)
    assert d.verdict is Verdict.INSUFFICIENT and {t.reason for t in d.tasks} == {Reason.NO_LABELS}


def test_too_few_pairs():
    assert one(PairedCounts("a", 3, 3, 3, 3)).tasks[0].reason is Reason.TOO_FEW_PAIRS


@pytest.mark.parametrize("side,reason", [("incumbent_failed", Reason.FAILURES_INCUMBENT), ("challenger_failed", Reason.FAILURES_CHALLENGER)])
def test_failed_calls_block_verdict_on_each_side(side, reason):
    assert one(counts(attempted=500, **{side: 100})).tasks[0].reason is reason
    assert one(counts(attempted=404, **{side: 4})).verdict is Verdict.SWITCH


def test_blocked_evidence_does_not_leak_into_other_tasks():
    good = counts("b", 40, 6, 5)
    bad = counts("a", 400, 200, 0, attempted=500, incumbent_failed=100)
    w, c = Workload(1, {"a": 1, "b": 1}), {"a": CHEAPER, "b": CHEAPER}
    with_bad, without = decide({"a": bad, "b": good}, w, c, prior=prior(), incumbent=KNOWN), decide({"b": good}, w, c, prior=prior(), incumbent=KNOWN)
    assert with_bad.tasks[1].pooled == without.tasks[1].pooled


def test_failed_pairs_are_dropped_and_unparsed_counts_as_wrong():
    ok, bad = Outcome(Status.CORRECT), Outcome(Status.FAILED)
    c = count_pairs([PairedObservation("1", "a", ok, bad), PairedObservation("2", "a", bad, ok), PairedObservation("3", "a", ok, Outcome(Status.UNPARSED)), PairedObservation("4", "a", ok, Outcome(Status.MISSING))])["a"]
    assert (c.n, c.sum_diff, c.attempted, c.incumbent_failed, c.challenger_failed, c.missing, c.unparsed_challenger) == (1, -1, 3, 1, 1, 1, 1)
    assert (c.incumbent_calls, c.challenger_calls, c.better, c.worse) == (4, 3, 0, 1)  # each run is judged on the calls it made


def test_duplicates_are_refused():
    o = PairedObservation("1", "a", Outcome(Status.CORRECT), Outcome(Status.CORRECT))
    with pytest.raises(DuplicateObservation):
        count_pairs([o, o])


@pytest.mark.parametrize("status,score", [(Status.FAILED, 0.0), (Status.CORRECT, 0.0), (Status.PARTIAL, None), (Status.PARTIAL, 1.0), (Status.MISSING, 1.0)])
def test_impossible_outcomes_are_refused(status, score):
    with pytest.raises(ValueError):
        Outcome(status, score)


def test_missing_prior_falls_back_to_the_plain_rule():
    d = one(counts())
    assert d.tasks[0].used.method == "plain" and Reason.NO_PRIOR in d.notes
    assert decide({"z": counts("z")}, Workload(1, {"z": 1}), {"z": CHEAPER}, prior=prior(), incumbent=KNOWN).tasks[0].used.method == "plain"


def test_prior_that_does_not_generalise_is_dropped():
    d = decide({"a": counts("a", 400, 200, 0), "b": counts("b", 400, 200, 0)}, Workload(1, {"a": 1, "b": 1}), {"a": CHEAPER, "b": CHEAPER}, prior=prior(mean=-0.3), incumbent=KNOWN)
    assert Reason.PRIOR_MISMATCH in d.notes and d.tasks[0].pooled is None and d.tasks[0].used.method == "plain"
    fits = decide({"a": counts("a", 100, 8, 12)}, Workload(1, {"a": 1, "b": 1}), {"a": CHEAPER}, prior=prior(), incumbent=KNOWN)
    assert Reason.PRIOR_MISMATCH not in fits.notes and fits.tasks[0].used.method == "pooled"


def test_prior_needs_three_complete_models():
    with pytest.raises(ValueError):
        fit_prior(np.ones((10, 2)), ["a"] * 10, ["a"], "xy", "x")
    with pytest.raises(ValueError):
        fit_prior(np.full((10, 3), np.nan), ["a"] * 10, ["a"], "xyz", "x")


def test_unknown_identity_is_noted_not_hidden():
    d = decide({"a": counts()}, Workload(1, {"a": 1}), {"a": CHEAPER}, incumbent=ModelIdentity("m"), challenger=KNOWN)
    assert Reason.IDENTITY_INCOMPLETE in d.notes


def test_more_disagreement_never_narrows_the_range():
    sds = [plain(PairedCounts("a", 100, 0, a), 1.0, 0.05).sd for a in range(0, 101, 5)]
    assert sds == sorted(sds)


def test_withdraws_only_what_is_needed_and_never_adds():
    mean, cov, share = np.array([-0.04, -0.03, 0.05]), np.eye(3) * 1e-6, np.ones(3) / 3
    on = np.array([True, True, True])
    kept = limit_switches(mean, cov, share, on, 1.0, 0.002)
    assert kept.tolist() == [False, True, True] and pessimistic_loss(mean, cov, share, kept, 1.0) <= 0.002
    assert not limit_switches(mean, cov, share, np.zeros(3, bool), 1.0, 0.0).any()


def test_overall_limit_can_warn_instead_of_enforcing():
    c = {t: PairedCounts(t, 4000, -120, 400, 4000) for t in "ab"}
    args = (c, Workload(1, {"a": 1, "b": 1}), {"a": CHEAPER, "b": CHEAPER})
    strict, soft = decide(*args, enforce_overall=True), decide(*args)
    assert strict.withdrawn and Reason.OVERALL_LIMIT in {t.reason for t in strict.tasks}
    assert soft.switched == ("a", "b") and Reason.OVERALL_WARNING in soft.notes


def test_break_even_and_evaluation_cost_by_hand():
    # 100 items x ($1 label + $0.002 tokens) = $100.20; both sides adds 100 x ($1 + $0.01) = $101
    assert M.evaluation_cost(100, 1.0, True, 0.01, 0.002) == pytest.approx(100.2)
    assert M.evaluation_cost(100, 1.0, False, 0.01, 0.002) == pytest.approx(201.2)
    assert M.break_even(100.2, 0.008) == 12525
    assert M.break_even(100, 0) is None and M.break_even(100, -1) is None and M.break_even(None, 1) is None
    assert M.evaluation_cost(100, None, True, 0.01, 0.002) is None and M.evaluation_cost(0, None, True, None, None) == 0


def test_plan_probabilities_match_simulation():
    c, policy = PairedCounts("a", 60, -1, 15), Policy()
    p = prior(tasks=("a",)); now = pooled(p, {"a": c}, policy.pooled_caution, policy.task_floor)[0]["a"]
    step = plan_task(now, (15 + 1) / 64, CHEAPER, policy, Assumptions(label_price=1.0), steps=(200,))[0]
    rng = np.random.default_rng(0)
    noise = (15 + 1) / 64; var = 1 / (1 / 0.008 + 60 / noise); mean = var * (-0.05 / 0.008 - 1 / noise)
    truth = rng.normal(mean, np.sqrt(var), 200_000); seen = rng.normal(truth, np.sqrt(noise / 200))
    after = 1 / (1 / var + 200 / noise); post = after * (mean / var + 200 * seen / noise)
    assert step.chance_switch == pytest.approx(np.mean(post - np.sqrt(after) >= -0.05), abs=0.005)
    assert step.chance_keep == pytest.approx(np.mean(post + np.sqrt(after) < -0.05), abs=0.005)
    assert step.chance_switch + step.chance_keep + step.chance_unsettled == pytest.approx(1) and p.known_models == 6


@pytest.mark.parametrize("bad", [dict(task_floor=-0.1), dict(max_failure_rate=2), dict(min_pairs=1)])
def test_invalid_policies_are_refused(bad):
    with pytest.raises(ValueError):
        Policy(**bad)


# --- defects found in the M1 design review ---

def test_overall_limit_is_a_warning_unless_asked_for():
    import inspect
    assert inspect.signature(decide).parameters["enforce_overall"].default is False


def test_known_price_without_labels_is_not_reported_as_unknown():
    d = decide({}, Workload(1, {"a": 1}), {"a": CHEAPER}, assumptions=Assumptions(error_cost=1.0))
    assert d.tasks[0].reason is Reason.NO_LABELS and Reason.PRICE_UNKNOWN not in d.tasks[0].notes and d.unknown_price_tasks == ()


@pytest.mark.parametrize("bad", [dict(incumbent_failed=50), dict(attempted=50), dict(attempted=120, challenger_failed=30), dict(incumbent_calls=90), dict(attempted=120, challenger_calls=110)])
def test_counts_that_would_skip_the_failure_check_are_refused(bad):
    with pytest.raises(ValueError):
        PairedCounts("a", 100, 0, 0, **bad)


def test_pooling_is_used_only_against_the_model_the_prior_was_learned_for():
    other = ModelIdentity("someone else", "p", "c", "2026-12-01")
    args = ({"a": counts("a", 100, 8, 12), "b": counts("b", 100, 8, 12)}, Workload(1, {"a": 1, "b": 1}), {"a": CHEAPER, "b": CHEAPER})
    d = decide(*args, prior=prior(), incumbent=other, challenger=KNOWN)
    assert Reason.PRIOR_OTHER_INCUMBENT in d.notes and {t.used.method for t in d.tasks} == {"plain"}
    mixed = decide(*args, prior=prior(), incumbent={"a": KNOWN, "b": other}, challenger=KNOWN)
    assert [t.used.method for t in mixed.tasks] == ["pooled", "plain"] and set(mixed.beliefs) == {"a"}


@pytest.mark.parametrize("c", [counts(n=40, better=6, worse=8), PairedCounts("a", 0, 0, 0)])
def test_more_labels_are_never_requested_when_nothing_can_be_saved(c):
    d = one(c, TaskCost(0.002, 0.010))
    assert d.verdict is Verdict.KEEP and d.tasks[0].reason is Reason.NO_RECURRING_SAVING
