"""Black-box regressions for the independent audit (`SB-xx`) and for the review of 1.1.0-rc.1 (`NR-xx`). The same file fails on those releases and passes here.

Only HTTP is used, so nothing depends on how the engine is arranged.
"""
import csv
import json
import math
import re
import sqlite3
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

import switchboard
from switchboard.api.main import create_app
from switchboard.evidence.ingest import load
from switchboard.evidence.store import Store

NUM = lambda x: "" if x is None else repr(x)


@pytest.fixture
def api(tmp_path):
    return TestClient(create_app(tmp_path / "t.db"), base_url="http://127.0.0.1:8321", raise_server_exceptions=False)


def test_which_source_is_under_test(capsys):
    with capsys.disabled():
        print(f"\nunder test: {switchboard.__version__} at {switchboard.__file__}")


def row(item, run, score, task="t", cost=None, tin=None, tout=None, status="", model=None, provider="", checkpoint="", run_date="", lineage="", task_version=""):
    return dict(item_id=item, task=task, task_version=task_version, model=model or run, run_id=run, lineage=lineage, provider=provider, checkpoint=checkpoint, run_date=run_date, status=status, score=NUM(score), input_tokens=NUM(tin), output_tokens=NUM(tout), cost=NUM(cost))


def put(api, rows, name="x.csv"):
    head = list(rows[0])
    r = api.post(f"/api/evidence?filename={name}", content="\n".join([",".join(head), *(",".join(x[h] for h in head) for x in rows)]).encode())
    assert r.status_code == 201, r.text
    return r.json()["id"]


def ask(api, eid, path="scenarios", old="A", new="B", **k):
    return api.post(f"/api/{path}", json={"evidence_id": eid, "incumbent_run": old, "challenger_run": new, "monthly_requests": 100_000, "label_price": 0.5, **k})


def pairs(n, a=1.0, b=1.0, ca=0.010, cb=0.002, task="t", tag="i", **k):
    return [row(f"{tag}{i}", m, s, task, c, **k) for i in range(n) for m, s, c in (("A", a, ca), ("B", b, cb))]


def forty(failed, extra=()):
    """40 shared items. The first `failed` calls of A failed, everything else is right."""
    rows = pairs(40)
    for i in range(failed):
        rows[2 * i] = row(f"i{i}", "A", None, cost=None, status="failed_call")
    return [*rows, *extra]


# SB-02: other runs' rows must not touch this comparison
def test_sb02_unrelated_rows_do_not_hide_failed_calls(api):
    third = [row(f"c{i}", "C", 1.0) for i in range(60)]
    alone, crowd = (ask(api, put(api, rows, n)).json() for rows, n in ((forty(1), "a.csv"), (forty(1, third), "b.csv")))
    for r in (alone, crowd):
        assert r["tasks"][0]["verdict"] == "insufficient" and r["tasks"][0]["reason"] == "failures_incumbent"
    keep = lambda r: ([{k: t[k] for k in ("verdict", "reason", "why", "counts", "cost", "share", "used")} for t in r["tasks"]], r["economics"], r["overall"], r["headline"])
    assert keep(alone) == keep(crowd)
    assert crowd["economics"]["upfront"] == pytest.approx(40 * (0.5 + 0.002))
    assert "2.5%" in crowd["tasks"][0]["why"]


def test_sb02_only_shared_items_set_the_unit_cost(api):
    r = ask(api, put(api, pairs(100) + [row(f"b{i}", "B", 1.0, cost=0.030) for i in range(100)])).json()
    t = r["tasks"][0]
    assert t["cost"]["challenger"] == pytest.approx(0.002) and t["verdict"] == "switch"
    assert r["economics"]["upfront"] == pytest.approx(100 * 0.502)


@pytest.mark.parametrize("side", "AB")
@pytest.mark.parametrize("failed,blocked", [(2, False), (3, True)])
def test_sb02_exactly_two_percent_passes_and_more_is_blocked(api, side, failed, blocked):
    rows = pairs(100)
    for i in range(failed):
        rows[2 * i + (side == "B")] = row(f"i{i}", side, None, status="failed_call")
    rows += [row(f"c{i}", "C", 1.0) for i in range(300)]
    t = ask(api, put(api, rows)).json()["tasks"][0]
    assert t["reason"].startswith("failures") is blocked, t["reason"]


def test_sb02_a_run_is_judged_on_its_own_calls(api):
    """B answered 1,000 more items than A. Three failures in A's 100 calls are still 3%."""
    rows = pairs(100) + [row(f"b{i}", "B", 1.0, cost=0.002) for i in range(1000)]
    for i in range(3):
        rows[2 * i] = row(f"i{i}", "A", None, status="failed_call")
    assert ask(api, put(api, rows)).json()["tasks"][0]["reason"] == "failures_incumbent"


def test_sb02_a_dear_model_does_not_hide_failed_calls(api):
    rows = pairs(100, cb=0.030)
    for i in range(5):
        rows[2 * i] = row(f"i{i}", "A", None, status="failed_call")
    t = ask(api, put(api, rows)).json()["tasks"][0]
    assert t["verdict"] == "insufficient" and t["reason"] == "failures_incumbent"


def test_sb02_two_runs_without_a_common_item(api):
    r = ask(api, put(api, [row(f"a{i}", "A", 1.0) for i in range(20)] + [row(f"b{i}", "B", 1.0) for i in range(20)]))
    assert r.status_code == 200 and r.json()["tasks"][0]["reason"] == "no_labels"


# SB-03: a history in which every model agrees
IDENTITY = dict(provider="P", checkpoint="c1", run_date="2026-12-01", task_version="rubric 1")  # everything a history must match


def history(api, n=80, models="ACDE", score=lambda i, m: 1.0, task="eq", name="h.csv"):
    eid = put(api, [row(f"h{i}", m, score(i, m), task, lineage=f"f{m}", **IDENTITY) for i in range(n) for m in models], name)
    return api.post("/api/priors", json={"evidence_id": eid})


@pytest.mark.filterwarnings("error::RuntimeWarning")
@pytest.mark.parametrize("n", [1, 3, 4, 80])
@pytest.mark.parametrize("mixed", [False, True])
def test_sb03_unanimous_history_never_breaks_a_request(api, n, mixed):
    assert history(api, score=lambda i, m: float(not mixed or (i * 7 + ord(m)) % 5 > 0)).status_code == 201
    eid = put(api, pairs(n, task="eq", **IDENTITY) + pairs(5, task="other", tag="o", **IDENTITY))
    r, p = ask(api, eid), ask(api, eid, "plan")
    assert (r.status_code, p.status_code) == (200, 200), r.text
    t = r.json()["tasks"][0]
    for e in (t["used"], t["plain"], t["pooled"]):
        if e:
            assert all(math.isfinite(e[k]) for k in ("mean", "sd", "low", "high")) and e["sd"] > 1e-4
    if n >= 4 and t["pooled"] and not mixed:  # no false certainty: at least half as wide as the plain rule's standard error
        assert t["pooled"]["sd"] > 0.5 * t["plain"]["sd"]
    for x in p.json()["tasks"]:
        for s in x["steps"] or []:
            assert 0 <= s["chance_switch"] <= 1 and math.isfinite(s["chance_keep"])
    saved = ask(api, eid, "decisions")
    assert saved.status_code == 201
    assert all(api.get(f"/api/decisions/{saved.json()['id']}/record?format={f}").status_code == 200 for f in ("md", "csv", "json"))


def test_sb03_validation_never_accepts_a_belief_that_is_not_a_number(api):
    h = history(api).json()  # 1.0.0 scored an invalid belief as a harmless refusal and called this history usable
    assert not h["usable"] and "same result on nearly every item" in h["validation"]["reason"]
    r = ask(api, put(api, pairs(80, task="eq", **IDENTITY))).json()
    assert r["tasks"][0]["used"]["method"] == "plain" and "nearly every item" in r["prior"]["message"]


# SB-04 and SB-05: the planner
def example(api):
    return api.post("/api/evidence/example").json()


SAMPLE = dict(old="atlas-2-2026-11", new="comet-mini-2026-11", monthly_requests=250_000)
PHI = lambda x: 0.5 * math.erfc(-x / math.sqrt(2))


def test_sb04_the_plan_starts_from_the_estimate_on_screen(api):
    eid = example(api)["evidence_id"]
    t = next(x for x in ask(api, eid, **SAMPLE).json()["tasks"] if x["task"] == "Policy answers")
    s = next(s for x in ask(api, eid, "plan", **SAMPLE).json()["tasks"] if x["task"] == "Policy answers" for s in x["steps"] if s["extra_labels"] == 128)
    assert t["used"]["mean"] == pytest.approx(-0.025635, abs=1e-5) and t["used"]["sd"] == pytest.approx(0.031082, abs=1e-5)
    assert s["chance_switch"] == pytest.approx(0.4799, abs=0.001)


def test_sb04_evidence_on_a_related_task_moves_the_forecast(api):
    rng, rows = np.random.default_rng(1), []
    for i in range(200):
        for t in "xy":
            rows += [row(f"h{t}{i}", m, float(rng.random() < 0.85 - 0.05 * j), t, lineage=f"f{m}", **IDENTITY) for j, m in enumerate("ACDE")]
    h = api.post("/api/priors", json={"evidence_id": put(api, rows, "two.csv")}).json()
    assert h["usable"], h
    base = [r for i in range(40) for r in (row(f"x{i}", "A", 1.0 if i % 5 else 0.0, "x", 0.01, **IDENTITY), row(f"x{i}", "B", 1.0 if (i + 1) % 5 else 0.0, "x", 0.002, **IDENTITY))]
    chance = []
    for name, good in (("g.csv", 1.0), ("w.csv", 0.0)):
        other = [r for i in range(60) for r in (row(f"y{i}", "A", float(i % 6 > 0) if good else 1.0, "y", 0.01, **IDENTITY), row(f"y{i}", "B", 1.0 if good else float(i % 6 > 0), "y", 0.002, **IDENTITY))]
        p = ask(api, put(api, base + other, name), "plan").json()["tasks"]
        chance.append(next(t for t in p if t["task"] == "x")["steps"][3]["chance_switch"])
    assert chance[0] > chance[1] + 0.02


def test_sb05_a_missing_price_cannot_promise_an_approval(api):
    eid = put(api, pairs(100, ca=0.01, cb=None))
    assert ask(api, eid).json()["tasks"][0]["reason"] == "price_unknown"
    t = ask(api, eid, "plan").json()["tasks"][0]
    assert all(s["chance_switch"] == 0 and s["chance_quality"] > 0.9 and s["expected_net"] is None for s in t["steps"])
    assert "price" in t["message"].lower()


def test_sb05_an_outage_reduces_what_testing_can_earn(api):
    eid = put(api, pairs(10))
    step = lambda x: next(s for s in ask(api, eid, "plan", challenger_outage=x, months=12).json()["tasks"][0]["steps"] if s["extra_labels"] == 128)
    full, part, none = step(0), step(0.2), step(1)
    assert full["spend"] == pytest.approx(64.256)
    assert none["expected_net"] == pytest.approx(-64.256) and none["break_even_requests"] is None
    assert part["expected_net"] == pytest.approx(0.8 * (full["expected_net"] + 64.256) - 64.256)


@pytest.mark.parametrize("error_cost", [0.05, 0.3, 2.0])
def test_sb05_expected_return_matches_a_joint_simulation(api, error_cost):
    """Draw the true gap, draw 128 new results, apply the app's own quality and money rules, and average what is earned."""
    rows = pairs(60)
    for i, (a, b) in enumerate([(1, 0)] * 4 + [(0, 1)] * 3):
        rows[2 * i], rows[2 * i + 1] = row(f"i{i}", "A", float(a), cost=0.010), row(f"i{i}", "B", float(b), cost=0.002)
    eid = put(api, rows)
    u = ask(api, eid, error_cost=error_cost).json()["tasks"][0]["used"]
    s = next(s for s in ask(api, eid, "plan", error_cost=error_cost, challenger_outage=0.1).json()["tasks"][0]["steps"] if s["extra_labels"] == 128)
    rng, noise, n = np.random.default_rng(7), (7 + 1) / 62, 1_500_000
    truth = rng.normal(u["mean"], u["sd"], n)
    after = 1 / (1 / u["sd"] ** 2 + 128 / noise)
    post = after * (u["mean"] / u["sd"] ** 2 + 128 / noise * rng.normal(truth, math.sqrt(noise / 128)))
    go = (post - 1.2816 * math.sqrt(after) >= -0.05) & (0.008 + error_cost * post > 0)
    assert s["chance_switch"] == pytest.approx(go.mean(), abs=0.003)
    earned = np.where(go, 0.008 + error_cost * truth, 0.0) * 0.9 * 100_000 * 12
    assert s["expected_net"] == pytest.approx(earned.mean() - 64.256, abs=4 * earned.std() / math.sqrt(n) + 1e-6)


# SB-07: whose history is it?
def test_sb07_the_invented_history_is_not_used_for_real_files(api):
    example(api)
    same = dict(model="Atlas-2 (example)", provider="Someone else", checkpoint="other", run_date="2025-01-01", task_version="ticket-rubric-1")
    rows = [r for i in range(60) for r in (row(f"real{i}", "A", float(i % 6 > 0), "Ticket triage", 0.01, **same), row(f"real{i}", "B", float(i % 7 > 0), "Ticket triage", 0.002, **{**IDENTITY, "task_version": "ticket-rubric-1"}))]
    r = ask(api, put(api, rows)).json()
    assert r["prior"]["id"] is None and r["tasks"][0]["pooled"] is None and r["tasks"][0]["used"]["method"] == "plain"


def spread(i, m):
    """Steady pseudo-random answers: A is right 90% of the time, the others a little less."""
    return float(np.random.default_rng([i, ord(m)]).random() < {"A": 0.90, "C": 0.86, "D": 0.84, "E": 0.82}.get(m, 0.88))


@pytest.mark.parametrize("change,uses", [({}, True), ({"checkpoint": "c2"}, False), ({"provider": "Q"}, False), ({"checkpoint": ""}, False), ({"task_version": "rubric 2"}, False), ({"task_version": ""}, False), ({"run_date": "2026-12-20"}, True)])
def test_sb07_history_must_describe_this_version_of_the_current_model(api, change, uses):
    assert history(api, 200, score=spread).json()["usable"]
    rows = [r for i in range(60) for r in (row(f"n{i}", "A", spread(i + 500, "A"), "eq", 0.01, **{**IDENTITY, **change}), row(f"n{i}", "B", spread(i + 500, "B"), "eq", 0.002, **{**IDENTITY, "task_version": change.get("task_version", "rubric 1")}))]
    t = ask(api, put(api, rows)).json()["tasks"][0]
    assert (t["pooled"] is not None) is uses


def test_sb07_a_model_from_the_history_is_not_a_newcomer(api):
    assert history(api, 200, score=spread).json()["usable"]
    rows = [r for i in range(60) for r in (row(f"n{i}", "A", spread(i + 500, "A"), "eq", 0.01, **IDENTITY), row(f"n{i}", "C", spread(i, "C"), "eq", 0.002, **IDENTITY))]
    r = ask(api, put(api, rows), new="C").json()
    assert r["prior"]["id"] is None and "newcomer" in r["prior"]["message"]


def test_sb07_three_models_cannot_be_checked_and_are_told_so(api):
    r = history(api, models="ACD", score=spread)
    assert r.status_code == 422 and "4 models" in r.json()["error"]["message"]


def test_sb07_the_history_can_be_chosen_and_shows_its_support(api):
    first, second = history(api, 200, score=spread, name="h1.csv").json(), None
    rows = [row(f"z{i}", m, spread(i + 4000, m), "eq", lineage="", **IDENTITY) for i in range(300) for m in "ACDE"]
    second = api.post("/api/priors", json={"evidence_id": put(api, rows, "h2.csv")}).json()
    assert first["usable"] and second["usable"] and second["validation"]["families_unknown"] == ["A", "C", "D", "E"] and first["validation"]["families_unknown"] == []
    assert first["validation"]["support"]["eq"]["probe"] == 50
    small = history(api, 60, score=spread, name="h3.csv").json()["validation"]
    assert small["support"]["eq"] == {"fit": 30, "probe": 15, "judge": 15} and small["labels_per_task"] == [16]  # 32 and 64 would repeat the same 15 answers
    eid = put(api, [r for i in range(60) for r in (row(f"n{i}", "A", spread(i + 500, "A"), "eq", 0.01, **IDENTITY), row(f"n{i}", "B", spread(i + 500, "B"), "eq", 0.002, **IDENTITY))])
    assert ask(api, eid).json()["prior"]["id"] == second["id"] and ask(api, eid, history_id=first["id"]).json()["prior"]["id"] == first["id"]
    assert ask(api, eid, history_id=999).status_code == 422


# SB-09: rows and totals
def test_sb09_task_amounts_add_up_to_the_total_during_an_outage(api):
    r = ask(api, example(api)["evidence_id"], challenger_outage=0.2, error_cost=0.02, **SAMPLE).json()
    on = [t["monthly"] for t in r["tasks"] if t["verdict"] == "switch"]
    assert on and sum(on) == pytest.approx(r["economics"]["monthly_net"])


def test_sb09_a_task_without_a_share_can_still_be_found(api):
    eid = example(api)["evidence_id"]
    mix = ask(api, eid, **SAMPLE).json()["mix"]
    r = ask(api, eid, shares={**mix, "Call summaries": 0}, **SAMPLE).json()
    assert len(r["tasks"]) == 4 and r["mix"] == {**mix, "Call summaries": 0} and len(mix) == 5


# SB-10: part scores
def test_sb10_part_scores_are_counted_as_items(api):
    t = ask(api, put(api, pairs(100, 0.5, 0.6))).json()["tasks"][0]
    assert (t["counts"]["better"], t["counts"]["worse"], t["counts"]["n"]) == (100, 0, 100)
    assert t["counts"]["sum_diff"] == pytest.approx(10)
    t = ask(api, put(api, pairs(30, 1.0, 0.0) + pairs(20, 0.0, 1.0, tag="j"), "y.csv")).json()["tasks"][0]
    assert (t["counts"]["better"], t["counts"]["worse"]) == (20, 30)


# SB-11: what is saved is what was shown
def test_sb11_saving_refuses_when_the_answer_has_changed(api):
    rows = [r for i in range(60) for r in (row(f"n{i}", "A", spread(i + 500, "A"), "eq", 0.01, **IDENTITY), row(f"n{i}", "B", spread(i + 500, "B"), "eq", 0.002, **IDENTITY))]
    eid = put(api, rows)
    shown = ask(api, eid).json()["input_sha256"]
    assert ask(api, eid, "decisions", expected_sha256=shown).status_code == 201
    assert history(api, 200, score=spread).json()["usable"]
    r = ask(api, eid, "decisions", expected_sha256=shown)
    assert r.status_code == 409 and r.json()["error"]["code"] == "changed" and len(api.get("/api/decisions").json()) == 1


# SB-14: files and storage
def test_sb14_numbers_too_large_for_the_database_are_refused(api):
    for value in ("10000000000000000000", "1e300", "9007199254740993"):
        r = api.post("/api/evidence?filename=x.csv", content=f"item_id,task,model,status,score,input_tokens\n1,t,A,,1,5\n2,t,A,,1,{value}\n".encode())
        assert r.status_code == 422 and r.json()["error"]["problems"][0]["row"] == 3, r.text
    assert api.get("/api/evidence").json() == []


@pytest.mark.parametrize("extra", ['"score":0,"score":1', '"score":1,"Score ":0'])
def test_sb14_a_repeated_json_field_is_refused(api, extra):
    r = api.post("/api/evidence?filename=x.jsonl", content=('{"item_id":"1","task":"t","model":"A","status":"","score":1}\n{"item_id":"2","task":"t","model":"A","status":"",' + extra + "}\n").encode())
    assert r.status_code == 422 and r.json()["error"]["problems"][0]["row"] == 2 and api.get("/api/evidence").json() == []


@pytest.mark.parametrize("path", ["/api/evidence/99999999999999999999", "/api/decisions/99999999999999999999"])
def test_sb14_huge_ids_are_refused(api, path):
    assert api.get(path).status_code in (404, 422)


def test_sb14_huge_evidence_id_is_refused(api):
    assert ask(api, 10**20).status_code == 422 and api.post("/api/priors", json={"evidence_id": 10**20}).status_code == 422


def test_sb14_the_database_refuses_a_scored_answer_without_a_score(api, tmp_path):
    put(api, pairs(3))
    db = sqlite3.connect(tmp_path / "t.db")
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("UPDATE outcome SET score = NULL")
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("INSERT INTO outcome (run_id, item_id, status, score) SELECT 1, id + 100, 'correct', NULL FROM item")
    db.close()


# SB-16: exports
def test_sb16_names_cannot_format_the_exported_record(api):
    names = ["**New** [x](http://e.invalid/a) ![p](http://e.invalid/b) <img src=x> `c` | _u_", "# Old"]
    rows = [r for i in range(60) for r in (row(f"i{i}", "A", 1.0, "t*a*", 0.01, model=names[1]), row(f"i{i}", "B", 1.0, "t*a*", 0.002, model=names[0]))]
    d = ask(api, put(api, rows), "decisions").json()
    text = api.get(f"/api/decisions/{d['id']}/record").text
    raw = re.sub(r"\\.", "", text)  # what is left after escaped characters are taken out can still format the document
    for bad in ("**New**", "](", "![", "<img", "`c`", "*a*", "_u_", "http://", "# Old"):
        assert bad not in raw, bad
    assert "New" in raw and "\\*\\*New\\*\\*" in text


# SB-18: whole requests
def test_sb18_break_even_is_exact(api):
    """$0.07 of testing repaid at $0.01 a request is 7 requests, not 8."""
    e = ask(api, put(api, pairs(7, ca=0.010, cb=0.0)), label_price=0.01, task_floor=0.5).json()["economics"]
    assert e["upfront"] == pytest.approx(0.07) and e["break_even_requests"] == 7
    e = ask(api, 1, label_price=0.0100001, task_floor=0.5).json()["economics"]
    assert e["break_even_requests"] == 8


def test_sb18_no_spending_is_neither_unknown_nor_never(api):
    e = ask(api, put(api, pairs(50, a=1.0, b=0.0)), planned_labels=0).json()["economics"]
    assert e["upfront"] == 0 and e["break_even_requests"] == 0 and not e["never_pays_back"]


# SB-21: two runs of one model name
def test_sb21_logged_costs_and_prices_belong_to_a_run(api):
    old, new = dict(model="claude-sonnet-4", provider="P1", checkpoint="a"), dict(model="claude-sonnet-4", provider="P2", checkpoint="b")
    eid = put(api, [r for i in range(80) for r in (row(f"i{i}", "A", 1.0, cost=0.002, tin=1000, tout=1000, **old), row(f"i{i}", "B", 1.0, cost=0.020, tin=1000, tout=100, **new))])
    r = ask(api, eid).json()
    assert r["verdict"] == "keep" and r["tasks"][0]["cost"] == {**r["tasks"][0]["cost"], "incumbent": pytest.approx(0.002), "challenger": pytest.approx(0.020), "basis": {"incumbent": "logged", "challenger": "logged"}}
    assert "cost_disagrees" in {n["code"] for n in r["tasks"][0]["notes"]}
    listed = ask(api, eid, cost_basis={"A": "price", "B": "price"}).json()
    assert listed["tasks"][0]["cost"]["basis"] == {"incumbent": "listed", "challenger": "listed"} and listed["economics"]["monthly_net"] == pytest.approx(1350)
    own = dict(prices={"A": {"input_per_million": 1, "output_per_million": 2}, "B": {"input_per_million": 3, "output_per_million": 4}})
    d = ask(api, eid, "decisions", **own).json()
    assert d["result"]["tasks"][0]["cost"]["incumbent"] == pytest.approx(0.003) and d["result"]["tasks"][0]["cost"]["challenger"] == pytest.approx(0.0034)
    text = api.get(f"/api/decisions/{d['id']}/record").text
    assert "$1 in, $2 out" in text and "$3 in, $4 out" in text


# SB-01: the server's side of an incomplete quote
def test_sb01_half_a_price_is_not_a_free_price(api):
    eid = put(api, [r for i in range(80) for r in (row(f"i{i}", "A", 1.0, tin=500, tout=1000), row(f"i{i}", "B", 1.0, tin=500, tout=1000))])
    ten = {"input_per_million": 10, "output_per_million": 10}
    half = ask(api, eid, prices={"A": ten, "B": {"input_per_million": 1, "output_per_million": None}}).json()
    assert half["tasks"][0]["reason"] == "price_unknown" and half["tasks"][0]["cost"]["challenger"] is None and half["prices"]["B"]["input"] == 1
    full = ask(api, eid, prices={"A": ten, "B": {"input_per_million": 1, "output_per_million": 20}}).json()
    assert full["verdict"] == "keep" and full["tasks"][0]["cost"]["challenger"] == pytest.approx(0.0205) and full["tasks"][0]["cost"]["incumbent"] == pytest.approx(0.015)
    free = ask(api, eid, prices={"A": ten, "B": {"input_per_million": 1, "output_per_million": 0}}).json()
    assert free["verdict"] == "switch"


# SB-06: the plain range is not a guarantee
def test_sb06_twenty_five_ties_are_a_known_weak_spot(api):
    """A model that loses 5.1 points gives 25 ties 27% of the time, and 25 ties pass a 5-point limit. The app must say so."""
    assert 0.949**25 == pytest.approx(0.2702, abs=1e-4)
    few, enough = (ask(api, put(api, pairs(n), f"{n}.csv")).json()["tasks"][0] for n in (24, 25))
    assert few["verdict"] == "insufficient" and few["used"]["low"] == pytest.approx(-0.0513, abs=1e-4)
    assert enough["verdict"] == "switch" and enough["used"]["low"] == pytest.approx(-0.0493, abs=1e-4)
    assert "few_differences" in {n["code"] for n in enough["notes"]}
    assert "90%" not in json.dumps([enough["why"], enough["notes"]])


def test_a_decision_saved_by_release_1_0_0_still_opens_and_exports(tmp_path):
    """The record was written by the released 1.0.0 code from its invented example. It must stay as it was, with its own version."""
    old = json.loads((Path(__file__).parent / "decision_1.0.0.json").read_text(encoding="utf-8"))
    db = tmp_path / "old.db"
    s = Store(db)
    did = s.save_decision(old["engine_version"], old["input_sha256"], old["prior_sha256"], old["request"], old["result"])
    s.close()
    api = TestClient(create_app(db), base_url="http://127.0.0.1")
    assert [d["id"] for d in api.get("/api/decisions").json()] == [did]
    got = api.get(f"/api/decisions/{did}").json()
    assert got["engine_version"] == "1.0.0" and got["result"] == old["result"]
    for kind in ("md", "csv", "json"):
        r = api.get(f"/api/decisions/{did}/record?format={kind}")
        assert r.status_code == 200 and "Order extraction" in r.text, (kind, r.text[:200])
    assert "1.0.0" in api.get(f"/api/decisions/{did}/record?format=md").text


def test_a_history_checked_by_release_1_0_0_is_shown_but_must_be_checked_again(tmp_path):
    """Its record lacks fields that are read today, so every place that lists or chooses a history must cope."""
    old = json.loads((Path(__file__).parent / "decision_1.0.0.json").read_text(encoding="utf-8"))["prior"]
    s = Store(tmp_path / "old.db")
    data = (Path(__file__).parents[1] / "samples/history.csv").read_bytes()
    eid = load(s, data, "history.csv", synthetic=True)
    first = s.save_prior(eid, old["sha256"], "1.0.0", old["body"], old["validation"], True)
    s.close()
    api = TestClient(create_app(tmp_path / "old.db"), base_url="http://127.0.0.1")
    assert [p["id"] for p in api.get("/api/priors").json()] == [first]
    ids = api.post("/api/evidence/example").json()
    listed = {p["id"]: p for p in api.get("/api/priors").json()}
    assert ids["history_id"] != first and listed[ids["history_id"]]["engine_version"] == switchboard.__version__
    q = {"evidence_id": ids["evidence_id"], "incumbent_run": "atlas-2-2026-11", "challenger_run": "comet-mini-2026-11", "monthly_requests": 1000}
    assert api.post("/api/scenarios", json=q).json()["prior"]["id"] == ids["history_id"]
    pinned = api.post("/api/scenarios", json={**q, "history_id": first}).json()["prior"]
    assert pinned["id"] is None and "another engine version" in pinned["message"]


# The review of 1.1.0-rc.1. First its task-name collision: a harmful task that shares its name with an easier one in the history
OTHERS = ("Order extraction", "Policy answers", "SQL drafts")


def collide(api, old=None, new=None, wins=0, losses=3, n=40):
    """The review's example, number for number. `old` and `new` map tasks to versions in the history and in the new evidence."""
    old, new, name = old or {}, new or {}, {}
    who = dict(provider="Acme", checkpoint="v2.1", run_date="2026-12-01")
    task = lambda r: "qa" if r["task"] == "Ticket triage" else r["task"]
    with open(Path(__file__).parents[1] / "samples/history.csv", encoding="utf-8", newline="") as f:
        known = [row(r["item_id"], name.setdefault(r["model"], f"Model-{len(name)}"), float(r["score"]), task(r), lineage=r["lineage"], task_version=old.get(task(r), ""), **who) for r in csv.DictReader(f)]
    h = api.post("/api/priors", json={"evidence_id": put(api, known, "known.csv")}).json()
    rows = []
    for t, k, up, down in (*((t, 100, 2, 0) for t in OTHERS), ("qa", n, wins, losses)):
        for i in range(k):
            rows += [row(f"new {t} {i}", "Model-0", float(i >= up), t, 0.010, task_version=new.get(t, ""), **who), row(f"new {t} {i}", "NewModel", float(not up <= i < up + down), t, 0.002, task_version=new.get(t, ""), **who)]
    r = ask(api, put(api, rows, "new.csv"), old="Model-0", new="NewModel").json()
    return h, r, {t["task"]: t for t in r["tasks"]}


SAME = dict.fromkeys(("qa", "Call summaries", *OTHERS), "rubric 1")


@pytest.mark.parametrize("wins,losses,n", [(0, 3, 40), (1, 4, 40), (0, 2, 30)])
@pytest.mark.parametrize("old,new", [({}, {}), (SAME, {}), ({}, SAME), (SAME, {**SAME, "qa": "legal questions"}), (SAME, {**SAME, "qa": ""})], ids=["unstated", "new unstated", "old unstated", "different", "partly unstated"])
def test_collision_a_task_that_only_shares_its_name_borrows_nothing(api, old, new, wins, losses, n):
    h, r, t = collide(api, old, new, wins, losses, n)
    qa = t["qa"]
    assert qa["verdict"] == "insufficient" and qa["pooled"] is None and qa["used"]["method"] == "plain" and qa["prior"] is None
    stated = bool(old and new)
    assert ("prior_other_task" in {x["code"] for x in qa["notes"]}) is stated  # without any usable history the reason is the history's own message
    assert "task version" in (next(x["text"] for x in qa["notes"] if x["code"] == "prior_other_task") if stated else r["prior"]["message"])
    assert {t[x]["used"]["method"] for x in OTHERS} == ({"pooled"} if stated else {"plain"})  # tasks that do match keep their history


def test_collision_the_mismatched_task_lends_nothing_either(api, tmp_path):
    other = TestClient(create_app(tmp_path / "other.db"), base_url="http://127.0.0.1")
    a, b = (collide(x, SAME, {**SAME, "qa": "legal questions"}, 0, losses)[2] for x, losses in ((api, 0), (other, 12)))
    assert all(a[t]["pooled"] == b[t]["pooled"] for t in OTHERS)


def test_collision_matching_versions_still_pool(api):
    """The same version on both sides is the user's own statement that the work is the same, so the history is used as before."""
    h, r, t = collide(api, SAME, SAME)
    assert h["usable"] and r["prior"]["id"] == h["id"] and {x["used"]["method"] for x in t.values()} == {"pooled"}
    assert t["qa"]["pooled"]["mean"] == pytest.approx(-0.0106, abs=1e-4) and t["qa"]["pooled"]["low"] == pytest.approx(-0.0375, abs=1e-4)
    assert "rules_disagree" in {x["code"] for x in t["qa"]["notes"]}


@pytest.mark.parametrize("second", ["rubric 2", ""])
def test_collision_a_task_has_one_version_in_a_file(api, second):
    rows = [row("1", "A", 1.0, task_version="rubric 1"), row("2", "A", 1.0, task_version=second)]
    r = api.post("/api/evidence?filename=x.csv", content="\n".join([",".join(rows[0]), *(",".join(x.values()) for x in rows)]).encode())
    assert r.status_code == 422 and [(p["code"], p["row"]) for p in r.json()["error"]["problems"]] == [("task_identity", 3)] and api.get("/api/evidence").json() == []


# NR-03: a history that can never be matched is not ready to use
@pytest.mark.parametrize("gone", ["provider", "checkpoint", "task_version"])
def test_nr03_a_history_without_identity_is_not_ready_to_use(api, gone):
    who = {**IDENTITY, gone: ""}
    h = api.post("/api/priors", json={"evidence_id": put(api, [row(f"h{i}", m, spread(i, m), "eq", lineage=f"f{m}", **who) for i in range(200) for m in "ACDE"])}).json()
    assert not h["usable"] and gone.replace("_", " ") in h["validation"]["reason"] and "worse" not in h["validation"]["reason"]
    rows = [r for i in range(60) for r in (row(f"n{i}", "A", spread(i + 500, "A"), "eq", 0.01, **IDENTITY), row(f"n{i}", "B", spread(i + 500, "B"), "eq", 0.002, **IDENTITY))]
    r = ask(api, put(api, rows, "e.csv")).json()
    assert r["prior"]["id"] is None and r["prior"]["message"] == h["validation"]["reason"] and r["tasks"][0]["used"]["method"] == "plain"


def test_nr03_a_history_names_the_tasks_it_cannot_be_used_for(api):
    h = collide(api, {**SAME, "qa": ""}, SAME)[0]
    assert h["usable"] and h["validation"]["tasks_unidentified"] == ["qa"]


def test_nr03_a_history_checked_by_another_version_is_not_listed_as_ready(api, tmp_path):
    first = history(api, 200, score=spread).json()
    assert first["usable"]
    s = Store(tmp_path / "t.db")
    old = s.priors()[0]
    s.save_prior(old["evidence_id"], "0" * 64, "1.1.0-rc.1", {k: v for k, v in old["body"].items() if k != "task_versions"}, old["validation"], True)
    s.close()
    listed = api.get("/api/priors").json()
    assert [p["usable"] for p in listed] == [True, False] and "another engine version" in listed[1]["validation"]["reason"]


# NR-02: cost doubts reach the decision screen and the exported record, not only one task's page
def test_nr02_cost_warnings_are_part_of_the_decision(api):
    both = lambda b: [r for i in range(80) for t in "xy" for r in (row(f"{t}{i}", "A", 1.0, t, 0.002, 1000, 1000, model="claude-sonnet-4"), row(f"{t}{i}", "B", 1.0, t, b, 1000, 100))]
    eid = put(api, both(0.020))
    note = lambda r, code: [n for n in r["notes"] if n["code"] == code]
    r = ask(api, eid).json()
    assert len(note(r, "cost_disagrees")) == 1 and "x, y" in note(r, "cost_disagrees")[0]["text"] and not note(r, "cost_mixed")
    d = ask(api, eid, "decisions", prices={"B": {"input_per_million": 1, "output_per_million": 1}}).json()
    assert len(note(d["result"], "cost_mixed")) == 1
    assert "Costs come from different places" in api.get(f"/api/decisions/{d['id']}/record").text
    assert not note(ask(api, put(api, pairs(80), "same.csv")).json(), "cost_disagrees")


# NR-04: no shared graded items is not a missing price
def test_nr04_no_shared_items_is_not_reported_as_a_missing_price(api):
    assert history(api, 200, score=spread).json()["usable"]
    apart = [row(f"a{i}", "A", 1.0, "eq", 0.01, **IDENTITY) for i in range(20)] + [row(f"b{i}", "B", 1.0, "eq", 0.002, **IDENTITY) for i in range(20)]
    t = ask(api, put(api, apart), "plan").json()["tasks"][0]
    assert t["now"] == 0 and t["steps"] and "price is missing" not in t["message"] and "same items" in t["message"]
    some = [r for i in range(20) for r in (row(f"n{i}", "A", 1.0, "eq", None, **IDENTITY), row(f"n{i}", "B", 1.0, "eq", None, **IDENTITY))]
    assert "price is missing" in ask(api, put(api, some, "s.csv"), "plan").json()["tasks"][0]["message"]


# NR-05
def test_nr05_an_old_list_price_is_flagged_only_where_it_is_used(api, monkeypatch):
    from switchboard.catalogue import models as catalogue
    monkeypatch.setattr(catalogue, "stale", lambda price: True)
    rows = [r for i in range(80) for r in (row(f"i{i}", "A", 1.0, "t", 0.002, 1000, 1000, model="claude-sonnet-4"), row(f"i{i}", "B", 1.0, "t", None, 1000, 100, model="gpt-5"))]
    eid = put(api, rows)
    text = lambda **k: next((n["text"] for n in ask(api, eid, **k).json()["notes"] if n["code"] == "price_stale"), "")
    assert "claude-sonnet-4" not in text() and "gpt-5" in text()
    assert "claude-sonnet-4" in text(cost_basis={"A": "price"})


@pytest.mark.parametrize("name", ["=1+1", " =1+1", "\u00a0@x", "  +x", "-x"])
def test_nr05_a_space_does_not_hide_a_formula_in_the_spreadsheet(name):
    from switchboard.engine.report import safe_cell
    assert safe_cell(name) == "'" + name and safe_cell("a =1") == "a =1" and safe_cell("") == "" and safe_cell(" ") == " "
