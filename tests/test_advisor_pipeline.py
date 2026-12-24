"""The faults that an audit of 2.0.0-rc.1 found in the scripts behind the Advisor, each with the case that would show it again."""
import copy
import csv
import importlib.util
import io
import json
import urllib.error
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]


def script(path):
    spec = importlib.util.spec_from_file_location(path.replace("/", "_").removesuffix(".py"), ROOT / "pipeline" / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_a_page_that_cannot_be_read_stops_the_draw(monkeypatch):
    fetch, asked = script("intent/fetch.py"), []
    monkeypatch.setattr(fetch, "WAIT", 0)

    def busy(request, timeout):
        asked.append(request.full_url)
        raise urllib.error.HTTPError(request.full_url, 429, "Too Many Requests", {"Retry-After": "0"}, None)
    with pytest.raises(SystemExit, match="page 300 could not be read"):
        fetch.page(300, tries=3, opener=busy)
    assert len(asked) == 3

    class Page(io.BytesIO):
        headers = {"X-Revision": "another"}
    with pytest.raises(SystemExit, match="revision another"):
        fetch.page(300, opener=lambda request, timeout: Page(b"{}"))


def test_no_guess_is_not_a_right_guess():
    pytest.importorskip("sklearn")
    y = np.zeros((3, 11), int)
    y[:, 0] = [1, 1, 0]
    y[2, 1] = 1
    published, corrected = script("intent/erratum.py").strongest_right(y, np.zeros((3, 11)))
    assert round(published, 3) == 0.667 and corrected == 0  # the first round credited "writing" to every request it had not understood
    train = script("intent/train.py")
    assert train.describe(y, [{}, {}, {}], y.sum(0) > 0)["first_task_right"] == 0
    assert train.describe(y, [{"writing": 5, "coding": 2}, {"writing": 0}, {}], y.sum(0) > 0)["first_task_right"] == 0.333  # the task named first counts


@pytest.mark.parametrize("separator, letters", [(",", "utf-8-sig"), (";", "cp1252")])
def test_labels_made_by_hand_are_read_as_a_spreadsheet_saves_them(separator, letters, monkeypatch, tmp_path):
    pytest.importorskip("sklearn")
    train = script("intent/train.py")
    monkeypatch.setattr(train, "NEW", tmp_path)
    monkeypatch.setattr(train, "REPORT", tmp_path)
    made_up = [f"Fix the bug in my Python script; it prints «é» twice,\nsee line {i}" for i in range(6)] + [f"Translate café number {i} into German" for i in range(6)]
    (tmp_path / "english.json").write_text(json.dumps(made_up), encoding="utf-8")
    (tmp_path / "labels_english.txt").write_text(" ".join(f"{i}{'c' if i < 6 else 't'}" for i in range(12)), encoding="utf-8")
    train.kit()
    sheet = tmp_path / "label-kit.csv"
    with open(sheet, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    assert [r["request"] for r in rows] == made_up and not any(r["codes"] for r in rows)
    with open(sheet, "w", encoding=letters, newline="") as f:  # Excel writes semicolons and Windows letters in many countries
        out = csv.writer(f, delimiter=separator)
        out.writerows([["id", "codes", "request"], *([r["id"], "C" if i < 5 else "t", r["request"]] for i, r in enumerate(rows))])
    train.agree()
    found = json.loads((tmp_path / "agreement.json").read_text(encoding="utf-8"))
    assert found["requests"] == 12 and found["same_labels"] == 0.917 and found["kappa"] == {"coding": 0.833, "translate": 0.833}
    assert found["reader_judged_by_the_person"]["first_task_right"] == 0.917


def test_only_the_stated_sources_enter_the_missing_score_study():
    pl = pytest.importorskip("polars")
    kinds = ["tech_report", "official_repository", "leaderboard", "third_party", "third_party_aggregator", None]
    left = {name: pl.DataFrame({"source_type": kinds}).filter(rule)["source_type"].to_list() for name, rule in script("missing/run.py").ROWS.items()}
    assert left["published_by_the_maker"] == kinds[:2]
    assert None not in left["as_run"] and "leaderboard" in left["as_run"] and None in left["as_run_and_unknown_source"]


def test_thinking_budgets_are_ranked_by_size():
    rank = script("build_snapshot.py").rank
    order = ["none", "unknown", "16K", "32K", "64K", "minimal", "low", "medium", "high", "xhigh", "max"]
    assert sorted(reversed(order), key=rank) == order


def test_a_catalogue_that_the_advisor_would_misread_is_refused():
    from switchboard.advisor.advise import snapshot
    validate = script("build_snapshot.py").validate

    def spoiled(change):
        d = copy.deepcopy(snapshot())
        change(d)
        return d
    validate(snapshot())
    tiered = next(i for i, m in enumerate(snapshot()["models"]) if len(m["price"].get("tiers", [])) > 1)
    validate(spoiled(lambda d: d["models"][0].update(context=None, price={"in": None, "out": None, "check": "unknown", "as_of": "2026-12-24"})))
    for change in (lambda d: d["models"][tiered]["price"]["tiers"].reverse(), lambda d: d["models"][0].update(context=0), lambda d: d["scores"][0].update(score=1e6), lambda d: d["scores"].append(d["scores"][0]),
                   lambda d: next(s for s in d["scores"] if "cost" in s).pop("cost"), lambda d: d["tasks"][0].update(lead="nothing")):
        with pytest.raises(AssertionError):
            validate(spoiled(change))


def test_the_page_states_the_measured_accuracy_of_the_reader():
    read = lambda f: json.loads((ROOT / "reports/v2/intent-2" / f).read_text(encoding="utf-8"))
    test, split, page = read("test.json"), read("split.json"), (ROOT / "web/src/screens/How.tsx").read_text(encoding="utf-8")
    assert test["ships"] == "H"
    right, nothing = ([round(100 * test[lang]["H"][k]) for lang in ("english", "french")] for k in ("first_task_right", "nothing_found_although_there_is_a_task"))
    assert f"['First kind named is right', {right[0]}, {right[1]}]" in page and f"['Nothing recognised', {nothing[0]}, {nothing[1]}]" in page
    assert f"['Another kind named first', {100 - right[0] - nothing[0]}, {100 - right[1] - nothing[1]}]" in page
    named, guessed = ([round(100 * split[lang][k]["first_task_right"]) for lang in ("english", "french")] for k in ("named_by_a_keyword", "guessed_by_the_model"))
    assert f"right for {named[0]} of 100 in English and {named[1]} in French, and a guess for {guessed[0]} and {guessed[1]}" in page
    advisor = (ROOT / "web/src/screens/Advisor.tsx").read_text(encoding="utf-8")
    rare = read("rare.json")["result"]
    assert f"RARE = {json.dumps(list(rare)).replace(chr(34), chr(39))}" in advisor and f"right only {sum(r['right'] for r in rare.values())} times in {sum(r['found'] for r in rare.values())}" in advisor
    assert f"was right {named[0]} times in 100" in advisor and f"was right {guessed[0]} times in 100 in English and {guessed[1]} in French" in advisor


def test_the_page_states_what_the_agreement_study_found():
    r, page = json.loads((ROOT / "reports/v2/advice/result.json").read_text(encoding="utf-8")), (ROOT / "web/src/screens/How.tsx").read_text(encoding="utf-8")
    fair, first = r["fair_pairs"], {t: round(100 * v["best"]["named_again"]) for t, v in r["stability"].items()}
    assert [p["task"] for p in r["pairs"] if p["fair"]] == ["coding", "research", "vision"] and all(p["main_agrees"] > p["general_agrees"] for p in r["pairs"] if p["fair"])
    assert fair["low"] < 0 < fair["high"] and "That is not shown yet." in page  # the plan: an interval with zero in it shows nothing
    assert f"with {fair['models']} models in all" in page and f"was {fair['main_minus_general']:.2f}, with a 95% range from {fair['low']:.2f} to {fair['high']:.2f}" in page
    assert f"came first in {first['coding']} of 100 draws, for images in all of them" in page and first["vision"] == 100


def test_the_corrected_first_round_is_on_file():
    parts = json.loads((ROOT / "reports/v2/intent/erratum.json").read_text(encoding="utf-8"))["parts"]
    assert {k: v["rules_corrected"] for k, v in parts.items()} == {"first_test": 0.451, "unread_test": 0.404, "french": 0.311}


def test_the_agreement_study_finds_what_was_planted():
    pytest.importorskip("scipy")
    study = script("advice/run.py")
    rng, ids = np.random.default_rng(1), [f"m{i:02}" for i in range(30)]
    skill, noise = rng.random(30), rng.random(30)
    test = lambda i, source, **more: {"id": i, "source": source, "unit": "share", "n": 1000} | more
    score = lambda b, values: [{"model": i, "benchmark": b, "score": float(v), "se": 0.01, "headline": True} for i, v in zip(ids, values)]
    data = {"models": [{"id": i, "status": "available" if k else "beta", "vendor": "v", "released": "2026-01-01", "inputs": [], "tools": True, "open_weights": True, "context": 1e6, "max_output": 1e5, "price": {"in": k, "out": k}} for k, i in enumerate(ids)],
            "vendors": {"v": {"app_url": None}}, "benchmarks": [test("lead", "a"), test("far", "b"), test("near", "a"), test("arena-text", "c")],
            "tasks": [{"id": "t", "lead": "lead", "support": ["far", "near", "arena-text"]}, {"id": "none", "lead": None, "support": []}],
            "scores": score("lead", skill) + score("far", skill * 0.5) + score("near", skill) + score("arena-text", noise)}
    out = study.compare(data, draws=200)
    assert [(p["further"], p["fair"], p["models"]) for p in out["pairs"]] == [("far", True, 29), ("near", False, 29)]  # no test version, no pair with the general ranking itself
    far, all_fair = out["pairs"][0], out["fair_pairs"]
    assert far["main_agrees"] == 1 and far["given_up"]["main test, best"] == 0 < far["given_up"]["any, on average"]
    assert all_fair["low"] > 0.5 and all_fair["main_minus_general"] == pytest.approx(1 - far["general_agrees"], abs=0.001)
    swapped = data | {"scores": score("lead", noise) + score("far", skill) + score("near", noise) + score("arena-text", skill)}
    assert study.compare(swapped, draws=200)["fair_pairs"]["high"] < -0.5  # it can also find that the general ranking is better
    steady = study.stability(data, draws=50)
    assert list(steady) == ["t"] and 0 < steady["t"]["best"]["named_again"] <= 1


def test_the_document_states_the_figures_on_file():
    read = lambda f: json.loads((ROOT / "reports/v2" / f).read_text(encoding="utf-8"))
    text, test, study = (ROOT / "docs/advisor.md").read_text(encoding="utf-8"), read("intent-2/test.json"), read("advice/result.json")
    rows = [[c.strip(" *") for c in line.strip("|").split("|")] for line in text.splitlines() if line.startswith("|")]
    row = lambda name: [r[1:] for r in rows if r[0] == name]
    shown = lambda lang, key, style: [style.format(test[lang][m][key]) for m in ("R1", "R2", "H")]
    assert row("English, 300 requests: macro-F1") == [shown("english", "macro_f1", "{:.3f}")] and row("French, 143 requests: macro-F1") == [shown("french", "macro_f1", "{:.3f}")]
    assert row("First task named is right") == [[f"{int(100 * test[lang][m]['first_task_right'] + 0.5)}%" for m in ("R1", "R2", "H")] for lang in ("english", "french")]
    for name, key in (("Nothing found although there is a task", "nothing_found_although_there_is_a_task"), ("Something found although there is no task", "something_found_although_there_is_none")):
        assert row(name) == [[f"{int(100 * test['english'][m][key] + 0.5)}%" for m in ("R1", "R2", "H")]]
    label = {"writing": "Writing", "learning": "Learning", "math": "Maths", "coding": "Coding", "research": "Research", "data": "Data analysis", "documents": "Documents", "slides": "Slides", "vision": "Images", "summarize": "Summaries"}
    for t, roles in study["stability"].items():
        assert [f"{round(1000 * roles[r]['named_again']):,}" for r in ("best", "balanced", "economy")] in row(label[t]), t
    for p in (p for p in study["pairs"] if p["fair"]):
        assert any(r[-3:] == [str(p["models"]), f"{p['main_agrees']:.2f}", f"{p['general_agrees']:.2f}"] for r in row(label[p["task"]]))
        assert [f"{100 * p['given_up'][k]:.1f}" for k in ("main test, best", "main test, balanced", "main test, low cost", "general ranking, best", "dearest", "any, on average")] in row(label[p["task"]])


def test_the_document_counts_the_votes_and_the_related_tests():
    data = json.loads((ROOT / "switchboard/catalogue/snapshot.json").read_text(encoding="utf-8"))
    word, unit = "no one two three four five six seven eight".split(), {b["id"]: b["unit"] for b in data["benchmarks"]}
    votes, related = sum(unit.get(t["lead"]) == "rating" for t in data["tasks"]), sum(t["strength"] == "partial" for t in data["tasks"])
    assert f"{word[votes].capitalize()} kinds of task rest on people's votes and {word[related]} on a related test" in (ROOT / "docs/advisor.md").read_text(encoding="utf-8")
