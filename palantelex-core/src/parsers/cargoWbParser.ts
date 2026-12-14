import { parseUld } from '../guards';
import { checkDifference, checkLimit, checkSum, weightTolerance } from '../guards/weights';
import { profileFor } from '../aircraft/profiles';
import { parseDate } from '../guards/date';
import type { CargoWbData, ParseIssue, ParsedDocument, PositionLoad } from '../types/flight';
import { collectFedexIdentity } from './fedexCommon';
import { IdentityCollector } from './identity';
import { issue, snippet, toFloat, toInt, toPageTexts, type ParseContext } from './text';

/**
 * FedEx "Federal Express Weight and Balance Verification Manifest" (cargo / freighter).
 *
 *  page 1 : W&B summary (cargo total, BOW, ZFW, TOW, fuel, CG, VOIDS)
 *  page 2+: ULD positions ("POS ULD WEIGHT(KG)") — upper deck A–M, lower deck F1–F3 / A1–A3
 *
 * This is the AUTHORITATIVE source for flight identity and ULD positions of a freighter.
 * Note: page 2 alone is NOT the whole load — belly bulk is on page 3 — so completeness is
 * verified against `CARGO TOTAL` and `PAGE n OF m` markers.
 */

const ENTRY_RE = /(?:^|\s)([A-Z]\d?)\s+(VOID|BULK|[A-Z]{3}\d{4,5}[A-Z0-9]{2})\s+([\d,]+)(?=\s|$)/g;

export function parseCargoWbManifest(ctx: ParseContext, text: string, pages: string[] | undefined): ParsedDocument {
  const pageTexts = toPageTexts(text, pages);
  const collector = new IdentityCollector(ctx);
  const issues: ParseIssue[] = [];
  const data: CargoWbData = { units: 'KG', weights: {}, voids: [], positions: [], pagesSeen: [] };

  collectFedexIdentity(pageTexts, collector);

  const w = data.weights;
  const flat = pageTexts.flatMap((p) => p.lines.map((line) => ({ line: line.trim(), page: p.page })));
  const first = <T>(re: RegExp, pick: (m: RegExpMatchArray) => T): T | undefined => {
    for (const { line } of flat) {
      const m = line.match(re);
      if (m) return pick(m);
    }
    return undefined;
  };

  w.cargoTotal = first(/^CARGO TOTAL\s*\.+\s*([\d,]+)/, (m) => toInt(m[1]));
  w.observers = first(/^OBSERVERS\s*\(\s*\d+\s*X\s*\d+\s*\)\s*\.*\s*([\d,]+)/, (m) => toInt(m[1]));
  const bow = first(/^BOW WEIGHT\s*\.+\s*([\d,]+)(?:\s+(\d+\.\d+))?/, (m) => m);
  if (bow) {
    w.bow = toInt(bow[1]);
    w.bowMac = toFloat(bow[2]);
  }
  w.melFuel = first(/^MEL FUEL\s*\.+\s*([\d,]+)/, (m) => toInt(m[1]));
  const zfw = first(/^ZERO FUEL WEIGHT\s*\.+\s*([\d,]+)(?:\s+([\d,]{5,}))?/, (m) => m);
  if (zfw) {
    w.zfw = toInt(zfw[1]);
    w.zfwMax = toInt(zfw[2]);
  }
  w.takeoffFuel = first(/^TAKEOFF FUEL\s*\.+\s*([\d,]+)/, (m) => toInt(m[1]));
  const tow = first(/^TAKEOFF GROSS WEIGHT\s*\.+\s*([\d,]+)(?:\s+([\d,]{5,}))?/, (m) => m);
  if (tow) {
    w.tow = toInt(tow[1]);
    w.towMax = toInt(tow[2]);
  }
  w.taxiFuel = first(/^TAXI OUT FUEL\s*\.+\s*([\d,]+)/, (m) => toInt(m[1]));
  const ramp = first(/^RAMP GROSS WEIGHT\s*\.+\s*([\d,]+)(?:\s+([\d,]{5,}))?/, (m) => m);
  if (ramp) {
    w.ramp = toInt(ramp[1]);
    w.rampMax = toInt(ramp[2]);
  }
  w.tripFuel = first(/^TRIP FUEL\s*\.+\s*([\d,]+)/, (m) => toInt(m[1]));
  const lw = first(/^LANDING GROSS WEIGHT\s*\.+\s*([\d,]+)(?:\s+([\d,]{5,}))?/, (m) => m);
  if (lw) {
    w.lw = toInt(lw[1]);
    w.lwMax = toInt(lw[2]);
  }

  const cg: NonNullable<CargoWbData['cg']> = {};
  cg.zfcg = first(/^ZFCG\s*\/\s*ZFW\s*:\s*\|\s*(\d+(?:\.\d+)?)\s*\//, (m) => toFloat(m[1]));
  cg.tocg = first(/^TOCG\s*\/\s*TOGW\s*:\s*\|\s*(\d+(?:\.\d+)?)\s*\//, (m) => toFloat(m[1]));
  cg.lcg = first(/^LCG\s*\/\s*LGW\s*:\s*\|\s*(\d+(?:\.\d+)?)\s*\//, (m) => toFloat(m[1]));
  if (cg.zfcg !== undefined || cg.tocg !== undefined || cg.lcg !== undefined) data.cg = cg;

  const profile = profileFor('FREIGHTER', collector.peek('aircraftType'));
  const voids = first(/^VOIDS:\s*(.+)$/, (m) => m[1]);
  if (voids) {
    for (const v of voids.split(/[,\s]+/).filter(Boolean)) {
      if (profile.describe(v)) data.voids.push(v.toUpperCase());
      else issues.push(issue('INVALID_POSITION', 'WARNING', `VOIDS lists "${v}" which is not a position on this aircraft (${profile.layout})`, { docId: ctx.docId, field: 'voids' }));
    }
  }

  data.preparedBy = first(/^PREPARING RA:\s*(.+?)\s+EMP NO/, (m) => m[1].trim());
  const printed = first(/MANIFEST PRINTED:\s*(\d{1,2}\/\d{1,2}\/\d{2,4})\s+(\d{2}:\d{2})\s*Z/, (m) => m);
  if (printed) {
    const d = parseDate(printed[1], 'MDY_SLASH');
    if (d.ok) data.printedAt = `${d.value}T${printed[2]}Z`;
  }

  // ── pages ──────────────────────────────────────────────────────────────
  const seen = new Set<number>();
  if (w.cargoTotal !== undefined) seen.add(1);
  for (const { line } of flat) {
    const m = line.match(/^PAGE (\d+) OF (\d+)\b/);
    if (m) {
      seen.add(Number(m[1]));
      data.pagesExpected = Number(m[2]);
    }
  }
  data.pagesSeen = [...seen].sort((a, b) => a - b);
  if (data.pagesExpected) {
    const missing: number[] = [];
    for (let i = 1; i <= data.pagesExpected; i++) if (!seen.has(i)) missing.push(i);
    if (missing.length) {
      issues.push(issue('INCOMPLETE_DOCUMENT', 'WARNING', `W&B manifest is ${data.pagesExpected} pages long but page(s) ${missing.join(', ')} are missing — ULD positions may be incomplete`, { docId: ctx.docId }));
    }
  }

  // ── ULD / bulk positions ───────────────────────────────────────────────
  for (const p of pageTexts) {
    const hdr = p.lines.findIndex((l) => /^POS\s+ULD\s+WEIGHT\s*\(KG\)/i.test(l.trim()));
    if (hdr === -1) continue;
    for (let i = hdr + 1; i < p.lines.length; i++) {
      const line = p.lines[i];
      if (/^MANIFEST PRINTED/i.test(line.trim())) break;
      for (const m of line.matchAll(ENTRY_RE)) {
        const pos = m[1].toUpperCase();
        const info = profile.describe(pos);
        if (!info) {
          issues.push(issue('INVALID_POSITION', 'WARNING', `Position "${pos}" is not valid for this aircraft (${profile.layout})`, { docId: ctx.docId, evidence: snippet(line) }));
          continue;
        }
        const weight = toInt(m[3]);
        const entry: PositionLoad = { position: pos, deck: info.deck, kind: 'OTHER', weightKg: weight, page: p.page, confidence: 0.98 };
        if (m[2] === 'VOID') {
          entry.kind = 'VOID';
        } else if (m[2] === 'BULK') {
          entry.kind = 'BULK';
        } else {
          const u = parseUld(m[2]);
          if (!u.ok) {
            issues.push(issue('INVALID_ULD', 'WARNING', `ULD "${m[2]}" rejected: ${u.detail}`, { docId: ctx.docId }));
            continue;
          }
          entry.kind = 'ULD';
          entry.uld = u.value;
        }
        if (data.positions.some((x) => x.position === pos && x.kind !== 'BULK')) {
          issues.push(issue('INTRA_DOCUMENT_MISMATCH', 'WARNING', `Position ${pos} appears more than once`, { docId: ctx.docId }));
        }
        data.positions.push(entry);
      }
    }
  }

  const main = data.positions.filter((p) => p.deck === 'MAIN' && p.kind === 'ULD').reduce((a, p) => a + (p.weightKg ?? 0), 0);
  const lower = data.positions.filter((p) => p.deck === 'LOWER' && p.kind !== 'VOID').reduce((a, p) => a + (p.weightKg ?? 0), 0);
  data.mainDeckTotal = main;
  data.lowerDeckTotal = lower;

  // void positions printed in VOIDS: must not carry weight
  for (const v of data.voids) {
    const hit = data.positions.find((p) => p.position === v && p.kind !== 'VOID' && (p.weightKg ?? 0) > 0);
    if (hit) issues.push(issue('INTRA_DOCUMENT_MISMATCH', 'ERROR', `Position ${v} is listed as VOID but carries ${hit.weightKg} kg`, { docId: ctx.docId }));
  }

  // ── arithmetic ─────────────────────────────────────────────────────────
  const stamp = (i: ParseIssue | null) => (i ? issues.push({ ...i, docId: ctx.docId }) : undefined);
  stamp(checkSum('ZERO FUEL WEIGHT', w.zfw, [w.bow, w.cargoTotal, w.observers ?? 0, w.melFuel ?? 0]));
  stamp(checkSum('TAKEOFF GROSS WEIGHT', w.tow, [w.zfw, w.takeoffFuel]));
  stamp(checkSum('RAMP GROSS WEIGHT', w.ramp, [w.tow, w.taxiFuel]));
  stamp(checkDifference('LANDING GROSS WEIGHT', w.lw, w.tow, w.tripFuel));
  stamp(checkLimit('ZFW', w.zfw, w.zfwMax));
  stamp(checkLimit('TOGW', w.tow, w.towMax));
  stamp(checkLimit('RAMP', w.ramp, w.rampMax));
  stamp(checkLimit('LGW', w.lw, w.lwMax));

  if (w.cargoTotal !== undefined && data.positions.length) {
    const sum = main + lower;
    const diff = Math.abs(sum - w.cargoTotal);
    if (diff > weightTolerance(w.cargoTotal)) {
      issues.push(issue('CARGO_TOTAL_MISMATCH', 'ERROR', `ULD/bulk positions sum to ${sum} kg but CARGO TOTAL is ${w.cargoTotal} kg (Δ ${diff})`, { docId: ctx.docId }));
    } else if (diff > 0) {
      issues.push(issue('CARGO_TOTAL_MISMATCH', 'INFO', `Positions sum to ${sum} kg vs CARGO TOTAL ${w.cargoTotal} kg (Δ ${diff} kg, within rounding tolerance)`, { docId: ctx.docId }));
    }
  }

  const identity = collector.finalize();
  if (!identity.registration) {
    issues.push(issue('REGISTRATION_NOT_FOUND', 'ERROR', 'No valid TAIL / ACFT registration found in the W&B manifest', { docId: ctx.docId }));
  }

  return {
    docId: ctx.docId,
    fileName: ctx.fileName,
    docType: 'CARGO_WB_MANIFEST',
    dialect: 'FEDEX_WB',
    category: 'FREIGHTER',
    classification: { docType: 'CARGO_WB_MANIFEST', dialect: 'FEDEX_WB', confidence: 1, matched: [] },
    identity,
    cargoWb: data,
    issues: [...collector.issues, ...issues],
  };
}
