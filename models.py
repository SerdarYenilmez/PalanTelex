"""
Data models for PalanTelex — The Eye of Flight Ops.
Single source of truth data model for flight operations, loadsheets, validation, and operational messages.
Enhanced with multi-document fusion, field lineage, conflict tracking, and verification checklists.
"""

from typing import List, Dict, Optional, Any
from pydantic import BaseModel, Field
from datetime import datetime

class CompartmentDistribution(BaseModel):
    cp1: int = 0
    cp2: int = 0
    cp3: int = 0
    cp4: int = 0
    cp5: int = 0

    @property
    def total(self) -> int:
        return self.cp1 + self.cp2 + self.cp3 + self.cp4 + self.cp5

    def to_ldm_string(self) -> str:
        """Outputs standard format e.g. T3183.1/480.2/0.3/0.4/2677.5/26"""
        tot = self.total
        return f"T{tot}.1/{self.cp1}.2/{self.cp2}.3/{self.cp3}.4/{self.cp4}.5/{self.cp5}"

class UldItem(BaseModel):
    position: str = ""                   # e.g. "11L", "41L", "52"
    uld_type: str = "AKE"                # e.g. "AKE", "PLA", "BULK"
    uld_number: str = ""                 # e.g. "79208R7"
    destination: str = ""                # e.g. "KUL"
    weight: int = 0                      # Calculated or manual weight in kg
    content_code: str = "BY"             # BY, BT, BS, B, C, E, N (Nil), X (Blocked)
    baggage_pieces: Optional[int] = None # If set, triggers automatic AKE formula
    is_nil: bool = False                 # Position is empty / nil (N)
    is_blocked: bool = False             # Position is blocked / unusable (X)
    remarks: str = ""                    # e.g. "FAK", "PRIORITY"

class FieldSource(BaseModel):
    filename: str = ""
    doc_type: str = "LOADSHEET" # LOADSHEET, LOADING_PLAN, TRIP_INFO, GENERAL_OPS, MANUAL, CALCULATED
    location_hint: str = ""     # e.g. "Page 1, Row 4", "Table ULD_POS", "OCR Box"
    method: str = "pdfplumber"  # pdfplumber, ocr, excel_table, docx, manual
    confidence: float = 1.0     # 0.0 - 1.0
    is_handwritten: bool = False
    is_calculated: bool = False

class ConflictCandidate(BaseModel):
    value: Any
    source_file: str
    doc_type: str
    confidence: float = 1.0
    location_hint: str = ""

class FieldConflict(BaseModel):
    field_name: str
    field_label: str
    candidates: List[ConflictCandidate] = Field(default_factory=list)
    resolved_value: Optional[Any] = None
    resolution_source: Optional[str] = None # e.g. "Operator Confirmed" or "Priority: TRIP_INFO"

class FlightMaster(BaseModel):
    id: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now().isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now().isoformat())

    # --- Section A: Flight Information ---
    flight_number: str = ""         # e.g. "D7605"
    flight_date: str = ""           # e.g. "2026-09-27" or "27SEP26" or "15DEC"
    day_month_formatted: str = ""   # e.g. "15" or "14JAN" or "15DEC"
    aircraft_reg: str = ""          # e.g. "9M-XXU" or "9MXXU"
    aircraft_type: str = ""         # e.g. "A330-343"
    dep_airport_icao: str = "LTFJ"  # e.g. "LTFJ"
    dep_airport_iata: str = "SAW"   # e.g. "SAW"
    arr_airport_icao: str = ""      # e.g. "WMKK"
    arr_airport_iata: str = ""      # e.g. "KUL"
    cabin_version: str = ""        # e.g. "C12Y365", "32J246Y", "FREIGHTER", or "Y"
    is_freighter: bool = False      # Cargo freighter flag (e.g. B737-800F, B777F)
    void_positions: List[str] = Field(default_factory=list) # e.g. ["F1", "F2", "A2", "A3"]
    crew_cockpit: int = 3           # e.g. 3
    crew_cabin: int = 8             # e.g. 8
    flight_reference: str = ""      # Operational reference

    # --- Section B: Movement Information (MVT) ---
    off_block_time: str = ""        # AD Off-block (HHMM, e.g. "1436")
    airborne_time: str = ""         # AD Airborne (HHMM, e.g. "1458")
    est_arrival_time: str = ""      # EA Estimated Arrival (HHMM, e.g. "0100")
    actual_arrival_time: str = ""   # AA if applicable
    delay_code_1: str = ""          # e.g. "93"
    delay_code_2: str = ""          # e.g. "81"
    delay_time_1: str = ""          # e.g. "0010"
    delay_time_2: str = ""          # e.g. "0006"
    has_delay: bool = False

    # --- Section C: Passenger Information ---
    total_pax: int = 0              # Excludes infants in standard IATA MVT/LDM
    male_pax: int = 0
    female_pax: int = 0
    adult_pax: int = 0
    child_pax: int = 0
    infant_pax: int = 0
    business_pax: int = 0           # C class
    economy_pax: int = 0            # Y class
    pad_pax: int = 0                # PAD passengers
    pax_zones: Dict[str, int] = Field(default_factory=dict) # e.g. {"A": 5, "B": 48, "C": 142, "D": 120}
    eob_value: str = "0"            # EOB e.g. "0" or "0 EOB 0B"

    # --- Section D & F: Baggage & Payload Information ---
    baggage_pieces: int = 0         # e.g. 143
    baggage_weight: int = 0         # e.g. 2271
    crew_baggage_pieces: int = 0    # e.g. 7
    crew_baggage_weight: int = 0    # e.g. 107
    cargo_weight: int = 0           # e.g. 0
    mail_weight: int = 0            # e.g. 0
    eic_weight: int = 0             # e.g. 805 (Equipment in Compartment / Fly Away Kit)
    daa_weight: int = 0             # e.g. 0 (Delivery at Aircraft)
    total_compartment_load: int = 0 # e.g. 3183 or 3786

    # --- Section E: Compartment Distribution (1-5) ---
    compartments: CompartmentDistribution = Field(default_factory=CompartmentDistribution)

    # --- ULD / AKE Information (CPM & UCM) ---
    ake_tare_weight: int = 65       # Default AKE tare weight kg
    ulds: List[UldItem] = Field(default_factory=list)
    inbound_ulds: List[str] = Field(default_factory=list) # e.g. [] or [".N"]
    cpm_special_instructions: str = ""
    ucm_special_instructions: str = ""
    ldm_special_instructions: str = ""

    # --- Weight Summary (Loadsheet Summary) ---
    dry_operating_weight: Optional[int] = None
    zero_fuel_weight_actual: Optional[int] = None
    zero_fuel_weight_max: Optional[int] = None
    take_off_fuel: Optional[int] = None
    take_off_weight_actual: Optional[int] = None
    take_off_weight_max: Optional[int] = None
    trip_fuel: Optional[int] = None
    landing_weight_actual: Optional[int] = None
    landing_weight_max: Optional[int] = None

    # --- Generated Messages & Status ---
    message_mvt: str = ""
    message_ldm: str = ""
    message_cpm: str = ""
    message_ucm: str = ""
    mvt_manual_override: bool = False
    ldm_manual_override: bool = False
    cpm_manual_override: bool = False
    ucm_manual_override: bool = False

    # --- Source Document & Lineage Metadata ---
    source_filename: Optional[str] = None
    source_files: List[str] = Field(default_factory=list)
    field_sources: Dict[str, FieldSource] = Field(default_factory=dict)
    conflicts: List[FieldConflict] = Field(default_factory=list)
    manually_edited_fields: List[str] = Field(default_factory=list)
    extracted_metadata: Dict[str, Any] = Field(default_factory=dict)
    airline_profile: str = "DEFAULT" # DEFAULT, AIRASIA, FLYNAS, FLYBAGHDAD
    cross_checks: List[Dict[str, Any]] = Field(default_factory=list)

class ValidationItem(BaseModel):
    level: str  # "ERROR", "WARNING", "INFO"
    category: str # "FLIGHT", "WEIGHT", "PAX", "TIME", "CPM", "MESSAGE", "CONFLICT"
    field: Optional[str] = None
    message: str
    rule_id: str

class ValidationResult(BaseModel):
    is_valid: bool = True
    error_count: int = 0
    warning_count: int = 0
    info_count: int = 0
    items: List[ValidationItem] = []

class ExtractedField(BaseModel):
    field_name: str
    label: str = ""
    label_en: str = ""
    label_tr: str = "" # Alias for backward compatibility
    value: Any
    raw_source: str = ""
    confidence: float = 1.0  # 0.0 - 1.0
    is_ambiguous: bool = False
    alternatives: List[Any] = []
    location_hint: str = ""
    doc_type: str = "LOADSHEET"
    source_file: str = ""

class LoadsheetParseResponse(BaseModel):
    success: bool
    filename: str
    extracted_text: str = ""
    fields: Dict[str, ExtractedField] = {}
    suggested_flight: FlightMaster
    warnings: List[str] = []
    method: str = "pdfplumber" # pdfplumber, regex, ocr, vision_ai, multi_doc

class DocumentProcessResult(BaseModel):
    filename: str
    doc_type: str = "LOADSHEET" # LOADSHEET, LOADING_PLAN, TRIP_INFO, GENERAL_OPS, UNKNOWN
    success: bool = True
    method: str = "pdfplumber"
    page_count: int = 1
    error_message: Optional[str] = None
    extracted_fields_count: int = 0
    fields: Dict[str, ExtractedField] = Field(default_factory=dict)
    flight_number_found: Optional[str] = None
    flight_date_found: Optional[str] = None
    aircraft_reg_found: Optional[str] = None
    raw_text: Optional[str] = ""

class VerificationCheckItem(BaseModel):
    field_name: str
    field_label: str
    current_value: Any
    reason: str # "CONFLICT", "LOW_CONFIDENCE", "AMBIGUOUS_OCR", "MISSING_MANDATORY"
    message: str
    candidates: List[Any] = Field(default_factory=list)
    source_file: Optional[str] = None
    confidence: float = 1.0

class CrossCheckItem(BaseModel):
    category: str # "PAX", "CABIN_CLASS", "BAGGAGE", "LIR_PIECES", "CREW_BAGGAGE"
    title: str
    status: str # "MATCH", "MISMATCH", "INFO"
    message: str
    doc1_name: str = ""
    doc1_val: str = ""
    doc2_name: str = ""
    doc2_val: str = ""
    difference: Optional[str] = None

class MultiDocMergeResult(BaseModel):
    success: bool = True
    documents: List[DocumentProcessResult] = Field(default_factory=list)
    merged_flight: FlightMaster
    conflicts: List[FieldConflict] = Field(default_factory=list)
    verification_checklist: List[VerificationCheckItem] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    notices: List[str] = Field(default_factory=list)
    cross_flight_mismatch: bool = False
    mismatch_details: Optional[str] = None
    cross_check_items: List[CrossCheckItem] = Field(default_factory=list)
    messages: Dict[str, str] = Field(default_factory=dict)
    validation: Optional[ValidationResult] = None
