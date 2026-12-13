from __future__ import annotations

import os
from pathlib import Path

from dotenv import dotenv_values, load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT_DIR / ".env"
load_dotenv(ENV_PATH)

DATA_DIR = ROOT_DIR / "data"
SYLLABUS_DIR = DATA_DIR / "syllabus"
CHROMA_DIR = DATA_DIR / "chroma"
PROMPTS_DIR = ROOT_DIR / "prompts"
EXAMPLES_DIR = ROOT_DIR / "examples"

OPENROUTER_BASE_URL = os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1")
DEFAULT_MODEL = os.getenv("OPENROUTER_MODEL", os.getenv("OPENAI_MODEL", "openai/gpt-4o-mini"))
DEFAULT_EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "openai/text-embedding-3-small")
COLLECTION_NAME = "syllabus"

PLACEHOLDER_KEYS = {
    "sk-or-your-key-here",
    "your-key-here",
    "your-openrouter-api-key",
}


def _is_placeholder(key: str) -> bool:
    lowered = key.strip().lower()
    return not lowered or lowered in PLACEHOLDER_KEYS or "your-key" in lowered


def get_api_key() -> str:
    env_key = os.getenv("OPENROUTER_API_KEY") or os.getenv("OPENAI_API_KEY") or ""
    if _is_placeholder(env_key) and ENV_PATH.exists():
        file_values = dotenv_values(ENV_PATH)
        file_key = (
            file_values.get("OPENROUTER_API_KEY")
            or file_values.get("OPENAI_API_KEY")
            or ""
        ).strip()
        if not _is_placeholder(file_key):
            env_key = file_key

    key = env_key.strip()
    if _is_placeholder(key):
        raise RuntimeError(
            "OPENROUTER_API_KEY is missing or still set to a placeholder in .env. "
            "Set a valid OpenRouter key (sk-or-v1-...) in the server .env file."
        )
    return key


def ensure_data_dirs() -> None:
    SYLLABUS_DIR.mkdir(parents=True, exist_ok=True)
    CHROMA_DIR.mkdir(parents=True, exist_ok=True)
