import os
from pathlib import Path
from typing import List, Set

try:
    from pydantic_settings import BaseSettings
except ImportError:
    from pydantic import BaseModel as BaseSettings  # Fallback if pydantic-settings not yet installed

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent


def _load_env_file(env_path: Path) -> None:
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


_load_env_file(BASE_DIR / ".env")
_load_env_file(ROOT_DIR / ".env")


def _parse_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _parse_cors_str(raw: str) -> List[str]:
    cleaned = (raw or "*").strip()
    if not cleaned or cleaned == "*":
        return ["*"]
    return [o.strip() for o in cleaned.split(",") if o.strip()]


class Settings(BaseSettings):
    PROJECT_NAME: str = "The Eye of Flight Ops - Telex Generator"
    VERSION: str = "1.0.0"
    API_PREFIX: str = "/api/v1"

    # Server configuration
    HOST: str = os.getenv("HOST", "").strip() or "127.0.0.1"
    PORT: int = _parse_int("PORT", 8000)
    CORS_ORIGINS: str = os.getenv("CORS_ORIGINS", "*").strip() or "*"

    @property
    def cors_origins_list(self) -> List[str]:
        return _parse_cors_str(self.CORS_ORIGINS)

    # Provider configuration
    DEFAULT_PROVIDER: str = os.getenv("DEFAULT_PROVIDER", "").strip() or "anthropic"  # "anthropic" or "gemini"

    # Anthropic Claude 3.5 Sonnet
    ANTHROPIC_API_KEY: str = os.getenv("ANTHROPIC_API_KEY", "")
    ANTHROPIC_MODEL: str = os.getenv("ANTHROPIC_MODEL", "").strip() or "claude-3-5-sonnet-20241022"

    # Google Gemini Fallback
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "").strip() or "gemini-1.5-pro"

    # Prompt Path
    SYSTEM_PROMPT_PATH: Path = BASE_DIR / "prompts" / "system_prompt.txt"

    # Upload limits
    MAX_IMAGE_SIZE_MB: int = _parse_int("MAX_IMAGE_SIZE_MB", 15)
    ALLOWED_IMAGE_TYPES: Set[str] = {"image/jpeg", "image/png", "image/webp"}

    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()
