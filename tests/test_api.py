"""Every route, its failure cases, and the promises the API makes about isolation and unknown values."""
import json

import pytest
from fastapi.testclient import TestClient

from switchboard.api.main import ROOT, create_app
from switchboard.engine.report import safe_cell
from switchboard.evidence import ingest

BASE = {"incumbent_run": "atlas-2-2026-11", "challenger_run": "comet-mini-2026-11", "monthly_requests": 100_000, "label_price": 0.5}


@pytest.fixture(scope="module")
def db(tmp_path_factory):
    import tempfile
    from pathlib import Path

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        yield Path(d) / "t.db"


@pytest.fixture(scope="module")
def api(db):
    return TestClient(create_app(db), base_url="http://127.0.0.1:8321", raise_server_exceptions=False)


@pytest.fixture(scope="module")
def ids(api):
    return api.post("/api/evidence/example").json()


def ask(api, ids, path="scenarios", **k):
    return api.post(f"/api/{path}", json={**BASE, "evidence_id": ids["evidence_id"], **k})


def test_health_and_headers(api):
    r = api.get("/api/health")
    assert r.json()["status"] == "ok" and "default-src 'self'" in r.headers["content-security-policy"] and "access-control-allow-origin" not in r.headers


def test_example_is_safe_to_load_twice(api, ids):
    assert api.post("/api/evidence/example").json() == ids and len(api.get("/api/evidence").json()) == 2 and api.get("/api/priors").json()[0]["usable"]


def test_example_shows_every_verdict_and_reason(api, ids):
    r = ask(api, ids).json()
    got = {t["task"]: (t["verdict"], t["reason"]) for t in r["tasks"]}
    assert got["Ticket triage"][0] == "switch" and got["Call summaries"] == ("keep", "below_floor") and got["Policy answers"] == ("insufficient", "range_crosses_floor") and got["SQL drafts"] == ("insufficient", "failures_incumbent")
    assert r["evidence"]["synthetic"] and all(t["why"] and t["change"] for t in r["tasks"]) and r["prior"]["id"]


def test_import_success_and_failure(api):
    good = b"item_id,task,model,status,score\n1,=cmd,A,correct,1\n1,=cmd,B,correct,1\n"
    r = api.post("/api/evidence?filename=mine.csv", content=good)
    assert r.status_code == 201 and r.json()["rows"] == 2
    before = len(api.get("/api/evidence").json())
    r = api.post("/api/evidence?filename=bad.csv", content=good + b"2,q,A,failed_call,0\n")
    assert r.status_code == 422 and r.json()["error"]["problems"][0]["row"] == 4 and len(api.get("/api/evidence").json()) == before
    assert api.post("/api/evidence", content=good).status_code == 422
    assert api.post("/api/priors", json={"evidence_id": 1}).status_code == 201
    assert api.post("/api/priors", json={"evidence_id": before}).json()["error"]["code"] == "not_enough_history"


def test_upload_limit(api, monkeypatch):
    monkeypatch.setattr(ingest, "MAX_BYTES", 100)
    assert api.post("/api/evidence?filename=x.csv", content=b"x" * 101).status_code == 413


@pytest.mark.parametrize("change,status", [
    ({"evidence_id": 999}, 404), ({"challenger_run": "nobody"}, 422), ({"challenger_run": "atlas-2-2026-11"}, 422), ({"monthly_requests": -1}, 422), ({"task_floor": 3}, 422), ({"shares": {"Nope": 1}}, 422),
    ({"shares": {"SQL drafts": 0}}, 422), ({"surprise": 1}, 422), ({"incumbent_by_task": {"SQL drafts": "ghost"}}, 422)])
def test_invalid_requests_explain_themselves(api, ids, change, status):
    r = ask(api, ids, **change)
    assert r.status_code == status and r.json()["error"]["message"] and "Traceback" not in r.text


def test_infinite_numbers_and_missing_routes(api, ids):
    assert api.post("/api/scenarios", content=json.dumps({**BASE, "evidence_id": 1}).replace("100000", "Infinity"), headers={"content-type": "application/json"}).status_code == 422
    assert api.get("/api/nothing").status_code == 404 and api.get("/api/evidence/12345").status_code == 404 and api.get("/api/decisions/12345").status_code == 404


def test_unknown_price_stays_unknown(api, ids):
    r = ask(api, ids, prices={"comet-mini-2026-11": None}).json()
    t = {x["task"]: x for x in r["tasks"]}["Ticket triage"]
    assert t["verdict"] == "insufficient" and t["reason"] == "price_unknown" and t["cost"]["challenger"] is None and t["cost"]["saving"] is None
    assert r["economics"]["monthly_net"] is None and r["economics"]["break_even_requests"] is None and r["economics"]["upfront"] is None


def test_unstated_label_price_leaves_testing_cost_unknown(api, ids):
    e = ask(api, ids, label_price=None).json()["economics"]
    assert e["upfront"] is None and e["net_over_period"] is None and e["monthly_net"] is not None


def test_money_adds_up_by_hand(api, ids):
    r = ask(api, ids, planned_labels=500, months=6).json()
    on = [t for t in r["tasks"] if t["verdict"] == "switch"]
    monthly = 100_000 * sum(t["share"] * (t["cost"]["incumbent"] - t["cost"]["challenger"]) for t in on)
    upfront = sum(100 * (0.5 + t["cost"]["challenger"]) for t in r["tasks"])
    e = r["economics"]
    assert e["monthly_net"] == pytest.approx(monthly) and e["upfront"] == pytest.approx(upfront) and e["net_over_period"] == pytest.approx(6 * monthly - upfront)
    assert e["break_even_requests"] == pytest.approx(upfront / (monthly / 100_000), abs=1)
    both = ask(api, ids, planned_labels=500, incumbent_graded=False).json()["economics"]["upfront"]
    assert both == pytest.approx(upfront + sum(100 * (0.5 + t["cost"]["incumbent"]) for t in r["tasks"]))


def test_outage_retries_and_price_change(api, ids):
    base = ask(api, ids).json()["economics"]["monthly_net"]
    assert ask(api, ids, challenger_outage=0.1).json()["economics"]["monthly_net"] == pytest.approx(0.9 * base)
    a, b = (ask(api, ids, **k).json()["tasks"][0]["cost"]["challenger"] for k in ({"challenger_retry_rate": 0.5}, {"challenger_price_multiple": 2}))
    assert a == pytest.approx(b)
    dear = ask(api, ids, challenger_price_multiple=50).json()
    # 1.0.0 said "keep" for SQL drafts too, which hid its failed calls (SB-02)
    assert dear["economics"]["never_pays_back"] and {t["task"]: t["verdict"] for t in dear["tasks"]} == {t: "insufficient" if t == "SQL drafts" else "keep" for t in ("Call summaries", "Order extraction", "Policy answers", "SQL drafts", "Ticket triage")}
    assert "no_recurring_saving" in {n["code"] for t in dear["tasks"] if t["task"] == "SQL drafts" for n in t["notes"]}


def test_failures_on_either_side_block_a_verdict(api):
    for side in "AB":
        lines = ["item_id,task,model,status,score"]
        for i in range(200):
            for m in "AB":
                lines.append(f"{i},q,{m},failed_call," if m == side and i < 40 else f"{i},q,{m},{'correct,1' if (i + (m == 'A')) % 7 else 'incorrect,0'}")
        eid = api.post(f"/api/evidence?filename=fail{side}.csv", content="\n".join(lines).encode()).json()["id"]
        t = api.post("/api/scenarios", json={"evidence_id": eid, "incumbent_run": "A", "challenger_run": "B", "monthly_requests": 1, "prices": {"A": {"input_per_million": 2, "output_per_million": 2}}}).json()["tasks"][0]
        assert t["verdict"] == "insufficient" and t["reason"] == ("failures_incumbent" if side == "A" else "failures_challenger")


def test_decisions_are_saved_exactly_and_exported(api, ids):
    r = ask(api, ids, "decisions")
    d = r.json()
    assert r.status_code == 201 and api.get(f"/api/decisions/{d['id']}").json() == d and d["result"] == ask(api, ids).json()
    again = ask(api, ids, "decisions").json()
    assert again["id"] != d["id"] and again["input_sha256"] == d["input_sha256"] and ask(api, ids, "decisions", error_cost=1).json()["input_sha256"] != d["input_sha256"]
    md = api.get(f"/api/decisions/{d['id']}/record")
    assert "synthetic example data" in md.text and d["input_sha256"] in md.text and "attachment" in md.headers["content-disposition"]
    assert api.get(f"/api/decisions/{d['id']}/record?format=csv").text.count("\r\n") == 6 and api.get(f"/api/decisions/{d['id']}/record?format=json").json() == d
    assert api.get("/api/decisions").json()[0]["headline"]


def test_exports_neutralise_formulas():
    assert [safe_cell(x) for x in ("=1+1", "@x", "+a", "-b", "ok", -0.5, None)] == ["'=1+1", "'@x", "'+a", "'-b", "ok", "-0.5", ""]


def test_published_scores_never_change_a_verdict(api, monkeypatch, tmp_path):
    """The Advisor's public scores share a file with the list prices that Decision Studio uses. Prices may change its answer, scores may not."""
    from switchboard.advisor import advise
    from switchboard.catalogue import models
    names, head = ("gpt-6.3-astra", "claude-sonnet-5.6"), "item_id,task,model,status,score,input_tokens,output_tokens"
    lines = [f"{i},q,{m},{'correct' if right else 'incorrect'},{int(right)},1000,500" for i in range(300) for k, m in enumerate(names) for right in [(i * 7 + k) % 10 > 1]]
    sent = api.post("/api/evidence?filename=current.csv", content="\n".join([head, *lines]).encode())
    answer = lambda: api.post("/api/scenarios", json={"evidence_id": sent.json()["id"], "incumbent_run": names[0], "challenger_run": names[1], "monthly_requests": 100_000}).json()
    before = answer()
    assert {p["basis"] for p in before["prices"].values()} == {"listed"}

    def with_catalogue(change):
        d = json.loads((ROOT / "switchboard/catalogue/snapshot.json").read_text(encoding="utf-8"))
        change(d)
        (tmp_path / "snapshot.json").write_text(json.dumps(d), encoding="utf-8")
        advise.snapshot.cache_clear()
        models.prices.cache_clear()
        return answer()
    (tmp_path / "prices.csv").write_bytes((ROOT / "switchboard/catalogue/prices.csv").read_bytes())
    monkeypatch.setattr(models, "__file__", str(tmp_path / "models.py"))
    monkeypatch.setattr(advise, "FILE", tmp_path / "snapshot.json")
    try:
        assert with_catalogue(lambda d: [s.update(score=0.99 if s["model"] == names[1] else 0.01) for s in d["scores"]]) == before
        assert with_catalogue(lambda d: [m["price"].update(out=m["price"]["out"] * 2) for m in d["models"]]) != before
    finally:
        advise.snapshot.cache_clear()
        models.prices.cache_clear()


def test_history_sharing_items_with_the_evidence_is_not_used(api, ids):
    known = {"incumbent_run": "atlas-2-2026-11", "challenger_run": "dune-7-2026-11", "monthly_requests": 1}
    r = api.post("/api/scenarios", json={"evidence_id": next(e["id"] for e in api.get("/api/evidence").json() if e["filename"] == "history.csv"), **known}).json()
    assert r["prior"]["id"] is None and "newcomer" in r["prior"]["message"] and all(t["pooled"] is None for t in r["tasks"])


def test_an_item_shared_by_id_or_by_prompt_blocks_the_history(tmp_path):
    c = TestClient(create_app(tmp_path / "s.db"), base_url="http://127.0.0.1")
    head = "item_id,task,task_version,model,lineage,provider,checkpoint,status,score,prompt_hash"
    make = lambda tag, models, n, h: "\n".join([head, *(f"{tag}{i},q,v1,{m},f{m},P,c{m},,{int((i * 13 + 5 * ord(m)) % 20 > 3)},{h}{i}" for i in range(n) for m in models)]).encode()
    first = c.post("/api/evidence?filename=h.csv", content=make("h", "ACDE", 200, "x")).json()["id"]
    assert c.post("/api/priors", json={"evidence_id": first}).json()["usable"]
    for name, tag, h, blocked in (("id.csv", "h", "other", 60), ("hash.csv", "n", "x", 60), ("free.csv", "m", "free", 0)):
        eid = c.post(f"/api/evidence?filename={name}", content=make(tag, "AB", 60, h)).json()["id"]
        p = c.post("/api/scenarios", json={"evidence_id": eid, "incumbent_run": "A", "challenger_run": "B", "monthly_requests": 1}).json()["prior"]
        assert (f"shares {blocked} items" in p["message"]) is bool(blocked), p


def test_plan_agrees_with_the_decision(api, ids):
    p, r = ask(api, ids, "plan").json(), ask(api, ids).json()
    by = {t["task"]: t for t in p["tasks"]}
    assert by["SQL drafts"]["steps"] is None and "failed calls" in by["SQL drafts"]["message"]
    s = by["Policy answers"]["steps"]
    assert all(abs(x["chance_switch"] + x["chance_keep"] + x["chance_unsettled"] - 1) < 1e-9 for x in s) and s[-1]["chance_unsettled"] < s[0]["chance_unsettled"]
    assert {t["task"]: t["verdict"] for t in p["tasks"]} == {t["task"]: t["verdict"] for t in r["tasks"]}


@pytest.mark.parametrize("headers,status", [({"origin": "http://evil.example"}, 403), ({"sec-fetch-site": "cross-site"}, 403), ({"origin": "null"}, 403), ({"host": "evil.example"}, 400), ({"origin": "http://127.0.0.1:8321"}, 201)])
def test_other_websites_cannot_use_the_api(api, headers, status):
    assert api.post("/api/evidence/example", headers=headers).status_code == status


def test_errors_do_not_leak_details(api, monkeypatch):
    from switchboard.api import service

    monkeypatch.setattr(service, "evaluate", lambda *_: 1 / 0)
    r = api.post("/api/scenarios", json={**BASE, "evidence_id": 1})
    assert r.status_code == 500 and "ZeroDivision" not in r.text and r.json()["error"]["code"] == "internal"


def test_two_first_visits_at_once_share_one_example(tmp_path):
    from concurrent.futures import ThreadPoolExecutor

    c = TestClient(create_app(tmp_path / "race.db"), base_url="http://127.0.0.1", raise_server_exceptions=False)
    with ThreadPoolExecutor(6) as pool:
        replies = list(pool.map(lambda _: c.post("/api/evidence/example"), range(6)))
    assert [r.status_code for r in replies] == [201] * 6
    assert len({r.text for r in replies}) == 1
    assert len(c.get("/api/evidence").json()) == 2 and len(c.get("/api/priors").json()) == 1


def test_the_same_file_sent_twice_at_once_is_stored_once(tmp_path):
    from concurrent.futures import ThreadPoolExecutor

    c = TestClient(create_app(tmp_path / "race2.db"), base_url="http://127.0.0.1", raise_server_exceptions=False)
    data = (ROOT / "samples" / "evaluation.csv").read_bytes()
    with ThreadPoolExecutor(6) as pool:
        codes = sorted(pool.map(lambda _: c.post("/api/evidence?filename=a.csv", content=data).status_code, range(6)))
    assert codes == [201] + [422] * 5


def test_savings_left_behind_are_unknown_when_a_price_is(api, ids):
    known = ask(api, ids).json()["economics"]
    assert known["missed_undecided"] > 0 and known["missed_rejected"] > 0
    blank = ask(api, ids, prices={"comet-mini-2026-11": None}).json()
    assert {t["verdict"] for t in blank["tasks"]} == {"insufficient", "keep"}
    assert blank["economics"]["missed_undecided"] is None and blank["economics"]["missed_rejected"] is None
