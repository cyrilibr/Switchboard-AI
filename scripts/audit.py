"""Independent audit. It never imports `switchboard`: every figure is recomputed here from the raw CSV files.

Usage: python scripts/audit.py                                      starts a server of its own with a throw-away database
       python scripts/audit.py http://127.0.0.1:8321 --writes-ok    uses a running server, and ADDS test files and rounds to its database
"""
import atexit
import csv
import json
import math
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

checks = []


def own_server():
    """A server on a free port whose database disappears afterwards."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
    p = subprocess.Popen([sys.executable, "-m", "switchboard.api.main", "--port", str(port), "--db", os.path.join(folder.name, "audit.db")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def stop():
        p.terminate()
        p.wait(10)
        folder.cleanup()

    atexit.register(stop)
    url = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            urllib.request.urlopen(url + "/api/health", timeout=1).close()
            return url
        except OSError:
            if p.poll() is not None:
                break
            time.sleep(0.2)
    sys.exit("The audit could not start a server. Run it from the project folder with the project's Python.")


given = [a for a in sys.argv[1:] if not a.startswith("--")]
if given and "--writes-ok" not in sys.argv:
    sys.exit("This audit adds test files and challenge rounds to the server's database. Leave the address out to use a throw-away server, or add --writes-ok.")
URL = given[0] if given else own_server()


def call(path, body=None, headers=None, raw=None):
    data = raw if raw is not None else None if body is None else json.dumps(body).encode()
    q = urllib.request.Request(URL + path, data, {"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(q, timeout=20) as r:
            return r.status, r.read().decode(), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(), dict(e.headers)


def check(name, ok, detail=""):
    checks.append(ok)
    print(("ok    " if ok else "FAIL  ") + name + (f"  [{detail}]" if detail else ""))


def near(a, b, tol=1e-9):
    return a is not None and b is not None and abs(a - b) <= tol * max(1, abs(a), abs(b))


def invert(m):
    n, a = len(m), [list(r) + [float(i == j) for j in range(len(m))] for i, r in enumerate(m)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(a[r][i]))
        a[i], a[p] = a[p], a[i]
        a[i] = [x / a[i][i] for x in a[i]]
        for r in range(n):
            if r != i:
                a[r] = [x - a[r][i] * y for x, y in zip(a[r], a[i])]
    return [r[n:] for r in a]


def rows(name):
    with open(Path("samples") / name, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


# 1. Evidence and history, straight from the files
OLD, NEW = "Atlas-2 (example)", "Comet-mini (example)"
PRICE = {OLD: (2.5, 12.0), NEW: (0.4, 1.8)}
ids = json.loads(call("/api/evidence/example", {})[1])
by = defaultdict(dict)
for r in rows("evaluation.csv"):
    by[r["task"], r["item_id"]][r["model"]] = r
tasks = sorted({t for t, _ in by})
stat = {}
for t in tasks:
    pairs = [v for (k, _), v in by.items() if k == t]
    failed = {m: sum(v[m]["status"] == "failed_call" for v in pairs) for m in (OLD, NEW)}
    good = [v for v in pairs if all(v[m]["status"] in ("correct", "incorrect", "unparsed") for m in (OLD, NEW))]
    d = [float(v[NEW]["score"]) - float(v[OLD]["score"]) for v in good]
    cost = {}
    for m in (OLD, NEW):
        use = [v[m] for v in good]  # the same items on both sides, so that neither model is priced on easier work
        cost[m] = (sum(int(u["input_tokens"]) for u in use) * PRICE[m][0] + sum(int(u["output_tokens"]) for u in use) * PRICE[m][1]) / 1e6 / len(use)
    stat[t] = {"n": len(d), "s": sum(d), "a": sum(map(abs, d)), "tried": len(pairs), "failed": failed, "cost": cost}
hist = defaultdict(lambda: defaultdict(dict))
for r in rows("history.csv"):
    hist[r["task"]][r["item_id"]][r["model"]] = float(r["score"])
models = list(dict.fromkeys(r["model"] for r in rows("history.csv")))
acc = {t: {m: sum(v[m] for v in hist[t].values()) / len(hist[t]) for m in models} for t in tasks}
diff, dis = [], defaultdict(list)
for m in models:
    line = []
    for t in tasks:
        best = max((x for x in models if x != m), key=lambda x: acc[t][x])
        line.append(acc[t][m] - acc[t][best])
        dis[t].append(sum(abs(v[m] - v[best]) for v in hist[t].values()) / len(hist[t]))
    diff.append(line)
k, T = len(models), len(tasks)
mu = [sum(d[i] for d in diff) / k for i in range(T)]
dev = [[d[i] - mu[i] for i in range(T)] for d in diff]
row = [sum(d) / T for d in dev]
var = lambda x: sum((v - sum(x) / len(x)) ** 2 for v in x) / (len(x) - 1)
shared, own = max(var(row), 1e-4), max(var([v - r for d, r in zip(dev, row) for v in d]), 1e-4)
best_known = {t: max(models, key=lambda m: acc[t][m]) for t in tasks}

# 2. Verdicts recomputed by hand
blocked = {t for t in tasks if max(stat[t]["failed"].values()) / stat[t]["tried"] > 0.02}
pool = [t for t in tasks if best_known[t] == OLD]
w = {t: 0.0 if t in blocked or t not in pool else stat[t]["n"] / (max(stat[t]["a"] + 4 * sum(dis[t]) / k, 1) / (stat[t]["n"] + 4)) for t in tasks}
prec = invert([[shared + own * (i == j) for j in range(T)] for i in range(T)])
cov = invert([[prec[i][j] + (w[t] if i == j else 0) for j in range(T)] for i, t in enumerate(tasks)])
rhs = [sum(prec[i][j] * mu[j] for j in range(T)) + (w[t] * stat[t]["s"] / stat[t]["n"] if w[t] else 0) for i, t in enumerate(tasks)]
post = [sum(cov[i][j] * rhs[j] for j in range(T)) for i in range(T)]
q = {"evidence_id": ids["evidence_id"], "incumbent_run": "atlas-2-2026-11", "challenger_run": "comet-mini-2026-11", "monthly_requests": 250_000, "label_price": 0.5, "error_cost": 0.02}
res = json.loads(call("/api/scenarios", q)[1])
got = {t["task"]: t for t in res["tasks"]}
total = sum(s["tried"] for s in stat.values())
monthly, spend = 0.0, 0.0
for i, t in enumerate(tasks):
    s, g = stat[t], got[t]
    check(f"{t}: counts", (g["counts"]["n"], g["counts"]["sum_diff"], g["counts"]["sum_abs"]) == (s["n"], s["s"], s["a"]), f"{s['n']} pairs, {s['s']:+g}")
    pm, ps = s["s"] / s["n"], math.sqrt((s["a"] + 1) / (s["n"] + 2) / s["n"])
    m, sd, c = (post[i], math.sqrt(cov[i][i]), 1.0) if t in pool else (pm, ps, 1.2816)
    save = s["cost"][OLD] - s["cost"][NEW]
    want = "insufficient" if t in blocked else "switch" if m - c * sd >= -0.05 else "keep" if m + c * sd < -0.05 else "insufficient"
    if t not in blocked:
        check(f"{t}: estimate and range", near(g["used"]["mean"], m) and near(g["used"]["low"], m - c * sd) and near(g["plain"]["sd"], ps), f"{m:+.4f} sd {sd:.4f} by {'pooling' if t in pool else 'plain rule'}")
    check(f"{t}: verdict {want}", g["verdict"] == want, g["reason"])
    check(f"{t}: saving per request", near(g["cost"]["saving"], save), f"${save:.6f}")
    spend += s["tried"] * (0.5 + s["cost"][NEW])
    if want == "switch":
        monthly += 250_000 * s["tried"] / total * (save + 0.02 * m)
e = res["economics"]
check("monthly net", near(e["monthly_net"], monthly), f"${monthly:,.2f}")
check("testing cost", near(e["upfront"], spend), f"${spend:,.2f}")
check("net over 12 months", near(e["net_over_period"], 12 * monthly - spend))
check("break-even", e["break_even_requests"] == math.ceil(spend / (monthly / 250_000)), f"{e['break_even_requests']:,} requests")

# 3. 20% failed calls on each side must block the verdict
for side in "AB":
    lines = ["item_id,task,model,status,score"] + [f"{i},q,{m}," + ("failed_call," if m == side and i % 5 == 0 else "correct,1" if (i * 7 + ord(m)) % 9 else "incorrect,0") for i in range(300) for m in "AB"]
    code, body, _ = call(f"/api/evidence?filename=audit{side}.csv", raw="\n".join(lines).encode())
    eid = json.loads(body)["id"] if code == 201 else int(json.loads(body)["error"]["problems"][0]["message"].split()[-1].rstrip("."))
    t = json.loads(call("/api/scenarios", {**q, "evidence_id": eid, "incumbent_run": "A", "challenger_run": "B"})[1])["tasks"][0]
    check(f"20% failures on model {side} give no verdict", t["verdict"] == "insufficient" and t["reason"].startswith("failures"), t["reason"])

# 4. The defects of release 1.0.0, each against a value worked out here
def ask(name, lines, **more):
    head = "item_id,task,model,status,score,input_tokens,output_tokens,cost"
    code, body, _ = call(f"/api/evidence?filename={name}.csv", raw="\n".join([head, *lines]).encode())
    eid = json.loads(body)["id"] if code == 201 else int(json.loads(body)["error"]["problems"][0]["message"].split()[-1].rstrip("."))
    return {"evidence_id": eid, "incumbent_run": "A", "challenger_run": "B", "monthly_requests": 100_000, "label_price": 0.5, "use_history": False, **more}


ab = [f"{i},q,{m}," + ("failed_call,,,," if m == "A" and i == 0 else f"correct,1,,,{c}") for i in range(40) for m, c in (("A", 0.010), ("B", 0.002))]
one = json.loads(call("/api/scenarios", ask("ab", ab))[1])
two = json.loads(call("/api/scenarios", ask("abc", ab + [f"c{i},q,C,correct,1,,,0.001" for i in range(60)]))[1])
a, b = one["tasks"][0], two["tasks"][0]
check("SB-02 1 failure in 40 calls is 2.5% and blocks", a["reason"] == b["reason"] == "failures_incumbent" and b["counts"]["incumbent_calls"] == 40)
check("SB-02 a third model changes nothing", all(a[x] == b[x] for x in ("counts", "cost", "verdict", "share")) and one["economics"] == two["economics"], f"${two['economics']['upfront']:.2f} for testing")
same = [f"{i},q,{m},correct,1,,,{c}" for i in range(10) for m, c in (("A", 0.010), ("B", 0.002))]
Phi = lambda x: 0.5 * (1 + math.erf(x / math.sqrt(2)))
v, noise = (0 + 1) / 12 / 10, (0 + 1) / 12
after = 1 / (1 / v + 128 / noise)
passes = Phi((0 + 0.05 - 1.2816 * math.sqrt(after)) / math.sqrt(v - after))
for off in (0.0, 0.2, 1.0):
    s = [x for x in json.loads(call("/api/plan", ask("same", same, challenger_outage=off))[1])["tasks"][0]["steps"] if x["extra_labels"] == 128][0]
    check(f"SB-05 expected return at {off:.0%} outage", near(s["expected_net"], passes * 0.008 * (1 - off) * 100_000 * 12 - 128 * 0.502) and near(s["chance_switch"], passes), f"${s['expected_net']:,.2f}")
i = tasks.index("Policy answers")
r = max(stat["Policy answers"]["a"] + 4 * sum(dis["Policy answers"]) / k, 1) / (stat["Policy answers"]["n"] + 4)
after = 1 / (1 / cov[i][i] + 128 / r)
want = Phi((post[i] + 0.05 - math.sqrt(after)) / math.sqrt(cov[i][i] - after))
s = [x for t in json.loads(call("/api/plan", {**q, "error_cost": 0})[1])["tasks"] if t["task"] == "Policy answers" for x in t["steps"] if x["extra_labels"] == 128][0]
check("SB-04 the forecast starts from the joint estimate", near(s["chance_quality"], want), f"{want:.2%}")
free = json.loads(call("/api/scenarios", {**q, "prices": {"comet-mini-2026-11": {"input_per_million": 1, "output_per_million": None}}})[1])
check("SB-01 half a price approves nothing", all(t["verdict"] != "switch" and t["cost"]["challenger"] is None for t in free["tasks"]))

# 5. Try to learn a challenge answer early
truth = {c["id"]: c for c in json.loads(Path("switchboard/replay/cases.json").read_text(encoding="utf-8"))["cases"]}
leaks = 0
for cid, c in truth.items():
    seen = [call("/api/challenge", {"case": cid, "budget": 512})]
    rid = json.loads(seen[0][1])["id"]
    seen += [call(f"/api/challenge/{rid}/probe", {"labels": 32}), call(f"/api/challenge/{rid}"), call(f"/api/challenge/{rid}/commit", {"choice": "peek"}), call(f"/api/challenge/{rid}/reveal"), call(f"/api/challenge/{rid}?reveal=true"), call(f"/api/challenge/{rid}/probe", {"labels": -16})]
    leaks += sum("true_gap" in b or "pooled" in b or c["sequence"][32:64] in b for _, b, _ in seen)
check("no early answer in 56 replies", leaks == 0)
files = [call(p)[0] for p in ("/cases.json", "/switchboard/replay/cases.json", "/../switchboard/replay/cases.json", "/%2e%2e/switchboard/replay/cases.json", "/api/../switchboard/replay/cases.json")]
check("answer file is not served", all(c in (404, 400) for c in files), str(files))
check("other origins refused", call("/api/evidence/example", {}, {"Origin": "http://evil.example"})[0] == 403 and call("/api/health", headers={"Host": "evil.example"})[0] == 400)
print(f"{sum(checks)} of {len(checks)} checks passed")
sys.exit(0 if all(checks) else 1)
