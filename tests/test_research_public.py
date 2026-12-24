"""Checks anybody can run on the published research figures. They need no private record: the arithmetic must hold inside `research.json`."""
import json
from pathlib import Path

import pytest

DATA = json.loads((Path(__file__).parents[1] / "switchboard/replay/research.json").read_text(encoding="utf-8"))
T = {k: v["rows"] for k, v in DATA["tables"].items()}
LOSS = {(r["budget"], r["method"]): r for r in T["reliability"]}
NEAR = dict(abs=2.1e-5)  # the tables hold five decimals


def test_the_three_verdicts_add_up_and_counts_match_rates():
    for r in T["reliability"] + T["by_lineage"]:
        assert r["switch_rate"] + r["keep_rate"] + r["abstain_rate"] == pytest.approx(1, **NEAR)
        assert r["approved"] / r["decisions"] == pytest.approx(r["switch_rate"], **NEAR) and r["approved_harmful"] / r["decisions"] == pytest.approx(r["harmful_switch"], **NEAR)
        assert r["approved_harmful"] <= r["approved"]


def test_decision_loss_follows_from_the_verdicts():
    """1 for a harmful approval, 0.25 for a safe switch not made."""
    for r in T["reliability"]:
        safe = 1 - LOSS[r["budget"], "always-switch"]["harmful_switch"]
        assert r["decision_loss"] == pytest.approx(r["harmful_switch"] + 0.25 * (safe - (r["switch_rate"] - r["harmful_switch"])), **NEAR), r
    for r in T["by_lineage"]:
        assert r["decision_loss"] == pytest.approx(r["harmful_switch"] + 0.25 * (1 - r["base_harm"] - r["switch_rate"] + r["harmful_switch"]), **NEAR), r


def test_the_registered_comparison_is_the_difference_of_two_published_losses():
    for r in T["comparisons"]:
        assert r["diff"] == pytest.approx(LOSS[r["budget"], r["a"]]["decision_loss"] - LOSS[r["budget"], r["b"]]["decision_loss"], **NEAR)
    main = next(r for r in T["comparisons"] if r["budget"] == 256 and r["b"] == "simple")
    assert main["lo90"] < main["diff"] < main["hi90"] < 0 and (main["lineages_favouring_a"], main["lineages"]) == (5, 6)


def test_families_add_up_to_the_whole():
    for method in ("paired-pool", "simple", "simple-certified"):
        parts, whole = [r for r in T["by_lineage"] if r["method"] == method and r["budget"] == 256], LOSS[256, method]
        assert [sum(r[k] for r in parts) for k in ("decisions", "approved", "approved_harmful")] == [whole[k] for k in ("decisions", "approved", "approved_harmful")]


def test_the_numbers_quoted_in_the_documents():
    pool = LOSS[256, "paired-pool"]
    assert (pool["approved"], pool["approved_harmful"], pool["decisions"]) == (797, 27, 3600)
    assert (LOSS[256, "simple"]["approved"], LOSS[256, "simple"]["approved_harmful"], LOSS[256, "simple-certified"]["approved"], LOSS[256, "simple-certified"]["approved_harmful"]) == (426, 15, 716, 36)
    family = {r["family"]: (r["approved_harmful"], r["approved"]) for r in T["by_lineage"] if r["method"] == "paired-pool" and r["budget"] == 256}
    assert (family["granite33"], family["qwen3"], family["internlm3"]) == ((7, 12), (2, 459), (10, 45))
    app = {r["rule"]: r for r in T["application"] if r["budget"] == 256}
    assert app["frozen pooling"]["decision_loss"] == pytest.approx(pool["decision_loss"], **NEAR) and app["application without history"]["approved"] == 716


def test_nothing_from_the_cost_study_or_an_unclear_source_is_published():
    text = json.dumps(DATA).lower()
    for word in ("livecodebench", "swe-bench", "econ_", "break_even", "saving_share", "label_price"):
        assert word not in text
    assert {m["role"] for m in DATA["models"]} == {"development", "reserved"}
