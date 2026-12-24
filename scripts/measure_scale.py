"""Time and memory for files of growing size, with invented data in a throw-away database.

Usage: python scripts/measure_scale.py [--jsonl] [items per run ...]      default: 1000 10000 50000
Each size runs in its own process. The evidence has two runs, the history four, and they share no item.
"""
import ctypes
import json
import os
import subprocess
import sys
import tempfile
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
sys.path.insert(0, os.environ.get("SWITCHBOARD_ROOT", str(Path(__file__).resolve().parents[1])))
TASKS = 5


def peak_mb():
    """Most memory this process has used. Windows only."""
    if sys.platform != "win32":
        import resource
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
    class Counters(ctypes.Structure):
        _fields_ = [("cb", ctypes.c_ulong), ("faults", ctypes.c_ulong), *((n, ctypes.c_size_t) for n in ("peak", "now", "a", "b", "c", "d", "e", "f"))]
    c = Counters(cb=ctypes.sizeof(Counters))
    ctypes.windll.kernel32.GetCurrentProcess.restype = ctypes.c_void_p
    ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.c_void_p(ctypes.windll.kernel32.GetCurrentProcess()), ctypes.byref(c), c.cb)
    return c.peak / 1e6


def measure(n, kind="csv"):
    import numpy as np
    from fastapi.testclient import TestClient

    from switchboard.api.main import create_app

    rng = np.random.default_rng(0)

    def rows(tag, models):
        hard = rng.random(n)  # items differ in difficulty, so models agree on many of them
        out = ["item_id,task,task_version,model,provider,checkpoint,run_date,lineage,status,score,input_tokens,output_tokens,cost,prompt_hash"]
        for m, good in models.items():
            right = hard < good + rng.normal(0, 0.05, n)
            out += [f"{tag}{i},task {i % TASKS},v1,{m},P,{m},2026-12-01,{m},,{int(right[i])},900,250,0.002,{tag}{i:060d}" for i in range(n)]
        if kind == "jsonl":
            head, *rest = (line.split(",") for line in out)
            out = [json.dumps(dict(zip(head, cells))) for cells in rest]
        return "\n".join(out).encode()

    files = rows("h", {"A": 0.9, "C": 0.86, "D": 0.84, "E": 0.8}), rows("e", {"A": 0.9, "B": 0.89})
    out = {"items": n}
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        api = TestClient(create_app(Path(folder) / "scale.db"), base_url="http://127.0.0.1")

        def timed(name, call, repeat=1):
            best = 1e9
            for _ in range(repeat):
                t = time.perf_counter()
                r = call()
                best = min(best, time.perf_counter() - t)
                assert r.status_code < 300, (name, r.status_code, r.text[:300])
            out[name] = round(best, 3)
            return r.json()

        h = timed("import history", lambda: api.post(f"/api/evidence?filename=h.{kind}", content=files[0]))
        e = timed("import evidence", lambda: api.post(f"/api/evidence?filename=e.{kind}", content=files[1]))
        out["file MB"] = round(len(files[1]) / 1e6, 1)
        p = timed("register history", lambda: api.post("/api/priors", json={"evidence_id": h["id"]}))
        q = {"evidence_id": e["id"], "incumbent_run": "A", "challenger_run": "B", "monthly_requests": 1000}
        r = timed("decision", lambda: api.post("/api/scenarios", json=q), 3)
        timed("plan", lambda: api.post("/api/plan", json=q), 3)
        out |= {"history used": r["prior"]["id"] is not None, "history passed": p["usable"], "peak MB": round(peak_mb())}
    return out


if __name__ == "__main__":
    if sys.argv[1:2] == ["one"]:
        print(json.dumps(measure(int(sys.argv[2]), sys.argv[3])))
    else:
        kind = "jsonl" if "--jsonl" in sys.argv else "csv"
        for n in [a for a in sys.argv[1:] if a != "--jsonl"] or ["1000", "10000", "38000" if kind == "jsonl" else "50000"]:  # four models in JSONL reach the 50 MB limit just above that
            print(subprocess.run([sys.executable, __file__, "one", n, kind], capture_output=True, text=True, check=True).stdout.strip(), flush=True)
