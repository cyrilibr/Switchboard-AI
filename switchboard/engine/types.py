"""Typed inputs and outputs of the decision engine.

Differences are always challenger minus incumbent accuracy, so a loss is a negative difference.
"""
from dataclasses import dataclass, field
from enum import StrEnum


class Verdict(StrEnum):
    SWITCH = "switch"
    KEEP = "keep"
    INSUFFICIENT = "insufficient"


class Status(StrEnum):
    """What happened to one model call. Only the first three carry a score."""

    CORRECT = "correct"
    PARTIAL = "partial"
    INCORRECT = "incorrect"
    UNPARSED = "unparsed"  # an answer came back but could not be read: a wrong answer, reported separately
    FAILED = "failed_call"  # the call itself failed: says nothing about correctness
    EMPTY = "empty"  # nothing came back: treated like a failed call
    MISSING = "missing"  # never run or lost


SCORED = {Status.CORRECT, Status.PARTIAL, Status.INCORRECT, Status.UNPARSED}
FAILURES = {Status.FAILED, Status.EMPTY}


class Reason(StrEnum):
    # quality
    CLEARS_FLOOR = "clears_floor"
    BELOW_FLOOR = "below_floor"
    RANGE_CROSSES_FLOOR = "range_crosses_floor"
    # evidence
    NO_LABELS = "no_labels"
    TOO_FEW_PAIRS = "too_few_pairs"
    FAILURES_INCUMBENT = "failures_incumbent"
    FAILURES_CHALLENGER = "failures_challenger"
    # money
    PRICE_UNKNOWN = "price_unknown"
    NO_RECURRING_SAVING = "no_recurring_saving"
    # workload
    OVERALL_LIMIT = "overall_limit"
    # notes that never decide on their own
    NO_PRIOR = "no_prior"
    PRIOR_MISMATCH = "prior_mismatch"
    PRIOR_OTHER_INCUMBENT = "prior_other_incumbent"
    PRIOR_OTHER_VERSION = "prior_other_version"
    PRIOR_OTHER_TASK = "prior_other_task"
    RULES_DISAGREE = "rules_disagree"
    IDENTITY_INCOMPLETE = "identity_incomplete"
    UNPARSED_ANSWERS = "unparsed_answers"
    OVERALL_WARNING = "overall_warning"
    FEW_DIFFERENCES = "few_differences"
    COST_DISAGREES = "cost_disagrees"
    COST_MIXED = "cost_mixed"


@dataclass(frozen=True)
class Outcome:
    status: Status
    score: float | None = None

    def __post_init__(self):
        fixed = {Status.CORRECT: 1.0, Status.INCORRECT: 0.0, Status.UNPARSED: 0.0}
        if self.status in fixed:
            if self.score is not None and self.score != fixed[self.status]:
                raise ValueError(f"a {self.status} answer cannot have score {self.score}")
            object.__setattr__(self, "score", fixed[self.status])
        elif self.status is Status.PARTIAL:
            if self.score is None or not 0 < self.score < 1:
                raise ValueError("a partial answer needs a score strictly between 0 and 1")
        elif self.score is not None:
            raise ValueError(f"a {self.status} outcome cannot carry a score")


@dataclass(frozen=True)
class PairedObservation:
    """The same item given to both models."""

    item_id: str
    task: str
    incumbent: Outcome
    challenger: Outcome


@dataclass(frozen=True)
class PairedCounts:
    """Sufficient statistics for one task.

    `n` holds only pairs in which both answers were scored, `attempted` the items both runs were given. A run's failures are
    judged against its own calls (`incumbent_calls`, `challenger_calls`), including calls on items the other run never had.
    """

    task: str
    n: int
    sum_diff: float
    sum_abs: float
    attempted: int = 0
    incumbent_failed: int = 0
    challenger_failed: int = 0
    missing: int = 0
    unparsed_incumbent: int = 0
    unparsed_challenger: int = 0
    incumbent_calls: int | None = None  # None: the same as `attempted`
    challenger_calls: int | None = None
    better: int | None = None  # items, not score points. None: worked out from the sums, which is right only for 0 or 1 scores
    worse: int | None = None

    def __post_init__(self):
        put = lambda k, v: object.__setattr__(self, k, v)
        if self.attempted == 0:
            put("attempted", self.n)
        for k in ("incumbent_calls", "challenger_calls"):
            if getattr(self, k) is None:
                put(k, self.attempted)
        if self.better is None or self.worse is None:
            put("better", int((self.sum_abs + self.sum_diff) / 2 + 1e-9))
            put("worse", int((self.sum_abs - self.sum_diff) / 2 + 1e-9))
        if min(self.n, self.attempted, self.incumbent_failed, self.challenger_failed, self.missing) < 0:
            raise ValueError("counts cannot be negative")
        if self.sum_abs > self.n + 1e-9 or abs(self.sum_diff) > self.sum_abs + 1e-9:
            raise ValueError("differences are larger than the number of pairs allows")
        if not self.n <= self.attempted <= min(self.incumbent_calls, self.challenger_calls) or self.better + self.worse > self.n:
            raise ValueError("there are more scored pairs than shared items, or more shared items than calls")
        if self.n + self.incumbent_failed > self.incumbent_calls or self.n + self.challenger_failed > self.challenger_calls:
            raise ValueError("scored and failed calls exceed the number of calls")


@dataclass(frozen=True)
class ModelIdentity:
    name: str
    provider: str | None = None
    checkpoint: str | None = None
    run_date: str | None = None

    @property
    def incomplete(self) -> bool:
        return not (self.provider and self.checkpoint and self.run_date)


@dataclass(frozen=True)
class Price:
    """List price in USD per million tokens. Use None for the whole price when it is unknown, never 0."""

    input_per_million: float
    output_per_million: float
    as_of: str
    source: str

    def __post_init__(self):
        if self.input_per_million < 0 or self.output_per_million < 0:
            raise ValueError("a price cannot be negative")


@dataclass(frozen=True)
class TaskCost:
    """USD per request on one task. None means unknown and stays unknown in every calculation."""

    incumbent: float | None = None
    challenger: float | None = None

    @property
    def saving(self) -> float | None:
        return None if self.incumbent is None or self.challenger is None else self.incumbent - self.challenger


@dataclass(frozen=True)
class Policy:
    """Business tolerances applied to uncertain estimates. They are not guarantees of realised quality."""

    task_floor: float = 0.05
    overall_floor: float = 0.02
    pooled_caution: float = 1.0
    plain_caution: float = 1.2816
    min_pairs: int = 4
    max_failure_rate: float = 0.02

    def __post_init__(self):
        if not 0 <= self.task_floor < 1 or not 0 <= self.overall_floor < 1:
            raise ValueError("a floor must be between 0 and 1")
        if self.pooled_caution < 0 or self.plain_caution < 0 or self.min_pairs < 4 or not 0 <= self.max_failure_rate <= 1:
            raise ValueError("caution cannot be negative, at least 4 pairs are needed and a failure rate is between 0 and 1")


@dataclass(frozen=True)
class Workload:
    monthly_requests: float
    shares: dict[str, float]

    def __post_init__(self):
        if self.monthly_requests < 0 or not self.shares or min(self.shares.values()) < 0 or sum(self.shares.values()) <= 0:
            raise ValueError("a workload needs a volume and at least one task with a positive share")

    def normalised(self) -> dict[str, float]:
        total = sum(self.shares.values())
        return {t: s / total for t, s in self.shares.items()}


@dataclass(frozen=True)
class Assumptions:
    """Numbers nobody measured. They are entered by the user and labelled as assumptions everywhere."""

    error_cost: float = 0.0  # USD lost per extra wrong answer
    label_price: float | None = None  # USD per trusted label, None = not stated
    incumbent_graded: bool = True  # are the incumbent's answers on new test items already labelled?


@dataclass(frozen=True)
class Estimate:
    """Estimated difference and the decision range `mean +/- caution * sd` that is compared with the floor."""

    method: str
    mean: float
    sd: float
    low: float
    high: float
    verdict: Verdict


@dataclass(frozen=True)
class TaskDecision:
    task: str
    verdict: Verdict
    reason: Reason
    notes: tuple[Reason, ...]
    counts: PairedCounts
    share: float
    used: Estimate | None
    plain: Estimate | None
    pooled: Estimate | None
    cost: TaskCost
    recurring_per_request: float | None


@dataclass(frozen=True)
class OverallDecision:
    verdict: Verdict
    tasks: tuple[TaskDecision, ...]
    notes: tuple[Reason, ...]
    switched: tuple[str, ...]
    withdrawn: tuple[str, ...]
    quality_change: float  # expected overall accuracy change of the approved switches
    quality_change_low: float  # pessimistic end of the same number
    saving_per_request: float | None  # averaged over the whole workload, approved switches only
    recurring_per_request: float | None
    monthly_net: float | None
    unknown_price_tasks: tuple[str, ...] = field(default=())
    beliefs: dict[str, Estimate] = field(default_factory=dict)  # pooled estimate wherever history applies, also below the minimum number of pairs
