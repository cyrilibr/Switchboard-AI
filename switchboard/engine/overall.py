"""Workload-level quality limit. Off by default; `config/phase1b.json` and `reports/phase1b/` say what was tested and found."""
import numpy as np


def pessimistic_loss(mean, cov, share, on, caution) -> float:
    """Pessimistic overall accuracy loss when the tasks marked `on` move to the challenger."""
    w = np.where(on, share, 0.0)
    return float(-(w @ mean) + caution * np.sqrt(max(w @ cov @ w, 0.0)))


def limit_switches(mean, cov, share, on, caution, limit) -> np.ndarray:
    """Withdraw switches until the pessimistic overall loss is within the limit. Each step drops the most helpful one to drop."""
    on = np.array(on, bool)
    while on.any() and pessimistic_loss(mean, cov, share, on, caution) > limit:
        options = np.flatnonzero(on)
        after = [pessimistic_loss(mean, cov, share, on & (np.arange(len(on)) != i), caution) for i in options]
        on[options[int(np.argmin(after))]] = False
    return on
