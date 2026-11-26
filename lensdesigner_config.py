"""Local runtime configuration for the original LensDesigner checkout."""

import json
import os
import re
from pathlib import Path

from dotenv import load_dotenv

REPO = Path(__file__).resolve().parent
load_dotenv(REPO / ".env")
DATA_DIR = Path(os.environ.get("LENS_REPRO_DATA_DIR", REPO / "runtime")).expanduser().resolve()
LIBRARY = Path(os.environ.get(
    "LENS_LIBRARY", Path.home() / "LENS/Lens/faiss_index_gpu/lenses.pkl"
)).expanduser()
FAISS_DIR = Path(os.environ.get("LENS_FAISS_DIR", DATA_DIR / "faiss_index")).expanduser()
EMB_MODEL = os.environ.get("EMB_MODEL", "shibing624/text2vec-base-chinese")
GEMINI_BASE_URL = os.environ.get(
    "GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai/"
)


def gateway_headers(base_url: str) -> dict[str, str]:
    """Attach project metadata only to the explicitly configured gateway."""
    gateway = os.environ.get("CF_GATEWAY_BASE_URL", "").rstrip("/")
    if not gateway or base_url.rstrip("/") != gateway:
        return {}
    metadata = {
        "project_id": os.environ.get("CF_PROJECT_ID"),
        "user_id": os.environ.get("CF_USER_ID"),
    }
    if not all(metadata.values()):
        raise ValueError("CF_PROJECT_ID and CF_USER_ID are required for the configured gateway")
    return {"cf-aig-metadata": json.dumps(metadata, ensure_ascii=True)}

_NUMBER = r"(\d+(?:\.\d+)?)"


def numeric_targets(query: str) -> dict[str, float]:
    """Collect explicit targets in the legacy numeric query syntax."""
    result = {}
    for key, pattern in {
        "fov": rf"\bFOV\s*[=:]?\s*{_NUMBER}",
        "fnum": rf"\bF/\s*{_NUMBER}",
        "effl": rf"\bE(?:F)?FL\s*[=:]?\s*{_NUMBER}",
        "rms_target": rf"\bRMS\s*(?:<=|[<:=≤])?\s*{_NUMBER}",
    }.items():
        match = re.search(pattern, query, re.IGNORECASE)
        if match:
            result[key] = float(match[1])
    return result
