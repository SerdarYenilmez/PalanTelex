import base64
import json
import re
from typing import List, Tuple
from fastapi import HTTPException

from ..config import settings
from ..models.schemas import TelexGenerationResponse
from .prompt_loader import PromptLoader

class VisionService:
    def __init__(self):
        self.provider = settings.DEFAULT_PROVIDER

    async def generate_telex_from_images(
        self,
        images: List[Tuple[bytes, str]], # list of (image_bytes, mime_type)
        provider: str = None
    ) -> TelexGenerationResponse:
        active_provider = provider or self.provider
        system_prompt = PromptLoader.get_system_prompt()
        
        if active_provider == "anthropic":
            raw_json = await self._call_anthropic(images, system_prompt)
        elif active_provider == "gemini":
            raw_json = await self._call_gemini(images, system_prompt)
        else:
            raise HTTPException(status_code=400, detail=f"Desteklenmeyen provider: {active_provider}")
            
        return self._parse_and_validate_response(raw_json)

    async def _call_anthropic(self, images: List[Tuple[bytes, str]], system_prompt: str) -> str:
        if not settings.ANTHROPIC_API_KEY:
            raise HTTPException(
                status_code=500,
                detail="ANTHROPIC_API_KEY yapılandırılmamış. Lütfen .env dosyasına ekleyin."
            )
            
        try:
            import anthropic
        except ImportError:
            raise HTTPException(status_code=500, detail="anthropic paketi yüklü değil. 'pip install anthropic' çalıştırın.")

        client = anthropic.AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY)
        
        # Build multimodal message content
        content = []
        for img_bytes, mime in images:
            # Map mime types
            media_type = mime if mime in ["image/jpeg", "image/png", "image/webp", "image/gif"] else "image/jpeg"
            b64_data = base64.b64encode(img_bytes).decode("utf-8")
            content.append({
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": media_type,
                    "data": b64_data
                }
            })
            
        content.append({
            "type": "text",
            "text": "Ekteki havacılık operasyon belgelerini eksiksiz analiz et. LIR ızgarasını, ağırlık denklemlerini ve kalkanları harfiyen uygula. Yanıtını BÖLÜM 6'daki JSON şemasına birebir uygun olarak sadece JSON formatında döndür."
        })

        response = await client.messages.create(
            model=settings.ANTHROPIC_MODEL,
            max_tokens=4096,
            temperature=0.0,
            system=system_prompt,
            messages=[{"role": "user", "content": content}]
        )

        return response.content[0].text

    async def _call_gemini(self, images: List[Tuple[bytes, str]], system_prompt: str) -> str:
        if not settings.GEMINI_API_KEY:
            raise HTTPException(
                status_code=500,
                detail="GEMINI_API_KEY yapılandırılmamış. Lütfen .env dosyasına ekleyin."
            )

        try:
            from google import genai
            from google.genai import types
        except ImportError:
            raise HTTPException(status_code=500, detail="google-genai paketi yüklü değil. 'pip install google-genai' çalıştırın.")

        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        
        contents = []
        for img_bytes, mime in images:
            contents.append(
                types.Part.from_bytes(data=img_bytes, mime_type=mime)
            )
        contents.append("Ekteki havacılık operasyon belgelerini eksiksiz analiz et ve JSON şemasına uygun teleks mesajlarını üret.")

        response = client.models.generate_content(
            model=settings.GEMINI_MODEL,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=0.0,
                response_mime_type="application/json"
            )
        )
        return response.text

    def _parse_and_validate_response(self, raw_text: str) -> TelexGenerationResponse:
        # Extract json from code blocks or raw string
        json_str = raw_text.strip()
        match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", raw_text)
        if match:
            json_str = match.group(1).strip()
        else:
            # Look for outermost braces
            brace_match = re.search(r"(\{[\s\S]*\})", raw_text)
            if brace_match:
                json_str = brace_match.group(1).strip()

        try:
            data = json.loads(json_str)
        except Exception as e:
            raise HTTPException(
                status_code=502,
                detail=f"Model yanıtı geçerli bir JSON olarak ayrıştırılamadı: {str(e)}\nHam Çıktı: {raw_text[:300]}"
            )

        try:
            return TelexGenerationResponse(**data)
        except Exception as e:
            raise HTTPException(
                status_code=422,
                detail=f"JSON yanıtı Pydantic şemasına uymuyor: {str(e)}"
            )

vision_service = VisionService()
