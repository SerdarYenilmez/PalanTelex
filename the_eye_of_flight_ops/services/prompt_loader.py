import os
from pathlib import Path
from ..config import settings

class PromptLoader:
    _cached_prompt: str = ""
    _mtime: float = 0.0

    @classmethod
    def get_system_prompt(cls, force_reload: bool = False) -> str:
        prompt_path = Path(settings.SYSTEM_PROMPT_PATH)
        if not prompt_path.exists():
            raise FileNotFoundError(f"System prompt dosyası bulunamadı: {prompt_path}")

        current_mtime = os.path.getmtime(prompt_path)
        if force_reload or not cls._cached_prompt or current_mtime > cls._mtime:
            with open(prompt_path, "r", encoding="utf-8") as f:
                cls._cached_prompt = f.read().strip()
            cls._mtime = current_mtime

        return cls._cached_prompt
