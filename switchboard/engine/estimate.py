"""Statistical estimation. Ported from the frozen `src/p1_core.py`; `tests/test_engine_parity.py` proves both agree."""
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import numpy as np
from scipy.stats import chi2

from .types import Estimate, PairedCounts, Verdict

MIN_KNOWN_MODELS = 3


def classify(mean: float, sd: float, caution: float, floor: float) -> Verdict:
    if not (np.isfinite(mean) and np.isfinite(sd)):
        return Verdict.INSUFFICIENT
    if mean - caution * sd >= -floor:
        return Verdict.SWITCH
    return Verdict.KEEP if mean + caution * sd < -floor else Verdict.INSUFFICIENT


def _estimate(method, mean, sd, caution, floor):
    mean, sd = float(mean), float(sd)
    return Estimate(method, mean, sd, mean - caution * sd, mean + caution * sd, classify(mean, sd, caution, floor))


def plain(c: PairedCounts, caution: float, floor: float, min_pairs: int = 4) -> Estimate | None:
    """Paired mean difference. The add-one keeps zero disagreements from looking certain."""
    if c.n < min_pairs:
        return None
    return _estimate("plain", c.sum_diff / c.n, np.sqrt((c.sum_abs + 1) / (c.n + 2) / c.n), caution, floor)


@dataclass(frozen=True)
class Prior:
    """What known models suggest about a new one: mean difference per task, a shared and a task-specific variance."""

    tasks: tuple[str, ...]
    mean: tuple[float, ...]
    var_shared: float
    var_task: float
    disagreement: tuple[float, ...]
    known_models: int
    source: str
    reference: tuple[str, ...]  # per task, the best known model: the only incumbent these differences describe

    def __post_init__(self):
        if not len(self.tasks) == len(self.mean) == len(self.disagreement) == len(self.reference) or len(set(self.tasks)) != len(self.tasks):
            raise ValueError("a prior needs one mean, one disagreement rate and one reference model per task")
        if self.var_shared <= 0 or self.var_task <= 0:
            raise ValueError("prior variances must be positive")
        if self.known_models < MIN_KNOWN_MODELS:
            raise ValueError(f"a prior needs at least {MIN_KNOWN_MODELS} known models")

    def covariance(self) -> np.ndarray:
        t = len(self.tasks)
        return self.var_shared * np.ones((t, t)) + self.var_task * np.eye(t)

    def noise(self, n, sum_abs, weight=4):
        return (sum_abs + weight * np.array(self.disagreement)) / (n + weight)

    def _arrays(self, counts: Mapping[str, PairedCounts]):
        zero = PairedCounts("", 0, 0.0, 0.0)
        rows = [counts.get(t, zero) for t in self.tasks]
        return (np.array([getattr(r, k) for r in rows], float) for k in ("n", "sum_diff", "sum_abs"))

    def posterior(self, counts: Mapping[str, PairedCounts]) -> tuple[np.ndarray, np.ndarray]:
        n, s, a = self._arrays(counts)
        precision, w = np.linalg.inv(self.covariance()), n / self.noise(n, a)
        cov = np.linalg.inv(precision + np.diag(w))
        return cov @ (precision @ np.array(self.mean) + w * s / np.maximum(n, 1)), cov

    def mismatch(self, counts: Mapping[str, PairedCounts]) -> bool:
        """True when the observed differences fall outside the prior's 95% predictive region."""
        n, s, a = self._arrays(counts)
        seen = n > 0
        d = int(seen.sum())
        if not d:
            return False
        gap = (s / np.maximum(n, 1) - np.array(self.mean))[seen]
        cov = self.covariance()[np.ix_(seen, seen)] + np.diag((self.noise(n, a) / np.maximum(n, 1))[seen])
        return bool(gap @ np.linalg.solve(cov, gap) > chi2.ppf(0.95, d))


def pooled(prior: Prior, counts: Mapping[str, PairedCounts], caution: float, floor: float) -> tuple[dict[str, Estimate], np.ndarray]:
    mean, cov = prior.posterior(counts)
    return {t: _estimate("pooled", mean[i], np.sqrt(cov[i, i]), caution, floor) for i, t in enumerate(prior.tasks)}, cov


def fit_prior(scores: np.ndarray, task: Sequence[str], tasks: Sequence[str], models: Sequence[str], source: str) -> Prior:
    """Learn a prior from an item x model score matrix that every known model answered in full.

    Each known model is treated as new and compared with the best of the others on each task.
    """
    scores, tasks = np.asarray(scores, float), tuple(tasks)
    if scores.ndim != 2 or scores.shape[1] < MIN_KNOWN_MODELS:
        raise ValueError(f"a prior needs at least {MIN_KNOWN_MODELS} known models")
    if len(models) != scores.shape[1]:
        raise ValueError("every score column needs a model name")
    if np.isnan(scores).any():
        raise ValueError("every known model must have a score for every history item")
    index = np.array([tasks.index(t) for t in task])
    size = np.bincount(index, minlength=len(tasks))
    if (size == 0).any():
        raise ValueError("every task needs history items")
    acc = np.array([scores[index == k].mean(0) for k in range(len(tasks))])
    diff, disagree = [], []
    for j in range(scores.shape[1]):
        rest = np.delete(np.arange(scores.shape[1]), j)
        best = rest[np.argmax(acc[:, rest], axis=1)]
        diff.append(acc[:, j] - acc[np.arange(len(tasks)), best])
        disagree.append(np.bincount(index, np.abs(scores[:, j] - scores[np.arange(len(index)), best[index]]), len(tasks)) / size)
    diff = np.array(diff)
    dev = diff - diff.mean(0)
    return Prior(tasks, tuple(map(float, diff.mean(0))), float(max(dev.mean(1).var(ddof=1), 1e-4)),
                 float(max((dev - dev.mean(1, keepdims=True)).var(ddof=1), 1e-4)), tuple(map(float, np.array(disagree).mean(0))), scores.shape[1], source,
                 tuple(models[i] for i in acc.argmax(1)))
