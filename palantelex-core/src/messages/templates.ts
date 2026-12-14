import { isAirAsiaCarrier } from '../guards/uldRepair';
import type { TemplateId } from './types';

/**
 * Airline message templates. Only what really differs between airlines lives here; the arithmetic is
 * identical for every template (see loadPlan.ts).
 */

/** One printed line group of the CPM position grid. */
export type GridKind =
  /** Two half-width positions: `-11L/..-11R/..`; switches to `-11P/..` when only the P position is loaded. */
  | 'LR'
  /** One pallet position: `-12P/..` */
  | 'P'
  /** L+R when either is loaded, otherwise a single `-rP/N` line (a row is never L/R and P at once). */
  | 'LR_OR_P'
  /** Bulk hold `-52/..` */
  | 'BULK';

export interface GridRow {
  row: string;
  kind: GridKind;
  /** Written only when something is loaded in it. */
  optional?: boolean;
  /**
   * Row is suppressed when any of these positions are loaded (e.g. 33P shares the physical bay
   * with 34L and 34R on the A330, so when 34 carries AKEs, 33P must never be shown as empty "33P/N").
   */
  suppressIfLoaded?: string[];
}

export interface Template {
  id: TemplateId;
  name: string;
  /**
   * Hold in which the LOADSHEET lumps ALL equipment (EIC: empty AKEs + FAK) regardless of where the
   * ULDs physically sit. AirAsia X prints `CP1/<EIC>`. undefined = equipment counts in its own hold.
   */
  eicBucketHold?: number;
  /** CPM position grid; `FROM_LIR` = derived from the rows the LIR mentions. */
  grid: GridRow[] | 'FROM_LIR';
  /** Registration with hyphen in the LDM (`9M-XXJ`) — MVT/CPM/UCM never use it. */
  ldmRegHyphen: boolean;
  /** Infants written with two digits in the LDM pax triple (`03`). */
  ldmInfantPad2: boolean;
  /** CPM header carries day+month + origin (`D7605/12OCT.9MXXJ.SAW`) instead of day only (`KU158/19.9KAPF`). */
  cpmLongHeader: boolean;
  /** How an empty bulk hold is written. */
  cpmEmptyBulk: 'X' | 'NIL';
  /** Content code of the ULD that carries crew baggage (undefined = same as other baggage). */
  crewBagCode?: string;
  /** Piece count of crew bags is mentioned in the CPM `SI` block. */
  cpmCrewBagSi: boolean;
  mvtPx: 'PLUS' | 'SLASH';
  mvtDelay: 'SLASHED' | 'SPACED';
  /** UCM IN and OUT as two separate messages (AirAsia) or one (Kuwait). */
  ucmSplit: boolean;
  /** Default UCM OUT = every ULD loaded on this flight (Kuwait practice) when nothing was supplied. */
  ucmOutDefaultsToLoad: boolean;
  ucmOutSeparator: '.' | '/';
}

/**
 * AirAsia X CPM grid. Default form per row follows the airline's own CPM: 11, 21-23, 41-43 print L/R when empty;
 * 12, 24, 31-33 print `P/N`. Whatever the default, the row switches to the other form when that is what was
 * loaded (a row is L+R or P, never both). 25, 26 and 34 exist on the A330 LIR form and are written only when loaded.
 */
const AIRASIA_GRID: GridRow[] = [
  { row: '11', kind: 'LR' },
  { row: '12', kind: 'LR_OR_P' },
  { row: '21', kind: 'LR' },
  { row: '22', kind: 'LR' },
  { row: '23', kind: 'LR' },
  { row: '24', kind: 'LR_OR_P' },
  { row: '25', kind: 'LR', optional: true },
  { row: '26', kind: 'LR', optional: true },
  { row: '31', kind: 'LR_OR_P' },
  { row: '32', kind: 'LR_OR_P' },
  { row: '33', kind: 'LR_OR_P', suppressIfLoaded: ['34L', '34R', '34P'] },
  { row: '34', kind: 'LR', optional: true },
  { row: '41', kind: 'LR' },
  { row: '42', kind: 'LR' },
  { row: '43', kind: 'LR' },
  { row: '51', kind: 'BULK' },
  { row: '52', kind: 'BULK' },
  { row: '53', kind: 'BULK' },
];

const KUWAIT_GRID: GridRow[] = [
  { row: '11', kind: 'LR' },
  { row: '12', kind: 'P' },
  { row: '13', kind: 'P' },
  { row: '21', kind: 'P' },
  { row: '22', kind: 'P' },
  { row: '31', kind: 'LR' },
  { row: '32', kind: 'LR' },
  { row: '33', kind: 'LR' },
  { row: '41', kind: 'LR' },
  { row: '42', kind: 'LR' },
  { row: '43', kind: 'LR' },
  { row: '51', kind: 'BULK' },
  { row: '52', kind: 'BULK' },
  { row: '53', kind: 'BULK' },
];

export const TEMPLATES: Record<TemplateId, Template> = {
  AIRASIA_X: {
    id: 'AIRASIA_X',
    name: 'AirAsia X',
    eicBucketHold: 1,
    grid: AIRASIA_GRID,
    ldmRegHyphen: true,
    ldmInfantPad2: true,
    cpmLongHeader: true,
    cpmEmptyBulk: 'X',
    crewBagCode: 'BS',
    cpmCrewBagSi: true,
    mvtPx: 'PLUS',
    mvtDelay: 'SLASHED',
    ucmSplit: true,
    ucmOutDefaultsToLoad: false,
    ucmOutSeparator: '.',
  },
  KUWAIT: {
    id: 'KUWAIT',
    name: 'Kuwait Airways',
    grid: KUWAIT_GRID,
    ldmRegHyphen: false,
    ldmInfantPad2: false,
    cpmLongHeader: false,
    cpmEmptyBulk: 'NIL',
    cpmCrewBagSi: false,
    mvtPx: 'SLASH',
    mvtDelay: 'SPACED',
    ucmSplit: false,
    ucmOutDefaultsToLoad: true,
    ucmOutSeparator: '/',
  },
  GENERIC_IATA: {
    id: 'GENERIC_IATA',
    name: 'Generic IATA (adapted from the AirAsia X layout)',
    grid: 'FROM_LIR',
    ldmRegHyphen: false,
    ldmInfantPad2: false,
    cpmLongHeader: true,
    cpmEmptyBulk: 'X',
    cpmCrewBagSi: true,
    mvtPx: 'PLUS',
    mvtDelay: 'SLASHED',
    ucmSplit: true,
    ucmOutDefaultsToLoad: false,
    ucmOutSeparator: '.',
  },
};

export function chooseTemplate(carrier: string | undefined, forced?: TemplateId): { template: Template; adapted: boolean } {
  if (forced) return { template: TEMPLATES[forced], adapted: forced === 'GENERIC_IATA' };
  const c = (carrier ?? '').toUpperCase();
  if (isAirAsiaCarrier(c)) return { template: TEMPLATES.AIRASIA_X, adapted: false };
  if (c === 'KU') return { template: TEMPLATES.KUWAIT, adapted: false };
  return { template: TEMPLATES.GENERIC_IATA, adapted: true };
}
