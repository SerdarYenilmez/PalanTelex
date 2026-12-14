import { weightTolerance } from '../guards/weights';
import { sameFlightNumber } from '../guards/flightNumber';
import type {
  Candidate,
  DocType,
  FlightNumber,
  IdentityKey,
  MasterFlight,
  PaxCounts,
  ParseIssue,
  ParsedDocument,
  PositionLoad,
  Provenance,
  ResolvedField,
} from '../types/flight';
import { AUTHORITY, IDENTITY_PRIMARY, IDENTITY_RULE, rank, type AuthorityRule } from './authorityMatrix';

/**
 * MasterFlightStore — the single source of truth for ONE flight.
 *
 * Pure function: `mergeDocuments(docs) → MasterFlight`. No UI state in here (React keeps the
 * result; the store never mutates its inputs).
 *
 * Guarantees:
 *  1. Documents describing a different flight (flight no / date / registration / route differ from
 *     the anchor document) are REJECTED, not merged.
 *  2. Values follow the authority matrix; secondary documents complete or cross-check, never overwrite.
 *  3. Hand-written ground truth beats printed values (and is announced with a warning).
 *  4. Disagreements are surfaced as issues carrying both values + sources.
 */

type Doc = ParsedDocument;

interface Cand<T> {
  value: T;
  source: Provenance;
  rank: number;
}

const issue = (code: ParseIssue['code'], severity: ParseIssue['severity'], message: string, extra: Partial<ParseIssue> = {}): ParseIssue => ({
  code,
  severity,
  message,
  ...extra,
});

// ───────────────────────────── resolution ─────────────────────────────

function resolve<T>(
  rule: AuthorityRule,
  cands: Array<Cand<T>>,
  equals: (a: T, b: T) => boolean,
  label: string,
  issues: ParseIssue[],
  mismatchCode: ParseIssue['code'] = 'CROSS_CHECK_MISMATCH',
  show: (v: T) => string = (v) => JSON.stringify(v),
  primary: DocType[] = [rule.priority[0]],
): ResolvedField<T> | undefined {
  const usable = cands.filter((c) => Number.isFinite(c.rank)).sort((a, b) => a.rank - b.rank);
  if (!usable.length) return undefined;

  let chosen = usable[0];
  let handwrittenOverride = false;
  if (rule.handwrittenOverridesPrinted && !chosen.source.handwritten) {
    const hw = usable.find((c) => c.source.handwritten && !equals(c.value, chosen.value));
    if (hw) {
      chosen = hw;
      handwrittenOverride = true;
    }
  }

  const alternatives = usable
    .filter((c) => c !== chosen)
    .map((c) => ({ value: c.value, source: c.source, agrees: equals(c.value, chosen.value) }));

  if (handwrittenOverride) {
    const printed = usable.find((c) => c !== chosen && !c.source.handwritten);
    issues.push(
      issue(
        'HANDWRITTEN_CORRECTION_APPLIED',
        'WARNING',
        `El yazısı düzeltme uygulandı (${label}): ${printed ? `basılı ${show(printed.value)} (${printed.source.docType})` : 'basılı değer'} yerine el yazısı ${show(chosen.value)} (${chosen.source.docType}) kullanıldı`,
        { field: label, docId: chosen.source.docId },
      ),
    );
  }
  const disagree = alternatives.filter((a) => !a.agrees);
  if (disagree.length && !handwrittenOverride) {
    issues.push(
      issue(
        mismatchCode,
        'WARNING',
        `${label}: ${chosen.source.docType} says ${show(chosen.value)} but ${disagree.map((d) => `${d.source.docType} says ${show(d.value)}`).join('; ')}`,
        { field: label, docId: chosen.source.docId },
      ),
    );
  } else if (disagree.length && handwrittenOverride) {
    // keep the trail visible even though handwriting won
    issues.push(
      issue('FIELD_CONFLICT', 'INFO', `${label}: also reported as ${disagree.map((d) => `${show(d.value)} by ${d.source.docType}`).join('; ')}`, { field: label }),
    );
  }
  if (!primary.includes(chosen.source.docType) && !handwrittenOverride) {
    issues.push(issue('COMPLETED_FROM_SECONDARY', 'INFO', `${label} taken from ${chosen.source.docType} (primary source did not provide it)`, { field: label, docId: chosen.source.docId }));
  }

  return { value: chosen.value, source: chosen.source, alternatives, handwrittenOverride: handwrittenOverride || undefined };
}

// ───────────────────────────── flight matching ─────────────────────────────

function identityValue<T>(doc: Doc, key: IdentityKey): Candidate<T> | undefined {
  return doc.identity[key] as unknown as Candidate<T> | undefined;
}

function pickAnchor(docs: Doc[]): Doc | undefined {
  const sorted = [...docs]
    .filter((d) => d.docType !== 'UNKNOWN')
    .sort((a, b) => rank(IDENTITY_RULE, a.docType) - rank(IDENTITY_RULE, b.docType));
  // Candidates that actually carry a flight number come first (in authority order).
  const candidates = [...sorted.filter((d) => d.identity.flightNumber), ...sorted.filter((d) => !d.identity.flightNumber)];
  // The anchor is the document that the largest number of other documents agree with, so one stray
  // file of another flight can never hijack a batch. Authority rank only breaks ties.
  let best: Doc | undefined;
  let bestScore = -1;
  for (const c of candidates) {
    const score = sorted.filter((d) => d === c || !flightMismatchReason(c, d)).length;
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

/** Returns a rejection reason, or null if the document belongs to the anchor's flight. */
export function flightMismatchReason(anchor: Doc, doc: Doc): string | null {
  const reasons: string[] = [];
  const fa = identityValue<FlightNumber>(anchor, 'flightNumber')?.value;
  const fb = identityValue<FlightNumber>(doc, 'flightNumber')?.value;
  if (fa && fb && !sameFlightNumber(fa, fb)) reasons.push(`flight ${fb.display} ≠ ${fa.display}`);
  const da = identityValue<string>(anchor, 'date')?.value;
  const db = identityValue<string>(doc, 'date')?.value;
  if (da && db && da !== db) reasons.push(`date ${db} ≠ ${da}`);
  const ra = identityValue<string>(anchor, 'registration')?.value;
  const rb = identityValue<string>(doc, 'registration')?.value;
  if (ra && rb && ra !== rb) reasons.push(`registration ${rb} ≠ ${ra}`);
  const oa = identityValue<string>(anchor, 'origin')?.value;
  const ob = identityValue<string>(doc, 'origin')?.value;
  if (oa && ob && oa !== ob) reasons.push(`origin ${ob} ≠ ${oa}`);
  const ta = identityValue<string>(anchor, 'destination')?.value;
  const tb = identityValue<string>(doc, 'destination')?.value;
  if (ta && tb && ta !== tb) reasons.push(`destination ${tb} ≠ ${ta}`);
  return reasons.length ? reasons.join('; ') : null;
}

/** Groups documents by flight (anchor-based). Useful when a user drops files of several flights. */
export function splitByFlight(docs: Doc[]): Doc[][] {
  const groups: Doc[][] = [];
  const unknown: Doc[] = [];
  const remaining = docs.filter((d) => {
    if (d.docType === 'UNKNOWN') {
      unknown.push(d);
      return false;
    }
    return true;
  });
  while (remaining.length) {
    const anchor = pickAnchor(remaining)!;
    const group: Doc[] = [];
    for (let i = remaining.length - 1; i >= 0; i--) {
      const d = remaining[i];
      if (d === anchor || !flightMismatchReason(anchor, d)) {
        group.unshift(d);
        remaining.splice(i, 1);
      }
    }
    groups.push(group);
  }
  if (unknown.length) {
    if (groups.length) groups[0].push(...unknown);
    else groups.push(unknown);
  }
  return groups;
}

// ───────────────────────────── merge ─────────────────────────────

const eqNum = (a: number | undefined, b: number | undefined) => a === undefined || b === undefined || a === b;
const eqPax = (a: PaxCounts, b: PaxCounts) => a.adult === b.adult && a.child === b.child && a.infant === b.infant && a.total === b.total;

export function mergeDocuments(allDocs: Doc[]): MasterFlight {
  const issues: ParseIssue[] = [];
  const anchor = pickAnchor(allDocs);
  const accepted: Doc[] = [];
  const rejected: MasterFlight['rejectedDocuments'] = [];

  for (const d of allDocs) {
    if (d.docType === 'UNKNOWN') {
      issues.push(issue('UNKNOWN_DOCUMENT', 'WARNING', `${d.fileName} could not be classified and was ignored`, { docId: d.docId }));
      continue;
    }
    const reason = anchor && d !== anchor ? flightMismatchReason(anchor, d) : null;
    if (reason) {
      rejected.push({ docId: d.docId, fileName: d.fileName, docType: d.docType, reason });
      issues.push(issue('FLIGHT_MISMATCH', 'ERROR', `${d.fileName} (${d.docType}) belongs to a different flight: ${reason}. It was NOT merged.`, { docId: d.docId }));
      continue;
    }
    accepted.push(d);
    issues.push(...d.issues);
  }
  for (const r of rejected) {
    const d = allDocs.find((x) => x.docId === r.docId);
    if (d) issues.push(...d.issues.filter((i) => i.severity === 'ERROR'));
  }

  // identity -----------------------------------------------------------------
  const identity: MasterFlight['identity'] = {};
  const idKeys: IdentityKey[] = ['flightNumber', 'date', 'registration', 'aircraftType', 'origin', 'destination'];
  for (const key of idKeys) {
    const cands: Array<Cand<unknown>> = [];
    for (const d of accepted) {
      const c = d.identity[key] as Candidate<unknown> | undefined;
      if (c) cands.push({ value: c.value, source: c.source, rank: rank(IDENTITY_RULE, d.docType) });
    }
    const eq =
      key === 'flightNumber'
        ? (a: unknown, b: unknown) => sameFlightNumber(a as FlightNumber, b as FlightNumber)
        : (a: unknown, b: unknown) => a === b;
    const show = key === 'flightNumber' ? (v: unknown) => (v as FlightNumber).display : (v: unknown) => String(v);
    const r = resolve(IDENTITY_RULE, cands, eq, key, issues, 'CROSS_CHECK_MISMATCH', show, IDENTITY_PRIMARY);
    if (r) (identity as Record<string, unknown>)[key] = r;
  }

  const category = accepted.find((d) => d.docType === 'PAX_LOADSHEET' || d.docType === 'CARGO_WB_MANIFEST')?.category ?? accepted.find((d) => d.category)?.category ?? null;

  const master: MasterFlight = {
    category,
    identity,
    positions: [],
    documents: accepted.map((d) => ({ docId: d.docId, fileName: d.fileName, docType: d.docType })),
    rejectedDocuments: rejected,
    issues,
  };

  const provOf = (d: Doc, evidence: string, handwritten?: boolean, derived?: boolean): Provenance => ({
    docId: d.docId,
    docType: d.docType,
    fileName: d.fileName,
    evidence,
    confidence: 0.95,
    handwritten,
    derived,
  });

  // passengers ---------------------------------------------------------------
  {
    const cands: Array<Cand<PaxCounts>> = [];
    for (const d of accepted) {
      const p = d.paxLoadsheet?.passengers ?? d.tripInfo?.passengers;
      if (p) cands.push({ value: p, source: provOf(d, `${p.adult}/${p.child}/${p.infant} TTL ${p.total}`, p.handwritten), rank: rank(AUTHORITY.passengers, d.docType) });
    }
    // "+1 engineer on board": the loadsheet carries one more passenger than the Trip Info.
    // That is not a correction — the loadsheet stays the base and the Trip Info is not allowed to override it.
    const printedLs = cands.find((c) => c.source.docType === 'PAX_LOADSHEET' && !c.source.handwritten);
    if (printedLs) {
      for (let i = cands.length - 1; i >= 0; i--) {
        const c = cands[i];
        if (c.source.docType === 'TRIP_INFO_BREAKUP' && printedLs.value.total - c.value.total === 1) {
          issues.push(
            issue('ENGINEER_ON_BOARD', 'INFO', `Loadsheet ${printedLs.value.total} pax, Trip Info ${c.value.total}: +1 engineer on board — loadsheet is the base, not an error`, { field: 'passengers' }),
          );
          cands.splice(i, 1);
        }
      }
    }
    master.passengers = resolve(AUTHORITY.passengers, cands, eqPax, 'passengers', issues, 'FIELD_CONFLICT', (p) => `${p.adult}/${p.child}/${p.infant} TTL ${p.total}`);
  }

  // baggage ------------------------------------------------------------------
  {
    type Bag = { pieces?: number; weightKg?: number };
    const cands: Array<Cand<Bag>> = [];
    // The loadsheet baggage figure is NOT the same quantity as the Trip Info figure: it also contains
    // crew baggage and the 65 kg tare of every baggage AKE (LS − TI = crew + AKEs × 65). Comparing them
    // as if they were competing values would raise a false conflict on every flight. It is only used
    // as a fallback when there is no Trip Info; the equation itself is verified by the message builder
    // (messages/loadPlan.ts), which knows the AKE count.
    const hasTripInfoBag = accepted.some((d) => d.tripInfo?.baggage);
    for (const d of accepted) {
      if (d.tripInfo?.baggage) {
        cands.push({ value: { pieces: d.tripInfo.baggage.pieces, weightKg: d.tripInfo.baggage.weightKg }, source: provOf(d, `${d.tripInfo.baggage.pieces} pcs / ${d.tripInfo.baggage.weightKg} kg`, true), rank: rank(AUTHORITY.baggage, d.docType) });
      } else if (!hasTripInfoBag && d.paxLoadsheet?.baggage && (d.paxLoadsheet.baggage.weight !== undefined || d.paxLoadsheet.baggage.pieces !== undefined)) {
        const b = d.paxLoadsheet.baggage;
        cands.push({ value: { pieces: b.pieces, weightKg: b.weight }, source: provOf(d, `loadsheet baggage ${b.pieces ?? '?'} pcs / ${b.weight ?? '?'} kg`), rank: rank(AUTHORITY.baggage, d.docType) });
      }
    }
    // handwritten-override is for count corrections; baggage is different kind of measure (actual vs
    // standard-weight) so here the authority order decides and the other value is a cross-check.
    master.baggage = resolve({ priority: AUTHORITY.baggage.priority }, cands, (a, b) => eqNum(a.weightKg, b.weightKg) && eqNum(a.pieces, b.pieces), 'baggage', issues, 'FIELD_CONFLICT', (b) => `${b.pieces ?? '?'} pcs / ${b.weightKg ?? '?'} kg`);
  }

  // crew baggage -------------------------------------------------------------
  {
    const cands: Array<Cand<{ pieces: number; weightKg: number }>> = [];
    for (const d of accepted) if (d.tripInfo?.crewBaggage) cands.push({ value: d.tripInfo.crewBaggage, source: provOf(d, `${d.tripInfo.crewBaggage.pieces}/${d.tripInfo.crewBaggage.weightKg}`, true), rank: rank(AUTHORITY.crewBaggage, d.docType) });
    master.crewBaggage = resolve(AUTHORITY.crewBaggage, cands, (a, b) => a.pieces === b.pieces && a.weightKg === b.weightKg, 'crewBaggage', issues);
  }

  // single-source payloads ---------------------------------------------------
  const ls = accepted.find((d) => d.paxLoadsheet);
  if (ls?.paxLoadsheet) {
    master.loadsheet = { value: ls.paxLoadsheet, source: provOf(ls, 'loadsheet'), alternatives: [] };
    master.loadsheetWeights = { value: ls.paxLoadsheet.weights, source: provOf(ls, 'loadsheet weights'), alternatives: [] };
    master.compartments = { value: ls.paxLoadsheet.compartments, source: provOf(ls, 'loadsheet compartments'), alternatives: [] };
  }
  const ti = accepted.find((d) => d.tripInfo);
  if (ti?.tripInfo) master.tripInfo = { value: ti.tripInfo, source: provOf(ti, 'Trip Info', true), alternatives: [] };
  const wb = accepted.find((d) => d.cargoWb);
  if (wb?.cargoWb) master.cargoWeights = { value: wb.cargoWb.weights, source: provOf(wb, 'W&B manifest summary'), alternatives: [] };
  const dgDoc = accepted.find((d) => d.dg);
  if (dgDoc?.dg) master.dg = { value: dgDoc.dg, source: provOf(dgDoc, 'DG manifest'), alternatives: [] };

  mergePositions(master, accepted, issues);
  crossCheckDg(master, accepted, issues);
  return master;
}

// ───────────────────────────── positions ─────────────────────────────

function positionsOf(d: Doc): PositionLoad[] {
  return d.cargoWb?.positions ?? d.exportManifest?.positions ?? d.ocs?.positions ?? d.lir?.positions ?? [];
}

function mergePositions(master: MasterFlight, docs: Doc[], issues: ParseIssue[]): void {
  const freighter = master.category === 'FREIGHTER';
  const rule = freighter ? AUTHORITY.positionsFreighter : AUTHORITY.positionsPassenger;
  const priority: readonly DocType[] = rule.priority;
  const sources = docs.filter((d) => priority.includes(d.docType) && positionsOf(d).length).sort((a, b) => rank(rule, a.docType) - rank(rule, b.docType));
  if (!sources.length) return;

  const primary = sources[0];
  const hwTop = primary.lir ? true : undefined;
  master.positions = positionsOf(primary).map((p) => ({ ...p, handwritten: p.handwritten ?? hwTop }));
  master.positionsSource = {
    docId: primary.docId,
    docType: primary.docType,
    fileName: primary.fileName,
    evidence: `${master.positions.length} positions`,
    confidence: 0.95,
    handwritten: hwTop,
  };
  if (rank(rule, primary.docType) > 0) {
    issues.push(issue('COMPLETED_FROM_SECONDARY', 'INFO', `ULD positions taken from ${primary.docType} (primary source missing)`));
  }

  // destinations: export manifest first, LIR second ---------------------------
  const exp = docs.find((d) => d.exportManifest);
  if (exp?.exportManifest) {
    const byUld = new Map<string, PositionLoad>();
    for (const e of exp.exportManifest.positions) if (e.uld) byUld.set(e.uld, e);
    const slipsByPos = new Map<string, PositionLoad[]>();
    for (const e of exp.exportManifest.positions) if (e.kind === 'BULK') slipsByPos.set(e.position, [...(slipsByPos.get(e.position) ?? []), e]);

    master.positions = master.positions.map((p) => {
      if (p.destination) return p;
      if (p.uld && byUld.has(p.uld)) {
        const e = byUld.get(p.uld)!;
        return { ...p, destination: e.destination, destinationRaw: e.destinationRaw, hasDG: p.hasDG ?? e.hasDG };
      }
      if (p.kind === 'BULK') {
        const slips = slipsByPos.get(p.position) ?? [];
        const dests = new Set(slips.map((s) => s.destination).filter(Boolean));
        const hasDG = slips.some((s) => s.hasDG) || undefined;
        return { ...p, destination: dests.size === 1 ? [...dests][0] : undefined, hasDG };
      }
      return p;
    });
  }

  // cross-checks of primary vs other position sources ---------------------------
  for (const other of sources.slice(1)) {
    for (const o of positionsOf(other)) {
      const mine = master.positions.filter((p) => p.position === o.position);
      if (o.kind === 'ULD') {
        const m = mine.find((p) => p.kind === 'ULD');
        if (!m) {
          issues.push(issue('CROSS_CHECK_MISMATCH', 'WARNING', `Position ${o.position}: ${other.docType} lists ULD ${o.uld} but ${primary.docType} has none there`, { field: `position ${o.position}` }));
        } else if (m.uld !== o.uld) {
          issues.push(issue('CROSS_CHECK_MISMATCH', 'ERROR', `Position ${o.position}: ${primary.docType} says ${m.uld} but ${other.docType} says ${o.uld}`, { field: `position ${o.position}` }));
        } else if (m.weightKg !== undefined && o.weightKg !== undefined && Math.abs(m.weightKg - o.weightKg) > (other.ocs ? 2 : 0)) {
          issues.push(issue('CROSS_CHECK_MISMATCH', 'WARNING', `ULD ${o.uld} weight: ${primary.docType} ${m.weightKg} kg vs ${other.docType} ${o.weightKg} kg${other.ocs ? ' (converted from lbs)' : ''}`, { field: `weight ${o.uld}` }));
        }
      }
    }
    // reverse direction: ULD in primary but absent from other
    const otherUlds = new Set(positionsOf(other).filter((p) => p.uld).map((p) => p.uld));
    for (const m of master.positions) {
      if (m.uld && !otherUlds.has(m.uld) && !other.ocs) {
        issues.push(issue('CROSS_CHECK_MISMATCH', 'WARNING', `ULD ${m.uld} (position ${m.position}) is in ${primary.docType} but missing from ${other.docType}`, { field: `uld ${m.uld}` }));
      }
    }
  }

  // freighter total check against export manifest --------------------------------
  const wb = docs.find((d) => d.cargoWb?.weights.cargoTotal !== undefined);
  if (wb?.cargoWb && exp?.exportManifest) {
    const total = wb.cargoWb.weights.cargoTotal!;
    const sum = exp.exportManifest.positions.reduce((a, p) => a + (p.weightKg ?? 0), 0);
    if (Math.abs(sum - total) > weightTolerance(total)) {
      issues.push(issue('CARGO_TOTAL_MISMATCH', 'WARNING', `Export manifest rows sum to ${sum} kg vs W&B CARGO TOTAL ${total} kg`));
    }
  }
}

function crossCheckDg(master: MasterFlight, docs: Doc[], issues: ParseIssue[]): void {
  const dg = docs.find((d) => d.dg)?.dg;
  if (!dg) return;
  const dgPositions = new Set(dg.items.map((i) => i.position).filter((p): p is string => !!p));
  const flagged = new Set(master.positions.filter((p) => p.hasDG).map((p) => p.position));
  if (!dgPositions.size || !flagged.size) return;
  for (const p of dgPositions) {
    if (!flagged.has(p)) issues.push(issue('CROSS_CHECK_MISMATCH', 'WARNING', `DG manifest places dangerous goods in ${p}, but the export manifest does not flag DG there`, { field: 'dg' }));
  }
  for (const p of flagged) {
    if (!dgPositions.has(p)) issues.push(issue('CROSS_CHECK_MISMATCH', 'WARNING', `Export manifest flags DG in ${p}, but the DG manifest does not list it`, { field: 'dg' }));
  }
}
