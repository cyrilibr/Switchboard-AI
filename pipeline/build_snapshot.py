"""Build the model and evidence snapshot that ships with the application.

    python pipeline/build_snapshot.py --raw data/private/v2/raw            write switchboard/catalogue/snapshot.json
    python pipeline/build_snapshot.py --raw <folder> --diff                only show what would change
    python pipeline/build_snapshot.py --raw <folder> --accept              record the hashes of newly downloaded files, after reviewing the diff

The raw files are pinned by hash in sources.json. If one differs, nothing is written until --accept.
Scores come from Epoch AI's own runs, LiveBench and Arena (all CC BY 4.0) and from Vectara (Apache-2.0). Models and prices come from the models.dev catalogue (MIT).
Tables that Epoch AI passes on from others are left out, because their owners' terms still apply.
"""
import argparse
import csv
import hashlib
import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "switchboard/catalogue/snapshot.json"
EFFORT = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "highest"]  # "highest": the source used each model's top setting without naming it
SCORE = "Best score (across scorers)"
UNKNOWN = {"in": None, "out": None, "check": "unknown"}  # never zero and never missing, so nothing downstream has to guess
SOURCES = {
    "epoch": {"name": "Epoch AI, Capabilities & benchmarking", "url": "https://epoch.ai/benchmarks", "licence": "CC BY 4.0", "used": "Scores and standard errors of Epoch AI's own runs, rounded to four places"},
    "livebench": {"name": "LiveBench 2.0", "url": "https://livebench.ai/", "licence": "CC BY 4.0", "used": "Scores divided by 100, cost and output tokens for each task. The margin of error was added here, because LiveBench publishes none"},
    "arena": {"name": "Arena, Leaderboard Dataset", "url": "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset", "licence": "CC BY 4.0", "used": "Ratings with style control where it exists, their variance and the number of votes, rounded to one place"},
    "vectara": {"name": "Vectara, Hallucination Leaderboard", "url": "https://github.com/vectara/hallucination-leaderboard", "licence": "Apache-2.0", "used": "Factual consistency rates divided by 100. The margin of error was added here from the number of texts"},
    "models.dev": {"name": "models.dev", "url": "https://models.dev", "licence": "MIT", "used": "Release dates, inputs, limits and list prices"},
}


def read(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def rows(p):
    with open(p, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def split(name: str) -> tuple[str, str]:
    """An Epoch run name is the model name with its effort or thinking budget at the end. No ending means that the setting is unknown."""
    m = re.fullmatch(r"(.+)_(none|minimal|low|medium|high|xhigh|max|\d+K)", name)
    return (m[1], m[2]) if m else (name, "unknown")


def rank(setting: str) -> float:
    """Order of settings, lowest effort first. An unknown setting and then thinking budgets, by size, sort below every named effort except 'none'."""
    if setting in EFFORT:
        return EFFORT.index(setting)
    return 0.5 if setting == "unknown" else 0.6 + int(setting[:-1]) / 1e5


def epoch(raw: Path, b: dict):
    """Epoch AI's own runs, with the standard error it publishes."""
    meta = {r["benchmark"]: r for r in rows(raw / "epoch/x/benchmark_metadata.csv")}
    if b["column"] and (meta[b["column"]]["superseded_by"] or meta[b["column"]]["score_column"] != SCORE or float(meta[b["column"]]["scale"]) != 1):
        sys.exit(f"{b['id']}: the source changed its column, its scale or its version. Review pipeline/evidence.json.")
    for r in rows(raw / b["file"]):
        name, setting = split(r["Model version"])
        yield name, {"setting": setting, "score": round(float(r[SCORE]), 4), "se": round(float(r["stderr"]), 4), "run": r["Started at"][:10], "source_name": r["Model version"]}


def livebench(raw: Path, b: dict):
    """One run for each task, with what it cost. No error is published: task scores between 0 and 1 with the mean p vary by p(1-p) at most, which gives the widest standard error possible."""
    cost = {r["model"]: r for r in rows((raw / b["file"]).with_name("cost.csv"))}
    for r in rows(raw / b["file"]):
        c, p = cost[r["model"]], float(r[b["column"]]) / 100
        if int(c["nq_" + b["column"]]) != b["n"]:
            sys.exit(f"{b['id']}: the number of tasks changed. Review pipeline/evidence.json.")
        yield r["model"], {"setting": "xhigh" if r["model"] == "claude-fable-5.2" else "highest", "score": round(p, 4), "se": round(math.sqrt(p * (1 - p) / b["n"]), 4), "run": "2026-12-16", "source_name": r["model"],
                           "cost": float(f"{float(c[b['column']]) / b['n']:.4g}"), "tokens": round(float(c["out_" + b["column"]]))}


def arena(raw: Path, b: dict):
    """Ratings from votes. Older ratings stay in the file under their own names, and only names listed by hand are used."""
    import polars as pl

    for r in pl.read_parquet(raw / b["file"]).filter(pl.col("category") == b["column"]).to_dicts():
        se = math.sqrt(r["variance"])
        if abs((r["rating_upper"] - r["rating_lower"]) / 2 - 1.96 * se) > 0.1:
            sys.exit(f"{b['id']}: the published range no longer matches the variance")
        effort = re.search(r"\((none|low|medium|high|xhigh|max)\b", r["model_name"].lower())
        yield r["model_name"], {"setting": effort[1] if effort else "unknown", "score": round(r["rating"], 1), "se": round(se, 1), "run": r["leaderboard_publish_date"], "source_name": r["model_name"], "votes": int(r["vote_count"])}


def vectara(raw: Path, b: dict):
    """Share of summaries without an added claim. A model that refused more than 5 of 100 texts is skipped, because only its answers were judged."""
    text = (raw / b["file"]).read_text(encoding="utf-8")
    if "Last updated on November 30, 2026" not in text:
        sys.exit(f"{b['id']}: a newer table. Review pipeline/evidence.json.")
    for name, kept, answered in re.findall(r"^\|([^|]+/[^|]+)\|[\d.]+ %\|([\d.]+) %\|([\d.]+) %\|", text, re.M):
        p = float(kept) / 100
        if float(answered) >= 95:
            yield name, {"setting": "unknown", "score": round(p, 4), "se": round(math.sqrt(p * (1 - p) / b["n"]), 4), "run": "2026-11-30", "source_name": name}


def price(m, listed, today):
    """The price that is used, how it was checked, and any lower or longer-prompt price. A listed 0 counts as unknown."""
    cost = listed.get("cost") or {}
    cat = [cost.get("input"), cost.get("output")]
    if not all(isinstance(x, (int, float)) and x > 0 for x in cat):
        cat = None
    page = m.get("page")
    if not cat and not page:
        return UNKNOWN | {"as_of": today}
    use = m.get("peak") or page or cat
    out = {"in": use[0], "out": use[1], "check": "catalogue" if not page else "confirmed" if cat == page else "disputed", "as_of": today}
    if out["check"] == "disputed":
        out["catalogue"] = cat
    low = m.get("low") or (page if m.get("peak") else None)
    if low:
        out["low"] = low
    tiers = [{"over": t["tier"]["size"], "in": t["input"], "out": t["output"]} for t in cost.get("tiers", []) if t.get("tier", {}).get("type") == "context"]
    if tiers:
        out["tiers"] = tiers
    if m.get("price_note"):
        out["note"] = m["price_note"]
    return out


def build(raw: Path, today: str) -> dict:
    spec, ev, cat = read(HERE / "models.json"), read(HERE / "evidence.json"), read(raw / "modelsdev/api.json")
    owner = {(source, name): m["id"] for m in spec["models"] for source, names in m["names"].items() for name in names}
    models, scores, left_out = [], [], {}
    for m in spec["models"]:
        v = spec["vendors"][m["vendor"]]
        x = cat[v["catalogue"]]["models"].get(m["key"])
        if x is None:
            sys.exit(f"{m['id']}: {v['catalogue']}/{m['key']} is no longer in the catalogue. Review pipeline/models.json.")
        models.append({"id": m["id"], "name": re.sub(r" \(latest\)$", "", x["name"]) if m["id"] != "deepseek-v4.1-flash" else "DeepSeek V4.1 Flash", "vendor": m["vendor"], "api_id": m["key"], "released": x["release_date"], "status": x.get("status") or "available",
                       "inputs": x["modalities"]["input"], "context": x["limit"].get("context") or None, "max_output": x["limit"].get("output") or None, "tools": x["tool_call"], "open_weights": x["open_weights"], "knowledge": x.get("knowledge"),
                       "price": price(m, x, today), **({"evidence_note": m["evidence_note"]} if m.get("evidence_note") else {}), **({"host_note": m["host"]} if m.get("host") else {})})
    benchmarks = []
    used = set()
    for b in ev["benchmarks"]:
        for name, run in {"epoch": epoch, "livebench": livebench, "arena": arena, "vectara": vectara}[b["source"]](raw, b):
            if (key := (b["source"], name)) in owner:
                used.add(key)
                scores.append({"model": owner[key], "benchmark": b["id"], **run})
            else:
                left_out.setdefault(b["source"], set()).add(name)
        benchmarks.append({"unit": "share"} | {k: v for k, v in b.items() if k not in ("file", "column")} | {"measured": len({s["model"] for s in scores if s["benchmark"] == b["id"]})})
    if lost := set(owner) - used:
        print("listed in models.json but found in no table that is used:", sorted(lost))
    order = {m["id"]: i for i, m in enumerate(models)}
    scores.sort(key=lambda s: (order[s["model"]], [b["id"] for b in benchmarks].index(s["benchmark"]), -rank(s["setting"])))
    seen = set()
    for x in scores:  # the highest effort measured is the headline, never the highest score
        x["headline"] = (x["model"], x["benchmark"]) not in seen
        seen.add((x["model"], x["benchmark"]))
    data = {"schema": 2, "built": today, "sources": [{"id": k, **v, "retrieved": today} for k, v in SOURCES.items()],
            "vendors": {k: {x: v[x] for x in ("name", "app", "app_url", "docs", "prices")} for k, v in spec["vendors"].items()}, "models": models, "benchmarks": benchmarks, "tasks": ev["tasks"], "scores": scores}
    validate(data)
    return data | {"_left_out": left_out}


def validate(d: dict):
    """Stop on anything that would make the snapshot wrong or misleading."""
    ids, marks = [m["id"] for m in d["models"]], [b["id"] for b in d["benchmarks"]]
    assert len(set(ids)) == len(ids) and len(set(marks)) == len(marks), "an id is used twice"
    cells = [(s["model"], s["benchmark"], s["setting"]) for s in d["scores"]]
    assert len(set(cells)) == len(cells), "two results for one model, test and setting"
    unit = {b["id"]: b["unit"] for b in d["benchmarks"]}
    for s in d["scores"]:
        assert s["model"] in ids and s["benchmark"] in marks and s["run"] and s.get("cost", 1) > 0, s
        assert (0 <= s["score"] <= 1 and 0 <= s["se"] < 0.5) if unit[s["benchmark"]] == "share" else (500 < s["score"] < 3000 and 0 < s["se"] < 100), s
    for b in d["benchmarks"]:
        assert b["source"] in {s["id"] for s in d["sources"]} and (b["unit"] == "rating" or b["n"] > 0), b["id"]
        assert all(("cost" in b) == ("cost" in s) for s in d["scores"] if s["benchmark"] == b["id"]), f"{b['id']}: some costs are missing"
    for m in d["models"]:
        p = m["price"]
        assert m["vendor"] in d["vendors"] and re.fullmatch(r"\d{4}-\d\d-\d\d", m["released"]) and m["inputs"] and m["status"] != "deprecated", m["id"]
        sizes = [t["over"] for t in p.get("tiers", [])]
        assert p["check"] == "unknown" or (0 < p["in"] < 1000 and 0 < p["out"] < 1000 and sizes == sorted(set(sizes)) and all(t["in"] >= p["in"] for t in p.get("tiers", []))), f"{m['id']}: price {p}"
        assert m["context"] is None or m["context"] >= 1000, m["id"]
    for t in d["tasks"]:
        assert (t["lead"] is None) == (t["strength"] == "none") and all(b in marks for b in [t["lead"], *t["support"]] if b), t["id"]


def diff(old: dict, new: dict) -> list[str]:
    out = []
    for part, key in (("models", lambda x: x["id"]), ("scores", lambda x: f"{x['model']} {x['benchmark']} {x['setting']}"), ("benchmarks", lambda x: x["id"]), ("tasks", lambda x: x["id"])):
        a, b = {key(x): x for x in old.get(part, [])}, {key(x): x for x in new[part]}
        out += [f"+ {part}: {k}" for k in b if k not in a] + [f"- {part}: {k}" for k in a if k not in b]
        out += [f"~ {part}: {k}: {f}: {a[k].get(f)} -> {b[k].get(f)}" for k in b if k in a for f in sorted({*a[k], *b[k]}) if a[k].get(f) != b[k].get(f)]
    return out


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--raw", type=Path, required=True)
    p.add_argument("--today", default="2026-12-24", help="retrieval date of the raw files")
    p.add_argument("--diff", action="store_true")
    p.add_argument("--accept", action="store_true")
    a = p.parse_args()
    pins = HERE / "sources.json"
    files = ["modelsdev/api.json", "epoch/benchmark_data.zip", "livebench/20261216/cost.csv", *dict.fromkeys(b["file"] for b in read(HERE / "evidence.json")["benchmarks"])]
    now = {f: hashlib.sha256((a.raw / f).read_bytes()).hexdigest() for f in files}
    pinned = read(pins)["sha256"] if pins.exists() else {}
    changed = [f for f in now if pinned.get(f) != now[f]]
    new = build(a.raw, a.today)
    left = new.pop("_left_out")
    lines = diff(read(OUT) if OUT.exists() else {}, new)
    print("\n".join(lines[:200]) or "no change to the snapshot")
    if a.diff:
        return
    if changed and not a.accept:
        sys.exit(f"These raw files are not the reviewed ones: {', '.join(changed)}. Read the diff, then use --accept.")
    if changed:
        pins.write_text(json.dumps({"retrieved": a.today, "sha256": now}, indent=1) + "\n", encoding="utf-8", newline="\n")
    OUT.write_text(json.dumps(new, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(new['models'])} models, {len(new['scores'])} scores, {OUT.stat().st_size / 1e3:.0f} kB; names not in models.json: {', '.join(f'{k} {len(v)}' for k, v in left.items())}")


if __name__ == "__main__":
    main()
