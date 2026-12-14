import { profileFor } from '../aircraft/profiles';
import { isAirAsiaCarrier, parseAirport, repairUld, resolveRowConflicts } from '../guards';
import { IdentityCollector } from '../parsers/identity';
import { issue, type ParseContext } from '../parsers/text';
import type {
  HandwrittenOverlay,
  LirData,
  ParseIssue,
  ParsedDocument,
  PaxCounts,
  PositionLoad,
  TripInfoData,
} from '../types/flight';
import type {
  HandwrittenCell,
  LirVisionPayload,
  LoadsheetOverlayVisionPayload,
  TripInfoVisionPayload,
  VField,
  VisionPayload,
} from './visionTypes';

/**
 * Schema validation / normalization of what a vision model returned.
 * Nothing from the model is trusted: shapes are checked, numbers coerced and range-limited,
 * and every identity value still has to pass the aviation guards.
 */

export const LOW_CONFIDENCE = 0.6;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function asNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}

function asCell(raw: unknown): HandwrittenCell | undefined {
  if (!isObj(raw)) return undefined;
  const final = asNumber(raw.final);
  const struck = Array.isArray(raw.struckValues) ? raw.struckValues.map(asNumber).filter((n): n is number => n !== null) : undefined;
  const conf = typeof raw.confidence === 'number' ? Math.max(0, Math.min(1, raw.confidence)) : 0.5;
  const plus = asNumber(raw.plusInfants);
  return {
    final,
    plusInfants: plus ?? undefined,
    struckValues: struck && struck.length ? struck : undefined,
    circled: raw.circled === true ? true : undefined,
    confidence: conf,
  };
}

function asField(raw: unknown): VField<string> | undefined {
  if (!isObj(raw)) return undefined;
  const value = typeof raw.value === 'string' && raw.value.trim() ? raw.value.trim() : null;
  const conf = typeof raw.confidence === 'number' ? Math.max(0, Math.min(1, raw.confidence)) : 0.5;
  return { value, confidence: conf };
}

const schemaError = (message: string, ctx: ParseContext): ParseIssue =>
  issue('VISION_SCHEMA_ERROR', 'ERROR', message, { docId: ctx.docId });

function unknownDoc(ctx: ParseContext, issues: ParseIssue[]): ParsedDocument {
  return {
    docId: ctx.docId,
    fileName: ctx.fileName,
    docType: 'UNKNOWN',
    dialect: 'UNKNOWN',
    category: null,
    classification: { docType: 'UNKNOWN', dialect: 'UNKNOWN', confidence: 0, matched: [] },
    identity: {},
    issues,
  };
}

function lowConf(label: string, conf: number | undefined, ctx: ParseContext, issues: ParseIssue[]): void {
  if (conf !== undefined && conf < LOW_CONFIDENCE) {
    issues.push(issue('LOW_CONFIDENCE', 'WARNING', `${label}: low reading confidence (${Math.round(conf * 100)}%) — please verify against the paper`, { docId: ctx.docId, field: label }));
  }
}

// ───────────────────────────── entry point ─────────────────────────────

export function normalizeVisionPayload(raw: unknown, ctx: Omit<ParseContext, 'docType'>): ParsedDocument {
  const base = { ...ctx, docType: 'UNKNOWN' as const };
  if (!isObj(raw)) return unknownDoc(base, [schemaError('Vision payload is not an object', base)]);

  const kind = raw.docKind;
  if (kind === 'TRIP_INFO_BREAKUP') return normalizeTripInfo(raw as unknown as TripInfoVisionPayload, { ...ctx, docType: 'TRIP_INFO_BREAKUP' });
  if (kind === 'LIR_LOADING_REPORT') return normalizeLir(raw as unknown as LirVisionPayload, { ...ctx, docType: 'LIR_LOADING_REPORT' });
  return unknownDoc(base, [schemaError(`Unsupported docKind "${String(kind)}" (loadsheet overlays are applied to a text loadsheet, see normalizeOverlayPayload)`, base)]);
}

function checkOrientation(p: VisionPayload, ctx: ParseContext, issues: ParseIssue[]): void {
  if (!isObj(p.orientation) || p.orientation.upright !== true) {
    issues.push(issue('LOW_CONFIDENCE', 'WARNING', 'Image orientation could not be confirmed upright — readings may be unreliable', { docId: ctx.docId, field: 'orientation' }));
  }
}

// ───────────────────────────── Trip Info ─────────────────────────────

function normalizeTripInfo(p: TripInfoVisionPayload, ctx: ParseContext): ParsedDocument {
  const issues: ParseIssue[] = [];
  const collector = new IdentityCollector(ctx);
  const data: TripInfoData = { zones: [] };
  const corrections: string[] = [];
  checkOrientation(p, ctx, issues);

  const fn = asField(p.flightNumber);
  if (fn?.value) {
    lowConf('flight number', fn.confidence, ctx, issues);
    collector.addFlight(fn.value, undefined, fn.value, {}, fn.confidence);
  } else issues.push(issue('MISSING_FIELD', 'WARNING', 'Flight number not legible on the break-up form', { docId: ctx.docId }));

  const date = asField(p.date);
  if (date?.value) {
    lowConf('date', date.confidence, ctx, issues);
    collector.addDate(date.value.replace(/\./g, '/'), 'DMY_SLASH', undefined, date.value, date.confidence);
  }

  const sector = asField(p.sector);
  if (sector?.value) {
    lowConf('sector', sector.confidence, ctx, issues);
    const parts = sector.value.toUpperCase().split(/[\s_\-/>]+/).filter(Boolean);
    if (parts.length === 2) {
      collector.addAirport('origin', parts[0], undefined, sector.value, sector.confidence);
      collector.addAirport('destination', parts[1], undefined, sector.value, sector.confidence);
      data.sector = `${parts[0]}-${parts[1]}`;
    } else issues.push(issue('INVALID_AIRPORT', 'WARNING', `Sector "${sector.value}" is not <origin>-<destination>`, { docId: ctx.docId }));
  }
  const variant = asField(p.aircraftVariant);
  if (variant?.value) data.aircraftVariant = variant.value;
  const prepared = asField(p.preparedBy);
  if (prepared?.value) data.preparedBy = prepared.value;

  const noteCorrection = (label: string, c: HandwrittenCell | undefined) => {
    if (c?.struckValues?.length && c.final !== null) corrections.push(`${label}: ${c.struckValues.join('→')}→${c.final}`);
    if (c) lowConf(label, c.confidence, ctx, issues);
  };

  // zones
  const rows = Array.isArray(p.zones) ? p.zones : [];
  for (const r of rows) {
    if (!isObj(r)) continue;
    const zone = asNumber(r.zone);
    const adult = asCell(r.adult);
    const child = asCell(r.child);
    const infant = asCell(r.infant);
    const total = asCell(r.total);
    if (zone === null || zone < 1 || zone > 6) {
      issues.push(issue('MISSING_FIELD', 'WARNING', `Zone row with invalid zone number "${String(r.zone)}" ignored`, { docId: ctx.docId }));
      continue;
    }
    const a = adult?.final ?? 0;
    const c = child?.final ?? 0;
    const i = infant?.final ?? total?.plusInfants ?? 0;
    const t = total?.final ?? a + c;
    for (const n of [a, c, i, t]) {
      if (n < 0 || n > 600) issues.push(issue('PAX_COUNT_MISMATCH', 'ERROR', `Zone ${zone}: implausible count ${n}`, { docId: ctx.docId }));
    }
    noteCorrection(`Zone ${zone} adult`, adult);
    noteCorrection(`Zone ${zone} child`, child);
    noteCorrection(`Zone ${zone} infant`, infant);
    noteCorrection(`Zone ${zone} total`, total);
    if (a + c !== t) {
      issues.push(issue('PAX_COUNT_MISMATCH', 'WARNING', `Zone ${zone}: adult ${a} + child ${c} = ${a + c} but total is ${t}`, { docId: ctx.docId, field: `zone ${zone}` }));
    }
    data.zones.push({ zone, adult: a, child: c, infant: i, total: t });
  }

  if (data.zones.length) {
    const sum = (k: 'adult' | 'child' | 'infant' | 'total') => data.zones.reduce((s, z) => s + z[k], 0);
    const counts: PaxCounts = { adult: sum('adult'), child: sum('child'), infant: sum('infant'), total: sum('adult') + sum('child') + sum('infant'), handwritten: true };
    data.passengers = counts;

    const tr = isObj(p.totalsRow) ? p.totalsRow : undefined;
    if (tr) {
      const ta = asCell(tr.adult)?.final;
      if (ta !== null && ta !== undefined && ta !== counts.adult) {
        issues.push(issue('PAX_COUNT_MISMATCH', 'WARNING', `Printed TOTAL row says ${ta} adults but the zones add up to ${counts.adult} (row probably not updated after a correction)`, { docId: ctx.docId, field: 'totalsRow' }));
      }
    }
    const cb = isObj(p.classBreakdown) ? p.classBreakdown : undefined;
    if (cb) {
      const cc = asCell(cb.c)?.final ?? 0;
      const yy = asCell(cb.y)?.final ?? 0;
      const tt = asCell(cb.total)?.final;
      data.classBreakdown = { c: cc, y: yy };
      if (tt !== null && tt !== undefined) {
        if (cc + yy !== tt) issues.push(issue('PAX_COUNT_MISMATCH', 'WARNING', `Class breakdown C ${cc} + Y ${yy} ≠ total ${tt}`, { docId: ctx.docId, field: 'classBreakdown' }));
        const zonePax = counts.adult + counts.child;
        if (tt !== zonePax) issues.push(issue('PAX_COUNT_MISMATCH', 'WARNING', `Class total ${tt} ≠ zone total ${zonePax}`, { docId: ctx.docId, field: 'classBreakdown' }));
      }
    }
  } else {
    issues.push(issue('MISSING_FIELD', 'WARNING', 'No zone rows could be read from the break-up form', { docId: ctx.docId }));
  }

  // baggage
  const bag = isObj(p.baggage) ? p.baggage : undefined;
  if (bag) {
    const pcs = asCell(bag.pieces);
    const kg = asCell(bag.weightKg);
    noteCorrection('baggage pieces', pcs);
    noteCorrection('baggage kg', kg);
    if (pcs?.final != null && kg?.final != null) {
      if (kg.final > 0 && pcs.final > 0) {
        const avg = kg.final / pcs.final;
        if (avg < 5 || avg > 45) {
          issues.push(issue('LOW_CONFIDENCE', 'WARNING', `Baggage average ${avg.toFixed(1)} kg/piece (${kg.final} kg / ${pcs.final} pcs) is implausible — check the digits`, { docId: ctx.docId, field: 'baggage' }));
        }
      }
      data.baggage = { pieces: pcs.final, weightKg: kg.final };
    } else issues.push(issue('MISSING_FIELD', 'WARNING', 'Checked baggage pieces/weight not fully legible', { docId: ctx.docId }));
  }
  const crew = isObj(p.crewBaggage) ? p.crewBaggage : undefined;
  if (crew) {
    const pcs = asCell(crew.pieces);
    const kg = asCell(crew.weightKg);
    if (pcs?.final != null && kg?.final != null) data.crewBaggage = { pieces: pcs.final, weightKg: kg.final };
  }

  if (corrections.length) {
    issues.push(issue('HANDWRITTEN_CORRECTION_APPLIED', 'WARNING', `El yazısı düzeltme uygulandı (${corrections.length}): ${corrections.join('; ')}`, { docId: ctx.docId, field: 'tripInfo' }));
  }

  return {
    docId: ctx.docId,
    fileName: ctx.fileName,
    docType: 'TRIP_INFO_BREAKUP',
    dialect: 'AIRASIA_BREAKUP',
    category: 'PASSENGER',
    classification: { docType: 'TRIP_INFO_BREAKUP', dialect: 'AIRASIA_BREAKUP', confidence: 0.9, matched: ['vision docKind'] },
    identity: collector.finalize(),
    tripInfo: data,
    issues: [...collector.issues, ...issues],
  };
}

// ───────────────────────────── LIR ─────────────────────────────

function normalizeLir(p: LirVisionPayload, ctx: ParseContext): ParsedDocument {
  const issues: ParseIssue[] = [];
  const collector = new IdentityCollector(ctx);
  const data: LirData = { positions: [] };
  checkOrientation(p, ctx, issues);
  const profile = profileFor('PASSENGER', 'A330');

  const h = isObj(p.header) ? p.header : ({} as Obj);
  const fn = asField(h.flightNumber);
  if (fn?.value) {
    lowConf('flight number', fn.confidence, ctx, issues);
    collector.addFlight(fn.value, undefined, fn.value, {}, fn.confidence);
  }
  const reg = asField(h.registration);
  if (reg?.value) {
    lowConf('registration', reg.confidence, ctx, issues);
    collector.addRegistration(reg.value, undefined, reg.value, reg.confidence);
  }
  const org = asField(h.origin);
  if (org?.value) collector.addAirport('origin', org.value, undefined, org.value, org.confidence);
  const dst = asField(h.destination);
  if (dst?.value) collector.addAirport('destination', dst.value, undefined, dst.value, dst.confidence);
  const date = asField(h.date);
  if (date?.value) collector.addDate(date.value.replace(/\./g, '/'), 'DMY_SLASH', undefined, date.value, date.confidence);
  const prepared = asField(h.preparedBy);
  if (prepared?.value) data.preparedBy = prepared.value;

  const isAirAsia = isAirAsiaCarrier((fn?.value ?? '').toUpperCase().replace(/\s/g, '').slice(0, 2));
  const entries = Array.isArray(p.loadingReport) ? p.loadingReport : [];
  const planByPos = new Map<string, Obj>();
  for (const pe of Array.isArray(p.loadingPlan) ? p.loadingPlan : []) {
    if (isObj(pe) && typeof pe.position === 'string') planByPos.set(pe.position.trim().toUpperCase(), pe);
  }
  const seen = new Set<string>();
  for (const e of entries) {
    if (!isObj(e) || typeof e.position !== 'string') {
      issues.push(issue('VISION_SCHEMA_ERROR', 'WARNING', 'LIR entry without a position ignored', { docId: ctx.docId }));
      continue;
    }
    const pos = e.position.trim().toUpperCase();
    const info = profile.describe(pos);
    if (!info) {
      issues.push(issue('INVALID_POSITION', 'WARNING', `LIR position "${pos}" does not exist on an A330 (${profile.layout})`, { docId: ctx.docId }));
      continue;
    }
    const conf = typeof e.confidence === 'number' ? e.confidence : 0.5;
    lowConf(`position ${pos}`, conf, ctx, issues);
    if (e.struck === true) continue; // crossed-out entry, superseded
    if (seen.has(pos)) issues.push(issue('INTRA_DOCUMENT_MISMATCH', 'WARNING', `LIR position ${pos} appears twice`, { docId: ctx.docId }));
    seen.add(pos);

    const out: PositionLoad = { position: pos, deck: info.deck, kind: 'OTHER', handwritten: true, confidence: conf };
    const kind = e.entry;
    if (kind === 'NIL') {
      // "N" in the box = nothing there. Never let a neighbouring/hallucinated ULD number in.
      out.kind = 'EMPTY';
      if (typeof e.uldNumber === 'string' && e.uldNumber.trim()) {
        issues.push(issue('INTRA_DOCUMENT_MISMATCH', 'WARNING', `LIR position ${pos} is marked N (empty) but a ULD "${e.uldNumber}" was also read — ULD ignored`, { docId: ctx.docId, field: `position ${pos}` }));
      }
    } else if (kind === 'ULD') {
      let u = repairUld(typeof e.uldNumber === 'string' ? e.uldNumber : null, { airAsia: isAirAsia });
      let usedPlan = false;
      if (!u.ok) {
        // the report is the authority; the plan is consulted only to read an illegible number
        const pl = planByPos.get(pos);
        const pu = pl && pl.entry === 'ULD' && typeof pl.uldNumber === 'string' ? repairUld(pl.uldNumber, { airAsia: isAirAsia }) : null;
        if (pu && pu.ok) {
          u = pu;
          usedPlan = true;
          issues.push(issue('LOW_CONFIDENCE', 'WARNING', `LIR position ${pos}: report entry illegible (${String(e.uldNumber)}), ULD ${pu.value.uld} taken from the Loading Plan — verify`, { docId: ctx.docId, field: `position ${pos}` }));
        }
      }
      if (!u.ok) {
        issues.push(issue('INVALID_ULD', 'WARNING', `LIR position ${pos}: ULD "${String(e.uldNumber)}" rejected (${u.detail}) — verify handwriting`, { docId: ctx.docId }));
        continue;
      }
      out.kind = 'ULD';
      out.uld = u.value.uld;
      for (const n of u.value.notes) issues.push(issue('OCR_CORRECTION', 'INFO', `LIR position ${pos}: ${u.value.uld} — ${n}`, { docId: ctx.docId, field: `position ${pos}` }));
      if (!usedPlan) {
        // the report wins, but a plan that names a different ULD is a reading error on one side or a real change — show both
        const pl = planByPos.get(pos);
        const pu = pl && pl.entry === 'ULD' && typeof pl.uldNumber === 'string' ? repairUld(pl.uldNumber, { airAsia: isAirAsia }) : null;
        if (pu && pu.ok && pu.value.uld !== u.value.uld) {
          issues.push(issue('INTRA_DOCUMENT_MISMATCH', 'WARNING', `LIR position ${pos}: Loading Report says ${u.value.uld}, Loading Plan says ${pu.value.uld} — report used, verify the digits`, { docId: ctx.docId, field: `position ${pos}` }));
        }
      }
    } else if (kind === 'BULK') {
      out.kind = 'BULK';
    }
    if (typeof e.contentCode === 'string' && e.contentCode.trim()) out.contentCode = e.contentCode.trim().toUpperCase();
    if (typeof e.remark === 'string' && e.remark.trim()) out.remark = e.remark.trim().toUpperCase();
    const pcs = asNumber(e.pieces);
    if (pcs !== null && out.kind !== 'EMPTY') {
      if (pcs < 0 || pcs > 150) issues.push(issue('LOW_CONFIDENCE', 'WARNING', `LIR position ${pos}: piece count ${pcs} is implausible — check the digits`, { docId: ctx.docId, field: `position ${pos}` }));
      else out.pieces = pcs;
    }
    if (typeof e.destination === 'string' && e.destination.trim()) {
      const d = parseAirport(e.destination);
      if (d.ok) out.destination = d.value.iata;
      else issues.push(issue('INVALID_AIRPORT', 'WARNING', `LIR position ${pos}: destination "${e.destination}" rejected (${d.detail})`, { docId: ctx.docId }));
    }
    const w = asNumber(e.weightKg);
    if (w !== null) {
      if (w < 0 || w > 6000) issues.push(issue('LOW_CONFIDENCE', 'WARNING', `LIR position ${pos}: weight ${w} kg is implausible`, { docId: ctx.docId }));
      else out.weightKg = w;
    }
    data.positions.push(out);
  }
  const rows = resolveRowConflicts(data.positions, ctx.docId);
  data.positions = rows.positions;
  issues.push(...rows.issues);
  data.crossChecked = p.crossChecked === true;
  if (typeof p.specialInstructions === 'string' && p.specialInstructions.trim()) data.specialInstructions = p.specialInstructions.trim();
  if (!data.positions.length) issues.push(issue('MISSING_FIELD', 'WARNING', 'No loading-report entries could be read from the LIR', { docId: ctx.docId }));

  return {
    docId: ctx.docId,
    fileName: ctx.fileName,
    docType: 'LIR_LOADING_REPORT',
    dialect: 'AIRASIA_LIR',
    category: 'PASSENGER',
    classification: { docType: 'LIR_LOADING_REPORT', dialect: 'AIRASIA_LIR', confidence: 0.9, matched: ['vision docKind'] },
    identity: collector.finalize(),
    lir: data,
    issues: [...collector.issues, ...issues],
  };
}

// ───────────────────────────── Loadsheet overlay ─────────────────────────────

export function normalizeOverlayPayload(raw: unknown): { overlay?: HandwrittenOverlay; issues: ParseIssue[] } {
  const issues: ParseIssue[] = [];
  if (!isObj(raw) || raw.docKind !== 'PAX_LOADSHEET_OVERLAY') {
    issues.push(issue('VISION_SCHEMA_ERROR', 'ERROR', 'Loadsheet overlay payload has the wrong shape'));
    return { issues };
  }
  const p = raw as unknown as LoadsheetOverlayVisionPayload;
  const overlay: HandwrittenOverlay = {};
  if (Array.isArray(p.lmc)) {
    overlay.lmc = [];
    for (const e of p.lmc) {
      if (!isObj(e)) continue;
      const weight = asNumber(e.weight);
      if (weight === null || Math.abs(weight) > 20000) {
        issues.push(issue('VISION_SCHEMA_ERROR', 'WARNING', `LMC row with unreadable/implausible weight "${String(e.weight)}" ignored`));
        continue;
      }
      const paxDelta = asNumber(e.paxDelta);
      const paxType = e.paxType === 'ADULT' || e.paxType === 'CHILD' || e.paxType === 'INFANT' ? e.paxType : undefined;
      overlay.lmc.push({
        dest: typeof e.dest === 'string' ? e.dest : undefined,
        spec: typeof e.spec === 'string' ? e.spec : undefined,
        clCpt: typeof e.clCpt === 'string' ? e.clCpt : undefined,
        weight,
        paxType,
        paxDelta: paxDelta ?? undefined,
      });
    }
  }
  const lt = asNumber(p.lmcTotal);
  if (lt !== null) overlay.lmcTotal = lt;
  if (isObj(p.passengers)) {
    const pc = p.passengers as Obj;
    const ov: NonNullable<HandwrittenOverlay['passengers']> = {};
    for (const k of ['adult', 'child', 'infant', 'total'] as const) {
      const c = asCell(pc[k]);
      if (c && c.final !== null) ov[k] = c.final;
      if (c?.struckValues?.length) (ov.struckValues ??= []).push(...c.struckValues);
    }
    if (Object.keys(ov).length) overlay.passengers = ov;
  }
  return { overlay, issues };
}
