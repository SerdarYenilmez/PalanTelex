"""
SQLite Database module for flight operations, message persistence, uploaded documents history, and settings.
Stores flight records, generated messages, audit timestamps, and system configurations.
"""

import sqlite3
import json
import os
from contextlib import contextmanager
from typing import List, Optional, Dict, Any
from datetime import datetime
from models import FlightMaster
import config

DB_PATH = config.get_db_path()

@contextmanager
def get_db():
    """Provides a managed SQLite connection that automatically commits and closes."""
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()

def init_db():
    with get_db() as conn:
        cursor = conn.cursor()
        # Flights table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS flights (
                id TEXT PRIMARY KEY,
                flight_number TEXT,
                flight_date TEXT,
                aircraft_reg TEXT,
                dep_airport TEXT,
                arr_airport TEXT,
                created_at TEXT,
                updated_at TEXT,
                is_deleted INTEGER DEFAULT 0,
                data_json TEXT
            )
        """)
        # Settings table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT
            )
        """)
        # Uploaded Documents History table
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS uploaded_files (
                id TEXT PRIMARY KEY,
                filename TEXT,
                doc_type TEXT,
                flight_number TEXT,
                flight_date TEXT,
                status TEXT,
                file_size INTEGER,
                raw_text TEXT,
                extracted_count INTEGER,
                uploaded_at TEXT
            )
        """)

def save_flight(flight: FlightMaster) -> str:
    """Saves or updates a flight record in SQLite."""
    import uuid
    if not flight.id:
        flight.id = str(uuid.uuid4())[:8].upper()

    flight.updated_at = datetime.now().isoformat()
    data_json = flight.model_dump_json()

    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT OR REPLACE INTO flights (
                id, flight_number, flight_date, aircraft_reg,
                dep_airport, arr_airport, created_at, updated_at, is_deleted, data_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        """, (
            flight.id,
            flight.flight_number,
            flight.flight_date,
            flight.aircraft_reg,
            flight.dep_airport_iata or flight.dep_airport_icao,
            flight.arr_airport_iata or flight.arr_airport_icao,
            flight.created_at,
            flight.updated_at,
            data_json
        ))
    return flight.id

def get_flight(flight_id: str) -> Optional[FlightMaster]:
    """Retrieves a single flight by ID."""
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT data_json FROM flights WHERE id = ? AND is_deleted = 0", (flight_id,))
        row = cursor.fetchone()
        if row:
            data = json.loads(row[0])
            return FlightMaster(**data)
    return None

def list_flights(include_deleted: bool = False) -> List[Dict[str, Any]]:
    """Returns list of all saved flights with summary metadata."""
    init_db()
    with get_db() as conn:
        cursor = conn.cursor()
        sql = "SELECT id, flight_number, flight_date, aircraft_reg, dep_airport, arr_airport, updated_at, is_deleted FROM flights"
        if not include_deleted:
            sql += " WHERE is_deleted = 0"
        sql += " ORDER BY updated_at DESC"
        cursor.execute(sql)
        rows = cursor.fetchall()
        results = []
        for r in rows:
            results.append({
                "id": r[0],
                "flight_number": r[1] or "---",
                "flight_date": r[2] or "---",
                "aircraft_reg": r[3] or "---",
                "route": f"{r[4] or ''} - {r[5] or ''}",
                "updated_at": r[6],
                "is_deleted": bool(r[7])
            })
        return results

def delete_flight(flight_id: str, soft_delete: bool = True) -> bool:
    """Soft deletes or permanently removes a flight."""
    with get_db() as conn:
        cursor = conn.cursor()
        if soft_delete:
            cursor.execute("UPDATE flights SET is_deleted = 1, updated_at = ? WHERE id = ?", (datetime.now().isoformat(), flight_id))
        else:
            cursor.execute("DELETE FROM flights WHERE id = ?", (flight_id,))
        return cursor.rowcount > 0

def restore_flight(flight_id: str) -> bool:
    """Restores a soft-deleted flight."""
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("UPDATE flights SET is_deleted = 0, updated_at = ? WHERE id = ?", (datetime.now().isoformat(), flight_id))
        return cursor.rowcount > 0

def get_setting(key: str, default: str = "") -> str:
    init_db()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT value FROM settings WHERE key = ?", (key,))
        row = cursor.fetchone()
        return row[0] if row else default

def save_setting(key: str, value: str):
    init_db()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (key, value))

# --- Uploaded Documents History Methods ---

def save_uploaded_file(file_info: Dict[str, Any]) -> str:
    """Saves or updates an uploaded file history record."""
    init_db()
    import uuid
    file_id = file_info.get("id") or str(uuid.uuid4())[:8].upper()
    now_iso = file_info.get("uploaded_at") or datetime.now().isoformat()
    
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT OR REPLACE INTO uploaded_files (
                id, filename, doc_type, flight_number, flight_date,
                status, file_size, raw_text, extracted_count, uploaded_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            file_id,
            file_info.get("filename", "document"),
            file_info.get("doc_type", "UNKNOWN"),
            file_info.get("flight_number", ""),
            file_info.get("flight_date", ""),
            file_info.get("status", "PARSED"),
            file_info.get("file_size", 0),
            file_info.get("raw_text", ""),
            file_info.get("extracted_count", 0),
            now_iso
        ))
    return file_id

def list_uploaded_files() -> List[Dict[str, Any]]:
    """Returns list of uploaded operational documents sorted by upload time desc."""
    init_db()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, filename, doc_type, flight_number, flight_date,
                   status, file_size, extracted_count, uploaded_at
            FROM uploaded_files
            ORDER BY uploaded_at DESC
        """)
        rows = cursor.fetchall()
        results = []
        for r in rows:
            results.append({
                "id": r[0],
                "filename": r[1],
                "doc_type": r[2],
                "flight_number": r[3] or "---",
                "flight_date": r[4] or "---",
                "status": r[5],
                "file_size": r[6],
                "extracted_count": r[7],
                "uploaded_at": r[8]
            })
        return results

def get_uploaded_file(file_id: str) -> Optional[Dict[str, Any]]:
    """Retrieves single uploaded file record including raw_text."""
    init_db()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, filename, doc_type, flight_number, flight_date,
                   status, file_size, raw_text, extracted_count, uploaded_at
            FROM uploaded_files
            WHERE id = ?
        """, (file_id,))
        row = cursor.fetchone()
        if row:
            return {
                "id": row[0],
                "filename": row[1],
                "doc_type": row[2],
                "flight_number": row[3],
                "flight_date": row[4],
                "status": row[5],
                "file_size": row[6],
                "raw_text": row[7],
                "extracted_count": row[8],
                "uploaded_at": row[9]
            }
    return None

def delete_uploaded_file(file_id: str) -> bool:
    """Removes an uploaded file record from history."""
    init_db()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM uploaded_files WHERE id = ?", (file_id,))
        return cursor.rowcount > 0

def clear_uploaded_files() -> bool:
    """Clears all uploaded file history records."""
    init_db()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM uploaded_files")
        return True
