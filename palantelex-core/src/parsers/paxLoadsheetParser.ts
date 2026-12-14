import { checkDifference, checkLimit, checkSum, compact } from '../guards/weights';
import type {
  Dialect,
  HandwrittenOverlay,
  PaxCounts,
  PaxLoadsheetData,
  ParseIssue,
  ParsedDocument,
} from '../types/flight';
import { IdentityCollector } from './identity';
import { allLines, findLine, issue, toInt, toPageTexts, type ParseContext } from './text';
import { dayOfMonth } from '../guards/date';

/**
 * Passenger loadsheet parser (AirAsia X and IATA-standard text loadsheets such as
 * Kuwait Airways / Jazeera / flynas).
 *
 * Strategy (never "regex the whole page"):
 *   1. Locate the identity header row and assign tokens by TYPE (airport, flight, reg, …),
 *      each token validated by its guard — so a stray number can't become a registration.
 *   2. Read each weight row with an anchored label (`^ZERO FUEL WEIGHT ACTUAL …`).
 *   3. Verify the printed arithmetic (DOW+payload=ZFW, …); report mismatches.
 */

type Line = { line: string; page: number };

const CABIN_CLASS_RE = /(\d{1,3})\s*([FJCWY])(?![A-Z])/g;

function parseCabin(text: string): Record<string, number> | undefined {
  const cabin: Record<string, number> = {};
  for (const m of text.matchAll(CABIN_CLASS_RE)) cabin[m[2]] = Number(m[1]);
  return Object.keys(cabin).length ? cabin : undefined;
}

/** Finds a header line and returns the line printed directly beneath it (the value row). */
function row(lines: Line[], headerRe: RegExp): { row: Line; header: Line } | null {
  const h = findLine(lines, headerRe);
  if (!h) return null;
  const below = lines[h.idx + 1];
  return below ? { row: below, header: lines[h.idx] } : null;
}

export function detectPaxDialect(text: string): Dialect {
  return /AIRASIA X LOADSHEET/i.test(text) ? 'AIRASIA_X' : 'IATA_STANDARD';
}

export function parsePaxLoadsheet(ctx: ParseContext, text: string, pages: string[] | undefined, dialect: Dialect): ParsedDocument {
  const pageTexts = toPageTexts(text, pages);
  const lines = allLines(pageTexts);
  const collector = new IdentityCollector(ctx);
  const issues: ParseIssue[] = [];
  const data: PaxLoadsheetData = { weights: {}, compartments: {} };

  // ── 1. identity row ──────────────────────────────────────────────────────────
  const headerRe = dialect === 'AIRASIA_X' ? /FROM\/TO\s+FLIGHT\/DATE/ : /FROM\/TO\s+FLIGHT\b/;
  const idRow = row(lines, headerRe);
  let routeFromRow: { origin?: string; destination?: string } = {};
  if (!idRow) {
    issues.push(issue('MISSING_FIELD', 'ERROR', 'Identity header row (FROM/TO FLIGHT …) not found', { docId: ctx.docId }));
  } else {
    const { line: rowText, page } = idRow.row;
    const tokens = rowText.split(' ');

    // route = first two tokens (4-letter ICAO on AirAsia, 3-letter IATA elsewhere)
    if (tokens.length >= 2) {
      const a = collector.addAirport('origin', tokens[0], page, rowText);
      const b = collector.addAirport('destination', tokens[1], page, rowText);
      routeFromRow = { origin: a ? tokens[0] : undefined, destination: b ? tokens[1] : undefined };
    }

    if (dialect === 'AIRASIA_X') {
      const m = rowText.match(/\b([A-Z0-9]{2,3}\d{1,4}[A-Z]?)\/(\d{1,2}[A-Z]{3}(?:\/?\d{4}|\d{2})?)(?=\s|$)/);
      if (m) {
        collector.addFlight(m[1], page, rowText);
        collector.addDate(m[2], 'LOADSHEET', page, rowText);
      } else {
        issues.push(issue('MISSING_FIELD', 'ERROR', 'FLIGHT/DATE token not found in identity row', { docId: ctx.docId, evidence: rowText }));
      }
    } else {
      // IATA: third token is FLIGHT[/dd]; date is a separate DDMONYY token
      const flightTok = tokens[2];
      if (flightTok) collector.addFlight(flightTok, page, rowText);
      const dateTok = tokens.find((t) => /^\d{1,2}[A-Z]{3}\d{2,4}$/.test(t));
      if (dateTok) collector.addDate(dateTok, 'LOADSHEET', page, rowText);
      else issues.push(issue('MISSING_FIELD', 'ERROR', 'DATE token not found in identity row', { docId: ctx.docId, evidence: rowText }));
    }

    // typed scan of the remaining tokens: registration + aircraft type + crew + version
    let regFound = false;
    for (const tok of tokens.slice(2)) {
      if (!regFound && /^[A-Z0-9]{1,3}-[A-Z0-9]{2,5}$/.test(tok) && !/^[AB]\d{3}-\d{2,3}$/.test(tok)) {
        // hyphenated candidate → guard decides (A330-343 is a type, 397-8040 would be rejected)
        if (collector.addRegistration(tok, page, rowText)) regFound = true;
      }
      if (/^[AB]\d{3}(-\d{2,3})?$|^B?7\d{2}-\d{2,3}$/.test(tok)) collector.addAircraftType(tok, page, rowText);
    }
    if (!regFound) {
      issues.push(issue('REGISTRATION_NOT_FOUND', 'ERROR', 'No valid aircraft registration in the identity row', { docId: ctx.docId, evidence: rowText }));
    }

    const crew = rowText.match(/(?:^|\s)(\d{1,2}\/\d{1,2})(?=\s+(?:\d{4}LT|\d{1,2}[A-Z]{3}\d{2,4}))/);
    if (crew) data.crew = crew[1];
    const time = rowText.match(/\b(\d{4}(?:LT)?)$/);
    if (time) data.timeGenerated = time[1];

    // version / cabin configuration
    //   AirAsia : "F /12C /365Y" printed between FLIGHT/DATE and the registration
    //   IATA    : single token "32J246Y" / "12C144Y"
    let cabin: Record<string, number> | undefined;
    if (dialect === 'AIRASIA_X') {
      const afterFlight = rowText.replace(/^\S+\s+\S+\s+\S+/, '');
      cabin = parseCabin(afterFlight.split(/\s(?=[A-Z0-9]{1,3}-[A-Z0-9]{2,5}\b)/)[0] ?? afterFlight);
    } else {
      const vt = tokens.find((t) => /^(?:\d{1,3}[FJCWY]){1,3}$/.test(t));
      cabin = vt ? parseCabin(vt) : undefined;
    }
    if (cabin) {
      data.cabin = cabin;
      data.version = Object.entries(cabin).map(([k, v]) => `${v}${k}`).join('');
    }
  }

  // ── 2. weight block ──────────────────────────────────────────────────────────
  const w = data.weights;
  const num = (re: RegExp): { v: number[]; line: Line } | null => {
    const hit = findLine(lines, re);
    if (!hit) return null;
    return { v: hit.m.slice(1).map((x) => toInt(x) as number), line: lines[hit.idx] };
  };

  const edno = findLine(lines, /^ALL WEIGHTS IN KILOGRAMS\s*(.*)$/);
  if (edno) {
    const rest = edno.m[1].trim();
    const m = rest.match(/^(.*?)\s*(?:\s(\d{1,2}))?$/);
    if (m) {
      if (m[2]) data.edno = Number(m[2]);
      if (m[1]) data.checkedBy = m[1].trim();
    }
  }

  const compHit = findLine(lines, /^LOAD IN COMPARTMENTS\s+(\d+)\b(.*)$/);
  if (compHit) {
    data.compartmentTotal = toInt(compHit.m[1]);
    const paxIdx = lines.findIndex((l, i) => i > compHit.idx && /PASSENGER\/CABIN BAG/.test(l.line));
    const endIdx = paxIdx > compHit.idx ? paxIdx : compHit.idx + 3;
    const block = [compHit.m[2], ...lines.slice(compHit.idx + 1, endIdx).map((l) => l.line)].join(' ');
    const re = dialect === 'AIRASIA_X' ? /\bCP([1-5])\s*\/\s*(\d+)/g : /(?:^|[^\d/])([1-5])\s*\/\s*(\d+)(?!\d*\s*\/)/g;
    for (const m of block.matchAll(re)) {
      data.compartments[Number(m[1]) as 1 | 2 | 3 | 4 | 5] = Number(m[2]);
    }
  }

  // load message line: "WMKK .307/8/1 .T3786. CP1/480 CP2/0 …"  or  "-KWI.231/5/1.0.T8846.3/3671…"
  const loadMsg = findLine(lines, /^-?([A-Z]{3,4})\s*\.\s*\d{1,3}\/\d{1,3}\/\d{1,3}\s*\./);
  if (loadMsg) {
    const dest = loadMsg.m[1];
    const dm = loadMsg.line.match(/\.\s*T(\d+)\s*\./);
    if (dm) {
      const t = Number(dm[1]);
      if (data.compartmentTotal !== undefined && t !== data.compartmentTotal) {
        issues.push(issue('COMPARTMENT_MISMATCH', 'WARNING', `Load message total T${t} ≠ LOAD IN COMPARTMENTS ${data.compartmentTotal}`, { docId: ctx.docId, evidence: loadMsg.line }));
      }
    }
    if (dialect === 'AIRASIA_X') {
      // fill compartments that were not listed in the block (CP2/CP4 = 0)
      for (const m of loadMsg.line.matchAll(/\bCP([1-5])\s*\/\s*(\d+)/g)) {
        const k = Number(m[1]) as 1 | 2 | 3 | 4 | 5;
        const v = Number(m[2]);
        if (data.compartments[k] === undefined) data.compartments[k] = v;
        else if (data.compartments[k] !== v) {
          issues.push(issue('COMPARTMENT_MISMATCH', 'WARNING', `CP${k}: block says ${data.compartments[k]}, load message says ${v}`, { docId: ctx.docId, evidence: loadMsg.line }));
        }
      }
    }
    if (routeFromRow.destination && dest.length === routeFromRow.destination.length && dest !== routeFromRow.destination) {
      issues.push(issue('INTRA_DOCUMENT_MISMATCH', 'WARNING', `Route row destination ${routeFromRow.destination} ≠ load message destination ${dest}`, { docId: ctx.docId, evidence: loadMsg.line }));
    }
  }

  // passengers
  const paxHit = findLine(lines, /PASSENGER\/CABIN BAG\s+(\d+)/);
  if (paxHit) {
    data.cabinBagWeight = toInt(paxHit.m[1]);
    const window = lines.slice(paxHit.idx, paxHit.idx + 4).map((l) => l.line).join(' ');
    const pm = window.match(/(\d{1,3})\s*\/\s*(\d{1,3})\s*\/\s*(\d{1,3})\s+TTL\s+(\d{1,3})/);
    if (pm) {
      const counts: PaxCounts = { adult: Number(pm[1]), child: Number(pm[2]), infant: Number(pm[3]), total: Number(pm[4]) };
      data.passengers = counts;
      data.passengersPrinted = { ...counts };
      if (counts.adult + counts.child + counts.infant !== counts.total) {
        issues.push(issue('PAX_COUNT_MISMATCH', 'WARNING', `TTL ${counts.total} ≠ ${counts.adult}+${counts.child}+${counts.infant}`, { docId: ctx.docId, evidence: pm[0] }));
      }
    } else {
      issues.push(issue('MISSING_FIELD', 'WARNING', 'Passenger counts (A/C/I TTL) not found', { docId: ctx.docId }));
    }
    const cls = window.match(/\bPAX\s+(\d+)\s*\/\s*(\d+)/);
    if (cls) data.classSplit = { premium: Number(cls[1]), economy: Number(cls[2]) };
  }

  const zoneHit = findLine(lines, /^PAX PER ZONE\b(.*)$/);
  if (zoneHit) {
    const zones: Record<string, number> = {};
    for (const m of zoneHit.m[1].matchAll(/\b([A-F])\s*\/\s*(\d+)/g)) zones[m[1]] = Number(m[2]);
    if (Object.keys(zones).length) data.zones = zones;
  }

  w.payload = (num(/^TOTAL (?:PAYLOAD|TRAFFIC LOAD)\s+(\d+)/)?.v[0]);
  w.dow = num(/^DRY OPERATING WEIGHT\s+(\d+)/)?.v[0];
  const zfw = num(/^ZERO FUEL WEIGHT ACTUAL\s+(\d+)(?:\s+MAX\s+(\d+))?/);
  w.zfw = zfw?.v[0];
  w.zfwMax = zfw?.v[1];
  w.takeoffFuel = num(/^TAKE ?OFF FUEL\s+(\d+)/)?.v[0];
  const tow = num(/^TAKE ?OFF WEIGHT ACTUAL\s+(\d+)(?:\s+MAX\s+(\d+))?/);
  w.tow = tow?.v[0];
  w.towMax = tow?.v[1];
  w.tripFuel = num(/^TRIP FUEL\s+(\d+)/)?.v[0];
  const lw = num(/^LANDING WEIGHT ACTUAL\s+(\d+)(?:\s+MAX\s+(\d+))?/);
  w.lw = lw?.v[0];
  w.lwMax = lw?.v[1];
  w.underload = num(/UNDERLOAD BEFORE LMC\s+(\d+)/)?.v[0];
  const taxi = findLine(lines, /\bTAXI FUEL\s+(\d+)/);
  if (taxi) {
    w.taxiFuel = toInt(taxi.m[1]);
    const tw = taxi.line.match(/\bTAXI WGT\s+(\d+)(?:\s+MAX(?: WGT)?\s+(\d+))?/);
    if (tw) {
      w.taxiWeight = toInt(tw[1]);
      w.taxiWeightMax = toInt(tw[2]);
    }
  }

  // baggage / EIC (AirAsia: "BAGGAGE/2706 .EIC/1080"; IATA: "SI KWI C 0 M 0 B 380/ 7261 O 580")
  const bagAA = findLine(lines, /\bBAGGAGE\/(\d+)/);
  if (bagAA) {
    data.baggage = { weight: toInt(bagAA.m[1]) };
    data.eic = toInt(bagAA.line.match(/\bEIC\/(\d+)/)?.[1]);
    data.cargoWeight = toInt(bagAA.line.match(/\bCARGO\/(\d+)/)?.[1]);
    data.transit = toInt(bagAA.line.match(/\bTRANSIT\/(\d+)/)?.[1]);
    const parts = [data.baggage.weight, data.eic ?? 0, data.cargoWeight ?? 0, data.transit ?? 0];
    const i = checkSum('Compartment load vs BAGGAGE+EIC+CARGO+TRANSIT', data.compartmentTotal, parts);
    if (i) issues.push({ ...i, code: 'COMPARTMENT_MISMATCH', docId: ctx.docId });
  } else {
    const si = findLine(lines, /^SI [A-Z]{3}\s+C\s+(\d+)\s+M\s+(\d+)\s+B\s+(\d+)\s*\/\s*(\d+)(?:\s+O\s+(\d+))?/);
    if (si) {
      data.baggage = { pieces: toInt(si.m[3]), weight: toInt(si.m[4]) };
      data.cargoWeight = toInt(si.m[1]);
    }
  }

  const notoc = findLine(lines, /\b(?:NO NOTOC|NOTOC\s*:?\s*(NIL|NO|YES))\b/);
  if (notoc) data.notocRequired = notoc.m[1] === 'YES' ? true : false;

  const eob = findLine(lines, /\b(\d+)\s*EOB\b/i) ?? findLine(lines, /\b(\d+)\s*ENGINEER(?:\s*ON\s*BOARD)?\b/i);
  if (eob) data.engineerOnBoard = toInt(eob.m[1]);

  const dens = findLine(lines, /FUEL ?DENSITY\s*:?\s*(\d?\.\d+)/);
  if (dens) data.fuelDensity = Number(dens.m[1]);

  // ── 3. arithmetic guards ─────────────────────────────────────────────────────
  const stamp = (i: ParseIssue | null) => (i ? issues.push({ ...i, docId: ctx.docId }) : undefined);
  stamp(checkSum('TOTAL PAYLOAD', w.payload, [data.compartmentTotal, data.cabinBagWeight]));
  stamp(checkSum('ZERO FUEL WEIGHT', w.zfw, [w.dow, w.payload]));
  stamp(checkSum('TAKE OFF WEIGHT', w.tow, [w.zfw, w.takeoffFuel]));
  stamp(checkDifference('LANDING WEIGHT', w.lw, w.tow, w.tripFuel));
  stamp(checkLimit('ZFW', w.zfw, w.zfwMax));
  stamp(checkLimit('TOW', w.tow, w.towMax));
  stamp(checkLimit('LW', w.lw, w.lwMax));
  const compSum = Object.values(data.compartments).reduce((a, b) => a + (b ?? 0), 0);
  if (data.compartmentTotal !== undefined && Object.keys(data.compartments).length && compSum !== data.compartmentTotal) {
    issues.push(issue('COMPARTMENT_MISMATCH', 'ERROR', `Compartments sum to ${compSum} but LOAD IN COMPARTMENTS is ${data.compartmentTotal}`, { docId: ctx.docId }));
  }
  if (data.zones && data.passengers) {
    const zsum = Object.values(data.zones).reduce((a, b) => a + b, 0);
    if (zsum !== data.passengers.adult + data.passengers.child) {
      issues.push(issue('PAX_COUNT_MISMATCH', 'WARNING', `PAX PER ZONE sums to ${zsum} but adults+children is ${data.passengers.adult + data.passengers.child}`, { docId: ctx.docId }));
    }
  }

  // flight day suffix vs date (KU158/10 + 10OCT26)
  const identity = collector.finalize();
  const fn = identity.flightNumber?.value;
  const dt = identity.date?.value;
  if (fn?.daySuffix !== undefined && dt && fn.daySuffix !== dayOfMonth(dt)) {
    issues.push(issue('DAY_SUFFIX_MISMATCH', 'WARNING', `Flight day suffix ${fn.daySuffix} ≠ date day ${dayOfMonth(dt)}`, { docId: ctx.docId }));
  }

  return {
    docId: ctx.docId,
    fileName: ctx.fileName,
    docType: 'PAX_LOADSHEET',
    dialect,
    category: 'PASSENGER',
    classification: { docType: 'PAX_LOADSHEET', dialect, confidence: 1, matched: [] },
    identity,
    paxLoadsheet: data,
    issues: [...collector.issues, ...issues],
  };
}

// ───────────────────────── handwritten overlay (vision) ─────────────────────────

/**
 * Applies handwritten LMC / corrections to a parsed loadsheet. Per operations rule the
 * hand-written value is ground truth; we keep the printed value and raise a visible warning.
 */
export function applyLoadsheetOverlay(doc: ParsedDocument, overlay: HandwrittenOverlay): ParsedDocument {
  const data = doc.paxLoadsheet;
  if (!data) return doc;
  const issues = [...doc.issues];
  const next: PaxLoadsheetData = { ...data, overlay };

  if (overlay.lmc?.length) {
    const total = overlay.lmcTotal ?? overlay.lmc.reduce((a, e) => a + e.weight, 0);
    next.lmcTotal = total;
    const w = data.weights;
    next.postLmc = {
      zfw: w.zfw !== undefined ? w.zfw + total : undefined,
      tow: w.tow !== undefined ? w.tow + total : undefined,
      lw: w.lw !== undefined ? w.lw + total : undefined,
    };
    issues.push(issue('HANDWRITTEN_CORRECTION_APPLIED', 'WARNING', `El yazısı LMC uygulandı: toplam ${total} kg (${overlay.lmc.map((e) => `${e.spec ?? '?'} ${e.weight} kg`).join(', ')})`, { docId: doc.docId, field: 'lmc' }));
    const lim = [
      checkLimit('ZFW after LMC', next.postLmc.zfw, w.zfwMax),
      checkLimit('TOW after LMC', next.postLmc.tow, w.towMax),
      checkLimit('LW after LMC', next.postLmc.lw, w.lwMax),
    ];
    issues.push(...compact(lim).map((i) => ({ ...i, docId: doc.docId })));
  }

  const printed = data.passengersPrinted ?? data.passengers;
  const ov = overlay.passengers;
  const hasPaxLmc = overlay.lmc?.some((e) => e.paxDelta);
  if (printed && (ov || hasPaxLmc)) {
    const p: PaxCounts = { ...printed };
    const explicit = { adult: ov?.adult, child: ov?.child, infant: ov?.infant };
    if (explicit.adult !== undefined) p.adult = explicit.adult;
    if (explicit.child !== undefined) p.child = explicit.child;
    if (explicit.infant !== undefined) p.infant = explicit.infant;
    for (const e of overlay.lmc ?? []) {
      if (!e.paxDelta || !e.paxType) continue;
      const k = e.paxType === 'ADULT' ? 'adult' : e.paxType === 'CHILD' ? 'child' : 'infant';
      if (explicit[k] === undefined) p[k] = p[k] + e.paxDelta;
    }
    const computed = p.adult + p.child + p.infant;
    if (ov?.total !== undefined) {
      if (ov.total !== computed) {
        issues.push(issue('PAX_COUNT_MISMATCH', 'WARNING', `El yazısı toplam ${ov.total} ≠ ${p.adult}+${p.child}+${p.infant} = ${computed}`, { docId: doc.docId, field: 'passengers' }));
      }
      p.total = ov.total;
    } else {
      p.total = computed;
    }
    p.handwritten = true;
    next.passengers = p;
    issues.push(
      issue(
        'HANDWRITTEN_CORRECTION_APPLIED',
        'WARNING',
        `El yazısı düzeltme uygulandı: yolcu ${printed.adult}/${printed.child}/${printed.infant} TTL ${printed.total} → ${p.adult}/${p.child}/${p.infant} TTL ${p.total}`,
        { docId: doc.docId, field: 'passengers', evidence: `struck: ${(ov?.struckValues ?? []).join(', ') || '-'}` },
      ),
    );
  }

  return { ...doc, paxLoadsheet: next, issues };
}
