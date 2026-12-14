from typing import List, Optional, Dict, Literal
from pydantic import BaseModel, Field

class AttentionIssue(BaseModel):
    severity: Literal["INFO", "WARNING", "ERROR"] = Field(..., description="Önem derecesi")
    field: Optional[str] = Field(None, description="İlgili alan veya pozisyon")
    message: str = Field(..., description="Açıklama / Uyarı mesajı")

class ValidationSummary(BaseModel):
    flight_number: str = Field(..., description="Uçuş Numarası (Örn: D7605, FX4797)")
    date: str = Field(..., description="Uçuş Tarihi (YYYY-MM-DD veya DDMMMYY)")
    origin: str = Field(..., description="Kalkış Havalimanı IATA (Örn: SAW)")
    destination: str = Field(..., description="Varış Havalimanı IATA (Örn: KUL, LGG)")
    aircraft_type: str = Field(..., description="Uçak Tipi (Örn: A330-343, B737-800)")
    registration: str = Field(..., description="Kuyruk Tescili (Örn: 9M-XXK, OE-IMD)")
    category: Literal["PASSENGER", "FREIGHTER"] = Field("PASSENGER", description="Uçak Kategorisi")
    
    crew: Optional[str] = Field(None, description="Mürettebat bilgisi (Örn: 3/8, 2/0)")
    total_pax: Optional[str] = Field(None, description="Yolcu Sayısı (Örn: 315/1/3 TTL 319)")
    total_payload_kg: Optional[float] = Field(None, description="Toplam Yük (kg)")
    baggage_kg: Optional[float] = Field(None, description="Toplam Bagaj Ağırlığı (kg)")
    baggage_pieces: Optional[int] = Field(None, description="Toplam Bagaj Parça Sayısı")
    per_bag_kg: Optional[float] = Field(None, description="Hesaplanan Tek Bagaj Ağırlığı (kg)")
    
    engineer_on_board: bool = Field(False, description="Uçakta teknisyen/mühendis (EOB) var mı?")
    pad_count: int = Field(0, description="LDM PAD yolcu/teknisyen adedi")
    baggage_equation_verified: bool = Field(False, description="Bagaj eşitlik denklemi doğrulandı mı?")
    details: List[str] = Field(default_factory=list, description="Operasyonel hesap özet maddeleri")

class TelexGenerationResponse(BaseModel):
    success: bool = Field(True, description="İşlem başarı durumu")
    flight_summary: ValidationSummary = Field(..., description="📊 DOĞRULAMA VE HESAP ÖZETİ")
    attention_areas: List[AttentionIssue] = Field(default_factory=list, description="⚠️ KONTROL GEREKTİREN ALANLAR")
    messages: Dict[str, str] = Field(default_factory=dict, description="📋 IATA TELEKS MESAJLARI (LDM, CPM, UCM, MVT)")
    formatted_report: Optional[str] = Field(None, description="Kullanıcıya gösterilecek tam metin operasyonel rapor")
