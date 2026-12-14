from typing import List, Optional
from fastapi import APIRouter, File, UploadFile, Form, HTTPException, status
from ..models.schemas import TelexGenerationResponse
from ..services.vision_service import vision_service
from ..services.prompt_loader import PromptLoader
from ..config import settings

router = APIRouter(prefix=settings.API_PREFIX, tags=["Telex Generator - The Eye of Flight Ops"])

@router.post(
    "/telex-generator",
    response_model=TelexGenerationResponse,
    status_code=status.HTTP_200_OK,
    summary="Mobil Cihazdan Çekilen Belgelerden Otomatik IATA Teleks Üretimi",
    description="""
    Harekât memurunun çektiği uçuş belgelerinin fotoğraflarını (Loadsheet, LIR, Trip Info, Manifest vb.) alır; 
    Claude 3.5 Sonnet Vision (veya Gemini) ile mekânsal kuralları ve kalkanları uygulayarak 
    doğrulanmış LDM, CPM, UCM ve MVT teleks mesajlarını JSON olarak üretir.
    """
)
async def generate_telex(
    files: List[UploadFile] = File(..., description="Yüklenecek belge fotoğrafları (JPEG, PNG, WEBP)"),
    provider: Optional[str] = Form(None, description="Yapay zekâ sağlayıcısı: 'anthropic' veya 'gemini'")
) -> TelexGenerationResponse:
    if not files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="En az bir belge görseli yüklenmelidir."
        )

    prepared_images = []
    max_bytes = settings.MAX_IMAGE_SIZE_MB * 1024 * 1024

    for file in files:
        # Check mime type
        content_type = file.content_type or "image/jpeg"
        if content_type not in settings.ALLOWED_IMAGE_TYPES and not content_type.startswith("image/"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"Desteklenmeyen dosya türü: {file.filename} ({content_type}). Sadece görsel dosyaları kabul edilir."
            )

        data = await file.read()
        if len(data) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Dosya boyutu çok büyük: {file.filename}. Maksimum {settings.MAX_IMAGE_SIZE_MB}MB olmalıdır."
            )

        prepared_images.append((data, content_type))

    # Process via Vision Service
    return await vision_service.generate_telex_from_images(
        images=prepared_images,
        provider=provider
    )

@router.get("/health", summary="Sağlık Kontrolü")
async def health_check():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "default_provider": settings.DEFAULT_PROVIDER,
        "prompt_loaded": bool(PromptLoader.get_system_prompt())
    }

@router.get("/prompt-info", summary="Aktif Sistem Prompt Bilgisi")
async def get_prompt_info():
    prompt = PromptLoader.get_system_prompt()
    return {
        "prompt_path": str(settings.SYSTEM_PROMPT_PATH),
        "prompt_length_chars": len(prompt),
        "prompt_preview": prompt[:300] + "..."
    }
