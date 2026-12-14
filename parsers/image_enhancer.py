"""
Image enhancement and pre-processing pipeline for OCR and handwriting recognition.
Handles mobile phone camera photos, skewed angles, shadows, low-contrast scans,
and prepares documents for high-accuracy local OCR via Windows Media OCR.
"""

import io
from typing import Optional, Tuple
from PIL import Image, ImageOps, ImageEnhance, ImageFilter

def preprocess_image_bytes(image_bytes: bytes) -> Image.Image:
    """Safely loads image bytes and applies baseline orientation and normalization."""
    img = Image.open(io.BytesIO(image_bytes))
    
    # Handle EXIF auto-rotation (common for phone camera photos)
    try:
        img = ImageOps.exif_transpose(img)
    except Exception:
        pass

    # Ensure RGB or L mode (convert RGBA / Palette)
    if img.mode in ('RGBA', 'LA'):
        background = Image.new('RGB', img.size, (255, 255, 255))
        background.paste(img, mask=img.split()[-1])
        img = background
    elif img.mode != 'RGB':
        img = img.convert('RGB')

    return img

def enhance_for_ocr(img: Image.Image, is_handwritten: bool = False) -> Image.Image:
    """
    Applies multi-stage image enhancement:
    1. Upscaling for low-resolution/small images (<1600px width)
    2. Shadow removal and dynamic range expansion (autocontrast)
    3. Contrast boosting for printed and handwritten text strokes
    4. Edge sharpening
    """
    # 1. Upscale if image is small/low-res to give OCR high-DPI character definition
    w, h = img.size
    if w < 1600 or h < 1600:
        scale_factor = max(1.5, min(3.0, 2000.0 / max(w, h)))
        new_w = int(w * scale_factor)
        new_h = int(h * scale_factor)
        img = img.resize((new_w, new_h), Image.Resampling.BICUBIC)

    # 2. Dynamic range expansion (autocontrast with 1% cutoff to strip ambient shadows)
    try:
        img = ImageOps.autocontrast(img, cutoff=1)
    except Exception:
        pass

    # 3. Contrast enhancement
    contrast_multiplier = 1.6 if is_handwritten else 1.4
    contrast_enhancer = ImageEnhance.Contrast(img)
    img = contrast_enhancer.enhance(contrast_multiplier)

    # 4. Sharpness enhancement
    sharpness_enhancer = ImageEnhance.Sharpness(img)
    img = sharpness_enhancer.enhance(1.3)

    return img

def rotate_image(img: Image.Image, angle: float) -> Image.Image:
    """Rotates image by specified angle with white background fill."""
    if abs(angle) < 0.5:
        return img
    return img.rotate(-angle, expand=True, fillcolor=(255, 255, 255), resample=Image.Resampling.BICUBIC)

def binarize_for_handwriting(img: Image.Image, threshold: int = 140) -> Image.Image:
    """Converts image to high-contrast monochrome for faint pencil / pen handwriting."""
    gray = img.convert('L')
    table = [0 if i < threshold else 255 for i in range(256)]
    return gray.point(table, '1').convert('RGB')

def detect_and_orient_image(raw_img: Image.Image) -> Tuple[Image.Image, float, str]:
    """
    Evaluates document orientation angles (0, 270, 90, 180) to detect landscape forms
    uploaded in portrait orientation or sideways phone photos (e.g. LIR tables).
    Scores by OCR text length and aviation document keywords.
    Returns (oriented_image, best_angle, best_text).
    """
    from parsers.file_extractor import run_winocr_on_pil
    
    # Priority order: 0 deg first. If portrait, 270 (90 deg CCW) converts to landscape.
    candidates = [0, 270, 90, 180]
    best_ang = 0.0
    best_score = -1
    best_txt = ""
    best_img = raw_img

    keywords = [
        "LOADING", "INSTRUCTION", "REPORT", "LIR", "LOADSHEET", "AIRASIA",
        "BREAK-UP", "TRIP", "COMPARTMENT", "WEIGHT", "PAX", "ZFW", "A330"
    ]

    for ang in candidates:
        rot = rotate_image(raw_img, ang)
        enh = enhance_for_ocr(rot)
        txt, _ = run_winocr_on_pil(enh)
        
        kw_hits = sum(50 for kw in keywords if kw in txt.upper())
        score = len(txt.strip()) + kw_hits
        if score > best_score:
            best_score = score
            best_ang = float(ang)
            best_txt = txt
            best_img = rot
        if kw_hits >= 150: # Strong document header confirmed
            break

    return best_img, best_ang, best_txt
