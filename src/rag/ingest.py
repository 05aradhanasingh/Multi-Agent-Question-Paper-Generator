from __future__ import annotations

from pathlib import Path
from typing import Any

import chromadb
from pypdf import PdfReader

from src.config import COLLECTION_NAME, DEFAULT_EMBEDDING_MODEL, ensure_data_dirs
from src.rag.embeddings import build_embedding_function

CHUNK_CHARS = 3200  # ~800 tokens
CHUNK_OVERLAP = 600  # ~150 tokens


def _chunk_text(text: str) -> list[str]:
    cleaned = " ".join(text.split())
    if not cleaned:
        return []
    chunks: list[str] = []
    start = 0
    while start < len(cleaned):
        end = min(len(cleaned), start + CHUNK_CHARS)
        chunk = cleaned[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end == len(cleaned):
            break
        start = max(0, end - CHUNK_OVERLAP)
    return chunks


def _collection_sources(collection) -> list[str]:
    total = collection.count()
    if total == 0:
        return []
    metas = collection.get(include=["metadatas"]).get("metadatas") or []
    sources: list[str] = []
    seen: set[str] = set()
    for meta in metas:
        source = str((meta or {}).get("source", "")).strip()
        if source and source not in seen:
            seen.add(source)
            sources.append(source)
    return sources


def get_session_stats(persist_dir: Path) -> dict[str, Any]:
    """Return currently indexed chunk count and source filenames for a session."""
    if not (persist_dir / "chroma.sqlite3").exists():
        return {"ingested": False, "chunks": 0, "files": []}
    try:
        client = chromadb.PersistentClient(path=str(persist_dir))
        collection = client.get_collection(name=COLLECTION_NAME)
        chunks = collection.count()
        files = _collection_sources(collection)
        return {"ingested": chunks > 0, "chunks": chunks, "files": files}
    except Exception:
        return {"ingested": False, "chunks": 0, "files": []}


def ingest_pdfs(
    pdf_paths: list[Path],
    persist_dir: Path,
    api_key: str,
    embedding_model: str = DEFAULT_EMBEDDING_MODEL,
) -> dict[str, Any]:
    """Extract, chunk, embed, and bundle uploaded syllabus PDFs in the session Chroma store."""
    ensure_data_dirs()
    persist_dir.mkdir(parents=True, exist_ok=True)

    embedding_fn, backend = build_embedding_function(
        persist_dir=persist_dir,
        api_key=api_key,
        embedding_model=embedding_model,
        prefer_openrouter=True,
    )
    client = chromadb.PersistentClient(path=str(persist_dir))
    collection = client.get_or_create_collection(
        name=COLLECTION_NAME,
        embedding_function=embedding_fn,
        metadata={"hnsw:space": "cosine"},
    )

    ids: list[str] = []
    documents: list[str] = []
    metadatas: list[dict[str, Any]] = []
    pages = 0
    uploaded_names: list[str] = []

    for pdf_path in pdf_paths:
        reader = PdfReader(str(pdf_path))
        pages += len(reader.pages)
        uploaded_names.append(pdf_path.name)
        for page_index, page in enumerate(reader.pages, start=1):
            text = page.extract_text() or ""
            for chunk_index, chunk in enumerate(_chunk_text(text)):
                ids.append(f"{pdf_path.name}-p{page_index}-c{chunk_index}")
                documents.append(chunk)
                metadatas.append(
                    {
                        "source": pdf_path.name,
                        "page": page_index,
                    }
                )

    if not documents:
        raise ValueError("No extractable text found in the uploaded PDF(s).")

    # Replace older chunks only for re-uploaded filenames; keep other session PDFs intact.
    for name in set(uploaded_names):
        try:
            collection.delete(where={"source": name})
        except Exception:
            pass

    batch_size = 100
    for i in range(0, len(documents), batch_size):
        collection.add(
            ids=ids[i : i + batch_size],
            documents=documents[i : i + batch_size],
            metadatas=metadatas[i : i + batch_size],
        )

    session_files = _collection_sources(collection)
    total_chunks = collection.count()

    return {
        "chunks": len(documents),
        "pages": pages,
        "files": len(pdf_paths),
        "total_chunks": total_chunks,
        "session_files": session_files,
        "embedding_backend": backend,
    }
