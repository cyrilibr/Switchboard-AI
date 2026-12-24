"""The answer stays on the server until the player commits, and the budget holds."""
import json
import tempfile
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from switchboard.api.main import create_app
from switchboard.replay import build_bundle, challenge


@pytest.fixture(scope="module")
def api():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        yield TestClient(create_app(Path(d) / "c.db"), base_url="http://127.0.0.1:8321")


def start(api, case="refunds", **k):
    return api.post("/api/challenge", json={"case": case, **k})


def words(x):
    """Every key in a JSON value."""
    return set() if not isinstance(x, (dict, list)) else set().union(*map(words, x.values() if isinstance(x, dict) else x), set(x) if isinstance(x, dict) else set())


def test_no_answer_before_commit(api):
    banned = {"true_gap", "safe", "calls", "outcomes", "rule_trail", "verdict", "sequence", "monthly_saving", "extra_errors_per_month"}
    listing = api.get("/api/challenge/cases")
    assert not words(listing.json()) & banned
    for c in challenge.cases().values():
        r = start(api, c["id"], budget=512)
        rid = r.json()["id"]
        for reply in (r, api.post(f"/api/challenge/{rid}/probe", json={"labels": 64}), api.get(f"/api/challenge/{rid}")):
            assert not words(reply.json()) & banned
            hidden = c["sequence"][reply.json()["spent"]:][:80]
            assert hidden not in reply.text and c["id"] in reply.text and not any(str(c["true_gap"]) in v for v in reply.headers.values())
            assert len(reply.json()["answers"]) == reply.json()["spent"]
        done = api.post(f"/api/challenge/{rid}/commit", json={"choice": "keep"}).json()
        assert done["true_gap"] == c["true_gap"] and done["committed"] and hidden not in json.dumps(done)


def test_budget_and_commit_are_final(api):
    rid = start(api, budget=64).json()["id"]
    assert api.post(f"/api/challenge/{rid}/probe", json={"labels": 128}).json()["error"]["code"] == "over_budget"
    assert api.post(f"/api/challenge/{rid}/probe", json={"labels": 64}).json()["remaining"] == 0
    assert api.post(f"/api/challenge/{rid}/probe", json={"labels": 16}).status_code == 409
    first = api.post(f"/api/challenge/{rid}/commit", json={"choice": "switch"}).json()
    for path, body in (("probe", {"labels": 16}), ("commit", {"choice": "keep"})):
        r = api.post(f"/api/challenge/{rid}/{path}", json=body)
        assert r.status_code == 409 and r.json()["error"]["code"] == "committed"
    assert api.get(f"/api/challenge/{rid}").json() == first and first["outcomes"]["you"] == "good_switch"


def test_bad_rounds(api):
    assert start(api, "nope").status_code == 404 and start(api, budget=100).status_code == 422 and start(api, tolerance=0).status_code == 422
    assert api.get("/api/challenge/zzz").status_code == 404 and api.post("/api/challenge/zzz/commit", json={"choice": "switch"}).status_code == 404


def test_commit_without_evidence(api):
    rid = start(api).json()["id"]
    r = api.post(f"/api/challenge/{rid}/commit", json={"choice": "insufficient"}).json()
    assert r["calls"] == {"you": "insufficient", "plain": "insufficient", "pooled": "insufficient"} and r["testing_cost"] == 0


def test_tolerance_decides_what_is_safe(api):
    for tol, want in ((0.01, False), (0.05, True)):
        rid = start(api, tolerance=tol).json()["id"]
        assert api.post(f"/api/challenge/{rid}/commit", json={"choice": "switch"}).json()["safe"] is want


def test_cases_are_reproducible_and_drawn_from_their_stated_gap(monkeypatch, tmp_path_factory):
    with tempfile.TemporaryDirectory() as d:
        old = challenge.FILE.read_text(encoding="utf-8")
        monkeypatch.setattr(challenge, "FILE", Path(d) / "c.json")
        challenge.build()
        assert (Path(d) / "c.json").read_text(encoding="utf-8") == old
    for c in challenge.cases().values():
        s = c["sequence"]
        x = np.array([{"+": 1, "=": 0, "-": -1}[k] for k in s])
        assert abs(x.mean() - c["true_gap"]) < 3 * x.std() / np.sqrt(len(x))


@pytest.mark.skipif(not Path("reports/phase1").exists(), reason="the research reports are not part of the release package")
def test_bundle_matches_reports():
    assert json.loads(build_bundle.OUT.read_text(encoding="utf-8")) == build_bundle.build()


def test_bundle_holds_no_item_data():
    text = build_bundle.OUT.read_text(encoding="utf-8")
    assert not {"qid", "pid", "gid", "idx", "prompt", "answer", "item_id"} & words(json.loads(text))
