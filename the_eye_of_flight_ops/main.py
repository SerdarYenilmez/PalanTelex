from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .config import settings
from .routers.telex_router import router as telex_router

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="The Eye of Flight Ops - Havalimanı operasyonları ve otomatik IATA teleks mesaj üretim mikro servisi.",
    docs_url="/docs",
    redoc_url="/redoc"
)

# CORS middleware for mobile applications (Flutter / iOS / Android)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register the telex generator router
app.include_router(telex_router)

@app.get("/", summary="Root Endpoint")
async def root():
    return {
        "module": "The Eye of Flight Ops",
        "author": "Serdar Yenilmez",
        "docs": "/docs",
        "endpoint": f"{settings.API_PREFIX}/telex-generator"
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("the_eye_of_flight_ops.main:app", host=settings.HOST, port=settings.PORT, reload=True)
