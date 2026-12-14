import { fail, ok, type GuardResult } from './result';

/**
 * Aircraft type / ULD number guards.
 */

const TYPE_PATTERNS: RegExp[] = [
  /^A(2\d{2}|3\d{2}|220)(-\d{2,3}N?)?$/, // A320, A330-343, A321-251NX style
  /^B?(7\d{2})(-\d{2,3}[A-Z]{0,2})?$/, // B737-800, 737-800, B777-300ER, B787
  /^(E1\d{2}|E2\d{2}|E19\d|E17\d)(-?[A-Z0-9]{0,3})?$/,
  /^(ATR\d{2}|AT[47]\d|CRJ\d{1,3}|DH8[A-D]|MD\d{2}|SF34|F\d{2,3}|B3[89]M|A20N|A21N|A333|A332|A359|A35K)$/,
];

/**
 * Returns a canonical type: `737-800` → `B737-800`, `B737-800` stays, `A330-343` stays.
 */
export function parseAircraftType(raw: string | undefined | null): GuardResult<string> {
  if (!raw) return fail('EMPTY', 'no value');
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!TYPE_PATTERNS.some((re) => re.test(s))) return fail('BAD_FORMAT', `"${raw}" is not a recognised aircraft type`);
  if (/^7\d{2}/.test(s)) return ok(`B${s}`);
  return ok(s);
}

/**
 * ULD identification: 3-letter type + 4-5 digit serial + 2-char owner/operator code.
 *   AKE79208R7 (AirAsia X), PAG28781FX (FedEx), SAA32054FX, AAA10582FX, AKE62957FX
 */
const ULD_RE = /^[A-Z]{3}\d{4,5}[A-Z0-9]{2}$/;
/** FedEx belly bulk closeout slip: BLK000347 */
const BULK_SLIP_RE = /^BLK\d{6}$/;

export function parseUld(raw: string | undefined | null): GuardResult<string> {
  if (!raw) return fail('EMPTY', 'no value');
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (BULK_SLIP_RE.test(s)) return fail('BAD_FORMAT', `"${raw}" is a bulk closeout slip, not a ULD`);
  if (!ULD_RE.test(s)) return fail('BAD_FORMAT', `"${raw}" is not a ULD number`);
  return ok(s);
}

export function isBulkSlip(raw: string): boolean {
  return BULK_SLIP_RE.test(raw.trim().toUpperCase());
}

export function isUld(raw: string): boolean {
  const s = raw.trim().toUpperCase();
  return ULD_RE.test(s) && !BULK_SLIP_RE.test(s);
}
