"""Web API for the Incident Memory Agent.

The browser only talks to this server. API keys stay here, in .env.

Run from the project folder:
    uvicorn backend.main:app --port 8000
"""

from __future__ import annotations

import hmac
import json
import os
import logging
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import agent

log = logging.getLogger("incident-memory")

app = FastAPI(title="Incident Memory Agent", docs_url=None, redoc_url=None, openapi_url=None)


# ---------- errors: always a short, safe message; never keys or stack traces ----------

@app.exception_handler(agent.UserFacingError)
async def user_error_handler(_: Request, exc: agent.UserFacingError):
    return JSONResponse(status_code=exc.status, content={"detail": str(exc)})


@app.exception_handler(Exception)
async def unexpected_error_handler(_: Request, exc: Exception):
    log.error("Unexpected error: %s", agent.redact(f"{type(exc).__name__}: {exc}"))
    return JSONResponse(status_code=500, content={"detail": "Something went wrong on the server. Please try again."})


# ---------- request bodies ----------

class DiagnoseIn(BaseModel):
    error: str = Field(default="", max_length=50_000)
    memory_on: bool = True


class StepResult(BaseModel):
    index: int = Field(ge=0, le=50)
    result: Literal["worked", "failed"]


class FeedbackIn(BaseModel):
    diagnosis_id: str = Field(max_length=64)
    worked: bool | None = None
    steps: list[StepResult] = Field(default_factory=list, max_length=50)


class TeachIn(BaseModel):
    problem: str = Field(default="", max_length=5000)
    worked: str = Field(default="", max_length=5000)
    failed: str = Field(default="", max_length=5000)


# ---------- API ----------
# Endpoints are plain `def`, so FastAPI runs them on worker threads; the
# Hindsight and Groq SDK calls are blocking.

@app.get("/api/status")
def status():
    missing = agent.missing_settings()
    counts = None if missing else agent.count_memory_documents()
    return {"missing": missing, "bank": agent.BANK_ID, "model": agent.MODEL, "counts": counts}


@app.get("/api/memories")
def memories():
    if agent.missing_settings():
        return {"memories": []}
    index = agent.list_memory_index()
    if index is None:
        raise agent.UserFacingError("Could not read the memory bank from Hindsight.", 502)
    return {"memories": index}


@app.post("/api/load-samples")
def load_samples():
    agent.require_settings()
    saved, already = agent.load_sample_incidents()
    return {"saved": saved, "already": already}


@app.post("/api/diagnose")
def diagnose(body: DiagnoseIn):
    return agent.diagnose(body.error, body.memory_on)


def _ndjson(events):
    """Stream events as one JSON object per line. Errors become a final
    {"stage": "error"} line with a safe message, never a stack trace."""
    def gen():
        try:
            for event in events:
                yield json.dumps(event) + "\n"
        except agent.UserFacingError as exc:
            yield json.dumps({"stage": "error", "status": exc.status, "detail": str(exc)}) + "\n"
        except Exception as exc:
            log.error("Stream error: %s", agent.redact(f"{type(exc).__name__}: {exc}"))
            yield json.dumps({"stage": "error", "status": 500, "detail": "Something went wrong on the server. Please try again."}) + "\n"
    return StreamingResponse(gen(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


def _checked(make_events, *args):
    # Validate before streaming starts, so bad input still gets a normal 400/503.
    agent._prepare(args[0])
    return _ndjson(make_events(*args))


@app.post("/api/diagnose/stream")
def diagnose_stream(body: DiagnoseIn):
    return _checked(agent.diagnose_events, body.error, body.memory_on)


@app.post("/api/compare/stream")
def compare_stream(body: DiagnoseIn):
    return _checked(agent.compare_events, body.error)


@app.post("/api/feedback")
def feedback(body: FeedbackIn):
    steps = {s.index: s.result for s in body.steps}
    if body.worked is None and not steps:
        raise agent.UserFacingError("Mark at least one step as worked or failed.", 400)
    agent.require_settings()
    memory_id, already = agent.record_feedback(body.diagnosis_id, body.worked, steps or None)
    return {"memory_id": memory_id, "already_saved": already}


def require_admin(request: Request) -> None:
    """Forget and Reset change the shared memory for everyone. If ADMIN_PASSWORD is
    set (do this before putting the app online), they need that password."""
    password = agent.get_setting("ADMIN_PASSWORD")
    if not password:
        return
    given = request.headers.get("x-admin-password", "")
    if not hmac.compare_digest(given.encode(), password.encode()):
        raise agent.UserFacingError("Admin password needed to forget or reset memories.", 401)


@app.delete("/api/memories/{memory_id}")
def forget(memory_id: str, request: Request):
    require_admin(request)
    if len(memory_id) > 64:
        raise agent.UserFacingError("Unknown memory.", 404)
    return {"forgotten": agent.forget_memory(memory_id)}


@app.post("/api/reset")
def reset(request: Request):
    require_admin(request)
    return agent.reset_demo()


@app.post("/api/teach")
def teach(body: TeachIn):
    if not body.problem.strip():
        raise agent.UserFacingError("Please describe the problem.", 400)
    if not (body.worked.strip() or body.failed.strip()):
        raise agent.UserFacingError("Please fill in what worked, what failed, or both.", 400)
    agent.require_settings()
    return {"memory_id": agent.save_teaching(body.problem, body.worked, body.failed)}


class ImportIn(BaseModel):
    text: str = Field(default="", max_length=60000)


@app.post("/api/import")
def import_postmortem(body: ImportIn):
    if len(body.text.strip()) < 40:
        raise agent.UserFacingError("Paste a bit more: a postmortem, Slack thread or incident notes.", 400)
    agent.require_settings()
    return agent.import_postmortem(body.text)


class AlertIn(BaseModel):
    text: str = Field(default="", max_length=6000)
    source: str = Field(default="Webhook", max_length=40)
    service: str = Field(default="", max_length=60)


# Live alerts inbox: the newest alerts and Echo's diagnosis of each. Kept in a small
# JSON file next to the app (gitignored), so the inbox survives a restart.
# Vercel only lets a function write to /tmp (it lasts while the instance is warm)
ALERTS_FILE = Path("/tmp/alerts.json") if os.getenv("VERCEL") else Path(__file__).resolve().parent.parent / "alerts.json"
MAX_ALERTS = 50
_alerts_lock = threading.Lock()


def _load_alerts() -> list[dict]:
    try:
        return json.loads(ALERTS_FILE.read_text(encoding="utf-8"))[:MAX_ALERTS]
    except (OSError, ValueError):
        return []


def _save_alert(entry: dict) -> None:
    with _alerts_lock:
        alerts = [entry] + _load_alerts()
        try:
            ALERTS_FILE.write_text(json.dumps(alerts[:MAX_ALERTS]), encoding="utf-8")
        except OSError:
            log.warning("Could not save the alerts inbox file.")


def _alert_caller_ok(request: Request) -> bool:
    """Monitoring tools send ALERT_TOKEN; the app itself may send the admin password."""
    token = agent.get_setting("ALERT_TOKEN")
    if not token:
        return True
    if hmac.compare_digest(request.headers.get("x-alert-token", "").encode(), token.encode()):
        return True
    admin = agent.get_setting("ADMIN_PASSWORD")
    return bool(admin) and hmac.compare_digest(request.headers.get("x-admin-password", "").encode(), admin.encode())


@app.post("/api/alert")
def alert(body: AlertIn, request: Request):
    """For monitoring tools: send an alert's text, Echo diagnoses it from memory, adds it
    to the live inbox and posts the answer to Slack (if SLACK_WEBHOOK_URL is set).
    If ALERT_TOKEN is set, callers must send it in the X-Alert-Token header."""
    if not _alert_caller_ok(request):
        raise agent.UserFacingError("Wrong or missing alert token.", 401)
    if not body.text.strip():
        raise agent.UserFacingError("Send the alert text in 'text'.", 400)
    agent.require_settings()
    diag = agent.diagnose(body.text, True)
    message = agent.slack_message(diag)
    posted = agent.post_to_slack(message)
    entry = {
        "id": "ALERT-" + uuid.uuid4().hex[:6].upper(),
        "text": agent.scrub_secrets(body.text.strip())[:600],
        "source": agent.scrub_secrets(body.source.strip()) or "Webhook",
        "service": agent.scrub_secrets(body.service.strip()),
        "received_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "posted_to_slack": posted,
        "diagnosis": diag,
    }
    _save_alert(entry)
    return {"posted_to_slack": posted, "message": message, "diagnosis_id": diag["id"], "alert": entry}


@app.get("/api/alerts")
def alerts():
    return {"alerts": _load_alerts(), "slack": bool(agent.get_setting("SLACK_WEBHOOK_URL"))}


@app.get("/api/backup")
def backup():
    agent.require_settings()
    data = agent.export_backup()
    name = f"recall-backup-{data['exported_at'][:10]}.json"
    return JSONResponse(data, headers={"Content-Disposition": f'attachment; filename="{name}"'})


class RestoreIn(BaseModel):
    format: str = ""
    memories: list[dict] = Field(default_factory=list, max_length=1000)


@app.post("/api/restore")
def restore(body: RestoreIn, request: Request):
    require_admin(request)
    agent.require_settings()
    return {"restored": agent.restore_backup(body.model_dump())}


# ---------- serve the built React app (frontend/dist), if it exists ----------

DIST = agent.ROOT_DIR / "frontend" / "dist"

if DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        file = (DIST / path).resolve()
        if path and file.is_file() and DIST.resolve() in file.parents:
            return FileResponse(file)
        return FileResponse(DIST / "index.html")
else:
    @app.get("/", include_in_schema=False)
    def no_frontend():
        return JSONResponse({
            "message": "API is running. Build the frontend (cd frontend && npm install && npm run build) "
                       "or run it in dev mode with npm run dev."
        })
