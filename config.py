"""
Environment configuration loader for PalanTelex.
Reads settings from `.env` (if present) and OS environment variables.
"""

import os
from pathlib import Path
from typing import List

BASE_DIR = Path(__file__).resolve().parent


def load_env_file(env_path: Path) -> None:
    """Loads key=value pairs from a .env file into os.environ without overwriting existing env vars."""
    if not env_path.is_file():
        return
    try:
        with open(env_path, "r", encoding="utf-8") as f:
            for raw_line in f:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip()
                if len(value) >= 2 and ((value[0] == value[-1] == '"') or (value[0] == value[-1] == "'")):
                    value = value[1:-1]
                if key:
                    os.environ.setdefault(key, value)
    except OSError:
        pass


# Load root .env if present
load_env_file(BASE_DIR / ".env")


def _get_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _get_cors_origins() -> List[str]:
    raw = os.getenv("CORS_ORIGINS", "*").strip()
    if not raw or raw == "*":
        return ["*"]
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


def get_db_path() -> str:
    raw = os.getenv("DB_PATH", "").strip()
    if not raw:
        return str(BASE_DIR / "data" / "flights.db")
    p = Path(raw)
    return str(p if p.is_absolute() else BASE_DIR / p)


HOST: str = os.getenv("HOST", "").strip() or "127.0.0.1"
PORT: int = _get_int("PORT", 8000)
CORS_ORIGINS: List[str] = _get_cors_origins()

AI_API_KEY: str = os.getenv("AI_API_KEY", "").strip()
DEFAULT_AIRLINE_PROFILE: str = os.getenv("DEFAULT_AIRLINE_PROFILE", "").strip() or "AIRASIA"
DEFAULT_AKE_TARE_WEIGHT: int = _get_int("DEFAULT_AKE_TARE_WEIGHT", 65)
