import { parseUld } from './aircraftType';
import { fail, type GuardResult, ok } from './result';

/**
 * ULD number repair for hand-written / OCR input.
 *
 *  - The digits of a ULD serial are DIGITS: S→5, O→0, B→8 are repaired in the numeric part only
 *    (never in the 3-letter type or the owner suffix).
 *  - AirAsia group ULDs carry the owner code `R7`. When the LIR prints none (`AKE79208`), `R7` is
 *    appended — for AirAsia flights only.
 *
 * Layout by length (after stripping blanks / separators):
 *    8 chars  TTT#####        (no owner code)
 *    9 chars  TTT####OO       (4-digit serial, e.g. AKE6285KU)
 *   10 chars  TTT#####OO      (e.g. AKE79208R7)
 */

export const AIRASIA_CARRIERS: ReadonlySet<string> = new Set(['D7', 'AK', 'FD', 'QZ', 'Z2', 'XJ', 'I5', 'PQ']);
export const isAirAsiaCarrier = (carrier: string | undefined | null): boolean => !!carrier && AIRASIA_CARRIERS.has(carrier.toUpperCase());

const DIGIT_FIX: Readonly<Record<string, string>> = { S: '5', O: '0', B: '8' };

export interface UldRepairOptions {
  /** Append `R7` when the owner code is missing. */
  airAsia?: boolean;
}

export interface UldRepairOk {
  uld: string;
  /** Human-readable list of what was changed (empty = taken verbatim). */
  notes: string[];
}

export function repairUld(raw: string | undefined | null, opts: UldRepairOptions = {}): GuardResult<UldRepairOk> {
  if (!raw || !raw.trim()) return fail('EMPTY', 'no value');
  const cleaned = raw.toUpperCase().replace(/[\s\-_/.]/g, '');
  const layout = cleaned.length === 8 ? [3, 5, 0] : cleaned.length === 9 ? [3, 4, 2] : cleaned.length === 10 ? [3, 5, 2] : null;
  if (!layout) {
    const r = parseUld(cleaned);
    return r.ok ? ok({ uld: r.value, notes: [] }) : r;
  }

  const type = cleaned.slice(0, layout[0]);
  let serial = cleaned.slice(layout[0], layout[0] + layout[1]);
  let owner = cleaned.slice(layout[0] + layout[1]);
  const notes: string[] = [];

  const fixed = serial.replace(/[SOB]/g, (c) => {
    notes.push(`"${c}"→"${DIGIT_FIX[c]}" in serial`);
    return DIGIT_FIX[c];
  });
  serial = fixed;

  if (!owner && opts.airAsia) {
    owner = 'R7';
    notes.push('owner code R7 appended (AirAsia)');
  }

  const r = parseUld(`${type}${serial}${owner}`);
  if (!r.ok) return fail(r.reason, `${r.detail} (read as "${raw}")`);
  return ok({ uld: r.value, notes });
}
