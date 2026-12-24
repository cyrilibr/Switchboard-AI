"""Copy the publishable research aggregates into one read-only file. Usage: python -m switchboard.replay.build_bundle [--verify]

Left out on purpose: every table of the cost study. It used LiveCodeBench, whose terms are unclear. The reliability study never did.
"""
import csv
import hashlib
import json
import math
import sys
from pathlib import Path

OUT, P1, P1B = Path(__file__).with_name("research.json"), Path("reports/phase1"), Path("reports/phase1b")
SHOWN = ("paired-pool", "simple", "simple-certified")
RULES = ["always-keep", "always-switch", "prior-only", "simple", "simple-certified", "paired-pool", "seq-betting"]
TABLES = {  # name: (file, kept columns, filter, status)
    "reliability": (P1 / "reliability_confirm.csv", ["budget", "method", "decision_loss", "switch_rate", "keep_rate", "abstain_rate", "harmful_switch", "safe_pairs_captured"], lambda r: r["arm"] == "workload" and r["method"] in RULES, "descriptive"),
    "comparisons": (P1 / "comparisons_confirm.csv", ["budget", "a", "b", "diff", "lo90", "hi90", "lineages_favouring_a", "lineages", "equal_lineage_diff"], lambda r: r["arm"] == "workload" and r["a"] == "paired-pool" and r["b"] in RULES, "confirmed"),
    "against_plain": (P1 / "x_against_certified.csv", ["budget", "arm", "diff", "lo90", "hi90", "lineages_favouring_a", "lineages"], lambda r: r["a"] == "paired-pool" and r["b"] == "simple-certified", "exploratory"),
    "by_lineage": (P1 / "by_lineage_confirm.csv", ["budget", "method", "family", "decision_loss", "switch_rate", "keep_rate", "abstain_rate", "harmful_switch", "share_of_switches_harmful", "safe_pairs_captured", "base_harm"], lambda r: r["arm"] == "workload" and r["method"] in ("always-keep", *SHOWN) and r["budget"] in ("64", "256", "1024"), "exploratory"),
    "any_harm": (P1 / "workload_confirm.csv", ["budget", "method", "overall_over_2pt", "any_harm"], lambda r: r["method"] in RULES, "descriptive"),
    "calibration": (P1 / "calibration_confirm.csv", ["budget", "method", "rmse", "bias", "cover80"], lambda r: r["arm"] == "workload" and r["method"] in ("paired-pool", "simple"), "descriptive"),
    "distance": (P1 / "x_distance.csv", ["method", "budget", "distance", "right", "wrong", "units"], lambda r: r["method"] in SHOWN, "exploratory"),
    "risk_coverage": (P1 / "x_risk_coverage.csv", ["budget", "method", "coverage", "harmful_switch", "safe_switch"], lambda r: r["budget"] == "256" and r["method"] in ("paired-pool", "simple"), "exploratory"),
    "stress_new": (P1 / "x_stress.csv", ["budget", "method", "stress", "safe_pairs_captured", "harmful_switch", "any_harm"], lambda r: r["method"] in SHOWN, "synthetic"),
    "stress_current": (P1 / "x_incumbent_failures.csv", ["budget", "method", "rate", "safe_pairs_captured", "harmful_switch", "any_harm"], lambda r: r["method"] in SHOWN, "synthetic"),
    "overall_limit": (P1B / "overall_skewed.csv", ["budget", "rule", "decision_loss", "breach_rate", "safe_share", "withdrawn"], lambda r: True, "development"),
    "prior_check": (P1B / "mismatch.csv", ["budget", "fires", "pooled_loss", "plain_loss", "with_fallback"], lambda r: True, "development"),
}


def value(text):
    try:
        x = float(text)
    except ValueError:
        return text
    return None if x != x else int(x) if x == int(x) and "." not in text else x


def count(rate, of):
    """The whole number behind a published rate."""
    n = rate * of
    assert abs(n - round(n)) < 0.05, (rate, of)
    return round(n)


def close(a, b) -> bool:
    """Same structure and words, and numbers equal to 12 digits. The last digit of a mean can differ between two runs."""
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(close(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(map(close, a, b))
    if isinstance(a, float) or isinstance(b, float):
        return type(a) in (int, float) and type(b) in (int, float) and math.isclose(a, b, rel_tol=1e-12, abs_tol=1e-15)
    return a == b and type(a) is type(b)


def build() -> dict:
    out = {}
    for name, (path, cols, keep, status) in TABLES.items():
        raw = path.read_bytes().replace(b"\r\n", b"\n")
        rows = [{c: value(r[c]) for c in cols} for r in csv.DictReader(raw.decode("utf-8").splitlines()) if keep(r)]
        assert rows, name
        out[name] = {"file": path.as_posix(), "sha256": hashlib.sha256(raw).hexdigest(), "status": status, "rows": rows}
    cfg = json.loads(Path("config/phase1.json").read_text(encoding="utf-8"))
    each = len(cfg["split_seeds"]) * cfg["probe_seeds"] * len(cfg["tasks"])  # decisions per hidden model and budget
    of = {f: len(ms) * each for f, ms in cfg["reserved"].items()}
    for r in out["reliability"]["rows"] + out["by_lineage"]["rows"]:
        r["decisions"] = of[r["family"]] if "family" in r else sum(of.values())
        r["approved"], r["approved_harmful"] = (count(r[k], r["decisions"]) for k in ("switch_rate", "harmful_switch"))
    replay = Path("reports/remediation/production_replay/production_replay.json")
    out["application"] = {"file": replay.as_posix(), "sha256": hashlib.sha256(replay.read_bytes()).hexdigest(), "status": "exploratory", "rows": json.loads(replay.read_text(encoding="utf-8"))["table"]}
    models = [{"name": m, "lineage": f, "role": role} for role in ("development", "reserved") for f, ms in cfg[role].items() for m in ms]
    caution = json.loads((P1 / "tuned.json").read_text(encoding="utf-8"))["k"]
    return {"tables": out, "models": models, "phase1b": json.loads((P1B / "result.json").read_text(encoding="utf-8")), "protocol_sha256": json.loads((P1 / "frozen.json").read_text(encoding="utf-8"))["sha256"]["config/phase1.json"],
            "caution": {"paired-pool": caution["paired-pool"], "simple": caution["simple"], "simple-certified": cfg["certified_k"]},
            "attribution": "Summary figures computed from LLMRouterBench (arXiv 2601.07206) and the benchmarks in it that this study used: ARC-Challenge, WinoGrande, MedQA, FinQA, BIG-Bench Hard, EmoryNLP, MATH-500, MathBench, LiveMathBench, MBPP, HumanEval, MMLU-Pro and GPQA. No question, answer or single result is included."}


if __name__ == "__main__":
    made = build()
    text = json.dumps(made, indent=None, separators=(",", ":")) + "\n"
    if "--verify" in sys.argv:
        held = OUT.read_text(encoding="utf-8")
        if held == text:
            print("research.json is identical to a fresh build")
        elif close(json.loads(held), json.loads(text)):
            print("research.json equals a fresh build in every number, to 12 digits, but not byte for byte")
        else:
            sys.exit("research.json does not match the report tables")
    else:
        OUT.write_text(text, encoding="utf-8", newline="\n")
