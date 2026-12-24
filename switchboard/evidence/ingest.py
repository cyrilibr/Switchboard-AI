"""Read a results file, check it, and store it in one transaction. Usage: python -m switchboard.evidence.ingest FILE [--db PATH]"""
import csv
import hashlib
import io
import json
import math
import sys
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass
from datetime import date

from ..engine.explain import share
from ..engine.types import FAILURES, SCORED, Status

MAX_BYTES, MAX_ROWS, MAX_FIELD, MAX_TASKS, MAX_RUNS = 50_000_000, 500_000, 200, 200, 50
REQUIRED = ("item_id", "task", "model", "status", "score")
RUN_FIELDS = ("lineage", "provider", "checkpoint", "run_date")
OPTIONAL = ("task_version", "run_id", *RUN_FIELDS, "input_tokens", "output_tokens", "cost", "prompt_hash")
SHOWN = 25
LARGEST = {"score": 1e9, "input_tokens": 1_000_000_000, "output_tokens": 1_000_000_000, "cost": 1e6}  # far above any real call, far below what the database can hold


class Pairs(list):
    """A JSON object as key and value pairs, so that a repeated key can be seen."""


@dataclass(frozen=True)
class Problem:
    code: str
    message: str
    row: int | None = None


class Rejected(ValueError):
    """The file was refused and nothing was stored."""

    def __init__(self, problems, total=None):
        self.problems, self.total = problems[:SHOWN], total or len(problems)
        super().__init__("; ".join(f"row {p.row}: {p.message}" if p.row else p.message for p in self.problems[:3]))


def _csv(text):
    csv.field_size_limit(200_000)
    reader = csv.reader(text, strict=True)
    header = [h.strip().lower() for h in next(reader, [])]
    twice = [h for h, k in Counter(header).items() if k > 1]
    if twice:
        raise Rejected([Problem("header", f"Column {twice[0]!r} appears twice.", 1)])
    yield header
    for cells in reader:
        if cells:
            yield reader.line_num, dict(zip(header, cells)) if len(cells) == len(header) else None


def _jsonl(text):
    header, rows = {}, []
    for i, line in enumerate(text, 1):
        if line.strip():
            try:
                raw = json.loads(line, object_pairs_hook=Pairs)
            except json.JSONDecodeError:
                raise
            except ValueError:  # Python refuses whole numbers of more than 4,300 digits
                raise Rejected([Problem("bad_value", "This row has a number that is too long to read.", i)]) from None
            if not isinstance(raw, Pairs):
                raise Rejected([Problem("format", "Each line must be one JSON object.", i)])
            obj = {k.strip().lower(): "" if v is None else str(v) for k, v in raw}
            if len(obj) < len(raw):
                twice = next(k for k, n in Counter(k.strip().lower() for k, _ in raw).items() if n > 1)
                raise Rejected([Problem("header", f"Field {twice!r} appears twice in this row.", i)])
            header.update(dict.fromkeys(obj))
            rows.append((i, obj))
            if len(rows) > MAX_ROWS:
                raise Rejected([Problem("too_many_rows", f"The file has more than {MAX_ROWS:,} rows.")])
    yield list(header)
    yield from rows


def _number(raw, name, whole=False):
    if raw == "":
        return None
    value = float(raw)
    if not math.isfinite(value) or value < 0 or (whole and value != int(value)):
        raise ValueError(f"{name} must be a {'whole ' if whole else ''}number of 0 or more, not {raw!r}.")
    if value > LARGEST[name]:
        raise ValueError(f"{name} is too large. The most that is accepted is {LARGEST[name]:,.0f}.")
    return int(value) if whole else value


def _outcome(row):
    """Status and score of one call. A failure with a score, or a wrong answer with no output, is refused rather than guessed."""
    raw, score = row.get("status", "").strip().lower(), _number(row.get("score", "").strip(), "score")
    if score is not None and score > 1:
        raise ValueError(f"score must be between 0 and 1, not {score:g}.")
    if raw == "":
        if score is None:
            raise ValueError("status and score are both empty. Use 'missing', 'failed_call' or 'empty' when there is no answer.")
        raw = "correct" if score == 1 else "incorrect" if score == 0 else "partial"
    try:
        status = Status(raw)
    except ValueError:
        raise ValueError(f"unknown status {raw!r}. Use one of: {', '.join(Status)}.") from None
    if status not in SCORED and score is not None:
        raise ValueError(f"a {status} row has a score. Leave the score empty, because a call that failed says nothing about correctness.")
    fixed = {Status.CORRECT: 1.0, Status.INCORRECT: 0.0, Status.UNPARSED: 0.0}.get(status)
    if fixed is not None and score not in (None, fixed):
        raise ValueError(f"status {status} does not match score {score:g}.")
    if status is Status.PARTIAL and (score is None or not 0 < score < 1):
        raise ValueError("a partial answer needs a score between 0 and 1.")
    out = _number(row.get("output_tokens", "").strip(), "output_tokens", True)
    if status in (Status.INCORRECT, Status.UNPARSED) and out == 0:
        raise ValueError("this answer is marked wrong but has 0 output tokens. Mark it 'failed_call' or 'empty'.")
    return status, fixed if fixed is not None else score, _number(row.get("input_tokens", "").strip(), "input_tokens", True), out, _number(row.get("cost", "").strip(), "cost")


def parse(data: bytes, filename: str):
    """Return (runs, items, outcomes, unused columns, version of each task) or raise Rejected with row numbers."""
    if len(data) > MAX_BYTES:
        raise Rejected([Problem("too_large", f"The file is larger than {MAX_BYTES // 1_000_000} MB.")])
    kind = filename.lower().rsplit(".", 1)[-1]
    if kind not in ("csv", "jsonl"):
        raise Rejected([Problem("format", "Only .csv and .jsonl files can be imported.")])
    problems, total, runs, items, outcomes, seen, hashes, versions, n, line = [], 0, {}, {}, [], set(), {}, {}, 0, None

    def bad(code, message, row=None):
        nonlocal total
        total += 1
        if len(problems) < SHOWN:
            problems.append(Problem(code, message, row))

    try:
        reader = (_csv if kind == "csv" else _jsonl)(io.TextIOWrapper(io.BytesIO(data), "utf-8-sig", newline=""))
        header = next(reader, [])
        absent = [c for c in REQUIRED if c not in header]
        if absent:
            raise Rejected([Problem("header", f"Missing column{'s' if len(absent) > 1 else ''}: {', '.join(absent)}.", 1)])
        for line, row in reader:
            n += 1
            if n > MAX_ROWS:
                raise Rejected([Problem("too_many_rows", f"The file has more than {MAX_ROWS:,} rows.")])
            if row is None:
                bad("row_length", "This row has a different number of cells from the header.", line)
                continue
            get = lambda k: row.get(k, "").strip()
            item, task, model = get("item_id"), get("task"), get("model")
            key = get("run_id") or model
            if not (item and task and model):
                bad("empty_field", "item_id, task and model cannot be empty.", line)
                continue
            if any(len(get(k)) > MAX_FIELD or not get(k).isprintable() for k in ("item_id", "task", "task_version", "model", "run_id", "prompt_hash", *RUN_FIELDS)):
                bad("field_length", f"A name or id is longer than {MAX_FIELD} characters or has unprintable characters.", line)
                continue
            try:
                if get("run_date"):
                    date.fromisoformat(get("run_date"))
                outcome = _outcome(row)
            except ValueError as e:
                text = str(e)
                bad("bad_value", text if text.endswith(".") else "This row has a number or date that cannot be read. Dates use YYYY-MM-DD.", line)
                continue
            about = (model, *(get(k) or None for k in RUN_FIELDS))
            if runs.setdefault(key, about) != about:
                bad("run_identity", f"Run {key!r} changes model, provider, checkpoint, lineage or date part-way through. Give each run its own run_id.", line)
            elif versions.setdefault(task, get("task_version") or None) != (get("task_version") or None):
                bad("task_identity", f"Task {task!r} has two different task versions, or a version on some rows only. Give the other version its own task name.", line)
            elif items.setdefault(item, (task, get("prompt_hash") or None)) != (task, get("prompt_hash") or None):
                bad("item_identity", f"Item {item!r} has two different tasks or prompt hashes.", line)
            elif (key, item) in seen:
                bad("duplicate", f"Item {item!r} appears twice in run {key!r}. Counting it twice would overstate the evidence.", line)
            elif get("prompt_hash") and hashes.setdefault(get("prompt_hash"), item) != item:
                bad("duplicate", f"Items {hashes[get('prompt_hash')]!r} and {item!r} have the same prompt hash. Keep one of them.", line)
            else:
                seen.add((key, item))
                outcomes.append((key, item, *outcome))
    except UnicodeDecodeError:
        raise Rejected([Problem("encoding", "The file is not valid UTF-8 text.")]) from None
    except (csv.Error, json.JSONDecodeError, RecursionError) as e:
        raise Rejected([Problem("format", f"The file cannot be read as {kind.upper()} ({type(e).__name__}).", (line or 0) + 1)]) from None
    if not n:
        bad("empty_file", "The file has a header but no rows.")
    if len({t for t, _ in items.values()}) > MAX_TASKS or len(runs) > MAX_RUNS:
        bad("too_many_groups", f"At most {MAX_TASKS} tasks and {MAX_RUNS} runs are supported.")
    if problems:
        raise Rejected(problems, total)
    return runs, items, outcomes, sorted(set(header) - {*REQUIRED, *OPTIONAL}), {t: v for t, v in versions.items() if v}


def report(runs, items, outcomes, unused, versions):
    """Facts and warnings about data that was accepted."""
    status, longest, tokens, cost, by_item, warn = defaultdict(Counter), defaultdict(Counter), Counter(), Counter(), defaultdict(dict), []
    for run, item, st, score, tin, tout, usd in outcomes:
        status[run, items[item][0]][st] += 1
        by_item[item][run] = score
        tokens[run] += tin is not None and tout is not None
        cost[run] += usd is not None
        if tout and st in SCORED:
            longest[run][tout] += 1
    add = lambda code, message, **k: warn.append({"code": code, "message": message, **k})
    tasks, rows = sorted({t for t, _ in items.values()}), []
    for run in runs:
        for t in tasks:
            c = status.get((run, t))
            if not c:
                add("task_missing", f"{run} has no rows for {t}.", run=run, task=t)
                continue
            k = c.total()
            calls = k - c[Status.MISSING]  # the same denominator as the check before a verdict
            failed, unparsed = (sum(c[s] for s in FAILURES) / calls, c[Status.UNPARSED] / calls) if calls else (0.0, 0.0)
            rows.append({"run": run, "task": t, "rows": k, "failed": failed, "unparsed": unparsed, "missing": c[Status.MISSING] / k, "accuracy": None, "statuses": {str(s): v for s, v in c.items()}})
            if failed > 0.02:
                add("failures", f"{share(failed)} of {run}'s calls on {t} failed. They are excluded, and verdicts that depend on them are blocked.", run=run, task=t)
            if unparsed > 0.02:
                add("unparsed", f"{share(unparsed)} of {run}'s answers on {t} could not be read. They count as wrong answers.", run=run, task=t)
        n = sum(longest[run].values())
        if n:
            length, times = longest[run].most_common(1)[0]
            if length == max(longest[run]) and times >= 20 and times / n >= 0.05:
                add("length_cap", f"{times} of {run}'s {n} answers stop at exactly {length:,} tokens. They may have been cut off.", run=run)
        if not all(runs[run][2:]):
            add("identity", f"{run} does not record its provider, checkpoint and run date, so a later run under the same name may be a different model.", run=run)
    for t in tasks:
        rates = [r["failed"] for r in rows if r["task"] == t]
        if len(rates) > 1 and max(rates) - min(rates) > 0.02:
            add("failure_gap", f"Failure rates on {t} differ between runs by {share(max(rates) - min(rates))}. That can bias a comparison.", task=t)
        shared = sum(len(by_item[i]) == len(runs) for i, (task, _) in items.items() if task == t)
        if shared < 64:
            add("small_task", f"{t} has {shared} items that every run answered. Gaps under about 10 points are unlikely to be settled.", task=t)
    lonely = sum(len(v) < len(runs) for v in by_item.values())
    if lonely:
        add("unmatched", f"{lonely:,} of {len(items):,} items were not given to every run. Only shared items are compared.")
    same = defaultdict(list)
    for run, about in runs.items():
        same[about[0]].append(run)
    for model, group in same.items():
        for a, b in zip(group, group[1:]):
            both = [(v[a], v[b]) for v in by_item.values() if v.get(a) is not None and v.get(b) is not None]
            if both and (moved := sum(x != y for x, y in both) / len(both)) > 0.05:
                add("runs_disagree", f"Two runs of {model} disagree on {moved:.0%} of {len(both):,} shared items.", run=b)
    if unused:
        add("unused_columns", f"Not stored: {', '.join(unused)[:300]}.")
    return {"tasks": tasks, "task_versions": versions, "runs": [{"run": r, "model": a[0], **dict(zip(RUN_FIELDS, a[1:])), "rows": sum(c.total() for (x, _), c in status.items() if x == r), "with_tokens": tokens[r], "with_cost": cost[r]} for r, a in runs.items()],
            "cells": rows, "items": len(items), "warnings": warn}


def load(store, data: bytes, filename: str, source=None, licence=None, synthetic=False) -> int:
    """Check and store a file. Either everything is stored or nothing is."""
    digest = hashlib.sha256(data).hexdigest()

    def refuse_repeat():
        if old := store.db.execute("SELECT id FROM evidence WHERE sha256 = ?", (digest,)).fetchone():
            raise Rejected([Problem("already_imported", f"This exact file is already stored as evidence {old[0]}.")])

    refuse_repeat()
    runs, items, outcomes, unused, versions = parse(data, filename)
    facts = report(runs, items, outcomes, unused, versions)
    with store.db as db:
        db.execute("BEGIN IMMEDIATE")  # another request may have stored the same file while this one was being checked
        refuse_repeat()
        eid = db.execute("INSERT INTO evidence (created, filename, sha256, source, licence, synthetic, rows, report) VALUES (?,?,?,?,?,?,?,?)",
                         (store.now(), filename[:MAX_FIELD], digest, source, licence, int(synthetic), len(outcomes), json.dumps(facts))).lastrowid
        rid = {r: db.execute("INSERT INTO run (evidence_id, run_key, model, lineage, provider, checkpoint, run_date) VALUES (?,?,?,?,?,?,?)", (eid, r, *a)).lastrowid for r, a in runs.items()}
        db.executemany("INSERT INTO item (evidence_id, item_key, task, prompt_hash) VALUES (?,?,?,?)", ((eid, i, *a) for i, a in items.items()))
        iid = dict(db.execute("SELECT item_key, id FROM item WHERE evidence_id = ?", (eid,)))
        db.executemany("INSERT INTO outcome VALUES (?,?,?,?,?,?,?)", ((rid[r], iid[i], str(s), *rest) for r, i, s, *rest in outcomes))
    return eid


def main(argv):
    from pathlib import Path

    from .store import DEFAULT_DB, Store

    db = Path(argv[argv.index("--db") + 1]) if "--db" in argv else DEFAULT_DB
    path = Path(argv[0])
    store = Store(db)
    try:
        eid = load(store, path.read_bytes(), path.name)
    except Rejected as e:
        print(json.dumps({"rejected": True, "problems": [asdict(p) for p in e.problems], "total": e.total}, indent=2))
        return 1
    finally_report = store.evidence(eid)
    print(json.dumps({"evidence": eid, "rows": finally_report["rows"], "warnings": finally_report["report"]["warnings"]}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
