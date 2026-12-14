import { fail, ok, type GuardResult } from './result';

/**
 * Date guard. Every document family prints dates differently, and the formats are ambiguous
 * (`10/09/26` is 9 Oct for FedEx but would be 10 Sep if read as DD/MM). The caller therefore
 * states the format explicitly; there is NO "guess the format" mode on purpose.
 */
export type DateFormat =
  | 'DDMONYYYY' // 12OCT2026
  | 'DDMONYY' //   10OCT26
  | 'DDMON_YYYY' // 27SEP/2026 (AirAsia PDF variant)
  | 'MDY_SLASH' //  10/09/26 or 10/09/2026   (FedEx, US order)
  | 'DMY_SLASH'; // 12/10/2026               (AirAsia break-up form)

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

function toIso(y: number, m: number, d: number): GuardResult<string> {
  if (y < 2000 || y > 2100) return fail('BAD_DATE', `year ${y} out of range`);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return fail('BAD_DATE', `${d}/${m}/${y} is not a real calendar date`);
  }
  return ok(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
}

function year(raw: string): number {
  return raw.length === 2 ? 2000 + Number(raw) : Number(raw);
}

export function parseDate(raw: string | undefined | null, format: DateFormat): GuardResult<string> {
  if (!raw) return fail('EMPTY', 'no value');
  const s = raw.trim().toUpperCase();
  let m: RegExpMatchArray | null;
  switch (format) {
    case 'DDMONYYYY':
      m = s.match(/^(\d{1,2})([A-Z]{3})(\d{4})$/);
      break;
    case 'DDMONYY':
      m = s.match(/^(\d{1,2})([A-Z]{3})(\d{2})$/);
      break;
    case 'DDMON_YYYY':
      m = s.match(/^(\d{1,2})([A-Z]{3})\/(\d{4})$/);
      break;
    case 'MDY_SLASH': {
      const x = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
      if (!x) return fail('BAD_DATE', `"${raw}" is not MM/DD/YY(YY)`);
      return toIso(year(x[3]), Number(x[1]), Number(x[2]));
    }
    case 'DMY_SLASH': {
      const x = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
      if (!x) return fail('BAD_DATE', `"${raw}" is not DD/MM/YY(YY)`);
      return toIso(year(x[3]), Number(x[2]), Number(x[1]));
    }
    default:
      return fail('UNKNOWN_FORMAT', `format ${String(format)}`);
  }
  if (!m) return fail('BAD_DATE', `"${raw}" does not match ${format}`);
  const mon = MONTHS[m[2]];
  if (!mon) return fail('BAD_DATE', `"${m[2]}" is not a month`);
  return toIso(year(m[3]), mon, Number(m[1]));
}

/** `AirAsia X` prints the date glued to the flight (`D7605/12OCT2026`, `D7605/27SEP/2026`). */
export function parseLoadsheetDateToken(raw: string): GuardResult<string> {
  const tries: DateFormat[] = ['DDMONYYYY', 'DDMON_YYYY', 'DDMONYY'];
  for (const f of tries) {
    const r = parseDate(raw, f);
    if (r.ok) return r;
  }
  return fail('BAD_DATE', `"${raw}" is not a loadsheet date`);
}

export function dayOfMonth(iso: string): number {
  return Number(iso.slice(8, 10));
}
