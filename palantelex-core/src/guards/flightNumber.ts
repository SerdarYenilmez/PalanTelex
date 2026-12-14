import type { FlightNumber } from '../types/flight';
import { fail, ok, type GuardResult } from './result';

/**
 * Flight number guard.
 *
 * Accepted shapes (after upper-casing):
 *   D7605            IATA designator (2 chars, ≥1 letter) + 1-4 digits (+ optional letter)
 *   AXM605 / THY1    ICAO designator (3 letters) + 1-4 digits
 *   KU158/10         + day-of-month suffix (loadsheet "FLIGHT" column)
 *   4774-09(1)       FedEx numeric-only number, day suffix, leg marker
 *
 * Words that appear as loadsheet column headings can never be flight numbers.
 */
export const NON_FLIGHT_WORDS: ReadonlySet<string> = new Set([
  'WEIGHT', 'WT', 'TOTAL', 'LOAD', 'CREW', 'BAGGAGE', 'DATE', 'FLIGHT', 'VERSION', 'TIME', 'FROM', 'TO',
  'EDNO', 'CHECKED', 'APPROVED', 'ZERO', 'FUEL', 'TAKE', 'OFF', 'LANDING', 'TAXI', 'TRIP', 'PAX', 'CABIN',
  'MAX', 'ACTUAL', 'ADJ', 'NOTOC', 'DEST', 'ORIG', 'ORG', 'DEP', 'EQUIP', 'EQP', 'ACFT', 'TAIL', 'LEG',
]);

const KNOWN_CARRIERS: Readonly<Record<string, string>> = {
  D7: 'AirAsia X', AXM: 'AirAsia X',
  FX: 'FedEx Express', FDX: 'FedEx Express',
  KU: 'Kuwait Airways', KAC: 'Kuwait Airways',
  J2: 'Azerbaijan Airlines', AHY: 'Azerbaijan Airlines',
  XY: 'flynas', KNE: 'flynas',
  IF: 'Fly Baghdad', FBA: 'Fly Baghdad',
  TK: 'Turkish Airlines', THY: 'Turkish Airlines',
  PC: 'Pegasus', PGT: 'Pegasus',
};

export function carrierName(code: string | undefined): string | undefined {
  return code ? KNOWN_CARRIERS[code] : undefined;
}

export interface FlightNumberOptions {
  /** Allow digits-only numbers such as FedEx `4774`. */
  allowNumericOnly?: boolean;
  /** Carrier to apply to numeric-only numbers (e.g. from document dialect). */
  fallbackCarrier?: string;
}

export function parseFlightNumber(raw: string | undefined | null, opts: FlightNumberOptions = {}): GuardResult<FlightNumber> {
  if (raw == null) return fail('EMPTY', 'no value');
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return fail('EMPTY', 'no value');
  if (NON_FLIGHT_WORDS.has(s)) return fail('RESERVED_WORD', `"${raw}" is a form heading, not a flight number`);

  // peel off "(1)" leg marker, then "/dd" or "-dd" day suffix
  let body = s;
  let leg: number | undefined;
  const legMatch = body.match(/\((\d{1,2})\)$/);
  if (legMatch) {
    leg = Number(legMatch[1]);
    body = body.slice(0, legMatch.index);
  }
  let daySuffix: number | undefined;
  const dayMatch = body.match(/^(.*?\d[A-Z]?)[/-](\d{1,2})$/);
  if (dayMatch) {
    const d = Number(dayMatch[2]);
    if (d < 1 || d > 31) return fail('BAD_FORMAT', `"${raw}" has an impossible day suffix`);
    daySuffix = d;
    body = dayMatch[1];
  }

  let carrier: string | undefined;
  let number: string | undefined;

  let m = body.match(/^([A-Z]{3})(\d{1,4}[A-Z]?)$/); // ICAO
  if (m) {
    carrier = m[1];
    number = m[2];
  } else if ((m = body.match(/^([A-Z0-9]{2})(\d{1,4}[A-Z]?)$/)) && /[A-Z]/.test(m[1])) {
    // IATA designators are 2 chars with at least one letter
    carrier = m[1];
    number = m[2];
  } else if (/^\d{1,4}[A-Z]?$/.test(body)) {
    if (!opts.allowNumericOnly) return fail('NUMERIC_ONLY', `"${raw}" has no airline designator`);
    number = body;
    carrier = opts.fallbackCarrier;
  } else {
    return fail('BAD_FORMAT', `"${raw}" is not <airline code><number>`);
  }

  const normalizedNumber = number.replace(/^0+(?=\d)/, '');
  const value: FlightNumber = {
    carrier,
    number: normalizedNumber,
    daySuffix,
    leg,
    display: `${carrier ?? ''}${normalizedNumber}`,
  };
  return ok(value);
}

/** Two flight numbers refer to the same flight if numbers match and carriers match (when both known). */
export function sameFlightNumber(a: FlightNumber, b: FlightNumber): boolean {
  if (a.number !== b.number) return false;
  if (a.carrier && b.carrier && a.carrier !== b.carrier) {
    // IATA vs ICAO of the same airline (D7 vs AXM, FX vs FDX)
    const na = carrierName(a.carrier);
    const nb = carrierName(b.carrier);
    return !!na && na === nb;
  }
  return true;
}
