import type { ParseIssue, PositionLoad } from '../types/flight';

/**
 * Hold-row helpers for numbered passenger-aircraft positions (`24L`, `24R`, `24P`, `52`).
 *
 * Physical rule: a row is EITHER two half-width positions (L + R) OR one full-width pallet (P).
 * They can never be loaded at the same time.
 */

export type Side = 'L' | 'R' | 'P' | '';

export const rowOf = (position: string): string => position.toUpperCase().replace(/[LRP]$/, '');
export const sideOf = (position: string): Side => {
  const m = position.toUpperCase().match(/([LRP])$/);
  return (m ? m[1] : '') as Side;
};
/** Hold (compartment) number 1..5 of a numbered position. */
export const holdOf = (position: string): number => Number(position[0]);

const isLoaded = (p: PositionLoad): boolean => p.kind === 'ULD' || p.kind === 'BULK' || p.kind === 'OTHER';

/**
 * Removes the P position of a row when L and/or R of the same row are loaded, and reports it.
 * Idempotent: a second pass finds nothing to do.
 */
export function resolveRowConflicts(positions: PositionLoad[], docId?: string): { positions: PositionLoad[]; issues: ParseIssue[] } {
  const issues: ParseIssue[] = [];
  const rowsWithSides = new Set<string>();
  for (const p of positions) {
    const s = sideOf(p.position);
    if ((s === 'L' || s === 'R') && isLoaded(p)) rowsWithSides.add(rowOf(p.position));
  }
  const out = positions.filter((p) => {
    if (sideOf(p.position) === 'P' && isLoaded(p) && rowsWithSides.has(rowOf(p.position))) {
      issues.push({
        code: 'INTRA_DOCUMENT_MISMATCH',
        severity: 'WARNING',
        message: `Row ${rowOf(p.position)}: ${rowOf(p.position)}L/${rowOf(p.position)}R are loaded, so ${p.position}${p.uld ? ` (${p.uld})` : ''} cannot be loaded at the same time — P entry dropped, check the paper`,
        field: `position ${p.position}`,
        docId,
      });
      return false;
    }
    return true;
  });
  return { positions: out, issues };
}
