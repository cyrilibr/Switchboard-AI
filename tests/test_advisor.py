"""The advisor must never invent: unknown is not zero, not measured is not low, and a missing test is said out loud."""
import copy
import itertools
import json
import socket

import pytest
from fastapi.testclient import TestClient

from switchboard.advisor import build_cases
from switchboard.advisor.advise import advise, points, request_cost, snapshot
from switchboard.advisor.intent import find, load, suggest, tokens
from switchboard.api.main import create_app

NEEDS = {"inputs": [], "tools": False, "open_weights": False, "context": 0, "only_mine": False}


def ask(tasks, data=None, needs=None, **more):
    return advise({"tasks": tasks, "priority": "balanced", "needs": NEEDS | (needs or {}), "stack": {"apps": [], "models": []}, "give_up": None, "tokens_in": 1500, "tokens_out": 800, "benchmarks": {}} | more, data)


@pytest.fixture
def client(tmp_path):
    return TestClient(create_app(tmp_path / "t.db"), base_url="http://127.0.0.1")


def test_the_owners_two_examples():
    first = suggest("I need to debug a Python pipeline and write documentation.")
    assert [t["id"] for t in first["tasks"]] == ["coding", "writing"]
    coding, writing, translate = ask(["coding", "writing", "translate"])["stages"]
    assert coding["benchmark"] == "livebench-coding" and len({p["model"] for p in coding["picks"]}) >= 2 and coding["not_measured"]
    assert writing["benchmark"] == "arena-writing" and writing["picks"]
    assert translate["benchmark"] is None and translate["picks"] and all(p["score"] is None for p in translate["picks"])  # no test, so no score is shown

    second = suggest("I only have my existing subscriptions and want to summarize a PDF.")
    assert [t["id"] for t in second["tasks"]] == ["summarize", "documents"] and second["form"]["only_mine"] and second["form"]["inputs"] == ["pdf"]
    mine = ask(["summarize"], needs=second["form"], stack={"apps": ["anthropic"], "models": []})["stages"][0]
    by = {m["id"]: m for m in snapshot()["models"]}
    assert mine["picks"] and not mine["beyond_stack"] and all(by[p["model"]]["vendor"] == "anthropic" and "pdf" in by[p["model"]]["inputs"] for p in mine["picks"])
    nothing = ask(["summarize"], needs=second["form"])["stages"][0]
    assert nothing["beyond_stack"] and nothing["picks"]  # an empty stack gives a marked fallback, not an empty page


def every_test(data=None):
    """(task, test) for the main test and each other test of every task."""
    return [(t["id"], b) for t in (data or snapshot())["tasks"] for b in [t["lead"], *t["support"]] if b]


def test_the_roles_mean_what_they_say():
    for task, test in every_test():
        s = ask([task], benchmarks={task: test})["stages"][0]
        role = {r: p for p in s["picks"] for r in p["roles"]}
        assert s["benchmark"] == test and role["best"]["score"] == max(r["score"] for r in s["ranked"])
        assert role["balanced"]["cost"] == min(r["cost"] for r in s["ranked"] if r["close"] and r["gap"] <= s["give_up"]) and role["balanced"]["gap"] <= 0.10
        assert role["economy"]["cost"] == min(r["cost"] for r in s["ranked"] if r["gap"] <= s["give_up"])
        assert len({p["model"] for p in s["picks"]}) == len(s["picks"]) <= 3
        assert all(a["cost"] > b["cost"] and a["give_up"] <= b["give_up"] for a, b in itertools.pairwise(s["steps"]))


def test_low_cost_is_never_dearer_than_balanced_nor_balanced_than_best():
    for (task, test), give_up in itertools.product(every_test(), (0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1)):
        role = {r: p["cost"] for p in ask([task], give_up=give_up, benchmarks={task: test})["stages"][0]["picks"] for r in p["roles"]}
        assert role["economy"] <= role["balanced"] <= role["best"], (task, test, give_up)


def test_the_limit_is_the_users_or_the_tests_own():
    assert ask(["summarize"])["stages"][0]["give_up"] == 0.03  # three points are a third more summaries with something invented
    assert ask(["coding"])["stages"][0]["give_up"] == 0.2
    s = ask(["summarize"], give_up=0)["stages"][0]
    assert s["give_up"] == 0 and len(s["picks"]) == 1 and s["picks"][0]["gap"] == 0


def test_ratings_count_as_votes():
    assert points(0, "rating") == 0 and points(0.3, "share") == 0.3
    assert points(400, "rating") == pytest.approx(10 / 11 - 0.5) and points(-400, "rating") == pytest.approx(0.5 - 10 / 11)
    s = ask(["writing"])["stages"][0]
    best, second = s["ranked"][:2]
    assert best["score"] > 1000 and second["gap"] == round(1 / (1 + 10 ** ((second["score"] - best["score"]) / 400)) - 0.5, 4)
    assert all(0 <= r["gap"] < 0.5 for r in s["ranked"])


def test_the_cost_belongs_to_the_run_that_gave_the_score():
    d = snapshot()
    by = {m["id"]: m for m in d["models"]}
    s = ask(["coding"])["stages"][0]
    paid = {x["model"]: x["cost"] for x in d["scores"] if x["benchmark"] == "livebench-coding" and x["headline"]}
    assert all(r["cost"] == paid[r["model"]] != request_cost(by[r["model"]], 1500, 800) for r in s["ranked"])
    assert all(r["cost"] == request_cost(by[r["model"]], 1500, 800) for r in ask(["writing"])["stages"][0]["ranked"])


def test_test_versions_are_left_out_unless_the_user_has_them():
    d = snapshot()
    beta = {m["id"] for m in d["models"] if m["status"] == "beta"}
    everything = [t["id"] for t in d["tasks"]]
    r = ask(everything)
    assert beta and not beta & {p["model"] for s in r["stages"] for p in s["picks"]} and all(s["excluded"]["beta"] == len(beta) for s in r["stages"])
    mine = ask(everything, stack={"apps": [], "models": sorted(beta)}, needs={"only_mine": True})["stages"]
    assert {p["model"] for s in mine if not s["beyond_stack"] for p in s["picks"]} <= beta and "beta" not in mine[0]["excluded"]


def test_who_only_uses_chat_apps_gets_no_model_without_one():
    d = snapshot()
    vendor = {m["id"]: m["vendor"] for m in d["models"]}
    without = {v for v, x in d["vendors"].items() if not x["app_url"]}
    everything = [t["id"] for t in d["tasks"]]
    by_api, by_app = (ask(everything, needs=more)["stages"] for more in ({}, {"app": True}))
    named = lambda stages: {vendor[r["model"]] for s in stages for r in [*s["ranked"], *s["picks"]]}
    assert without and without <= named(by_api) and not without & named(by_app)
    assert all(s["excluded"]["app"] == sum(v in without for v in vendor.values()) for s in by_app)


def test_an_answer_longer_than_the_model_can_write_is_refused():
    by = {m["id"]: m for m in snapshot()["models"]}
    s = ask(["coding"], tokens_out=200_000)["stages"][0]
    assert s["excluded"]["output"] and all(by[r["model"]]["max_output"] >= 200_000 for r in s["ranked"])


@pytest.mark.parametrize("field, why", [("price", None), ("context", "context"), ("max_output", "output")])
def test_an_unknown_field_neither_crashes_nor_counts_as_a_yes(field, why):
    data = copy.deepcopy(snapshot())
    for m in data["models"]:
        m[field] = None
    s = ask(["writing", "translate"], data)["stages"]
    if why:
        assert all(not x["eligible"] and x["excluded"][why] and not x["picks"] for x in s)
    else:
        assert [[r for p in x["picks"] for r in p["roles"]] for x in s] == [["best"], []] and s[0]["unknown_price"] == s[0]["eligible"]


def test_unknown_prices_are_never_cheap():
    data = copy.deepcopy(snapshot())
    before = ask(["writing"], data)["stages"][0]
    cheap = next(p["model"] for p in before["picks"] if "economy" in p["roles"])
    next(m for m in data["models"] if m["id"] == cheap)["price"]["out"] = None
    after = ask(["writing"], data)["stages"][0]
    assert after["unknown_price"] == 1 and cheap not in [p["model"] for p in after["picks"]] and next(r for r in after["ranked"] if r["model"] == cheap)["cost"] is None


def test_a_model_without_a_score_is_listed_as_not_measured():
    data = copy.deepcopy(snapshot())
    data["scores"] = [s for s in data["scores"] if s["model"] != "claude-fable-5.2"]
    s = ask(["coding"], data)["stages"][0]
    assert "claude-fable-5.2" in s["not_measured"] and all(r["model"] != "claude-fable-5.2" for r in s["ranked"])
    data["scores"] = []
    empty = ask(["coding"], data)["stages"][0]
    assert empty["picks"] == [] and empty["measured"] == 0 and len(empty["not_measured"]) == empty["eligible"] == 54


def test_long_requests_use_the_higher_price():
    m = next(m for m in snapshot()["models"] if m["id"] == "gpt-6.3-astra")
    assert request_cost(m, 272_000, 0) == pytest.approx(272_000 * 8 / 1e6) and request_cost(m, 272_001, 1000) == pytest.approx((272_001 * 16 + 1000 * 60) / 1e6)


def test_ties_do_not_depend_on_the_order_of_the_file():
    data = build_cases.odd()
    turned = data | {"models": data["models"][::-1], "scores": data["scores"][::-1]}
    for tasks in (["t"], ["t", "w"], ["u"]):
        assert ask(tasks, data, tokens_in=10, tokens_out=10) == ask(tasks, turned, tokens_in=10, tokens_out=10)


def test_the_headline_is_the_highest_effort_even_when_it_scores_lower():
    order = ["none", "unknown", "budget", "minimal", "low", "medium", "high", "xhigh", "max", "highest"]
    rank = lambda s: order.index(s if s in order else "budget")
    cells = {}
    for s in snapshot()["scores"]:
        cells.setdefault((s["model"], s["benchmark"]), []).append(s)
    heads = {k: [s for s in v if s["headline"]] for k, v in cells.items()}
    assert all(len(h) == 1 and rank(h[0]["setting"]) == max(rank(s["setting"]) for s in cells[k]) for k, h in heads.items())
    assert any(h[0]["score"] < max(s["score"] for s in cells[k]) for k, h in heads.items())  # the rule matters: picking the top score would flatter


def test_the_snapshot_says_where_everything_comes_from():
    d = snapshot()
    ids = [m["id"] for m in d["models"]]
    assert len(set(ids)) == len(ids) and {s["model"] for s in d["scores"]} <= set(ids) and all(m["vendor"] in d["vendors"] for m in d["models"])
    assert {s["licence"] for s in d["sources"]} == {"CC BY 4.0", "MIT", "Apache-2.0"} and {b["source"] for b in d["benchmarks"]} <= {s["id"] for s in d["sources"]} and all(s["url"].startswith("https://") and s["retrieved"] for s in d["sources"])
    unit = {b["id"]: b["unit"] for b in d["benchmarks"]}
    assert all((0 <= s["score"] <= 1 and s["se"] >= 0 if unit[s["benchmark"]] == "share" else s["score"] > 500 and s["se"] > 0 and s["votes"] > 0) and s["run"] for s in d["scores"])
    assert all(v[k] is None or v[k].startswith("https://") for v in d["vendors"].values() for k in ("app_url", "docs", "prices")) and all(v["docs"] or v["app_url"] for v in d["vendors"].values())
    assert all(m["price"]["in"] != 0 for m in d["models"])


def test_one_model_is_close_to_the_best_in_every_measured_stage():
    r = ask(["learning", "math", "data"])
    assert r["one_model"] and all(next(x for x in s["ranked"] if x["model"] == r["one_model"])["close"] for s in r["stages"])
    assert ask(["coding", "translate"])["one_model"] is None  # one measured stage says nothing about the other
    assert ask(["learning", "math", "data"], give_up=0)["one_model"] is None


def test_reading_text():
    assert tokens("Résumé, C++ & C#") == ["resume", "c++", "c#"]
    assert find(" cover letters ", "cover letter*") == 0 and find(" cover letters ", "cover letter") == -1
    for nothing in ("", "hello", "x" * 100_000, "Generate an image of a dragon flying over Paris"):
        assert suggest(nothing)["tasks"] == [], nothing


@pytest.mark.parametrize("text, tasks", [
    ("scan my Python code for bugs", ["coding"]), ("fais un résumé de ce texte en français", ["summarize"]), ("Compare Q3 revenue by region in sales.csv and find anomalies", ["data"]),
    ("calculate the margin of error and derivative of this function", ["math"]), ("summarize this research article into 5 bullets", ["summarize"]), ("translate this business letter into Spanish", ["translate"]),
    ("do not write any code, just explain how TCP works", ["learning"]), ("Build a REST API in FastAPI with unit tests", ["coding"]), ("Turn my notes into slides for Monday", ["slides"]), ("update my resume for a data analyst job", ["writing"]),
    ("Analyse survey results in Excel and write a report for my team", ["data", "writing"])])
def test_requests_that_an_audit_found_misread(text, tasks):
    assert [t["id"] for t in suggest(text)["tasks"]] == tasks


def test_a_requirement_is_only_set_when_it_is_meant():
    form = lambda text: suggest(text)["form"]["inputs"]
    assert form("scan my Python code for bugs") == [] == form("Understand photosynthesis for my biology exam")  # neither a PDF nor a photo
    assert form("Read handwritten notes from a photo") == ["image"] and form("pull the totals from scanned invoices") == ["pdf"]
    wish = suggest("Draw a cat and describe this picture")
    assert "makes_images" in wish["needs"] and wish["form"]["inputs"] == []


def test_long_requests_are_read_at_both_ends():
    filler = "lorem " * 3000
    assert [t["id"] for t in suggest(filler + "Debug my Python script and solve this calculus integral.")["tasks"]] == ["coding", "math"]
    assert [t["id"] for t in suggest("Translate this text. " + filler)["tasks"]] == ["translate"]
    assert suggest(filler + "debug python " + filler)["tasks"] == []  # pasted text in the middle asks for nothing


def test_the_model_only_guesses_when_no_keyword_fits():
    guess = suggest("my app crashes when I click the button")
    assert guess["tasks"] == [{"id": "coding", "words": []}]
    assert load("reader.json")["tasks"] == list(load("rules.json")) == [t["id"] for t in snapshot()["tasks"]]
    assert suggest("Что такое фотосинтез?")["unreadable"] and not suggest("Qu'est-ce que la photosynthèse ?")["unreadable"]


def test_the_wording_can_pick_a_better_fitting_test():
    tasks = {t["id"]: t for t in snapshot()["tasks"]}
    assert all(set(of) <= {tasks[t]["lead"], *tasks[t]["support"]} for t, of in load("tests.json").items())
    assert suggest("make a website for my bakery")["tests"]["coding"] == {"id": "arena-web", "words": ["website*"]}
    assert suggest("fix the bug on my website")["tests"]["coding"]["id"] == "livebench-coding"
    assert "coding" not in suggest("write a function that sorts a list")["tests"]


def test_the_cases_for_the_browser_are_current():
    file = json.loads(build_cases.OUT.read_text(encoding="utf-8"))
    assert file == json.loads(json.dumps(build_cases.build())), "run python -m switchboard.advisor.build_cases"


def test_the_api_answers_without_the_network_and_keeps_nothing(client, monkeypatch, tmp_path):
    def refuse(*a, **k):
        raise AssertionError("the advisor tried to reach the network")
    monkeypatch.setattr(socket, "getaddrinfo", refuse)
    r = client.post("/api/advise", json={"text": "debug my zebra-secret-9 Python code"})
    assert r.status_code == 200 and r.json()["asked"]["tasks"] == ["coding"] and r.json()["stages"][0]["picks"]
    web, own = (client.post("/api/advise", json={"text": "make a website", **more}).json()["stages"][0]["benchmark"] for more in ({}, {"benchmarks": {"coding": "mirrorcode"}}))
    assert (web, own) == ("arena-web", "mirrorcode")  # the wording picks a test, and the user's choice wins
    assert client.get("/api/catalogue").json()["built"] == snapshot()["built"]
    assert not any(b"zebra" in p.read_bytes() for p in tmp_path.iterdir() if p.is_file())


@pytest.mark.parametrize("body", [{"tasks": ["cooking"]}, {"give_up": 2}, {"tokens_in": -1}, {"text": "x" * 20_001}, {"needs": {"inputs": ["smell"]}}, {"surprise": 1}, {"priority": "fastest"}])
def test_the_api_refuses_nonsense(client, body):
    r = client.post("/api/advise", json=body)
    assert r.status_code == 422 and r.json()["error"]["message"]


def test_the_coverage_document_matches_the_snapshot():
    import runpy
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    assert (root / "docs/coverage.md").read_text(encoding="utf-8") == runpy.run_path(str(root / "pipeline/coverage.py"))["build"]()


def test_decision_studio_knows_the_price_of_every_current_model():
    from switchboard.catalogue.models import prices
    known = prices()
    for m in snapshot()["models"]:
        for name in (m["name"], m["id"], m["api_id"]):
            assert (known[name].input_per_million, known[name].output_per_million, known[name].as_of) == (m["price"]["in"], m["price"]["out"], m["price"]["as_of"]), name
    assert "272,000" in known["gpt-6.3-astra"].source  # longer requests cost more
    assert known["claude-sonnet-4"].source.startswith("LLMRouterBench")  # the older models that the replays need
