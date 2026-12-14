import { fail, looksLikePhoneOrNumber, ok, type GuardResult } from './result';

/**
 * Aircraft registration guard.
 *
 * Why the naive `^[A-Z0-9]{1,3}-[A-Z0-9]{1,5}$` is NOT enough:
 *   `397-8040` matches it (3 chars - 4 chars). That is exactly the FedEx GOC emergency phone
 *   number `(901)397-8040` that once ended up in the Tail field.
 *
 * Therefore a registration is accepted only if ALL of these hold:
 *   1. it is not phone / coordinate / numeric-looking,
 *   2. its nationality prefix is on the ITU civil-aviation whitelist,
 *   3. its suffix obeys the prefix family rule (letters, with at least one letter unless the
 *      prefix is a known numeric-suffix state such as RA-/B-/HL-/JA-).
 *   Callers must additionally only feed labelled fields (TAIL, TAIL NO, ACFT, A/C REG) into it.
 */

/** ITU nationality marks (civil aircraft). 1-3 characters, hyphenated form. */
const PREFIXES: ReadonlySet<string> = new Set([
  // single letter
  'B', 'C', 'D', 'F', 'G', 'I', 'M',
  // letters
  'A2', 'A3', 'A4O', 'A5', 'A6', 'A7', 'A8', 'A9C', 'AP', 'BK', 'CC', 'CN', 'CP', 'CS', 'CU', 'CX',
  'D2', 'D4', 'D6', 'DQ', 'E3', 'E5', 'E7', 'EC', 'EI', 'EJ', 'EK', 'EP', 'ER', 'ES', 'ET', 'EW', 'EX', 'EY', 'EZ',
  'H4', 'HA', 'HB', 'HC', 'HH', 'HI', 'HK', 'HL', 'HP', 'HR', 'HS', 'HZ',
  'J2', 'J3', 'J5', 'J6', 'J7', 'J8', 'JA', 'JU', 'JY',
  'LN', 'LV', 'LX', 'LY', 'LZ',
  'OB', 'OD', 'OE', 'OH', 'OK', 'OM', 'OO', 'OY',
  'P2', 'P4', 'PH', 'PJ', 'PK', 'PP', 'PR', 'PT', 'PU', 'PZ',
  'RA', 'RDPL', 'RP', 'S2', 'S5', 'S7', 'S9', 'SE', 'SP', 'SU', 'SX',
  'T2', 'T3', 'T7', 'T8', 'TC', 'TF', 'TG', 'TI', 'TJ', 'TL', 'TN', 'TR', 'TS', 'TT', 'TU', 'TY', 'TZ',
  'UK', 'UN', 'UP', 'UR', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'VH', 'VN', 'VP', 'VQ', 'VR', 'VT',
  'XA', 'XB', 'XC', 'XT', 'XU', 'XY', 'YA', 'YI', 'YJ', 'YK', 'YL', 'YN', 'YR', 'YS', 'YU', 'YV',
  'Z3', 'ZA', 'ZK', 'ZP', 'ZS', 'Z', 'ZT', 'ZU',
  // digit-led
  '3A', '3B', '3C', '3D', '3X', '4K', '4L', '4O', '4R', '4X',
  '5A', '5B', '5H', '5N', '5R', '5T', '5U', '5V', '5W', '5X', '5Y',
  '6O', '6V', '6Y', '7O', '7P', '7Q', '7T', '8P', '8Q', '8R',
  '9A', '9G', '9H', '9J', '9K', '9L', '9M', '9N', '9Q', '9U', '9V', '9XR', '9Y',
]);

/** Prefixes whose registrations legitimately carry digits as the whole suffix (RA-73008, B-6075, HL7612). */
const NUMERIC_SUFFIX_PREFIXES: ReadonlySet<string> = new Set([
  'B', 'RA', 'HL', 'JA', 'EW', 'EX', 'EY', 'EK', 'ER', 'UK', 'UP', 'UR', 'YL',
]);

const SORTED_PREFIXES = [...PREFIXES].sort((a, b) => b.length - a.length);

function suffixOk(prefix: string, suffix: string): boolean {
  if (!/^[A-Z0-9]{2,5}$/.test(suffix)) return false;
  const hasLetter = /[A-Z]/.test(suffix);
  if (hasLetter) return true;
  return NUMERIC_SUFFIX_PREFIXES.has(prefix);
}

export interface RegistrationOptions {
  /**
   * Accept compact forms without hyphen (`OEIXK`, `9MXXU`) as used in MVT/LDM headers.
   * Default false: printed loadsheets always carry the hyphen, so a hyphen-less token is suspect.
   */
  allowHyphenless?: boolean;
}

export function parseRegistration(raw: string | undefined | null, opts: RegistrationOptions = {}): GuardResult<string> {
  if (raw == null) return fail('EMPTY', 'no value');
  let s = raw
    .toUpperCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-') // typographic dashes → '-'
    .replace(/[\s,;:.]+$/g, '')
    .replace(/^[\s,;:.]+/g, '')
    .replace(/\s+/g, '');
  if (!s) return fail('EMPTY', 'no value');

  if (looksLikePhoneOrNumber(s)) return fail('PHONE_LIKE', `"${raw}" looks like a phone number / coordinate, not a registration`);
  if (/^[\d-]+$/.test(s)) return fail('NUMERIC_ONLY', `"${raw}" is purely numeric`);

  // US N-numbers: no hyphen, N + digits (+ up to 2 letters)
  if (/^N[1-9]\d{0,4}[A-Z]{0,2}$/.test(s) && s.length >= 3 && s.length <= 6) return ok(s);

  if (s.includes('-')) {
    const idx = s.indexOf('-');
    const prefix = s.slice(0, idx);
    const suffix = s.slice(idx + 1);
    if (!PREFIXES.has(prefix)) return fail('UNKNOWN_PREFIX', `"${prefix}" is not an ITU nationality prefix`);
    if (!suffixOk(prefix, suffix)) return fail('BAD_SUFFIX', `"${suffix}" is not a valid ${prefix}- suffix`);
    return ok(`${prefix}-${suffix}`);
  }

  if (opts.allowHyphenless) {
    for (const prefix of SORTED_PREFIXES) {
      if (s.startsWith(prefix) && suffixOk(prefix, s.slice(prefix.length))) {
        return ok(`${prefix}-${s.slice(prefix.length)}`);
      }
    }
  }
  return fail('BAD_FORMAT', `"${raw}" is not a recognised registration format`);
}

export function isValidRegistration(raw: string | undefined | null, opts?: RegistrationOptions): boolean {
  return parseRegistration(raw, opts).ok;
}

/** Exposed for tests / UI hints. */
export const REGISTRATION_PREFIXES = PREFIXES;
