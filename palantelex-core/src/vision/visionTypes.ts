import type { HandwrittenOverlay } from '../types/flight';

/**
 * Wire format between a vision model (Claude / Gemini / on-device OCR) and PalanTelex.
 *
 * The model's job is TRANSCRIPTION ONLY: copy what is on the paper, including struck-through
 * values and which number was circled/rewritten as final. It must NOT compute, correct or guess.
 * Semantics (guards, arithmetic, authority, handwritten ground-truth) are applied afterwards by
 * `visionSchema.ts` and the parsers, so a hallucinated value still has to survive the guards.
 */

export type Rotation = 0 | 90 | 180 | 270;

export interface VisionOrientation {
  /** Is the form's printed title readable left-to-right, upright, in this image? */
  upright: boolean;
  /** Clockwise degrees the image must be rotated to become upright. */
  rotationNeededDeg?: Rotation;
  confidence: number;
}

/** A single transcribed text value. `null` = illegible / absent (never invent). */
export interface VField<T> {
  value: T | null;
  confidence: number;
}

/** A handwritten numeric cell. */
export interface HandwrittenCell {
  /** The value that stands after corrections (circled / last written). */
  final: number | null;
  /** Written as "316+3" → plusInfants = 3. */
  plusInfants?: number;
  /** Values that were crossed out in this cell, oldest first. */
  struckValues?: number[];
  circled?: boolean;
  confidence: number;
}

export interface VisionEnvelope {
  docKind: 'TRIP_INFO_BREAKUP' | 'LIR_LOADING_REPORT' | 'PAX_LOADSHEET_OVERLAY';
  /** Printed form title as read, e.g. "Break-Up Form (Point A <> Point B)". Cross-checked by the text classifier. */
  titleText: string;
  orientation: VisionOrientation;
}

export interface TripInfoZoneRow {
  zone: number;
  adult: HandwrittenCell;
  child: HandwrittenCell;
  infant: HandwrittenCell;
  /** Adult + child of the zone (infants written as "+n"). */
  total: HandwrittenCell;
}

export interface TripInfoVisionPayload extends VisionEnvelope {
  docKind: 'TRIP_INFO_BREAKUP';
  flightNumber: VField<string>;
  /** "SAW-KUL" / "SAW_KUL" */
  sector: VField<string>;
  /** DD/MM/YYYY exactly as written */
  date: VField<string>;
  aircraftVariant?: VField<string>;
  zones: TripInfoZoneRow[];
  /** The "TOTAL" row of the printed table (may be stale if LMC happened after it was filled). */
  totalsRow?: { adult: HandwrittenCell; child: HandwrittenCell; infant: HandwrittenCell; total: HandwrittenCell };
  classBreakdown?: { c: HandwrittenCell; y: HandwrittenCell; total: HandwrittenCell };
  baggage: { pieces: HandwrittenCell; weightKg: HandwrittenCell };
  crewBaggage?: { pieces: HandwrittenCell; weightKg: HandwrittenCell };
  preparedBy?: VField<string>;
}

export interface LirEntryVision {
  /** `11L`, `32`, `43P`, `52` … */
  position: string;
  /** ULD = container/pallet written, NIL = "N" (no ULD at position), BULK = bulk load, TEXT = other note */
  entry: 'ULD' | 'NIL' | 'BULK' | 'TEXT';
  uldNumber?: string | null;
  /** Load codes B/C/M/E/… as written next to the ULD */
  contentCode?: string | null;
  destination?: string | null;
  weightKg?: number | null;
  /**
   * Baggage piece count: the small stand-alone handwritten number above / below / beside the ULD
   * number (e.g. 45, 37, 40). The form has NO "pcs" label.
   */
  pieces?: number | null;
  /** Free text written beside the position (e.g. "FAK"). */
  remark?: string | null;
  struck?: boolean;
  confidence: number;
}

export interface LirVisionPayload extends VisionEnvelope {
  docKind: 'LIR_LOADING_REPORT';
  header: {
    flightNumber: VField<string>;
    registration: VField<string>;
    origin: VField<string>;
    destination: VField<string>;
    /** DD/MM/YYYY or DD.MM.YYYY if legible */
    date?: VField<string>;
    preparedBy?: VField<string>;
  };
  /** The lower "Loading Report" (what was actually loaded) — ground truth. */
  loadingReport: LirEntryVision[];
  /**
   * The middle "Loading Plan" grid. Used ONLY to read a ULD number that is illegible in the report;
   * the report is always the authority.
   */
  loadingPlan?: LirEntryVision[];
  crossChecked?: boolean;
  specialInstructions?: string | null;
}

export interface LoadsheetOverlayVisionPayload extends VisionEnvelope {
  docKind: 'PAX_LOADSHEET_OVERLAY';
  /** Hand-written LMC rows. */
  lmc: Array<{
    dest?: string | null;
    spec?: string | null;
    clCpt?: string | null;
    weight: number;
    paxType?: 'ADULT' | 'CHILD' | 'INFANT' | null;
    paxDelta?: number | null;
  }>;
  lmcTotal?: number | null;
  /** Pax figures that were struck out and rewritten on the loadsheet. */
  passengers?: {
    adult?: HandwrittenCell;
    child?: HandwrittenCell;
    infant?: HandwrittenCell;
    total?: HandwrittenCell;
  };
}

export type VisionPayload = TripInfoVisionPayload | LirVisionPayload | LoadsheetOverlayVisionPayload;

export type { HandwrittenOverlay };
