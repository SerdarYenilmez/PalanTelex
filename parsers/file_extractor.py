"""
File text and structure extraction module for PalanTelex.
Supports:
- Digital & Scanned PDF (automatic pdfplumber + fallback pypdfium2 rasterization & Windows Media OCR)
- Images (JPG, JPEG, PNG, TIFF, WEBP, BMP) with contrast enhancement and deskewing
- Spreadsheets (XLSX, XLS, CSV) with row-column grid preservation
- Word Documents (DOCX) with paragraph and table extraction
- Plain text / ACARS / Telex messages (.txt, .acars, .ldm, .cpm, .mvt)
"""

import os
import io
import csv
import zipfile
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from typing import Tuple, Dict, Any, Optional, List
from PIL import Image

from parsers.image_enhancer import preprocess_image_bytes, enhance_for_ocr, rotate_image, detect_and_orient_image

_ocr_executor = ThreadPoolExecutor(max_workers=2)

def _execute_winocr(img: Image.Image, lang: str = "tr") -> Dict[str, Any]:
    import winocr
    return winocr.recognize_pil_sync(img, lang)

def run_winocr_on_pil(img: Image.Image, lang: str = "tr") -> Tuple[str, Dict[str, Any]]:
    """Runs local Windows Media OCR safely in a worker thread (compatible with asyncio event loops)."""
    try:
        future = _ocr_executor.submit(_execute_winocr, img, lang)
        res = future.result(timeout=30)
        text = res.get("text", "").strip()
        angle = res.get("text_angle", 0.0)
        
        # If skewed/rotated, deskew and re-evaluate
        if angle and abs(angle) > 2.5:
            deskewed_img = rotate_image(img, angle)
            fut2 = _ocr_executor.submit(_execute_winocr, deskewed_img, lang)
            res2 = fut2.result(timeout=30)
            text2 = res2.get("text", "").strip()
            if len(text2) >= len(text):
                return text2, res2

        return text, res
    except Exception as e:
        return "", {"error": str(e)}

def extract_text_from_pdf(file_bytes: bytes, filename: str = "doc.pdf") -> Tuple[str, str, int, Optional[str]]:
    """
    Extracts text from PDF.
    First tries digital text extraction via pdfplumber/pypdf.
    If text layer is empty or sparse (<50 chars per page on average),
    automatically renders PDF pages to high-DPI images with pypdfium2 and runs Windows OCR.
    Returns (extracted_text, method, page_count, error).
    """
    text_content = []
    page_count = 1
    method = "pdfplumber"

    # Step 1: Try digital PDF text extraction
    try:
        import pdfplumber
        with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
            page_count = len(pdf.pages)
            for i, page in enumerate(pdf.pages):
                txt = page.extract_text()
                if txt and txt.strip():
                    text_content.append(f"--- PAGE {i+1} ---\n{txt}")
    except Exception as e:
        # Fallback to pypdf
        try:
            import pypdf
            reader = pypdf.PdfReader(io.BytesIO(file_bytes))
            page_count = len(reader.pages)
            for i, page in enumerate(reader.pages):
                txt = page.extract_text()
                if txt and txt.strip():
                    text_content.append(f"--- PAGE {i+1} ---\n{txt}")
            method = "pypdf"
        except Exception as e2:
            pass

    full_digital_text = "\n\n".join(text_content).strip()
    avg_chars_per_page = len(full_digital_text) / max(1, page_count)

    # If digital text exists and is substantive, use it
    if full_digital_text and avg_chars_per_page >= 60:
        return full_digital_text, method, page_count, None

    # Step 2: Digital text missing or scanned image PDF -> Rasterize with pypdfium2 and run OCR
    try:
        import pypdfium2 as pdfium
        pdf = pdfium.PdfDocument(file_bytes)
        page_count = len(pdf)
        ocr_pages = []

        for p_idx in range(page_count):
            page = pdf[p_idx]
            # Render at 2.5x scale (approx 180-220 DPI) for crisp OCR
            pil_image = page.render(scale=2.5, rotation=0).to_pil()
            enhanced = enhance_for_ocr(pil_image)
            page_text, meta = run_winocr_on_pil(enhanced)
            
            # If text is sparse or document was scanned sideways/upside down, test standard rotations
            if len(page_text.strip()) < 80:
                best_text = page_text
                for rot in [270, 90, 180]:
                    rot_img = page.render(scale=2.5, rotation=rot).to_pil()
                    rot_enh = enhance_for_ocr(rot_img)
                    rot_txt, _ = run_winocr_on_pil(rot_enh)
                    if len(rot_txt.strip()) > len(best_text.strip()):
                        best_text = rot_txt
                        if len(best_text.strip()) > 200:
                            break
                page_text = best_text

            if page_text:
                ocr_pages.append(f"--- PAGE {p_idx+1} [OCR] ---\n{page_text}")

        full_ocr_text = "\n\n".join(ocr_pages).strip()
        if full_ocr_text:
            return full_ocr_text, "pdf_ocr", page_count, None
        else:
            return "", "scanned_pdf_empty", page_count, "Scanned PDF processed, but no readable text detected."
    except Exception as ocr_err:
        return full_digital_text, method, page_count, f"PDF extraction error: {str(ocr_err)}"

def extract_text_from_image(file_bytes: bytes, filename: str) -> Tuple[str, str, int, Optional[str]]:
    """
    Extracts text from images (JPG, PNG, TIFF, WEBP, BMP).
    Preprocesses orientation (detects 0, 90, 180, 270 deg rotation), contrast, and scaling, then runs Windows Media OCR.
    """
    try:
        raw_img = preprocess_image_bytes(file_bytes)
        oriented_img, angle, best_text = detect_and_orient_image(raw_img)
        
        text = best_text
        if not text or len(text.strip()) < 30:
            # Try binarization for faint handwriting/forms
            binary_img = enhance_for_ocr(oriented_img, is_handwritten=True)
            bin_text, meta = run_winocr_on_pil(binary_img)
            if len(bin_text.strip()) > len(text.strip()):
                text = bin_text

        if text:
            return text, "image_ocr", 1, None
        return "", "image_ocr_empty", 1, "Image processed, but no readable text or handwritten characters detected."
    except Exception as e:
        return "", "image_error", 1, f"Failed to process image: {str(e)}"

def extract_text_from_excel(file_bytes: bytes, filename: str) -> Tuple[str, str, int, Optional[str]]:
    """Extracts text and table rows from XLSX, XLS, or CSV."""
    if filename.lower().endswith(".csv"):
        try:
            text_lines = []
            decoded = file_bytes.decode('utf-8', errors='ignore')
            reader = csv.reader(decoded.splitlines())
            for row in reader:
                filtered = [c.strip() for c in row if c and c.strip()]
                if filtered:
                    text_lines.append(" | ".join(filtered))
            return "\n".join(text_lines), "csv", 1, None
        except Exception as e:
            return "", "csv_error", 1, f"CSV read error: {str(e)}"

    try:
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
        text_lines = []
        page_count = len(wb.sheetnames)
        for sheetname in wb.sheetnames:
            sheet = wb[sheetname]
            text_lines.append(f"--- SHEET: {sheetname} ---")
            for row in sheet.iter_rows(values_only=True):
                row_vals = [str(val).strip() for val in row if val is not None and str(val).strip()]
                if row_vals:
                    text_lines.append(" | ".join(row_vals))
        return "\n".join(text_lines), "openpyxl", page_count, None
    except Exception as e:
        return "", "excel_error", 1, f"Excel read error: {str(e)}"

def extract_text_from_docx(file_bytes: bytes, filename: str) -> Tuple[str, str, int, Optional[str]]:
    """
    Extracts text and tables from DOCX files using standard library zipfile and XML parsing.
    Preserves paragraph structure and tabular layout.
    """
    try:
        with zipfile.ZipFile(io.BytesIO(file_bytes), 'r') as zf:
            xml_content = zf.read('word/document.xml')
        
        tree = ET.fromstring(xml_content)
        w_ns = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
        lines = []

        # Find body
        body = tree.find(f'{w_ns}body')
        if body is None:
            return "", "docx_empty", 1, "DOCX body is empty."

        for child in body:
            # Paragraph
            if child.tag == f'{w_ns}p':
                text_pieces = [node.text for node in child.iter(f'{w_ns}t') if node.text]
                p_text = "".join(text_pieces).strip()
                if p_text:
                    lines.append(p_text)
            # Table
            elif child.tag == f'{w_ns}tbl':
                for tr in child.iter(f'{w_ns}tr'):
                    row_cells = []
                    for tc in tr.iter(f'{w_ns}tc'):
                        cell_texts = [node.text for node in tc.iter(f'{w_ns}t') if node.text]
                        cell_str = "".join(cell_texts).strip()
                        if cell_str:
                            row_cells.append(cell_str)
                    if row_cells:
                        lines.append(" | ".join(row_cells))

        full_text = "\n".join(lines).strip()
        if full_text:
            return full_text, "docx", 1, None
        return "", "docx_empty", 1, "DOCX document contains no text."
    except Exception as e:
        return "", "docx_error", 1, f"Failed to extract DOCX: {str(e)}"

def extract_text_from_file(file_bytes: bytes, filename: str, ai_api_key: Optional[str] = None) -> Tuple[str, str, Optional[str]]:
    """
    Main extraction dispatcher.
    Returns (extracted_text, method, error_message).
    Backward-compatible 3-tuple return signature.
    """
    lower = filename.lower()

    if lower.endswith(".pdf"):
        if not file_bytes.startswith(b"%PDF"):
            try:
                decoded = file_bytes.decode('utf-8', errors='ignore')
                if len(decoded.strip()) >= 20:
                    return decoded, "plaintext", None
            except Exception:
                pass
        text, method, pages, err = extract_text_from_pdf(file_bytes, filename)
        return text, method, err

    elif lower.endswith((".jpg", ".jpeg", ".png", ".tiff", ".tif", ".webp", ".bmp")):
        text, method, pages, err = extract_text_from_image(file_bytes, filename)
        return text, method, err

    elif lower.endswith((".xlsx", ".xls", ".csv")):
        text, method, pages, err = extract_text_from_excel(file_bytes, filename)
        return text, method, err

    elif lower.endswith((".docx", ".doc")):
        if lower.endswith(".doc"):
            # Binary .doc is legacy binary format; prompt for .docx or .pdf
            return "", "doc_legacy", "Legacy Word .doc format is not supported. Please save or export as .docx or .pdf."
        text, method, pages, err = extract_text_from_docx(file_bytes, filename)
        return text, method, err

    elif lower.endswith((".txt", ".acars", ".ldm", ".cpm", ".mvt", ".ucm", ".log")):
        try:
            text = file_bytes.decode('utf-8', errors='ignore')
            return text, "plaintext", None
        except Exception as e:
            return "", "error", str(e)

    else:
        return "", "unsupported", f"Unsupported file format: {filename}. Supported formats: PDF, Images (JPG, PNG, TIFF, WEBP, BMP), Spreadsheets (XLSX, CSV), Word (DOCX), Plain Text (ACARS, TXT)."
