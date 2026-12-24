"""The packaged engine must reproduce the frozen research numbers. Production safeguards are tested elsewhere."""
import json
from pathlib import Path

import numpy as np
import pytest

pl = pytest.importorskip("polars", reason="the research tools are not installed")
P = pytest.importorskip("p1_core", reason="the frozen research code is not part of the release package")
from switchboard.engine import estimate as E  # noqa: E402
from switchboard.engine.types import PairedCounts, Verdict  # noqa: E402

CODE = {Verdict.SWITCH: P.SWITCH, Verdict.KEEP: P.KEEP, Verdict.INSUFFICIENT: P.INSUFFICIENT}
RAW, OUT = Path("reports/phase1/raw"), Path("reports/phase1")


def history(seed, models=7, tasks=4, items=600):
    rng = np.random.default_rng(seed)
    t = rng.integers(tasks, size=items)
    return (rng.normal(size=(items, 1)) + rng.normal(0.4, 0.4, (tasks, models))[t] + rng.normal(size=(items, models)) > 0).astype(float), t


@pytest.mark.parametrize("seed", range(5))
def test_prior_and_posterior_match_research(seed):
    y, t = history(seed)
    names = tuple("abcd")
    old, new = P.PairedPool(y, t, np.arange(len(t)), 4), E.fit_prior(y, [names[i] for i in t], names, [f"m{j}" for j in range(y.shape[1])], "test")
    assert np.allclose(old.mu0, new.mean, atol=1e-13) and np.allclose(old.cov0, new.covariance(), atol=1e-13) and np.allclose(old.disc, new.disagreement, atol=1e-13)
    rng = np.random.default_rng(seed + 100)
    n = rng.integers(0, 200, 4)
    a = np.array([rng.integers(0, k + 1) for k in n])
    s = np.array([rng.integers(-k, k + 1) for k in a])
    counts = {x: PairedCounts(x, int(n[i]), float(s[i]), float(a[i])) for i, x in enumerate(names)}
    m1, c1 = old.posterior(n, s, a)
    m2, c2 = new.posterior(counts)
    assert np.allclose(m1, m2, atol=1e-12) and np.allclose(c1, c2, atol=1e-12)


def test_plain_rule_matches_research():
    rng = np.random.default_rng(0)
    for _ in range(300):
        n = int(rng.integers(4, 400)); a = int(rng.integers(0, n + 1)); s = int(rng.integers(-a, a + 1))
        mean, sd = P.paired_mean(n, s, a)
        e = E.plain(PairedCounts("t", n, s, a), 1.2816, 0.05)
        assert e.mean == pytest.approx(float(mean), abs=1e-14) and e.sd == pytest.approx(float(sd), abs=1e-14) and CODE[e.verdict] == int(P.decide(mean, sd, 1.2816, 0.05))


def test_every_saved_phase1_belief_gives_the_same_verdict():
    """All saved development and confirmation beliefs, for pooling and both simple rules."""
    tuned = json.loads((OUT / "tuned.json").read_text(encoding="utf-8"))["k"]
    checked = 0
    for tag in ("dev2", "confirm"):
        beliefs = pl.concat([pl.read_parquet(f) for f in sorted(RAW.glob(f"{tag}_*.parquet"))])
        for method, k in (("paired-pool", tuned["paired-pool"]), ("simple", tuned["simple"]), ("simple", 1.2816)):
            f = beliefs.filter(pl.col("method") == method).select("mean", "sd").unique()
            m, sd = f["mean"].to_numpy(), f["sd"].to_numpy()
            want = P.decide(m, sd, k, 0.05)
            got = [CODE[E.classify(a, b, k, 0.05)] for a, b in zip(m, sd)]
            assert (np.array(got) == want).all()
            checked += len(want)
    assert checked > 50_000
