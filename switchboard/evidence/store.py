"""SQLite evidence store. One file, one writer, no text of prompts or answers."""
import json
import os
import sqlite3
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path

from ..engine.types import ModelIdentity, Outcome, PairedObservation, Status

DEFAULT_DB = Path(os.environ.get("SWITCHBOARD_DB", "data/app/switchboard-2.db"))  # 2.0 never opens the database of an earlier release by itself
MISSING = Outcome(Status.MISSING)


class Store:
    def __init__(self, path=DEFAULT_DB):
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False, timeout=10)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))

    def close(self):
        self.db.close()

    @staticmethod
    def now():
        return datetime.now(UTC).isoformat(timespec="seconds")

    def all_evidence(self):
        out = []
        for r in self.db.execute("SELECT * FROM evidence ORDER BY id"):
            facts = json.loads(r["report"])
            out.append({"id": r["id"], "created": r["created"], "filename": r["filename"], "rows": r["rows"], "synthetic": bool(r["synthetic"]), "source": r["source"], "licence": r["licence"],
                        "tasks": facts["tasks"], "runs": facts["runs"], "warnings": len(facts["warnings"])})
        return out

    def evidence(self, eid):
        r = self.db.execute("SELECT * FROM evidence WHERE id = ?", (eid,)).fetchone()
        return None if r is None else {**dict(r), "synthetic": bool(r["synthetic"]), "report": json.loads(r["report"])}

    def runs(self, eid):
        return {r["run_key"]: r for r in self.db.execute("SELECT * FROM run WHERE evidence_id = ?", (eid,))}

    @staticmethod
    def identity(run) -> ModelIdentity:
        return ModelIdentity(run["model"], run["provider"], run["checkpoint"], run["run_date"])

    def pairs(self, eid, incumbents: dict[str, int], challenger: int) -> list[PairedObservation]:
        """Items of the listed tasks that at least one of the two runs was given, with `missing` where the other has no row."""
        rows = {rid: {i: Outcome(Status(s), None if s != "partial" else x) for i, s, x in self.db.execute("SELECT item_id, status, score FROM outcome WHERE run_id = ?", (rid,))} for rid in {*incumbents.values(), challenger}}
        return [PairedObservation(str(i), t, rows[incumbents[t]].get(i, MISSING), rows[challenger].get(i, MISSING))
                for i, t in self.db.execute("SELECT id, task FROM item WHERE evidence_id = ?", (eid,)) if t in incumbents and (i in rows[incumbents[t]] or i in rows[challenger])]

    def usage(self, run_id, other) -> dict[str, dict]:
        """Mean tokens and logged cost per task over the answers that were scored in both runs, with how many recorded them."""
        return {r["task"]: dict(r) for r in self.db.execute(
            """SELECT task, COUNT(*) n, AVG(a.input_tokens) tin, AVG(a.output_tokens) tout, AVG(a.cost) cost, COUNT(a.input_tokens + a.output_tokens) with_tokens, COUNT(a.cost) with_cost
               FROM outcome a JOIN outcome b ON b.run_id = ? AND b.item_id = a.item_id AND b.score IS NOT NULL JOIN item ON item.id = a.item_id WHERE a.run_id = ? AND a.score IS NOT NULL GROUP BY task""", (other, run_id))}

    def complete_scores(self, eid):
        """(scores item x model, task per item, run rows) over items every model answered. The newest run stands for each model."""
        newest = {}
        for r in self.db.execute("SELECT * FROM run WHERE evidence_id = ? ORDER BY run_date, id", (eid,)):
            newest[r["model"]] = r
        cols = {r["id"]: j for j, r in enumerate(newest.values())}
        by_item, task = defaultdict(dict), {}
        for run, item, score, t in self.db.execute("SELECT run_id, item_id, score, task FROM outcome JOIN item ON item.id = item_id WHERE evidence_id = ? AND score IS NOT NULL", (eid,)):
            if run in cols:
                by_item[item][cols[run]] = score
                task[item] = t
        full = sorted(i for i, v in by_item.items() if len(v) == len(cols))
        return [[by_item[i][j] for j in range(len(cols))] for i in full], [task[i] for i in full], list(newest.values())

    def shared_items(self, a, b) -> int:
        """Items of evidence `a` that are also in `b`, by id or by prompt hash. Two indexed look-ups: joined with OR, the time grew with the square of the size."""
        return self.db.execute("""SELECT COUNT(*) FROM (
            SELECT x.id FROM item x CROSS JOIN item y ON y.evidence_id = ?1 AND y.item_key = x.item_key WHERE x.evidence_id = ?2
            UNION SELECT x.id FROM item x CROSS JOIN item y ON y.evidence_id = ?1 AND y.prompt_hash = x.prompt_hash WHERE x.evidence_id = ?2 AND x.prompt_hash IS NOT NULL)""", (b, a)).fetchone()[0]

    def save_prior(self, eid, sha, version, body, validation, usable):
        with self.db as db:
            return db.execute("INSERT INTO prior (created, evidence_id, sha256, engine_version, body, validation, usable) VALUES (?,?,?,?,?,?,?)",
                              (self.now(), eid, sha, version, json.dumps(body), json.dumps(validation), int(usable))).lastrowid

    def priors(self):
        return [{**dict(r), "body": json.loads(r["body"]), "validation": json.loads(r["validation"]), "usable": bool(r["usable"])} for r in self.db.execute("SELECT * FROM prior ORDER BY id")]

    def save_decision(self, version, input_sha, prior_sha, request, result):
        with self.db as db:
            return db.execute("INSERT INTO decision (created, engine_version, input_sha256, prior_sha256, request, result) VALUES (?,?,?,?,?,?)",
                              (self.now(), version, input_sha, prior_sha, json.dumps(request), json.dumps(result))).lastrowid

    def decision(self, did):
        r = self.db.execute("SELECT * FROM decision WHERE id = ?", (did,)).fetchone()
        return None if r is None else {**dict(r), "request": json.loads(r["request"]), "result": json.loads(r["result"])}

    def decisions(self):
        return [{**dict(r), "result": json.loads(r["result"]), "request": json.loads(r["request"])} for r in self.db.execute("SELECT * FROM decision ORDER BY id DESC LIMIT 100")]
