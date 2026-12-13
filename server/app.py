from __future__ import annotations

import json
import os
import queue
import shutil
import sys
import threading
import uuid
from collections import OrderedDict
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.config import (  # noqa: E402
    CHROMA_DIR,
    DEFAULT_EMBEDDING_MODEL,
    DEFAULT_MODEL,
    ensure_data_dirs,
    get_api_key,
)
from src.crews.paper_crew import run_paper_pipeline  # noqa: E402
from src.rag.ingest import get_session_stats, ingest_pdfs  # noqa: E402
from src.schemas.input import PaperSpec  # noqa: E402

ensure_data_dirs()

MAX_JOBS = 50
_cors_env = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

app = FastAPI(title="Question Paper Agents API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_env or ["*"],
    allow_credentials=bool(_cors_env),
    allow_methods=["*"],
    allow_headers=["*"],
)

JOBS: OrderedDict[str, dict[str, Any]] = OrderedDict()
JOBS_LOCK = threading.Lock()


def _store_job(job_id: str, payload: dict[str, Any]) -> None:
    with JOBS_LOCK:
        JOBS[job_id] = payload
        while len(JOBS) > MAX_JOBS:
            JOBS.popitem(last=False)


def _session_dir(session_id: str) -> Path:
    safe = "".join(ch for ch in session_id if ch.isalnum() or ch in "-_")[:64]
    if not safe:
        raise HTTPException(400, "Missing session id.")
    path = CHROMA_DIR / safe
    path.mkdir(parents=True, exist_ok=True)
    return path


def _require_api_key() -> str:
    try:
        return get_api_key()
    except RuntimeError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.get("/")
def root() -> dict[str, str]:
    return {"status": "ok", "service": "qpaper-api"}


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/session")
def session_status(x_session_id: str = Header(..., alias="X-Session-Id")) -> dict[str, Any]:
    return get_session_stats(_session_dir(x_session_id))


@app.delete("/api/session")
def clear_session(x_session_id: str = Header(..., alias="X-Session-Id")) -> dict[str, bool]:
    path = _session_dir(x_session_id)
    if path.exists():
        shutil.rmtree(path, ignore_errors=True)
    return {"cleared": True}


@app.post("/api/ingest")
async def ingest(
    files: list[UploadFile] = File(...),
    x_session_id: str = Header(..., alias="X-Session-Id"),
) -> dict[str, Any]:
    if not files:
        raise HTTPException(400, "Upload at least one PDF.")
    api_key = _require_api_key()
    persist_dir = _session_dir(x_session_id)
    upload_dir = persist_dir / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    saved: list[Path] = []
    for index, uploaded in enumerate(files, start=1):
        raw_name = Path(uploaded.filename or f"syllabus_{index}.pdf").name
        if not raw_name.lower().endswith(".pdf"):
            raise HTTPException(400, f"Only PDF files are supported: {raw_name}")
        content = await uploaded.read()
        if not content:
            raise HTTPException(400, f"Uploaded file is empty: {raw_name}")
        dest = upload_dir / raw_name
        dest.write_bytes(content)
        saved.append(dest)

    try:
        stats = ingest_pdfs(
            pdf_paths=saved,
            persist_dir=persist_dir,
            api_key=api_key,
            embedding_model=DEFAULT_EMBEDDING_MODEL,
        )
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(400, str(exc)) from exc
    return stats


@app.post("/api/generate")
def generate(
    spec: PaperSpec,
    x_session_id: str = Header(..., alias="X-Session-Id"),
):
    api_key = _require_api_key()
    persist = _session_dir(x_session_id)
    stats = get_session_stats(persist)
    if not stats["ingested"]:
        raise HTTPException(400, "No syllabus chunks found. Upload and ingest a PDF first.")

    events: queue.Queue[dict[str, Any] | None] = queue.Queue()
    job_id = str(uuid.uuid4())

    def on_progress(message: str) -> None:
        events.put({"type": "progress", "message": message})

    def worker() -> None:
        try:
            result = run_paper_pipeline(
                spec=spec,
                persist_dir=persist,
                api_key=api_key,
                model=DEFAULT_MODEL,
                verbose=False,
                on_progress=on_progress,
            )
            _store_job(
                job_id,
                {
                    "question_paper_pdf": result.artifacts.question_paper_pdf,
                    "answer_key_pdf": result.artifacts.answer_key_pdf,
                    "question_paper_txt": result.artifacts.question_paper_txt,
                    "answer_key_txt": result.artifacts.answer_key_txt,
                },
            )
            events.put(
                {
                    "type": "done",
                    "job_id": job_id,
                    "question_paper_txt": result.artifacts.question_paper_txt,
                    "answer_key_txt": result.artifacts.answer_key_txt,
                    "agent_log": result.agent_log,
                }
            )
        except Exception as exc:
            events.put({"type": "error", "message": str(exc)})
        finally:
            events.put(None)

    threading.Thread(target=worker, daemon=True).start()

    def stream():
        while True:
            try:
                item = events.get(timeout=15)
            except queue.Empty:
                yield ": keepalive\n\n"
                continue
            if item is None:
                break
            yield f"data: {json.dumps(item)}\n\n"

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/download/{job_id}/{kind}")
def download(job_id: str, kind: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found. Generate a paper first.")
    mapping = {
        "question.pdf": ("question_paper_pdf", "application/pdf", "question_paper.pdf"),
        "answer.pdf": ("answer_key_pdf", "application/pdf", "answer_key.pdf"),
        "question.txt": ("question_paper_txt", "text/plain", "question_paper.txt"),
        "answer.txt": ("answer_key_txt", "text/plain", "answer_key.txt"),
    }
    if kind not in mapping:
        raise HTTPException(404, "Unknown download.")
    key, media, filename = mapping[kind]
    payload = job[key]
    if isinstance(payload, str):
        payload = payload.encode("utf-8")
    return Response(
        content=payload,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server.app:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
