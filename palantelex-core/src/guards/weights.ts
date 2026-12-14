import type { ParseIssue } from '../types/flight';

/**
 * Arithmetic guards. Weights printed by a load control system are internally consistent, so any
 * mismatch means we mis-read a number (or the paper was hand-edited). These checks are the
 * "free checksum" of the parsing pipeline.
 */

const issue = (field: string, message: string, evidence?: string, severity: ParseIssue['severity'] = 'WARNING'): ParseIssue => ({
  code: 'WEIGHT_MATH_MISMATCH',
  severity,
  field,
  message,
  evidence,
});

/** Returns an issue when all inputs are present and the sum differs by more than tolerance. */
export function checkSum(label: string, total: number | undefined, parts: Array<number | undefined>, tolerance = 0): ParseIssue | null {
  if (total === undefined || parts.some((p) => p === undefined)) return null;
  const sum = (parts as number[]).reduce((a, b) => a + b, 0);
  if (Math.abs(sum - total) > tolerance) {
    return issue(label, `${label}: printed ${total} but parts sum to ${sum}`, `${parts.join(' + ')} = ${sum} ≠ ${total}`);
  }
  return null;
}

export function checkDifference(label: string, result: number | undefined, a: number | undefined, b: number | undefined, tolerance = 0): ParseIssue | null {
  if (result === undefined || a === undefined || b === undefined) return null;
  if (Math.abs(a - b - result) > tolerance) {
    return issue(label, `${label}: printed ${result} but ${a} − ${b} = ${a - b}`, `${a} - ${b} ≠ ${result}`);
  }
  return null;
}

export function checkLimit(label: string, value: number | undefined, max: number | undefined): ParseIssue | null {
  if (value === undefined || max === undefined) return null;
  if (value > max) {
    return {
      code: 'LIMIT_EXCEEDED',
      severity: 'ERROR',
      field: label,
      message: `${label} ${value} exceeds maximum ${max}`,
      evidence: `${value} > ${max}`,
    };
  }
  return null;
}

export function compact(issues: Array<ParseIssue | null>): ParseIssue[] {
  return issues.filter((i): i is ParseIssue => i !== null);
}

/** Tolerance for comparing two independently rounded totals (e.g. lbs→kg, bulk slips). */
export function weightTolerance(total: number): number {
  return Math.max(5, Math.round(total * 0.001));
}

export const LBS_TO_KG = 0.45359237;
export const lbsToKg = (lbs: number): number => Math.round(lbs * LBS_TO_KG);
