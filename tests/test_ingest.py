"""One broken file per check, and proof that a refused file leaves nothing behind."""
import json
import sqlite3

import pytest

from switchboard.evidence import ingest
from switchboard.evidence.history import NotEnoughHistory, from_row, register
from switchboard.evidence.ingest import Rejected, load
from switchboard.evidence.store import Store

HEAD = "item_id,task,model,run_id,status,score,input_tokens,output_tokens"
GOOD = [HEAD, "1,qa,A,a,correct,1,10,5", "1,qa,B,b,incorrect,0,10,6", "2,qa,A,a,failed_call,,10,0", "2,qa,B,b,,1,10,6"]


@pytest.fixture
def store():
    s = Store(":memory:")
    yield s
    s.close()


def put(store, lines, name="x.csv"):
    return load(store, "\n".join(lines).encode(), name)


def empty(store):
    return all(store.db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] == 0 for t in ("evidence", "run", "item", "outcome"))


def test_clean_file_is_stored_with_derived_status(store):
    eid = put(store, GOOD)
    got = sorted(tuple(r) for r in store.db.execute("SELECT item_key, model, status, score FROM outcome JOIN item ON item.id = item_id JOIN run ON run.id = run_id"))
    assert got == [("1", "A", "correct", 1.0), ("1", "B", "incorrect", 0.0), ("2", "A", "failed_call", None), ("2", "B", "correct", 1.0)]
    assert store.evidence(eid)["rows"] == 4


@pytest.mark.parametrize("line,code", [
    ("3,qa,A,a,exploded,,1,1", "bad_value"), ("3,qa,A,a,correct,1.5,1,1", "bad_value"), ("3,qa,A,a,,nan,1,1", "bad_value"), ("3,qa,A,a,,,1,1", "bad_value"),
    ("3,qa,A,a,failed_call,0,1,0", "bad_value"), ("3,qa,A,a,incorrect,0,1,0", "bad_value"), ("3,qa,A,a,correct,0,1,1", "bad_value"), ("3,qa,A,a,correct,1,-4,1", "bad_value"), ("3,qa,A,a,partial,1,4,1", "bad_value"),
    ("1,qa,A,a,correct,1,1,1", "duplicate"), ("1,other,A,z,correct,1,1,1", "item_identity"), ("3,qa,C,a,correct,1,1,1", "run_identity"), (",qa,A,a,correct,1,1,1", "empty_field"),
    ("3,qa,A,a,correct,1", "row_length"), (f"{'x' * 201},qa,A,a,correct,1,1,1", "field_length"), ("3\x07,qa,A,a,correct,1,1,1", "field_length")])
def test_each_broken_row_is_refused_with_its_row_number(store, line, code):
    with pytest.raises(Rejected) as e:
        put(store, [*GOOD, line])
    assert e.value.problems[0].code == code and e.value.problems[0].row == 6 and empty(store)


@pytest.mark.parametrize("data,name,code", [
    (b"item_id,task\n1,a", "x.csv", "header"), (b"item_id,item_id,task,model,status,score\n", "x.csv", "header"), (b"\xff\xfe\x00", "x.csv", "encoding"), (HEAD.encode() + b"\n", "x.csv", "empty_file"), (b"", "x.csv", "header"),
    (b"\x80\x04", "x.pkl", "format"), (b"[1]\n", "x.jsonl", "format"), (b"{bad\n", "x.jsonl", "format"), (b"[" * 200_000, "x.jsonl", "format"), (HEAD.encode() + b'\n"1,qa', "x.csv", "format")])
def test_unreadable_files_are_refused(store, data, name, code):
    with pytest.raises(Rejected) as e:
        load(store, data, name)
    assert e.value.problems[0].code == code and empty(store)


def test_limits(store, monkeypatch):
    monkeypatch.setattr(ingest, "MAX_ROWS", 3)
    for name, lines in (("x.csv", GOOD), ("x.jsonl", [json.dumps({"item_id": i, "task": "t", "model": "m", "status": "correct", "score": 1}) for i in range(4)])):
        with pytest.raises(Rejected, match="more than"):
            put(store, lines, name)
    monkeypatch.setattr(ingest, "MAX_BYTES", 10)
    with pytest.raises(Rejected, match="larger"):
        put(store, GOOD)
    assert empty(store)


def test_a_database_error_half_way_rolls_everything_back(store):
    store.db.execute("CREATE TRIGGER boom BEFORE INSERT ON outcome WHEN NEW.status = 'failed_call' BEGIN SELECT RAISE(ABORT, 'boom'); END")
    with pytest.raises(sqlite3.IntegrityError):
        put(store, GOOD)
    assert empty(store)


def test_jsonl_matches_csv(store):
    rows = [dict(zip(HEAD.split(","), r.split(","))) for r in GOOD[1:]]
    eid = put(store, [json.dumps({**r, "score": float(r["score"]) if r["score"] else None}) for r in rows], "x.jsonl")
    assert store.evidence(eid)["rows"] == 4 and store.db.execute("SELECT COUNT(*) FROM outcome WHERE score IS NULL").fetchone()[0] == 1


def test_same_file_twice_and_same_prompt_twice(store):
    put(store, GOOD)
    with pytest.raises(Rejected, match="already stored"):
        put(store, GOOD)
    with pytest.raises(Rejected, match="same prompt hash"):
        put(store, ["item_id,task,model,status,score,prompt_hash", "1,qa,A,correct,1,h", "2,qa,A,correct,1,h"])


def test_prompt_text_is_never_stored(store):
    eid = put(store, ["item_id,task,model,status,score,prompt,answer", "1,qa,A,correct,1,TOPSECRET,HIDDEN"])
    dump = "\n".join(store.db.iterdump())
    assert "TOPSECRET" not in dump and "HIDDEN" not in dump and any(w["code"] == "unused_columns" for w in store.evidence(eid)["report"]["warnings"])


def test_warnings(store):
    lines = ["item_id,task,model,run_id,status,score,output_tokens"]
    for i in range(200):
        lines.append(f"{i},qa,A,a1,{'failed_call,,' if i < 10 else 'unparsed,0,2048' if i < 40 else 'correct,1,' + str(i)}")
        lines.append(f"{i},qa,A,a2,{'incorrect,0' if i % 5 == 0 else 'correct,1'},{i + 1}")
    lines.append("extra,small,A,a1,correct,1,5")
    codes = {w["code"] for w in store.evidence(put(store, lines))["report"]["warnings"]}
    assert {"failures", "failure_gap", "unparsed", "length_cap", "runs_disagree", "small_task", "unmatched", "identity", "task_missing"} <= codes


def test_database_refuses_a_scored_failure_and_edited_decisions(store):
    put(store, GOOD)
    with pytest.raises(sqlite3.IntegrityError):
        store.db.execute("UPDATE outcome SET score = 0 WHERE status = 'failed_call'")
    store.save_decision("1", "x", None, {}, {})
    for sql in ("UPDATE decision SET result = '{}'", "DELETE FROM decision"):
        with pytest.raises(sqlite3.IntegrityError, match="never"):
            store.db.execute(sql)


def test_history_needs_models_and_registers_once(store):
    with pytest.raises(NotEnoughHistory):
        register(store, put(store, GOOD))
    eid = load(store, open("samples/history.csv", "rb").read(), "history.csv", synthetic=True)
    pid = register(store, eid)
    row = store.priors()[0]
    assert register(store, eid) == pid and row["validation"]["checked"] and row["usable"] == (row["validation"]["pooled_loss"] <= row["validation"]["plain_loss"])
    assert set(from_row(row).reference) <= {r["model"] for r in store.evidence(eid)["report"]["runs"]}
