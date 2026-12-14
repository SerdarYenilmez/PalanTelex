/**
 * Shared guard result type + small helpers used by every guard.
 */
export type GuardReason =
  | 'EMPTY'
  | 'PHONE_LIKE'
  | 'NUMERIC_ONLY'
  | 'UNKNOWN_PREFIX'
  | 'BAD_SUFFIX'
  | 'BAD_FORMAT'
  | 'RESERVED_WORD'
  | 'UNKNOWN_AIRPORT'
  | 'BAD_DATE'
  | 'UNKNOWN_FORMAT';

export interface GuardOk<T> {
  ok: true;
  value: T;
}
export interface GuardFail {
  ok: false;
  reason: GuardReason;
  detail: string;
}
export type GuardResult<T> = GuardOk<T> | GuardFail;

export const ok = <T>(value: T): GuardOk<T> => ({ ok: true, value });
export const fail = (reason: GuardReason, detail: string): GuardFail => ({ ok: false, reason, detail });

/**
 * Anything that looks like a telephone number, coordinate or plain numeric run.
 * `397-8040`, `(901)397-8040`, `+90 212 123 45 67`, `41.2753`
 */
export function looksLikePhoneOrNumber(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (/^[+(]?\d[\d\s().-]{5,}$/.test(s)) return true; // digits, spaces, dots, dashes, parens only
  if (/\(\d{3}\)/.test(s)) return true; // (901)
  if (/^\d{3}-\d{4}$/.test(s)) return true;
  if (/^-?\d{1,3}\.\d{3,}$/.test(s)) return true; // coordinate
  return false;
}
