/**
 * PalanTelex core domain types.
 *
 * Design rules:
 *  - Every value that reaches the master store carries a `Provenance` (which document,
 *    which page, which raw text, how confident, printed vs. handwritten).
 *  - Parsers never throw on bad input; they return partial data + `ParseIssue`s.
 *  - Nothing in here depends on React / DOM so it can run in Vite, Vitest and Capacitor.
 */

// ───────────────────────────── Documents ─────────────────────────────

export type DocType =
  | 'PAX_LOADSHEET'
  | 'CARGO_WB_MANIFEST'
  | 'CARGO_ONLOAD_CONTROL'
  | 'LIR_LOADING_REPORT'
  | 'TRIP_INFO_BREAKUP'
  | 'EXPORT_MANIFEST'
  | 'DG_MANIFEST'
  | 'UNKNOWN';

export type Dialect =
  | 'AIRASIA_X'
  | 'IATA_STANDARD'
  | 'FEDEX_WB'
  | 'FEDEX_OCS'
  | 'FEDEX_EXPORT'
  | 'FEDEX_DG'
  | 'AIRASIA_LIR'
  | 'AIRASIA_BREAKUP'
  | 'UNKNOWN';

export type AircraftCategory = 'PASSENGER' | 'FREIGHTER';

export interface ClassificationResult {
  docType: DocType;
  dialect: Dialect;
  /** 0..1 – how sure the classifier is. */
  confidence: number;
  /** Signals that fired, for debugging / UI "why was this classified so". */
  matched: string[];
  /** Runner-up, so the UI can offer a manual override when confidence is low. */
  runnerUp?: { docType: DocType; score: number };
}

// ───────────────────────────── Provenance ─────────────────────────────

export interface Provenance {
  docId: string;
  docType: DocType;
  fileName?: string;
  page?: number;
  /** Raw source text the value was read from (kept short). */
  evidence: string;
  /** 0..1 */
  confidence: number;
  /** Value written / corrected by hand on the paper (ground truth rule). */
  handwritten?: boolean;
  /** Computed from other values (e.g. lbs → kg) rather than read verbatim. */
  derived?: boolean;
}

export interface Candidate<T> {
  value: T;
  source: Provenance;
}

// ───────────────────────────── Issues ─────────────────────────────

export type Severity = 'INFO' | 'WARNING' | 'ERROR';

export type IssueCode =
  // guards
  | 'INVALID_REGISTRATION'
  | 'INVALID_FLIGHT_NUMBER'
  | 'INVALID_AIRPORT'
  | 'INVALID_DATE'
  | 'INVALID_AIRCRAFT_TYPE'
  | 'INVALID_POSITION'
  | 'INVALID_ULD'
  | 'REGISTRATION_NOT_FOUND'
  | 'MISSING_FIELD'
  // arithmetic / consistency
  | 'WEIGHT_MATH_MISMATCH'
  | 'LIMIT_EXCEEDED'
  | 'PAX_COUNT_MISMATCH'
  | 'COMPARTMENT_MISMATCH'
  | 'CARGO_TOTAL_MISMATCH'
  | 'DAY_SUFFIX_MISMATCH'
  | 'INTRA_DOCUMENT_MISMATCH'
  | 'INCOMPLETE_DOCUMENT'
  | 'UNIT_CONVERSION'
  // handwriting / vision
  | 'HANDWRITTEN_CORRECTION_APPLIED'
  | 'ORIENTATION_CORRECTED'
  | 'LOW_CONFIDENCE'
  | 'VISION_SCHEMA_ERROR'
  // multi-document
  | 'UNKNOWN_DOCUMENT'
  | 'FLIGHT_MISMATCH'
  | 'FIELD_CONFLICT'
  | 'CROSS_CHECK_MISMATCH'
  | 'COMPLETED_FROM_SECONDARY'
  // message generation
  | 'OCR_CORRECTION'
  | 'ENGINEER_ON_BOARD'
  | 'BAG_EQUATION_MISMATCH'
  | 'MESSAGE_INPUT_MISSING'
  | 'TEMPLATE_ADAPTED';

export interface ParseIssue {
  code: IssueCode;
  severity: Severity;
  message: string;
  field?: string;
  docId?: string;
  /** Raw text / values that triggered the issue. */
  evidence?: string;
}

// ───────────────────────────── Identity ─────────────────────────────

export interface FlightNumber {
  /** IATA (2) or ICAO (3) airline designator; undefined when the document prints only digits (FedEx). */
  carrier?: string;
  /** Digits (+ optional operational suffix letter), no leading zeros. */
  number: string;
  /** `KU158/10`, `4774-09` → 10 / 9 : day of month, NOT part of the flight number. */
  daySuffix?: number;
  /** `(1)` leg marker as printed by FedEx DG manifests. */
  leg?: number;
  /** Canonical display: carrier + number, e.g. `D7605` or `4774`. */
  display: string;
}

export interface IdentityFields {
  flightNumber?: Candidate<FlightNumber>;
  /** ISO yyyy-mm-dd */
  date?: Candidate<string>;
  /** Normalized with hyphen, e.g. `OE-IXK`. */
  registration?: Candidate<string>;
  /** Normalized, e.g. `A330-343`, `B737-800`. */
  aircraftType?: Candidate<string>;
  /** IATA 3-letter */
  origin?: Candidate<string>;
  /** IATA 3-letter */
  destination?: Candidate<string>;
}

export type IdentityKey = keyof IdentityFields;

// ───────────────────────────── Payloads ─────────────────────────────

export interface LoadsheetWeights {
  dow?: number;
  payload?: number;
  zfw?: number;
  zfwMax?: number;
  takeoffFuel?: number;
  tow?: number;
  towMax?: number;
  tripFuel?: number;
  lw?: number;
  lwMax?: number;
  taxiFuel?: number;
  taxiWeight?: number;
  taxiWeightMax?: number;
  underload?: number;
}

export interface PaxCounts {
  adult: number;
  child: number;
  infant: number;
  /** Includes infants (loadsheet "TTL"). */
  total: number;
  /** True when the value was hand-corrected on paper. */
  handwritten?: boolean;
}

export interface LmcEntry {
  dest?: string;
  spec?: string;
  clCpt?: string;
  /** Signed kg. */
  weight: number;
  /** Passenger category the LMC refers to (`-3 ADULT`). */
  paxType?: 'ADULT' | 'CHILD' | 'INFANT';
  /** Signed passenger count change. */
  paxDelta?: number;
  note?: string;
}

export interface HandwrittenOverlay {
  lmc?: LmcEntry[];
  lmcTotal?: number;
  passengers?: Partial<Omit<PaxCounts, 'handwritten'>> & { struckValues?: number[] };
}

export interface PaxLoadsheetData {
  edno?: number;
  checkedBy?: string;
  version?: string;
  cabin?: Record<string, number>;
  crew?: string;
  timeGenerated?: string;
  weights: LoadsheetWeights;
  /** Hold number (1..5) → kg. */
  compartments: Partial<Record<1 | 2 | 3 | 4 | 5, number>>;
  compartmentTotal?: number;
  cabinBagWeight?: number;
  passengers?: PaxCounts;
  /** Value printed on the sheet before any handwritten correction. */
  passengersPrinted?: PaxCounts;
  /** Cabin class split as printed (J/C vs Y). */
  classSplit?: { premium?: number; economy?: number };
  zones?: Record<string, number>;
  baggage?: { weight?: number; pieces?: number };
  eic?: number;
  cargoWeight?: number;
  transit?: number;
  notocRequired?: boolean | null;
  /** Number of engineers on board (e.g. "1 EOB"). In LDM, non-rev deadhead engineer goes to PAD/0/N. */
  engineerOnBoard?: number;
  fuelDensity?: number;
  overlay?: HandwrittenOverlay;
  lmcTotal?: number;
  /** Derived: printed weights + LMC. */
  postLmc?: { zfw?: number; tow?: number; lw?: number };
}

export type DeckKind = 'MAIN' | 'LOWER' | 'HOLD' | 'BULK';
export type UldEntryKind = 'ULD' | 'BULK' | 'VOID' | 'EMPTY' | 'OTHER';

export interface PositionLoad {
  /** `A`, `F3`, `11L`, `43P` … validated against the aircraft profile. */
  position: string;
  deck?: DeckKind;
  kind: UldEntryKind;
  uld?: string;
  /** Slip / asset number for FedEx bulk (BLK000347). */
  bulkSlip?: string;
  weightKg?: number;
  weightLbs?: number;
  /** IATA destination of the ULD (first 3 letters of FedEx `CDGH`). */
  destination?: string;
  /** Raw destination token, e.g. `CDGH`, `MEMNZ`. */
  destinationRaw?: string;
  contentCode?: string;
  /** Hand-written baggage piece count next to the ULD on a LIR (not a "pcs" label!). */
  pieces?: number;
  /** Free remark written next to the position, e.g. `FAK`. */
  remark?: string;
  hasDG?: boolean;
  handwritten?: boolean;
  confidence?: number;
  page?: number;
}

export interface CargoWbData {
  units: 'KG';
  weights: {
    cargoTotal?: number;
    observers?: number;
    bow?: number;
    bowMac?: number;
    melFuel?: number;
    zfw?: number;
    zfwMax?: number;
    takeoffFuel?: number;
    tow?: number;
    towMax?: number;
    taxiFuel?: number;
    ramp?: number;
    rampMax?: number;
    tripFuel?: number;
    lw?: number;
    lwMax?: number;
  };
  cg?: { zfcg?: number; tocg?: number; lcg?: number };
  voids: string[];
  positions: PositionLoad[];
  mainDeckTotal?: number;
  lowerDeckTotal?: number;
  pagesSeen: number[];
  pagesExpected?: number;
  preparedBy?: string;
  printedAt?: string;
}

export interface OcsData {
  units: 'LBS';
  positions: PositionLoad[];
}

export interface ExportManifestData {
  positions: PositionLoad[];
  reportGeneratedAt?: string;
  legNumber?: number;
  /** Day-of-month hint from `4774-9`. */
  dayHint?: number;
}

export interface DgItem {
  accessible?: boolean;
  classDiv: string;
  description: string;
  weightKg: number;
  position?: string;
  asset?: string;
}

export interface EmergencyContact {
  label: string;
  /** As printed, e.g. `(901)397-8040`. NEVER to be used as a registration. */
  number: string;
}

export interface DgData {
  items: DgItem[];
  emergencyContacts: EmergencyContact[];
}

export interface TripInfoData {
  sector?: string;
  zones: Array<{ zone: number; adult: number; child: number; infant: number; total: number }>;
  passengers?: PaxCounts;
  classBreakdown?: { c?: number; y?: number };
  baggage?: { pieces: number; weightKg: number };
  crewBaggage?: { pieces: number; weightKg: number };
  preparedBy?: string;
  aircraftVariant?: string;
}

export interface LirData {
  positions: PositionLoad[];
  preparedBy?: string;
  crossChecked?: boolean;
  /** Free text from the "special instructions" block. */
  specialInstructions?: string;
}

// ───────────────────────────── ParsedDocument ─────────────────────────────

export interface ParsedDocument {
  docId: string;
  fileName: string;
  docType: DocType;
  dialect: Dialect;
  category: AircraftCategory | null;
  classification: ClassificationResult;
  identity: IdentityFields;
  paxLoadsheet?: PaxLoadsheetData;
  cargoWb?: CargoWbData;
  ocs?: OcsData;
  exportManifest?: ExportManifestData;
  dg?: DgData;
  tripInfo?: TripInfoData;
  lir?: LirData;
  issues: ParseIssue[];
}

// ───────────────────────────── Master store ─────────────────────────────

export interface ResolvedField<T> {
  value: T;
  source: Provenance;
  /** Other documents' values that differ from (or confirm) the chosen one. */
  alternatives: Array<{ value: T; source: Provenance; agrees: boolean }>;
  /** True when a hand-written value overrode a printed one. */
  handwrittenOverride?: boolean;
}

export interface MasterFlight {
  category: AircraftCategory | null;
  identity: {
    flightNumber?: ResolvedField<FlightNumber>;
    date?: ResolvedField<string>;
    registration?: ResolvedField<string>;
    aircraftType?: ResolvedField<string>;
    origin?: ResolvedField<string>;
    destination?: ResolvedField<string>;
  };
  passengers?: ResolvedField<PaxCounts>;
  baggage?: ResolvedField<{ pieces?: number; weightKg?: number }>;
  crewBaggage?: ResolvedField<{ pieces: number; weightKg: number }>;
  /** The whole parsed loadsheet payload (zones, EIC, cabin, crew …), needed by the message builders. */
  loadsheet?: ResolvedField<PaxLoadsheetData>;
  /** The whole Trip Info payload (per-zone counts, baggage, crew baggage). */
  tripInfo?: ResolvedField<TripInfoData>;
  compartments?: ResolvedField<PaxLoadsheetData['compartments']>;
  loadsheetWeights?: ResolvedField<LoadsheetWeights>;
  cargoWeights?: ResolvedField<CargoWbData['weights']>;
  positions: PositionLoad[];
  positionsSource?: Provenance;
  dg?: ResolvedField<DgData>;
  /** Documents that belong to this flight. */
  documents: Array<{ docId: string; fileName: string; docType: DocType }>;
  /** Documents refused because they describe a different flight. */
  rejectedDocuments: Array<{ docId: string; fileName: string; docType: DocType; reason: string }>;
  issues: ParseIssue[];
}
