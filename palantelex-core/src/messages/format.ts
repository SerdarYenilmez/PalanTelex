import type { MasterFlight, ParseIssue } from '../types/flight';
import { UNKNOWN_MARK } from './types';

export const pad2 = (n: number): string => String(n).padStart(2, '0');
export const pad4 = (n: number): string => String(n).padStart(4, '0');

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export interface DateParts {
  day: string;
  mon: string;
  year: string;
}

export function dateParts(iso: string | undefined): DateParts | undefined {
  const m = (iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return undefined;
  return { year: m[1], mon: MON[Number(m[2]) - 1], day: m[3] };
}

/** `D7605` etc. — never invents a value. */
export const flightDesignator = (m: MasterFlight): string => m.identity.flightNumber?.value.display ?? UNKNOWN_MARK;
export const dayOf = (m: MasterFlight): string => dateParts(m.identity.date?.value)?.day ?? UNKNOWN_MARK;
export const dayMonOf = (m: MasterFlight): string => {
  const d = dateParts(m.identity.date?.value);
  return d ? `${d.day}${d.mon}` : UNKNOWN_MARK;
};
export const regOf = (m: MasterFlight, hyphen: boolean): string => {
  const r = m.identity.registration?.value;
  if (!r) return UNKNOWN_MARK;
  return hyphen ? r : r.replace(/-/g, '');
};

export const msgIssue = (code: ParseIssue['code'], severity: ParseIssue['severity'], message: string, field?: string): ParseIssue => ({
  code,
  severity,
  message,
  field,
});

/** `D7605/12.9M-XXJ` style identity head. */
export const headerKey = (m: MasterFlight, regHyphen: boolean): string => `${flightDesignator(m)}/${dayOf(m)}.${regOf(m, regHyphen)}`;

export const hhmmOk = (v: string | undefined): v is string => !!v && /^([01]\d|2[0-3])[0-5]\d$/.test(v);
