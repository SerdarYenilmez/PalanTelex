import type { DocType } from '../types/flight';

/**
 * AUTHORITATIVE SOURCE MATRIX
 *
 * Each field has an ordered list of document types allowed to provide it. The first entry is the
 * primary authority; later entries may only COMPLETE a missing value or CROSS-CHECK it — they
 * never overwrite a value from an earlier entry (except the explicit hand-written ground-truth
 * rule below).
 *
 * `handwrittenOverridesPrinted`: operations rule — ink on the paper (LMC, struck-and-rewritten
 * counts, the LIR "Loading Report") is ground truth. When a hand-written value from a listed
 * document differs from a printed value from a higher-ranked document, the hand-written one wins
 * and a visible "El yazısı düzeltme uygulandı" warning is raised.
 */
export interface AuthorityRule {
  priority: DocType[];
  handwrittenOverridesPrinted?: boolean;
}

/** Flight identity: Flt, Date, Reg, Type, Routing. Loadsheet / W&B first, everything else secondary. */
export const IDENTITY_RULE: AuthorityRule = {
  priority: [
    'PAX_LOADSHEET',
    'CARGO_WB_MANIFEST',
    'CARGO_ONLOAD_CONTROL',
    'EXPORT_MANIFEST',
    'LIR_LOADING_REPORT',
    'TRIP_INFO_BREAKUP',
    'DG_MANIFEST',
  ],
};

/** Document types that are the primary authority for identity (anything else = secondary completion). */
export const IDENTITY_PRIMARY: DocType[] = ['PAX_LOADSHEET', 'CARGO_WB_MANIFEST'];

export const AUTHORITY = {
  identity: IDENTITY_RULE,
  /** Passenger counts: loadsheet (incl. its handwritten LMC), Trip Info as cross-check / ground-truth. */
  passengers: { priority: ['PAX_LOADSHEET', 'TRIP_INFO_BREAKUP'], handwrittenOverridesPrinted: true },
  /** Checked baggage pieces / kg: Trip Info (break-up form) first. */
  baggage: { priority: ['TRIP_INFO_BREAKUP', 'PAX_LOADSHEET'], handwrittenOverridesPrinted: true },
  crewBaggage: { priority: ['TRIP_INFO_BREAKUP'] },
  /** ULD numbers & positions. */
  positionsPassenger: { priority: ['LIR_LOADING_REPORT'], handwrittenOverridesPrinted: true },
  positionsFreighter: { priority: ['CARGO_WB_MANIFEST', 'EXPORT_MANIFEST', 'CARGO_ONLOAD_CONTROL'] },
  /** ULD destinations. */
  uldDestination: { priority: ['EXPORT_MANIFEST', 'LIR_LOADING_REPORT'] },
  loadsheetWeights: { priority: ['PAX_LOADSHEET'] },
  compartments: { priority: ['PAX_LOADSHEET'] },
  cargoWeights: { priority: ['CARGO_WB_MANIFEST'] },
  dg: { priority: ['DG_MANIFEST'] },
} satisfies Record<string, AuthorityRule>;

export const rank = (rule: AuthorityRule, t: DocType): number => {
  const i = rule.priority.indexOf(t);
  return i === -1 ? Number.POSITIVE_INFINITY : i;
};
