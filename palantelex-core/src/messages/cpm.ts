import { rowOf } from '../guards/positionRows';
import type { MasterFlight, ParseIssue } from '../types/flight';
import { dayMonOf, dayOf, flightDesignator, msgIssue, pad2, regOf } from './format';
import type { LoadPlan, PlanEntry } from './loadPlan';
import type { GridRow, Template } from './templates';
import { UNKNOWN_MARK } from './types';

const num = (e: PlanEntry): string => (e.weightKg === undefined ? UNKNOWN_MARK : String(e.weightKg));
const dest = (e: PlanEntry): string => e.dest ?? UNKNOWN_MARK;

/** `AKE21501R7/KUL/350/E.FAK` — bulk: `KUL/20/B` */
export const entryText = (e: PlanEntry): string => (e.kind === 'BULK' ? `${dest(e)}/${num(e)}/${e.code}` : `${e.uld}/${dest(e)}/${num(e)}/${e.code}`);

function gridFromLir(plan: LoadPlan): GridRow[] {
  const rows = new Set<string>();
  for (const e of plan.entries) rows.add(rowOf(e.position));
  for (const n of plan.nil) rows.add(rowOf(n));
  return [...rows]
    .sort((a, b) => Number(a) - Number(b))
    .map((row) => ({ row, kind: row.startsWith('5') ? ('BULK' as const) : ('LR_OR_P' as const) }));
}

export interface CpmResult {
  text: string;
  issues: ParseIssue[];
}

export function buildCpm(master: MasterFlight, tpl: Template, plan: LoadPlan): CpmResult | null {
  if (!plan.available) return null;
  const issues: ParseIssue[] = [];
  const byPos = new Map(plan.entries.map((e) => [e.position, e] as const));
  const nilSet = new Set(plan.nil);
  const used = new Set<string>();
  const unmentionedRows: string[] = [];

  const take = (position: string): PlanEntry | undefined => {
    const e = byPos.get(position);
    if (e) used.add(position);
    return e;
  };
  const mentioned = (row: string, sides: string[]): boolean => sides.some((s) => byPos.has(`${row}${s}`) || nilSet.has(`${row}${s}`));

  const grid = tpl.grid === 'FROM_LIR' ? gridFromLir(plan) : tpl.grid;
  const body: string[] = [];

  for (const g of grid) {
    const { row } = g;
    if (g.suppressIfLoaded && g.suppressIfLoaded.some((pos) => byPos.has(pos))) {
      continue;
    }
    const lr = (): string => {
      const l = take(`${row}L`);
      const r = take(`${row}R`);
      return `-${row}L/${l ? entryText(l) : 'N'}-${row}R/${r ? entryText(r) : 'N'}`;
    };
    const p = (): string => {
      const e = take(`${row}P`);
      return `-${row}P/${e ? entryText(e) : 'N'}`;
    };
    const hasL = byPos.has(`${row}L`);
    const hasR = byPos.has(`${row}R`);
    const hasP = byPos.has(`${row}P`);
    if (g.optional && !hasL && !hasR && !hasP) continue;
    switch (g.kind) {
      case 'LR':
        if (!mentioned(row, ['L', 'R', 'P'])) unmentionedRows.push(row);
        // default form is L/R; a pallet loaded on its own switches the row to the P form
        body.push(!hasL && !hasR && hasP ? p() : lr());
        break;
      case 'P':
        if (!mentioned(row, ['L', 'R', 'P'])) unmentionedRows.push(row);
        body.push(hasL || hasR ? lr() : p());
        break;
      case 'LR_OR_P':
        if (!mentioned(row, ['L', 'R', 'P'])) unmentionedRows.push(row);
        // a row is L+R or P, never both: P is only written when neither L nor R carries a load
        body.push(hasL || hasR ? lr() : p());
        break;
      case 'BULK': {
        if (!mentioned(row, [''])) unmentionedRows.push(row);
        const e = take(row);
        body.push(e ? `-${row}/${entryText(e)}` : tpl.cpmEmptyBulk === 'X' ? `-${row}/X` : `-${row}.NIL`);
        break;
      }
    }
  }

  // anything the template grid cannot express must not be lost silently
  for (const e of plan.entries) {
    if (used.has(e.position)) continue;
    body.push(`-${e.position}/${entryText(e)}`);
    issues.push(msgIssue('TEMPLATE_ADAPTED', 'WARNING', `Pozisyon ${e.position} (${e.uld ?? 'bulk'}) ${tpl.name} CPM şablonunda yok — satır sona eklendi, kontrol edin`, `position ${e.position}`));
  }
  if (unmentionedRows.length) {
    issues.push(msgIssue('COMPLETED_FROM_SECONDARY', 'INFO', `LIR'da hiç belirtilmeyen pozisyonlar boş (N) yazıldı: ${unmentionedRows.join(', ')}`, 'positions'));
  }

  const head = tpl.cpmLongHeader
    ? `${flightDesignator(master)}/${dayMonOf(master)}.${regOf(master, false)}.${master.identity.origin?.value ?? UNKNOWN_MARK}`
    : `${flightDesignator(master)}/${dayOf(master)}.${regOf(master, false)}`;

  const lines = ['CPM', head, ...body];
  if (tpl.cpmCrewBagSi && plan.crewBagEntry) {
    const crew = master.tripInfo?.value.crewBaggage;
    lines.push('SI', `-${crew ? pad2(crew.pieces) : UNKNOWN_MARK} PCS CREW BGE AT POSN ${plan.crewBagEntry.position}/${plan.crewBagEntry.uld}`);
  }
  lines.push('END');
  return { text: lines.join('\n'), issues };
}
