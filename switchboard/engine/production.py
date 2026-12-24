"""What the application adds around the frozen estimator in `estimate.py`, which is kept exactly as it was tested.

These are safeguards, not research findings. `docs/method.md` lists them, and `src/production_replay.py` measures how often they
change a decision on the research data.
"""
from dataclasses import dataclass, fields

import numpy as np

from .estimate import Prior
from .types import ModelIdentity, Reason


@dataclass(frozen=True)
class SafePrior(Prior):
    """A prior with a smallest possible noise, and the exact versions of the models and tasks it was measured on."""

    reference_identity: tuple[ModelIdentity, ...] = ()
    task_versions: tuple[str | None, ...] = ()

    @classmethod
    def of(cls, p: Prior, identity=(), task_versions=()) -> "SafePrior":
        return cls(**{f.name: getattr(p, f.name) for f in fields(Prior)}, reference_identity=tuple(identity), task_versions=tuple(task_versions))

    def noise(self, n, sum_abs, weight=4):
        """At least one disagreement is always assumed, as in the plain rule. The frozen formula gives 0 when nobody ever disagreed."""
        return np.maximum(sum_abs + weight * np.array(self.disagreement), 1) / (n + weight)


def mismatch_reason(prior: Prior, task: str, incumbent: ModelIdentity | None, task_version: str | None = None) -> Reason | None:
    """Why this history cannot speak for the current model on this task, or None if it can.

    Every registered history records versions. Provider, checkpoint and task version must then be stated and equal. The run date may differ.
    A task name is not enough: "qa" in two files can be two kinds of work, and the history of one would then approve a switch on the other.
    """
    i = prior.tasks.index(task)
    if incumbent is None or incumbent.name != prior.reference[i]:
        return Reason.PRIOR_OTHER_INCUMBENT
    known = getattr(prior, "reference_identity", ())
    if known and not (incumbent.provider and incumbent.checkpoint and (incumbent.provider, incumbent.checkpoint) == (known[i].provider, known[i].checkpoint)):
        return Reason.PRIOR_OTHER_VERSION
    if (versions := getattr(prior, "task_versions", ())) and (not task_version or task_version != versions[i]):
        return Reason.PRIOR_OTHER_TASK
    return None
