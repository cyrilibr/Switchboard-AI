"""Local web server. Usage: python -m switchboard.api.main [--port 8321]"""
import argparse
import json
import logging
import threading
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path
from typing import Literal

from fastapi import Body, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .. import __version__
from ..advisor import advise
from ..catalogue.models import prices, stale
from ..engine import report
from ..evidence import history, ingest
from ..evidence.store import DEFAULT_DB, Store
from ..replay import challenge
from . import service
from .schemas import AdviceRequest, CommitRequest, DecisionRequest, Id, PriorRequest, ProbeRequest, RoundRequest, SaveRequest

ROOT = Path(__file__).resolve().parents[2]
HOSTS, MAX_JSON = ["127.0.0.1", "localhost"], 1_000_000
HEADERS = {"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin",
           "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}
log = logging.getLogger("switchboard")


def fail(status, code, message, **more):
    return JSONResponse({"error": {"code": code, "message": message, **more}}, status)


@lru_cache
def research() -> dict:
    return json.loads(challenge.FILE.with_name("research.json").read_text(encoding="utf-8"))


@lru_cache
def samples() -> set[str]:
    """Fingerprints of the invented files, with those of releases before 1.1.0-rc.2, so that an older download is not taken for real data."""
    earlier = {"9fe80dc1c4eab71c2fe764af7b2e5abfeb2fab56d02a800ee520bc48123d56b2", "3465113a6027a88096a1595cc134382a92ffe63ef04f562662ab207ea8b20db8"}
    return earlier | {ingest.hashlib.sha256(p.read_bytes()).hexdigest() for p in (ROOT / "samples").glob("*.csv")}


def create_app(db=DEFAULT_DB, web=ROOT / "web" / "dist") -> FastAPI:
    app = FastAPI(title="Switchboard AI", version=__version__, docs_url=None, redoc_url=None)  # the bundled docs page loads scripts from the internet

    one_at_a_time = threading.Lock()  # two tabs opened together must not both load the example

    @contextmanager
    def store():
        s = Store(db)
        try:
            yield s
        finally:
            s.close()

    @app.middleware("http")
    async def guard(request: Request, call_next):
        """Other websites open in the same browser must not be able to drive this server."""
        if request.method not in ("GET", "HEAD"):
            origin, site = request.headers.get("origin"), request.headers.get("sec-fetch-site")
            if (origin and origin != f"{request.url.scheme}://{request.headers.get('host')}") or site in ("cross-site", "same-site"):
                return fail(403, "cross_origin", "Requests from other websites are refused.")
            if request.url.path != "/api/evidence":
                length = request.headers.get("content-length")
                if length is None or not length.isdigit() or int(length) > MAX_JSON:
                    return fail(413, "too_large", "The request is too large.")
        response = await call_next(request)
        response.headers.update(HEADERS)
        if request.url.path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store"
        return response

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=HOSTS)  # stops DNS rebinding

    @app.exception_handler(RequestValidationError)
    async def invalid(_, e):
        where = [{"field": ".".join(str(p) for p in x["loc"] if p != "body"), "message": x["msg"].removeprefix("Value error, ")} for x in e.errors()][:20]
        return fail(422, "invalid_request", f"{where[0]['field'] or 'Request'}: {where[0]['message']}", fields=where)

    @app.exception_handler(HTTPException)
    async def http(_, e):
        return fail(e.status_code, "http_error", str(e.detail))

    @app.exception_handler(service.NotFound)
    async def missing(_, e):
        return fail(404, "not_found", str(e))

    @app.exception_handler(service.BadRequest)
    async def wrong(_, e):
        return fail(422, "invalid_request", str(e))

    @app.exception_handler(service.Changed)
    async def changed(_, e):
        return fail(409, "changed", str(e))

    @app.exception_handler(history.NotEnoughHistory)
    async def thin(_, e):
        return fail(422, "not_enough_history", str(e))

    @app.exception_handler(ingest.Rejected)
    async def rejected(_, e):
        return fail(422, "file_rejected", "Nothing was imported. Fix these rows and try again.", problems=[vars(p) for p in e.problems], total=e.total)

    @app.exception_handler(challenge.RoundError)
    async def round_error(_, e):
        return fail(404 if e.code == "not_found" else 409, e.code, str(e))

    @app.exception_handler(Exception)
    async def crash(_, e):
        log.error("unhandled error", exc_info=e)
        return fail(500, "internal", "Something went wrong on the server. The details are in its console window.")

    @app.get("/api/health")
    def health():
        with store() as s:
            n = {t: s.db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("evidence", "prior", "decision")}
        return {"status": "ok", "version": __version__, "counts": n}

    @app.get("/api/catalogue")
    def catalogue():
        """Models, public scores and sources of the bundled snapshot."""
        return advise.snapshot()

    @app.post("/api/advise")
    def advice(q: AdviceRequest):
        """A shortlist from public evidence. Nothing is stored and nothing leaves this computer."""
        return service.advice(q)

    @app.get("/api/evidence")
    def evidence_list():
        with store() as s:
            return s.all_evidence()

    @app.post("/api/evidence", status_code=201)
    async def evidence_add(request: Request, filename: str = Query(min_length=1, max_length=200), source: str | None = Query(None, max_length=300), licence: str | None = Query(None, max_length=100)):
        data = bytearray()
        async for chunk in request.stream():
            data += chunk
            if len(data) > ingest.MAX_BYTES:
                return fail(413, "too_large", f"Files can be up to {ingest.MAX_BYTES // 1_000_000} MB.")

        def work():
            with store() as s:
                invented = ingest.hashlib.sha256(data).hexdigest() in samples()  # a downloaded example stays an example
                return s.evidence(ingest.load(s, bytes(data), filename, source, licence, invented))
        return await run_in_threadpool(work)

    @app.post("/api/evidence/example", status_code=201)
    def evidence_example():
        """Load the bundled synthetic files and register their history. Safe to call again."""
        with one_at_a_time, store() as s:
            ids = []
            for name in ("history.csv", "evaluation.csv"):
                data = (ROOT / "samples" / name).read_bytes()
                old = s.db.execute("SELECT id FROM evidence WHERE sha256 = ?", (ingest.hashlib.sha256(data).hexdigest(),)).fetchone()
                ids.append(old[0] if old else ingest.load(s, data, name, "Invented for this project", "Same as this project", True))
            return {"history_id": history.register(s, ids[0]), "evidence_id": ids[1]}

    @app.get("/api/evidence/example.csv")
    def evidence_example_file():
        return Response((ROOT / "samples" / "evaluation.csv").read_bytes(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="switchboard-example.csv"'})

    @app.get("/api/evidence/{eid}")
    def evidence_one(eid: Id):
        with store() as s:
            found = s.evidence(eid)
        if found is None:
            raise service.NotFound(f"There is no evidence {eid}.")
        return found

    @app.get("/api/priors")
    def prior_list():
        with store() as s:
            return service.histories(s)

    @app.post("/api/priors", status_code=201)
    def prior_add(q: PriorRequest):
        with one_at_a_time, store() as s:
            if s.evidence(q.evidence_id) is None:
                raise service.NotFound(f"There is no evidence {q.evidence_id}.")
            pid = history.register(s, q.evidence_id)
            return next(p for p in service.histories(s) if p["id"] == pid)

    @app.post("/api/scenarios")
    def scenario(q: DecisionRequest):
        """Verdicts and money for any settings. Nothing is saved."""
        with store() as s:
            return service.evaluate(s, q)[0]

    @app.post("/api/plan")
    def plan(q: DecisionRequest):
        with store() as s:
            return service.plan(s, q)

    @app.post("/api/decisions", status_code=201)
    def decision_add(q: SaveRequest):
        with store() as s:
            return s.decision(service.save(s, q))

    @app.get("/api/decisions")
    def decision_list():
        with store() as s:
            return [{"id": d["id"], "created": d["created"], "headline": d["result"]["headline"], "filename": d["result"]["evidence"]["filename"], "synthetic": d["result"]["evidence"]["synthetic"], "verdicts": [t["verdict"] for t in d["result"]["tasks"]]} for d in s.decisions()]

    def one(did):
        with store() as s:
            d = s.decision(did)
        if d is None:
            raise service.NotFound(f"There is no decision {did}.")
        return d

    @app.get("/api/decisions/{did}")
    def decision_one(did: Id):
        return one(did)

    @app.get("/api/decisions/{did}/record")
    def decision_record(did: Id, format: Literal["md", "csv", "json"] = "md"):
        d = one(did)
        body, kind = {"md": (report.markdown, "text/markdown"), "csv": (report.table, "text/csv"), "json": (lambda x: json.dumps(x, indent=2), "application/json")}[format]
        return Response(body(d), media_type=f"{kind}; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="switchboard-decision-{did}.{format}"'})

    @app.get("/api/prices")
    def price_list():
        return [{"model": m, "input": p.input_per_million, "output": p.output_per_million, "as_of": p.as_of, "source": p.source, "stale": stale(p)} for m, p in prices().items()]

    @app.get("/api/research")
    def research_tables():
        return research()

    @app.get("/api/challenge/cases")
    def challenge_cases():
        return [challenge.public(c) for c in challenge.cases().values()]

    @app.post("/api/challenge", status_code=201)
    def challenge_new(q: RoundRequest):
        with store() as s:
            return challenge.Rounds(s).start(q.case, q.model_dump(exclude={"case"}))

    @app.get("/api/challenge/{rid}")
    def challenge_show(rid: str):
        with store() as s:
            return challenge.Rounds(s).show(rid)

    @app.post("/api/challenge/{rid}/probe")
    def challenge_probe(rid: str, q: ProbeRequest = Body()):
        with store() as s:
            return challenge.Rounds(s).probe(rid, q.labels)

    @app.post("/api/challenge/{rid}/commit")
    def challenge_commit(rid: str, q: CommitRequest = Body()):
        with store() as s:
            return challenge.Rounds(s).commit(rid, q.choice)

    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"], include_in_schema=False)
    def unknown(rest: str):
        return fail(404, "not_found", "There is no such address in the API.")

    if Path(web).is_dir():
        app.mount("/", StaticFiles(directory=web, html=True))
    return app


def main():
    import uvicorn

    p = argparse.ArgumentParser(description="Run Switchboard AI on this computer only.")
    p.add_argument("--port", type=int, default=8321)
    p.add_argument("--db", type=Path, default=DEFAULT_DB)
    a = p.parse_args()
    uvicorn.run(create_app(a.db), host="127.0.0.1", port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
