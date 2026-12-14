"""
FastAPI Server for PalanTelex — The Eye of Flight Ops.
Exposes REST APIs for multi-document ingestion, loadsheet parsing, validation,
operational message generation, conflict resolution, and flight history.
"""

import os
import io
import json
from typing import Dict, Any, Optional, List
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Response
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from models import FlightMaster, ValidationResult, LoadsheetParseResponse, MultiDocMergeResult
from parsers.file_extractor import extract_text_from_file
from parsers.loadsheet_parser import parse_loadsheet_text
from parsers.validator import validate_flight
from parsers.multi_doc_merger import process_and_merge_documents, resolve_field_conflict
from generators.template_engine import TemplateEngine, AIRLINE_PROFILES
from generators.cpm_generator import compute_ake_weight, compute_baggage_avg_weight
import config
import database

app = FastAPI(title="PalanTelex — The Eye of Flight Ops", version="1.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
SAMPLE_DIR = os.path.join(BASE_DIR, "sample_data")

database.init_db()
template_engine = TemplateEngine()

# Mount static folder
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

@app.get("/", response_class=HTMLResponse)
async def serve_index():
    index_path = os.path.join(STATIC_DIR, "index.html")
    if os.path.exists(index_path):
        with open(index_path, "r", encoding="utf-8") as f:
            return f.read()
    return "<h1>Loading PalanTelex...</h1>"

@app.post("/api/upload-documents", response_model=MultiDocMergeResult)
async def api_upload_documents(
    files: List[UploadFile] = File(...),
    existing_flight_json: Optional[str] = Form(None)
):
    """
    Ingests multiple operational documents (Loadsheet, Loading Plan, Trip Info, etc.)
    Classifies, extracts, detects cross-flight consistency, resolves priorities,
    and automatically produces MVT, LDM, CPM, UCM messages.
    """
    existing_flight = None
    if existing_flight_json:
        try:
            data = json.loads(existing_flight_json)
            existing_flight = FlightMaster(**data)
        except Exception:
            pass

    files_data = []
    file_sizes = {}
    for f in files:
        contents = await f.read()
        filename = f.filename or "uploaded_doc"
        files_data.append((contents, filename))
        file_sizes[filename] = len(contents)

    result = process_and_merge_documents(files_data, existing_flight)
    
    # Save uploaded document records into SQLite History
    for doc in result.documents:
        database.save_uploaded_file({
            "filename": doc.filename,
            "doc_type": doc.doc_type,
            "flight_number": doc.flight_number_found or result.merged_flight.flight_number or "---",
            "flight_date": doc.flight_date_found or result.merged_flight.day_month_formatted or result.merged_flight.flight_date or "---",
            "status": "MERGED" if doc.success else "FAILED",
            "file_size": file_sizes.get(doc.filename, 0),
            "raw_text": doc.raw_text or "",
            "extracted_count": doc.extracted_fields_count
        })

    return result

@app.get("/api/uploaded-files")
async def api_get_uploaded_files():
    """Returns list of uploaded operational documents from SQLite history."""
    return database.list_uploaded_files()

@app.get("/api/uploaded-files/{file_id}")
async def api_get_uploaded_file(file_id: str):
    """Returns details and full raw_text of a specific uploaded file."""
    f = database.get_uploaded_file(file_id)
    if not f:
        raise HTTPException(status_code=404, detail="Uploaded file record not found.")
    return f

@app.delete("/api/uploaded-files/{file_id}")
async def api_delete_uploaded_file(file_id: str):
    """Removes a document record from history."""
    ok = database.delete_uploaded_file(file_id)
    return {"success": ok}

@app.delete("/api/uploaded-files")
async def api_clear_uploaded_files():
    """Clears all document history."""
    database.clear_uploaded_files()
    return {"success": True}

class ReparseFileRequest(BaseModel):
    existing_flight: Optional[FlightMaster] = None

@app.post("/api/reparse-file/{file_id}")
async def api_reparse_file(file_id: str, req: ReparseFileRequest = None):
    """Re-parses an uploaded file using its stored raw text and merges into current flight."""
    f_rec = database.get_uploaded_file(file_id)
    if not f_rec:
        raise HTTPException(status_code=404, detail="File record not found.")
    
    raw_text = f_rec.get("raw_text", "")
    filename = f_rec.get("filename", "doc.pdf")
    
    existing = req.existing_flight if req else None
    
    # Ensure filename has text extension so raw_text is read directly as text
    text_filename = filename if filename.endswith((".txt", ".acars", ".ldm", ".cpm", ".mvt")) else f"{filename}.txt"
    res = process_and_merge_documents([(raw_text.encode('utf-8'), text_filename)], existing)
    return res

class ConflictResolutionRequest(BaseModel):
    flight: FlightMaster
    field_name: str
    chosen_value: Any
    resolution_note: str = "Operator Selected"

@app.post("/api/resolve-conflict")
async def api_resolve_conflict(req: ConflictResolutionRequest):
    """Applies operator's selected value for a conflicting field and recalculates messages."""
    updated_flight = resolve_field_conflict(req.flight, req.field_name, req.chosen_value, req.resolution_note)
    msgs = template_engine.generate_all_messages(updated_flight)
    updated_flight.message_mvt = msgs["mvt"]
    updated_flight.message_ldm = msgs["ldm"]
    updated_flight.message_cpm = msgs["cpm"]
    updated_flight.message_ucm = msgs["ucm"]
    val = validate_flight(updated_flight)
    return {
        "flight": updated_flight,
        "messages": msgs,
        "validation": val
    }

@app.post("/api/parse-loadsheet", response_model=LoadsheetParseResponse)
async def api_parse_loadsheet(file: UploadFile = File(...)):
    """Receives a single document (PDF, Image, XLSX, CSV, DOCX) and extracts flight information."""
    contents = await file.read()
    filename = file.filename or "loadsheet.pdf"

    extracted_text, method, error_msg = extract_text_from_file(contents, filename)
    if error_msg:
        return LoadsheetParseResponse(
            success=False,
            filename=filename,
            extracted_text=extracted_text,
            fields={},
            suggested_flight=FlightMaster(source_filename=filename),
            warnings=[error_msg],
            method=method
        )

    parsed = parse_loadsheet_text(extracted_text, filename=filename, method=method)
    if parsed.success:
        database.save_uploaded_file({
            "filename": filename,
            "doc_type": "LOADSHEET",
            "flight_number": parsed.suggested_flight.flight_number or "---",
            "flight_date": parsed.suggested_flight.day_month_formatted or parsed.suggested_flight.flight_date or "---",
            "status": "PARSED",
            "file_size": len(contents),
            "raw_text": extracted_text,
            "extracted_count": len(parsed.fields)
        })
    return parsed

class TextParseRequest(BaseModel):
    raw_text: str
    source_name: str = "Manual ACARS / Paste"

@app.post("/api/parse-text", response_model=LoadsheetParseResponse)
async def api_parse_text(req: TextParseRequest):
    """Parses raw loadsheet text directly pasted from ACARS, email, or terminal."""
    if not req.raw_text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty.")
    parsed = parse_loadsheet_text(req.raw_text, filename=req.source_name, method="pasted_text")
    return parsed

class MessageGenerationResponse(BaseModel):
    flight: FlightMaster
    messages: Dict[str, str]
    validation: ValidationResult
    ake_calculation_info: Dict[str, Any]

@app.post("/api/generate-messages", response_model=MessageGenerationResponse)
async def api_generate_messages(flight: FlightMaster):
    """Generates MVT, LDM, CPM, UCM messages and runs validation checks."""
    avg_bge = compute_baggage_avg_weight(flight.baggage_weight, flight.baggage_pieces)
    calc_info = {
        "avg_baggage_weight": round(avg_bge, 2),
        "total_baggage_weight": flight.baggage_weight,
        "total_baggage_pieces": flight.baggage_pieces,
        "ake_tare_weight": flight.ake_tare_weight,
        "ake_details": []
    }

    for u in flight.ulds:
        if u.position.startswith("5") or u.uld_type == "BULK":
            # Bulk: never calculate AKE piece weight; directly use loadsheet compartment 5 weight
            if flight.compartments and flight.compartments.cp5 is not None and flight.compartments.cp5 > 0:
                u.weight = flight.compartments.cp5
        elif u.baggage_pieces and u.baggage_pieces > 0 and (u.weight == 0 or not u.is_blocked):
            w, detail = compute_ake_weight(u.baggage_pieces, flight.baggage_weight, flight.baggage_pieces, flight.ake_tare_weight)
            u.weight = w
            calc_info["ake_details"].append({"position": u.position, **detail})

    msgs = template_engine.generate_all_messages(flight)
    flight.message_mvt = msgs["mvt"]
    flight.message_ldm = msgs["ldm"]
    flight.message_cpm = msgs["cpm"]
    flight.message_ucm = msgs["ucm"]

    validation = validate_flight(flight)

    return MessageGenerationResponse(
        flight=flight,
        messages=msgs,
        validation=validation,
        ake_calculation_info=calc_info
    )

class AkeCalcRequest(BaseModel):
    pieces: int
    total_baggage_weight: float
    total_baggage_pieces: int
    tare_weight: int = 65

@app.post("/api/calculate-ake")
async def api_calculate_ake(req: AkeCalcRequest):
    """Real-time calculation helper for a single AKE container."""
    weight, details = compute_ake_weight(req.pieces, req.total_baggage_weight, req.total_baggage_pieces, req.tare_weight)
    return {"calculated_weight": weight, "details": details}

@app.get("/api/flights")
async def api_list_flights():
    """List saved flight records."""
    return database.list_flights()

@app.post("/api/flights")
async def api_save_flight(flight: FlightMaster):
    """Save or update a flight record in database."""
    fid = database.save_flight(flight)
    return {"success": True, "flight_id": fid}

@app.get("/api/flights/{flight_id}")
async def api_get_flight(flight_id: str):
    """Retrieve saved flight."""
    flt = database.get_flight(flight_id)
    if not flt:
        raise HTTPException(status_code=404, detail="Flight record not found.")
    return flt

@app.delete("/api/flights/{flight_id}")
async def api_delete_flight(flight_id: str):
    """Delete saved flight."""
    ok = database.delete_flight(flight_id)
    return {"success": ok}

@app.post("/api/flights/{flight_id}/restore")
async def api_restore_flight(flight_id: str):
    """Restore soft-deleted flight."""
    ok = database.restore_flight(flight_id)
    return {"success": ok}

@app.get("/api/samples")
async def api_get_samples():
    """Lists available preloaded sample flight documents."""
    samples = [
        {
            "id": "airasia_x_d7605",
            "name": "AirAsia X — D7605 (LTFJ-WMKK / A330-343 Loadsheet)",
            "file": "airasia_x_d7605.pdf",
            "description": "Widebody A330 loadsheet. 316 Passengers, AKE container distribution and complete LDM/CPM/UCM."
        },
        {
            "id": "airasia_breakup_form_d7605",
            "name": "AirAsia X — Break-Up Form (Handwritten Trip Info)",
            "file": "airasia_breakup_form_d7605.jpg",
            "description": "Handwritten pen form. D7605, SAW-KUL, 338+1 Pax, C:11, Y:327+1, 201 pcs / 3355 kg baggage, 9/131 crew bag."
        },
        {
            "id": "airasia_lir_filled_d7605",
            "name": "AirAsia X — A330 LIR (Handwritten Loading Plan)",
            "file": "airasia_lir_filled_d7605.pdf",
            "description": "Handwritten A330 Loading Instruction Report. 7 AKE/PMC containers + Bulk 52 (7 pcs). Automatic dynamic gross weight formula."
        },
        {
            "id": "sample_bundle_d7605",
            "name": "Full Operational Flight Bundle (D7605: Loadsheet + Break-Up Form + LIR)",
            "file": "bundle",
            "description": "Demonstrates full 3-document auto-fusion: Loadsheet + Handwritten Break-Up Form + Handwritten LIR with automated cross-check reconciliation."
        },
        {
            "id": "kuwait_airways_ku158",
            "name": "Kuwait Airways — KU158 (SAW-KWI / Widebody)",
            "file": "kuwait_airways_ku158.pdf",
            "description": "Standard IATA loadsheet. 236 Pax (32 Business / 204 Economy), 8846kg payload in compartments 3, 4, 5."
        },
        {
            "id": "flynas_556",
            "name": "Flynas — XY556 (LTFJ-OEJN / A320)",
            "file": "flynas_556.pdf",
            "description": "Narrowbody A320 loadsheet. 177 Passengers, 4 compartment load distribution."
        },
        {
            "id": "fly_baghdad_fyc486",
            "name": "Fly Baghdad — FYC486 (Scanned Image PDF)",
            "file": "fly_baghdad_fyc486.pdf",
            "description": "Scanned camera/paper loadsheet. Processed via local Windows Media OCR."
        }
    ]
    return samples

@app.post("/api/samples/load/{sample_id}")
async def api_load_sample(sample_id: str):
    """Loads sample document(s) directly into the system."""
    if sample_id == "sample_bundle_d7605":
        # Load the 3-document flight package
        lds_path = os.path.join(SAMPLE_DIR, "airasia_x_d7605.pdf")
        bf_path = os.path.join(SAMPLE_DIR, "airasia_breakup_form_d7605.jpg")
        lir_path = os.path.join(SAMPLE_DIR, "airasia_lir_filled_d7605.pdf")

        files_to_merge = []
        if os.path.exists(lds_path):
            with open(lds_path, "rb") as f:
                files_to_merge.append((f.read(), "airasia_x_d7605.pdf"))
        if os.path.exists(bf_path):
            with open(bf_path, "rb") as f:
                files_to_merge.append((f.read(), "airasia_breakup_form_d7605.jpg"))
        if os.path.exists(lir_path):
            with open(lir_path, "rb") as f:
                files_to_merge.append((f.read(), "airasia_lir_filled_d7605.pdf"))

        res = process_and_merge_documents(files_to_merge)
        return res

    elif sample_id in ["airasia_breakup_form_d7605", "airasia_lir_filled_d7605"]:
        fname = f"{sample_id}.jpg" if "jpg" in sample_id or "breakup" in sample_id else f"{sample_id}.pdf"
        fpath = os.path.join(SAMPLE_DIR, fname)
        if os.path.exists(fpath):
            with open(fpath, "rb") as f:
                res = process_and_merge_documents([(f.read(), fname)])
                return res

    sample_files = {
        "kuwait_airways_ku158": "kuwait_airways_ku158.pdf",
        "airasia_x_d7605": "airasia_x_d7605.pdf",
        "flynas_556": "flynas_556.pdf",
        "fly_baghdad_fyc486": "fly_baghdad_fyc486.pdf",
        "airasia_breakup_form_d7605": "airasia_breakup_form_d7605.jpg",
        "airasia_lir_filled_d7605": "airasia_lir_filled_d7605.pdf",
        "sample_messages": "sample_messages_d7605.txt"
    }
    filename = sample_files.get(sample_id)
    if not filename:
        raise HTTPException(status_code=404, detail="Sample file not found.")

    path = os.path.join(SAMPLE_DIR, filename)
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="Sample file does not exist.")

    with open(path, "rb") as f:
        content = f.read()

    extracted_text, method, err = extract_text_from_file(content, filename)
    if err:
        raise HTTPException(status_code=500, detail=err)

    parsed = parse_loadsheet_text(extracted_text, filename=filename, method=method)
    return parsed

@app.post("/api/export-messages")
async def api_export_messages(flight: FlightMaster):
    """Exports all 4 operational messages as a single downloadable text file."""
    msgs = template_engine.generate_all_messages(flight)
    sep = "=" * 50
    content = f"""PALANTELEX — THE EYE OF FLIGHT OPS
FLIGHT OPERATIONS MESSAGES
Flight: {flight.flight_number} | Date: {flight.flight_date} | Reg: {flight.aircraft_reg}
Generated: {flight.updated_at}
{sep}

[1] MVT (MOVEMENT MESSAGE)
----------------------------------------
{msgs['mvt']}

{sep}

[2] LDM (LOAD DISTRIBUTION MESSAGE)
----------------------------------------
{msgs['ldm']}

{sep}

[3] CPM (CONTAINER / PALLET DISTRIBUTION MESSAGE)
----------------------------------------
{msgs['cpm']}

{sep}

[4] UCM (ULD CONTROL MESSAGE)
----------------------------------------
{msgs['ucm']}

{sep}
"""
    filename = f"MESSAGES_{flight.flight_number}_{flight.flight_date or 'OPS'}.txt"
    return Response(
        content=content,
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@app.get("/api/settings")
async def api_get_settings():
    """Retrieve application settings without exposing raw secret keys."""
    db_key = database.get_setting("ai_api_key", "")
    has_key = bool(db_key or config.AI_API_KEY)
    return {
        "ake_tare_weight": int(database.get_setting("ake_tare_weight", str(config.DEFAULT_AKE_TARE_WEIGHT))),
        "airline_profile": database.get_setting("airline_profile", config.DEFAULT_AIRLINE_PROFILE),
        "ai_api_key": "",
        "ai_api_key_configured": has_key,
        "profiles": AIRLINE_PROFILES
    }

class SettingsUpdate(BaseModel):
    ake_tare_weight: int = config.DEFAULT_AKE_TARE_WEIGHT
    airline_profile: str = config.DEFAULT_AIRLINE_PROFILE
    ai_api_key: str = ""

@app.post("/api/settings")
async def api_save_settings(settings: SettingsUpdate):
    """Save application settings."""
    database.save_setting("ake_tare_weight", str(settings.ake_tare_weight))
    database.save_setting("airline_profile", settings.airline_profile)
    if settings.ai_api_key:
        database.save_setting("ai_api_key", settings.ai_api_key)
    return {"success": True}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app:app", host=config.HOST, port=config.PORT, reload=True)
