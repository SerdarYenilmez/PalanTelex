"""
Document Classifier for PalanTelex.
Classifies operational documents into:
- LOADSHEET (Flight identity, passenger breakdown, compartment totals, weight limits)
- LOADING_PLAN (ULD/Container distribution, positions, ULD weights and codes)
- TRIP_INFO (Baggage pieces, baggage total weight, crew baggage, off-block/delays, EOB)
- GENERAL_OPS (Other operational messages or manifests)
"""

import re
from typing import Tuple, Dict

LOADSHEET_KEYWORDS = {
    # Strong triggers (weight 4)
    "LOADSHEET": 4, "LOAD SHEET": 4, "WEIGHT AND BALANCE": 4, "EDP LOADSHEET": 4,
    # Aviation loadsheet terms (weight 3)
    "ZERO FUEL": 3, "ZFW": 3, "ZFM": 3, "TAKE OFF WEIGHT": 3, "TAKE OFF MASS": 3,
    "TOW": 3, "TOM": 3, "LANDING WEIGHT": 3, "LANDING MASS": 3, "LAW": 3, "LAM": 3,
    "DRY OPERATING": 3, "DOW": 3, "DOM": 3, "TRAFFIC LOAD": 3, "TOTAL TRAFFIC": 3,
    "LOAD IN COMPARTMENTS": 4, "TRIP FUEL": 3, "MACZFM": 3, "DOI": 2, "UNDERLOAD": 3
}

LOADING_PLAN_KEYWORDS = {
    # Strong triggers (weight 4-5)
    "LOADING INSTRUCTION REPORT": 5, "LOADING INSTRUCTION": 4, "LIR - 330": 5, "LIR-330": 5, "LIR": 4,
    "LOADING PLAN": 4, "LOAD PLAN": 4, "YUKLEME PLANI": 4, "RAMP INSTRUCTION": 4,
    "ULD MANIFEST": 4, "CONTAINER LOAD": 4, "LOWER DECK PLAN": 4, "BTM LOAD": 4,
    # Specific container terms (weight 3)
    "CONTAINER": 3, "AKE": 3, "PMC": 3, "PLA": 3, "PALLET": 3,
    "HOLD 1": 3, "HOLD 2": 3, "HOLD 3": 3, "HOLD 4": 3, "HOLD 5": 3,
    "LOWER DECK": 3, "BULK": 2
}

TRIP_INFO_KEYWORDS = {
    # Strong triggers (weight 4-5)
    "BREAK-UP FORM": 5, "BREAK UP FORM": 5, "BREAK-UP": 4, "AAX/GOP/F/SM": 5,
    "TRIP INFO": 4, "TRIP INFORMATION": 4, "DISPATCH BRIEF": 4, "FLIGHT TRIP LOG": 4,
    "BAGGAGE BREAKDOWN": 4, "BAGGAGE SHEET": 4,
    # Specific trip info terms (weight 3)
    "TOTAL CHECKED BAGGAGE": 4, "CHECKED BAGGAGE": 3, "CLASS BREAKDOWN": 3,
    "BAG PCS": 3, "BAG PIECES": 3, "TOTAL BAGS": 3, "BAGGAGE COUNT": 3,
    "CREW BAG": 4, "CREW BAGGAGE": 4, "D/C BAG": 3, "C/C BAG": 3,
    "EOB": 3, "DOORS CLOSED": 3, "OFF BLOCK": 2, "AIRBORNE": 2
}

def classify_document(raw_text: str, filename: str = "") -> Tuple[str, float, Dict[str, int]]:
    """
    Classifies raw document text and filename into document types.
    Returns (doc_type, confidence, scores).
    """
    upper_text = raw_text.upper()
    upper_fn = filename.upper()

    scores = {
        "LOADSHEET": 0,
        "LOADING_PLAN": 0,
        "TRIP_INFO": 0,
        "GENERAL_OPS": 1 # baseline
    }

    # Filename bonuses
    if any(k in upper_fn for k in ["LOADSHEET", "LOAD_SHEET", "LDS"]):
        scores["LOADSHEET"] += 4
    if any(k in upper_fn for k in ["LOADING_PLAN", "LOAD_PLAN", "YUKLEME", "RAMP_PLAN", "BTM", "LIR"]):
        scores["LOADING_PLAN"] += 5
    if any(k in upper_fn for k in ["TRIP_INFO", "TRIPINFO", "TRIP", "BAG_INFO", "BAGS", "BREAK", "BREAKUP"]):
        scores["TRIP_INFO"] += 5

    # Text keyword checks
    for kw, weight in LOADSHEET_KEYWORDS.items():
        if kw in upper_text:
            scores["LOADSHEET"] += weight

    for kw, weight in LOADING_PLAN_KEYWORDS.items():
        if kw in upper_text:
            scores["LOADING_PLAN"] += weight

    # Look for ULD positions like 11L, 41L, 42R in text (strong indicator for loading plan)
    pos_matches = re.findall(r'\b([1-5][1-4][LR]|[1-5][1-4]P)\b', upper_text)
    if len(pos_matches) >= 2:
        scores["LOADING_PLAN"] += min(8, len(pos_matches) * 2)

    for kw, weight in TRIP_INFO_KEYWORDS.items():
        if kw in upper_text:
            scores["TRIP_INFO"] += weight

    # Robust regex triggers for OCR imperfections & handwriting forms
    # 1. Loading Plan / LIR
    if re.search(r'L[I1!|\W]?R\s*[-–]?\s*330', upper_text) or re.search(r'\bLIR\b', upper_text):
        scores["LOADING_PLAN"] += 8
    if re.search(r'LOAD[A-Z0-9]*\s+INSTRUCT[A-Z0-9]*', upper_text):
        scores["LOADING_PLAN"] += 8
    if re.search(r'INSTRUCT[A-Z0-9]*\s+REPORT', upper_text):
        scores["LOADING_PLAN"] += 8
    if re.search(r'COWA?R[A-Z0-9]*\s*(?:NO|M)?\.?\s*[0-9]', upper_text):
        scores["LOADING_PLAN"] += 4
    if re.search(r'AIRASIA\s*X\s*BERHAD', upper_text):
        if "CPM" in upper_text or "330" in upper_text or "COMPARTMENT" in upper_text or "COWAR" in upper_text:
            scores["LOADING_PLAN"] += 6

    # 2. Trip Info / Break-Up Form
    if re.search(r'BREAK[- ]?UP\s*FORM', upper_text) or re.search(r'POINT\s*A\s*<?>?\s*POINT\s*B', upper_text):
        scores["TRIP_INFO"] += 8
    if re.search(r'AAX/GOP', upper_text):
        scores["TRIP_INFO"] += 8
    if re.search(r'(?:CHECKED\s+BAGGAGE|TOTAL\s+CHECKED|CREW\s+BAGGAGE)', upper_text):
        scores["TRIP_INFO"] += 5

    # 3. Loadsheet
    if re.search(r'AIRASIA\s*X\s*LOADSHEET|LOAD\s*IN\s*COMPARTMENTS|ZERO\s*FUEL\s*WEIGHT', upper_text):
        scores["LOADSHEET"] += 8
    if re.search(r'FROWTO|FROM/TO|FROM\s+TO', upper_text) and re.search(r'LTFJ|WMKK|SAW|KUL', upper_text):
        scores["LOADSHEET"] += 6

    # Determine highest score
    sorted_scores = sorted(scores.items(), key=lambda x: x[1], reverse=True)
    best_type, best_score = sorted_scores[0]
    runner_up_score = sorted_scores[1][1]

    if best_score < 3:
        return "GENERAL_OPS", 0.60, scores

    # Compute normalized confidence
    confidence = min(0.99, max(0.70, (best_score - runner_up_score) / max(1, best_score) * 0.4 + 0.6))
    return best_type, round(confidence, 2), scores
