"""Prediction of missing public scores, as PROTOCOL.md describes.

    python pipeline/missing/run.py RAW_BENCHPRESS_FOLDER               the test, once
    python pipeline/missing/run.py RAW_BENCHPRESS_FOLDER sensitivity   the same with other choices of sources, see sensitivity.json
"""
import itertools
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import polars as pl

OUT = Path(__file__).resolve().parents[2] / "reports/v2/missing/result.json"
REPEATS = 5
MAKER = pl.col("source_type").is_in(["tech_report", "model_card", "official_blog", "official_model_card", "official_paper", "official_model_card_base_checkpoint", "official_repository"])
# The protocol says "not from third parties". As run, that kept 247 rows from leaderboards and silently left out 40 rows without a source type.
ROWS = {"as_run": pl.col("source_type") != "third_party", "published_by_the_maker": MAKER, "as_run_and_unknown_source": (pl.col("source_type") != "third_party") | pl.col("source_type").is_null()}


def load(folder, rows="as_run"):
    f = Path(folder)
    meta = {b["benchmark_id"]: json.loads(b["canonical_setting_json"] or "{}") for b in pl.read_parquet(f / "benchmarks.parquet").to_dicts()}
    date = {m["model_id"]: m["release_date"] for m in pl.read_parquet(f / "models.parquet").to_dicts() if m["release_date"] and len(m["release_date"]) == 10}
    rows = pl.read_parquet(f / "scores_all.parquet").filter((pl.col("audit_status") == "verified") & ROWS[rows] & pl.col("score").is_between(0, 100)).to_dicts()
    rows = [r for r in rows if r["model_id"] in date and meta.get(r["benchmark_id"], {}).get("range") in ([0, 100], [0.0, 100.0]) and meta.get(r["benchmark_id"], {}).get("higher_is_better", True)]
    models = sorted({r["model_id"] for r in rows}, key=lambda m: (date[m], m))
    n = len(models)
    train, dev, test = models[: int(n * 0.6)], models[int(n * 0.6): int(n * 0.75)], models[int(n * 0.75):]
    known = {}
    for r in rows:
        if r["model_id"] in set(train):
            known[r["benchmark_id"]] = known.get(r["benchmark_id"], 0) + 1
    marks = sorted(b for b, k in known.items() if k >= 10)
    at, col = {m: i for i, m in enumerate(models)}, {b: j for j, b in enumerate(marks)}
    x = np.full((n, len(marks)), np.nan)
    for r in rows:
        if r["benchmark_id"] in col:
            x[at[r["model_id"]], col[r["benchmark_id"]]] = r["score"]
    part = lambda ms: np.array([at[m] for m in ms if (~np.isnan(x[at[m]])).sum() >= 8])
    return x, np.array([at[m] for m in train]), part(dev), part(test), {"models": n, "benchmarks": len(marks), "cells": int((~np.isnan(x)).sum()), "train_until": date[train[-1]], "test_from": date[test[0]], "test_to": date[test[-1]]}


def offset(row, med, shrink):
    d = (row - med)[~np.isnan(row)]
    return d.sum() / (len(d) + shrink)


class Fit:
    def __init__(self, train):
        self.med = np.nanmedian(train, 0)
        self.train = train

    def b0(self, row):
        return self.med

    def b1(self, row, shrink=1.0):
        return np.clip(self.med + offset(row, self.med, shrink), 0, 100)

    def rest(self, shrink=1.0):
        return self.train - self.med - np.array([offset(r, self.med, shrink) for r in self.train])[:, None]

    def b2(self, row, k=5, shrink=1.0):
        rest, mine = self.rest(shrink), row - self.med - offset(row, self.med, shrink)
        both = ~np.isnan(rest) & ~np.isnan(mine)
        gap = np.where(both, rest - np.nan_to_num(mine), 0)
        d = np.sqrt((gap ** 2).sum(1) / np.maximum(both.sum(1), 1)) + 30 / (1 + both.sum(1))
        out = np.zeros(len(self.med))
        for j in range(len(out)):
            have = np.flatnonzero(~np.isnan(rest[:, j]) & (both.sum(1) > 0))
            near = have[np.argsort(d[have])[:k]]
            if len(near):
                w = 1 / (d[near] + 1)
                out[j] = (w * rest[near, j]).sum() / (w.sum() + 0.05)
        return np.clip(self.b1(row, shrink) + out, 0, 100)

    def lowrank(self, rank, lam, shrink=1.0):
        r, rng = self.rest(shrink), np.random.default_rng(0)
        ok = ~np.isnan(r)
        z = np.where(ok, r, 0) / 10
        v = rng.normal(0, 0.1, (r.shape[1], rank))
        eye = lam * np.eye(rank)
        for _ in range(30):
            u = np.array([np.linalg.solve(v[o].T @ v[o] + eye, v[o].T @ a[o]) for a, o in zip(z, ok)])
            v = np.array([np.linalg.solve(u[o].T @ u[o] + eye, u[o].T @ a[o]) for a, o in zip(z.T, ok.T)])
        return v, eye

    def m(self, row, model, shrink=1.0):
        v, eye = model
        mine = (row - self.med - offset(row, self.med, shrink)) / 10
        o = ~np.isnan(mine)
        return np.clip(self.b1(row, shrink) + 10 * v @ np.linalg.solve(v[o].T @ v[o] + eye, v[o].T @ mine[o]), 0, 100)


def errors(x, who, predict):
    """Per model: absolute errors on hidden cells over all repeats."""
    out = []
    for i in who:
        have, e = np.flatnonzero(~np.isnan(x[i])), []
        for s in range(REPEATS):
            hide = np.random.default_rng([s, int(i)]).permutation(have)[: len(have) // 2]
            row = x[i].copy()
            row[hide] = np.nan
            e.append(np.abs(predict(row)[hide] - x[i, hide]))
        out.append(np.concatenate(e))
    return out


mae = lambda e: float(np.mean([v.mean() for v in e]))

def experiment(folder, rows="as_run"):
    x, train, dev, test, about = load(folder, rows)
    fit = Fit(x[train])
    shrinks, ks = (0.5, 1, 3), (3, 5, 10)
    grid = {"B0 median": [(fit.b0, {})], "B1 additive": [(lambda r, s=s: fit.b1(r, s), {"shrink": s}) for s in shrinks], "B2 nearest": [(lambda r, k=k, s=s: fit.b2(r, k, s), {"k": k, "shrink": s}) for k in ks for s in shrinks],
            "M low-rank": [(lambda r, w=fit.lowrank(rank, lam, s), s=s: fit.m(r, w, s), {"rank": rank, "lambda": lam, "shrink": s}) for rank, lam, s in itertools.product((1, 2, 4, 8), (0.3, 1, 3, 10), (1, 3))]}
    report, best = {}, {}
    for name, options in grid.items():
        scored = [(mae(errors(x, dev, f)), i) for i, (f, _) in enumerate(options)]
        dev_mae, i = min(scored)
        best[name] = options[i][0]
        report[name] = {"settings": options[i][1], "dev_mae": round(dev_mae, 2)}
    baseline = min((n for n in report if n[0] == "B"), key=lambda n: report[n]["dev_mae"])
    e = {}
    for name, f in best.items():
        e[name] = errors(x, test, f)
        flat, d = np.concatenate(e[name]), np.sort(np.concatenate(errors(x, dev, f)))
        half = float(d[min(int(np.ceil(0.9 * (len(d) + 1))) - 1, len(d) - 1)])
        report[name] |= {"test_mae": round(mae(e[name]), 2), "within_5_points": round(float((flat <= 5).mean()), 3), "half_width_90": round(half, 1), "coverage_90": round(float((flat <= half).mean()), 3)}
    diff = np.array([a.mean() - b.mean() for a, b in zip(e["M low-rank"], e[baseline])])
    draws = np.random.default_rng(1).choice(diff, (2000, len(diff))).mean(1)
    lo, hi = np.percentile(draws, [2.5, 97.5])
    m = report["M low-rank"]
    checks = {"beats_baseline": bool(hi < 0), "covers_85_percent": m["coverage_90"] >= 0.85, "half_width_at_most_10": m["half_width_90"] <= 10}
    return {"data": about | {"train_models": len(train), "development_models": len(dev), "test_models": len(test), "hidden_test_cells": int(sum(len(v) for v in e[baseline]) / REPEATS)}, "best_baseline": baseline, "methods": report,
           "low_rank_minus_baseline": {"mae": round(float(diff.mean()), 2), "low": round(float(lo), 2), "high": round(float(hi), 2)}, "checks": checks, "considered_for_a_later_release": all(checks.values())}


if __name__ == "__main__":
    if sys.argv[2:] == ["sensitivity"]:
        with ProcessPoolExecutor(len(ROWS)) as pool:
            out = dict(zip(ROWS, pool.map(experiment, [sys.argv[1]] * len(ROWS), ROWS)))
        if out["as_run"] != json.loads(OUT.read_text(encoding="utf-8")):
            sys.exit("The published result was not reproduced.")
        OUT.with_name("sensitivity.json").write_text(json.dumps({"why": "Made after the test, because an audit asked which rows the filter keeps (SB2-12). It describes and decides nothing.", "results": out}, indent=1) + "\n", encoding="utf-8", newline="\n")
        sys.exit("\n".join(f"{k}: {v['data']['cells']} scores, {v['best_baseline']} {v['methods'][v['best_baseline']]['test_mae']}, low-rank {v['methods']['M low-rank']['test_mae']}, difference {v['low_rank_minus_baseline']}, usable {v['considered_for_a_later_release']}" for k, v in out.items()))
    if OUT.exists():
        sys.exit("The test was already used. See reports/v2/missing/result.json.")
    out = experiment(sys.argv[1])
    OUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(out, indent=1))
