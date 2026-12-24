"""Turn a history of known models into a registered prior, but only if it does not lose to the plain rule."""
import hashlib
import json
from dataclasses import asdict, fields

import numpy as np

from .. import __version__
from ..engine.estimate import MIN_KNOWN_MODELS, Prior, fit_prior, plain, pooled
from ..engine.production import SafePrior
from ..engine.types import ModelIdentity, PairedCounts, Policy, Verdict

MIN_ITEMS = 40
MIN_MODELS = MIN_KNOWN_MODELS + 1  # one family is left out in the check, and three models must remain
MIN_DIFFERENCES = 5  # a history whose models hardly ever differ cannot show how much a newcomer may differ


class NotEnoughHistory(ValueError):
    pass


def validate(scores, task, tasks, models, lineages, policy=Policy(), labels=(16, 32, 64), draws=10):
    """Leave one lineage out: fit on half the items, probe a quarter, and judge against the last quarter."""
    y, t, fam = np.asarray(scores, float), np.array([tasks.index(x) for x in task]), np.array(lineages)
    part, rng = np.zeros(len(t), int), np.random.default_rng(0)
    for k in range(len(tasks)):  # split inside each task, so every task has items to fit, probe and judge on
        rows = np.flatnonzero(t == k)
        part[rows] = rng.permutation(len(rows)) % 4
    support = {x: dict(zip(("fit", "probe", "judge"), (int(((part < 2) & (t == k)).sum()), int(((part == 2) & (t == k)).sum()), int(((part == 3) & (t == k)).sum())))) for k, x in enumerate(tasks)}
    most = max(v["probe"] for v in support.values())
    labels = [n for i, n in enumerate(labels) if i == 0 or labels[i - 1] < most]  # a larger budget would only repeat the same answers
    loss, folds = {"pooled": [], "plain": []}, []
    for f in dict.fromkeys(lineages):
        known = np.flatnonzero(fam != f)
        if len(known) < MIN_KNOWN_MODELS:
            continue
        folds.append(f)
        train = part < 2
        prior = SafePrior.of(fit_prior(y[np.ix_(train, known)], [tasks[k] for k in t[train]], tasks, [models[i] for i in known], "validation"))
        inc = np.array([models.index(m) for m in prior.reference])
        for c in np.flatnonzero(fam == f):
            d = y[:, c] - y[np.arange(len(t)), inc[t]]
            harmful = [d[(part == 3) & (t == k)].mean() < -policy.task_floor for k in range(len(tasks))]
            for seed in range(draws):
                rng = np.random.default_rng([seed, int(c)])
                order = [rng.permutation(np.flatnonzero((part == 2) & (t == k))) for k in range(len(tasks))]
                for n in labels:
                    cnt = {x: PairedCounts(x, len(o[:n]), float(d[o[:n]].sum()), float(np.abs(d[o[:n]]).sum())) for x, o in zip(tasks, order)}
                    both = pooled(prior, cnt, policy.pooled_caution, policy.task_floor)[0], {x: plain(c_, policy.plain_caution, policy.task_floor) for x, c_ in cnt.items()}
                    if not all(np.isfinite([e.mean, e.sd]).all() for est in both for e in est.values() if e):
                        return {"checked": False, "reason": "The check of this history gave an estimate that is not a number, so it is not used."}
                    for name, est in zip(("pooled", "plain"), both):
                        go = [est[x] is not None and est[x].verdict is Verdict.SWITCH for x in tasks]
                        loss[name].append(np.mean([1.0 if g and h else 0.25 if not g and not h else 0.0 for g, h in zip(go, harmful)]))
    if not folds:
        return {"checked": False, "reason": f"No model family could be left out to check this history. At least {MIN_KNOWN_MODELS} models must remain when a whole family is left out, so a history needs at least {MIN_MODELS} models, and one family small enough to leave out."}
    out = {k: float(np.mean(v)) for k, v in loss.items()}
    return {"checked": True, "pooled_loss": out["pooled"], "plain_loss": out["plain"], "families_held_out": folds, "labels_per_task": labels, "draws": draws, "support": support}


def register(store, eid) -> int:
    scores, task, runs = store.complete_scores(eid)
    models, lineages = [r["model"] for r in runs], [r["lineage"] or r["model"] for r in runs]
    size = {t: task.count(t) for t in sorted(set(task))}
    tasks = [t for t, n in size.items() if n >= MIN_ITEMS]
    if len(models) < MIN_MODELS or not tasks:
        raise NotEnoughHistory(f"A history needs at least {MIN_MODELS} models that all answered the same {MIN_ITEMS} items on a task: one model family is left out to check it, and {MIN_KNOWN_MODELS} models must remain. This file has {len(models)} models and {len(tasks)} usable tasks.")
    source = store.evidence(eid)

    def fit(tasks):
        keep = [i for i, t in enumerate(task) if t in tasks]
        y, x = np.array([scores[i] for i in keep]), [task[i] for i in keep]
        return fit_prior(y, x, tasks, models, f"evidence {eid}: {source['filename']}"), y, x

    prior, y, x = fit(tasks)
    telling = [t for t, d in zip(prior.tasks, prior.disagreement) if d * size[t] >= MIN_DIFFERENCES]
    if telling:
        if len(telling) < len(tasks):
            prior, y, x = fit(telling)
        checks = validate(y, x, telling, models, lineages)
    else:
        checks = {"checked": False, "reason": "The models in the registered history gave the same result on nearly every item, so it cannot show how much a newcomer may differ. It is not used."}
    checks |= {"families_unknown": [r["model"] for r in runs if not r["lineage"]], "tasks_left_out": [t for t in tasks if t not in telling]}
    usable = checks["checked"] and checks["pooled_loss"] <= checks["plain_loss"]
    who = {r["model"]: [r["model"], r["provider"], r["checkpoint"], r["run_date"]] for r in runs}
    versions = source["report"].get("task_versions", {})
    body = {**asdict(prior), "models": list(who.values()), "reference_identity": [who[m] for m in prior.reference], "task_versions": [versions.get(t) for t in prior.tasks], "synthetic": source["synthetic"]}
    # Without these a history can never be matched to new evidence, however well it did in its check.
    absent = {t: [name for name, x in (("task version", versions.get(t)), ("provider", who[m][1]), ("checkpoint", who[m][2])) if not x] for t, m in zip(prior.tasks, prior.reference)}
    checks["tasks_unidentified"] = [t for t, names in absent.items() if names]
    if usable and all(absent.values()):
        usable = False
        checks["reason"] = f"The registered history does not state the {', '.join(sorted({n for names in absent.values() for n in names}))} that new evidence is matched by, so it cannot be used. Add the missing columns and import the file again."
    sha = hashlib.sha256(json.dumps([body, source["sha256"], __version__], sort_keys=True).encode()).hexdigest()
    old = store.db.execute("SELECT id FROM prior WHERE sha256 = ?", (sha,)).fetchone()
    return old[0] if old else store.save_prior(eid, sha, __version__, body, checks, usable)


def from_row(row) -> SafePrior:
    body = row["body"]
    return SafePrior.of(Prior(**{f.name: tuple(v) if isinstance(v := body[f.name], list) else v for f in fields(Prior)}), [ModelIdentity(*m) for m in body["reference_identity"]],
                        body.get("task_versions") or [None] * len(body["tasks"]))
