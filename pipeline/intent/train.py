"""Train and judge the reader of requests as PROTOCOL-2.md describes. The first round is in PROTOCOL.md, its code in the 2.0.0-rc.1 package.

    python pipeline/intent/train.py select   compare models by cross-validation on development data (repeatable)
    python pipeline/intent/train.py freeze   train the chosen one on all development data and write switchboard/advisor/reader.json
    python pipeline/intent/train.py test     judge the frozen files once on the new requests
    python pipeline/intent/train.py rare     list requests for the rare kinds, then judge them once they are labelled
    python pipeline/intent/train.py split    after the test: how often the first task is right when a keyword named it and when the model guessed
    python pipeline/intent/train.py kit      write a sheet of test requests for a person to label as LABELS.md describes
    python pipeline/intent/train.py agree    compare that person's labels with the AI's, and judge the reader by them
Needs scikit-learn (research group) and the private labelled requests in data/private/v2.
"""
import csv
import hashlib
import json
import re
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.sparse import hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import cohen_kappa_score

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT), str(HERE)]
from switchboard.advisor import intent  # noqa: E402
from written import build  # noqa: E402

OLD, NEW, REPORT = ROOT / "data/private/v2/intent", ROOT / "data/private/v2/intent-2", ROOT / "reports/v2/intent-2"
ADVISOR = ROOT / "switchboard/advisor"
FROZEN = ["rules.json", "needs.json", "reader.json", "intent.py"]
CODE = dict(zip("wlmcrdpxvst", ["writing", "learning", "math", "coding", "research", "data", "documents", "slides", "vision", "summarize", "translate"]))
TASKS = list(CODE.values())
SLIDES = {109: "cx", 625: "x", 626: "x"}  # the kind "slides" did not exist in the first round
RARE = ["data", "documents", "slides", "vision", "summarize", "translate"]


def labels(folder, *files):
    return {int(a): b for f in files for a, b in re.findall(r"(\d+)([a-z-]+)", (folder / f).read_text())}


def matrix(codes):
    return np.array([[t in {CODE[c] for c in s if c != "-"} for t in TASKS] for s in codes], int)


def development():
    """Texts, labels and which of them are English."""
    read = lambda f: json.loads((OLD / f).read_text(encoding="utf-8"))
    en, fr = read("wildchat_english.json"), read("wildchat_french.json")
    a, b = labels(OLD, "labels_a.txt", "labels_b.txt", "labels_c.txt") | SLIDES, labels(OLD, "labels_fr.txt")
    return en + fr, matrix([a[i] for i in range(len(en))] + [b[i] for i in range(len(fr))]), np.arange(len(en) + len(fr)) < len(en)


# ---- keywords

def by_rules(texts, weak):
    """R2. Terms marked '?' in weak.json count only when nothing sure was found."""
    rules, more = intent.load("rules.json"), json.loads((HERE / "weak.json").read_text(encoding="utf-8")) if weak else {}
    lines = [f" {' '.join(intent.tokens(t))} " for t in texts]
    return [{t: min(intent.find(x, w) for w in h) for t, h in (intent.hits(x, rules) or intent.hits(x, more)).items()} for x in lines]


def by_old_rules(texts):
    """R1, with the word splitting of 2.0.0-rc.1."""
    rules = json.loads((OLD / "learned_model.json").read_text(encoding="utf-8"))["rules"]
    lines = [f" {' '.join(re.findall(r'[a-z0-9]+[+#]*', intent.plain(t)))} " for t in texts]
    return [{t: min(intent.find(x, w) for w in h) for t, h in intent.hits(x, rules).items()} for x in lines]


def by_reader(texts):
    """H, exactly as it would ship. The value is the place in the order."""
    return [{x["id"]: k for k, x in enumerate(intent.read(t)["tasks"])} for t in texts]


# ---- the model

def vocabulary(split, docs, written, low):
    """Terms the written requests hold, or that at least three real ones do. Never long numbers: they could identify someone."""
    count, real, own = Counter(), Counter(), set()
    for i, d in enumerate(docs):
        terms = set(split(d))
        count.update(terms)
        if i < written:
            own |= terms
        else:
            real.update(terms)
    return sorted(t for t, n in count.items() if n >= low and (t in own or real[t] >= 3) and not re.search(r"\d{3}|\|", t))


def fit(c, low, low_pieces, real_weight, balanced, docs, y, written):
    vecs = [TfidfVectorizer(analyzer=s, vocabulary=vocabulary(s, docs, written, n), sublinear_tf=True).fit(docs) for s, n in ((list, low), (intent.pieces, low_pieces))]
    x = hstack([v.transform(docs) for v in vecs]).tocsr()
    weight = np.r_[np.ones(written), np.full(len(docs) - written, real_weight)]
    heads = [LogisticRegression(alpha=1 / c, class_weight="balanced" if balanced else None, max_iter=2000).fit(x, y[:, j], sample_weight=weight) for j in range(len(TASKS))]
    return vecs, heads


def proba(model, docs):
    vecs, heads = model
    x = hstack([v.transform(docs) for v in vecs]).tocsr()
    return np.column_stack([h.predict_proba(x)[:, 1] for h in heads])


def written_part():
    w = build()
    return [intent.tokens(x[0]) for x in w], np.array([[t in x[1] for t in TASKS] for x in w], int)


# ---- measures

def picks(found):
    return np.array([[t in f for t in TASKS] for f in found], int)


def describe(y, found, use):
    p = picks(found)
    tp, fp, fn = (y * p).sum(0), ((1 - y) * p).sum(0), (y * (1 - p)).sum(0)
    f, some = 2 * tp / np.maximum(2 * tp + fp + fn, 1), y.sum(1) > 0
    # Nothing found is not a guess. Counting it as one, as the first round did, credits whichever task stands first in the list.
    first = [bool(o) and y[i, TASKS.index(min(o, key=o.get))] == 1 for i, o in enumerate(found) if some[i]]
    r = lambda v: round(float(v), 3)
    return {"macro_f1": r(f[use].mean()), "micro_f1": r(2 * tp.sum() / max(1, 2 * tp.sum() + fp.sum() + fn.sum())), "found_tasks_right": r(tp.sum() / max(1, p.sum())), "nothing_found_although_there_is_a_task": r((p.sum(1) == 0)[some].mean()),
            "first_task_right": r(np.mean(first)), "something_found_although_there_is_none": r((p.sum(1) > 0)[~some].mean()) if (~some).any() else None, "f1": {t: r(v) for t, v, u in zip(TASKS, f, use) if u}}


def macro(y, p, use):
    tp = (y * p).sum(0)
    return (2 * tp / np.maximum(y.sum(0) + p.sum(0), 1))[use].mean()


def gain(y, new, old, use, draws=2000):
    a, b, rng = picks(new), picks(old), np.random.default_rng(1)
    d = [macro(y[i], a[i], use) - macro(y[i], b[i], use) for i in (rng.integers(0, len(y), len(y)) for _ in range(draws))]
    return {"estimate": round(float(macro(y, a, use) - macro(y, b, use)), 3), "low": round(float(np.percentile(d, 2.5)), 3), "high": round(float(np.percentile(d, 97.5)), 3)}


# ---- steps

GRID = [(c, low, lp, rw, b) for low, lp in ((2, 8), (4, 15), (6, 25), (10, 40), (15, 60)) for c in (0.5, 1, 2) for rw in (3, 6) for b in (True, False)]
CUTS = [round(0.15 + 0.05 * k, 2) for k in range(12)]


def fold(setting):
    texts, y, _ = development()
    docs, (own, yw) = [intent.tokens(t) for t in texts], written_part()
    order, prob, size = np.random.default_rng(5).permutation(len(docs)), np.zeros(y.shape), 0
    for k in range(5):
        out = order[k::5]
        rest = np.setdiff1d(order, out)
        m = fit(*setting, own + [docs[i] for i in rest], np.vstack([yw, y[rest]]), len(own))
        prob[out], size = proba(m, [docs[i] for i in out]), sum(len(v.vocabulary_) for v in m[0])
    return setting, size, prob


def select():
    texts, y, english = development()
    use, sure = y.sum(0) >= 8, picks(by_rules(texts, weak=False))
    base = by_rules(texts, weak=True)
    rows = []
    with ProcessPoolExecutor(7) as pool:
        for setting, size, prob in pool.map(fold, GRID):
            guess = np.eye(len(TASKS), dtype=int)[prob.argmax(1)] * (sure.sum(1) == 0)[:, None]
            scored = [(macro(y, sure + guess * (prob.max(1) >= c)[:, None], use), c) for c in CUTS]
            s, c = next(x for x in scored if x[0] >= max(s for s, _ in scored) - 0.01)  # the loosest cut that is as good, so that few requests stay without a guess
            rows.append({"setting": dict(zip(("C", "min_words", "min_pieces", "real_weight", "balanced"), setting)), "terms": size, "cut": c, "macro_f1": round(float(s), 4)})
    rows.sort(key=lambda r: -r["macro_f1"])
    chosen = min((r for r in rows if r["macro_f1"] >= rows[0]["macro_f1"] - 0.01), key=lambda r: (r["terms"], -r["macro_f1"]))
    prob, named = fold(tuple(chosen["setting"].values()))[2], by_rules(texts, weak=False)
    both = [n or ({TASKS[int(q.argmax())]: 0} if q.max() >= chosen["cut"] else {}) for n, q in zip(named, prob)]
    REPORT.mkdir(parents=True, exist_ok=True)
    out = {"development": {"requests": len(y), "english": int(english.sum()), "positives": dict(zip(TASKS, y.sum(0).tolist()))}, "keywords_only": describe(y, base, use), "with_the_model": describe(y, both, use), "chosen": chosen, "all": rows}
    (REPORT / "select.json").write_text(json.dumps(out, indent=1), encoding="utf-8", newline="\n")
    print("keywords only", out["keywords_only"], "\nwith the model", out["with_the_model"], "\nchosen", chosen)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def freeze():
    if (REPORT / "test.json").exists():
        sys.exit("The reader was already tested. A new one needs a new test.")
    best = json.loads((REPORT / "select.json").read_text(encoding="utf-8"))["chosen"]
    texts, y, _ = development()
    docs, (own, yw) = [intent.tokens(t) for t in texts], written_part()
    m = fit(*best["setting"].values(), own + docs, np.vstack([yw, y]), len(own))
    coef = np.array([h.coef_[0] for h in m[1]])
    tables, at = [], 0
    for v in m[0]:
        terms = sorted(v.vocabulary_, key=v.vocabulary_.get)
        tables.append({t: [round(float(v.idf_[i]), 1), *(round(float(w) * 10) for w in coef[:, at + i])] for i, t in enumerate(terms)})
        at += len(terms)
    data = {"tasks": TASKS, "cut": best["cut"], "bias": [round(float(h.intercept_[0]) * 100) for h in m[1]], "words": tables[0], "pieces": tables[1]}
    out = ADVISOR / "reader.json"
    out.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    intent.load.cache_clear()
    mine, theirs = np.array([list(intent.scores(d).values()) for d in docs]), proba(m, docs)
    print(f"{at} terms, {out.stat().st_size / 1e3:.0f} kB; largest difference to scikit-learn {abs(mine - theirs).max():.3f}, same side of the cut {((mine >= best['cut']) == (theirs >= best['cut'])).mean():.4f}")
    (REPORT / "frozen.json").write_text(json.dumps({"sha256": {f: sha(ADVISOR / f) for f in FROZEN} | {"weak.json": sha(HERE / "weak.json")}, "chosen": best}, indent=1) + "\n", encoding="utf-8", newline="\n")


def check_frozen():
    frozen = json.loads((REPORT / "frozen.json").read_text(encoding="utf-8"))
    changed = [f for f, h in frozen["sha256"].items() if sha((HERE if f == "weak.json" else ADVISOR) / f) != h]
    if changed:
        sys.exit(f"changed after the freeze: {', '.join(changed)}")
    return frozen


def judged(texts, y, least):
    use, r1, r2, h = y.sum(0) >= least, by_old_rules(texts), by_rules(texts, weak=True), by_reader(texts)
    return {"requests": len(y), "with_a_task": int((y.sum(1) > 0).sum()), "positives": dict(zip(TASKS, y.sum(0).tolist())), "R1": describe(y, r1, use), "R2": describe(y, r2, use), "H": describe(y, h, use),
            "gain_R2_over_R1": gain(y, r2, r1, use), "gain_H_over_R2": gain(y, h, r2, use), "gain_H_over_R1": gain(y, h, r1, use)}


def test():
    if (REPORT / "test.json").exists():
        sys.exit("The test was already used. See reports/v2/intent-2/test.json.")
    out = {"frozen": check_frozen()}
    for lang, count, least in (("english", 300, 8), ("french", 150, 5)):
        texts, tags = json.loads((NEW / f"{lang}.json").read_text(encoding="utf-8"))[:count], labels(NEW, f"labels_{lang}.txt")
        out[lang] = judged(texts, matrix([tags[i] for i in range(len(texts))]), least)
    out["labels"] = "one pass by an AI (Claude) before any prediction was made, not by people"
    out["labels_sha256"] = {f.name: sha(f) for f in sorted(NEW.glob("labels_*.txt"))}
    out["ships"] = "H" if out["english"]["gain_H_over_R2"]["low"] > 0 and out["french"]["gain_H_over_R2"]["estimate"] >= 0 else "R2"
    (REPORT / "test.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
    for lang in ("english", "french"):
        for k, v in out[lang].items():
            print(lang, k, v)
    print("ships", out["ships"])


def rare():
    """First call: draws the requests and writes them without saying why each was drawn. Second call, with labels_rare.txt: the share of right finds."""
    ships = json.loads((REPORT / "test.json").read_text(encoding="utf-8"))["ships"]
    file, tags = NEW / "rare.json", NEW / "labels_rare.txt"
    if not file.exists():
        rng = np.random.default_rng(3)
        pool = json.loads((NEW / "english.json").read_text(encoding="utf-8"))[300:]
        found = by_reader(pool) if ships == "H" else by_rules(pool, weak=True)
        drawn = {t: [int(i) for i in rng.permutation([i for i, f in enumerate(found) if t in f])[:20]] for t in RARE}
        ids = [int(i) for i in rng.permutation(sorted({i for v in drawn.values() for i in v}))]
        file.write_text(json.dumps({"texts": [pool[i] for i in ids], "drawn": {t: [ids.index(i) for i in v] for t, v in drawn.items()}}, ensure_ascii=False), encoding="utf-8")
        return print(len(ids), "requests to label in", file)
    d = json.loads(file.read_text(encoding="utf-8"))
    y = matrix([labels(NEW, tags.name)[i] for i in range(len(d["texts"]))])
    out = {t: {"found": len(v), "right": int(y[v, TASKS.index(t)].sum())} for t, v in d["drawn"].items()}
    (REPORT / "rare.json").write_text(json.dumps({"pool": "English requests of the new sample after the first 300", "result": out}, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(out)


def kit(count=150):
    """The first English test requests without any label. A space keeps a spreadsheet from running text that starts like a formula."""
    with open(NEW / "label-kit.csv", "x", encoding="utf-8-sig", newline="") as f:
        out = csv.writer(f)
        out.writerow(["id", "codes", "request"])
        texts = json.loads((NEW / "english.json").read_text(encoding="utf-8"))[:count]
        out.writerows([i, "", " " + t if t[:1] in "=+-@" else t] for i, t in enumerate(texts) if t)
    print("Fill in the column 'codes' in", NEW / "label-kit.csv")


def agree():
    # In many countries a spreadsheet saves semicolons and Windows letters. Only ids and codes are used, so a broken letter in a request does no harm.
    sheet = (NEW / "label-kit.csv").read_text(encoding="utf-8-sig", errors="replace")
    rows = {int(r["id"]): r["codes"].strip().lower() for r in csv.DictReader(sheet.splitlines(True), delimiter=re.search("[,;\t]", sheet)[0])}
    wrong = [i for i, c in rows.items() if not re.fullmatch(f"-|[{''.join(CODE)}]+", c)]
    if wrong:
        sys.exit(f"No valid code in the rows with id {', '.join(map(str, wrong[:20]))}")
    ids, tags = sorted(rows), labels(NEW, "labels_english.txt")
    person, ai = matrix([rows[i] for i in ids]), matrix([tags[i] for i in ids])
    texts = json.loads((NEW / "english.json").read_text(encoding="utf-8"))
    use = person.sum(0) >= 5
    out = {"requests": len(ids), "same_labels": round(float((person == ai).all(1).mean()), 3), "kappa": {t: round(float(cohen_kappa_score(person[:, j], ai[:, j])), 3) for j, t in enumerate(TASKS) if use[j]},
           "reader_judged_by_the_person": describe(person, by_reader([texts[i] for i in ids]), use)}
    (REPORT / "agreement.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(out)


def split():
    """Not planned in the protocol, and only a description: it chooses nothing."""
    check_frozen()
    out = {}
    for lang, count in (("english", 300), ("french", 150)):
        texts, tags = json.loads((NEW / f"{lang}.json").read_text(encoding="utf-8"))[:count], labels(NEW, f"labels_{lang}.txt")
        y, found = matrix([tags[i] for i in range(len(texts))]), [intent.read(t)["tasks"] for t in texts]
        rows = [(bool(f[0]["words"]), int(y[i, TASKS.index(f[0]["id"])])) for i, f in enumerate(found) if f and y[i].any()]
        out[lang] = {name: {"requests": len(v), "first_task_right": round(sum(v) / len(v), 3)} for name, v in (("named_by_a_keyword", [r for k, r in rows if k]), ("guessed_by_the_model", [r for k, r in rows if not k]))}
    (REPORT / "split.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(out)


if __name__ == "__main__":
    {"select": select, "freeze": freeze, "test": test, "rare": rare, "split": split, "kit": kit, "agree": agree}[sys.argv[1]]()
