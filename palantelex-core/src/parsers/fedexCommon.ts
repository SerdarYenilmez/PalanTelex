import { IdentityCollector } from './identity';
import type { PageText } from './text';

/**
 * FedEx documents (W&B manifest, onload control sheet, DG manifest) all share one header block:
 *
 *   FLT: 4774-09   LEG DATE: 10/09/26  ORG: SAW  DEST: CDG        ← "labelled" layout (value after label)
 *
 *   FLT:  LEG DATE:  DEP:  DEST:  EQUIP:  ACFT:                   ← "header row" layout (values on the next line)
 *   4774-09 10/09/26 SAW CDG B737-800 OE-IXK
 *
 * Both are read here with TYPED matching: a token only becomes the registration if it passes the
 * registration guard, only becomes an airport if it sits right after the date token of a row that
 * also contains a flight-shaped token, etc. The phone number on the DG GOC line
 * (`(901)397-8040`) can never enter this path.
 *
 * FedEx dates are MM/DD/YY(YY).
 */

const FLIGHT_SHAPE = /^\d{3,4}-\d{1,2}(?:\(\d{1,2}\))?$/;
const DATE_SHAPE = /^\d{1,2}\/\d{1,2}\/(?:\d{2}|\d{4})$/;
const TYPE_SHAPE = /^(?:B?7\d{2}-\d{2,3}[A-Z]{0,2}|A\d{3}(?:-\d{2,3})?|MD-?\d{2}[A-Z]?)$/;
const CONFIG_SHAPE = /^\d{1,2}-POS$/;
const HYPHEN_REG_SHAPE = /^[A-Z0-9]{1,3}-[A-Z0-9]{2,5}$/;

export function collectFedexIdentity(pages: PageText[], collector: IdentityCollector): void {
  for (const { page, lines } of pages) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // ── labelled layout ───────────────────────────────────────────────
      const flt = line.match(/\bFLT:\s*(\d{3,4}-\d{1,2}(?:\(\d{1,2}\))?)(?=\s|$)/);
      if (flt) collector.addFlight(flt[1], page, line, { allowNumericOnly: true });
      const date = line.match(/\bLEG DATE:\s*(\d{1,2}\/\d{1,2}\/(?:\d{2}|\d{4}))(?=\s|$)/);
      if (date) collector.addDate(date[1], 'MDY_SLASH', page, line);
      const org = line.match(/\b(?:ORG|ORIG|DEP):\s*([A-Z]{3})(?=\s|$)/);
      if (org) collector.addAirport('origin', org[1], page, line);
      const dest = line.match(/\bDEST:\s*([A-Z]{3})(?=\s|$)/);
      if (dest) collector.addAirport('destination', dest[1], page, line);
      const eqp = line.match(/\b(?:EQP|EQUIP):\s*(B?7\d{2}-\d{2,3}[A-Z]{0,2}|A\d{3}(?:-\d{2,3})?)(?=\s|$)/);
      if (eqp) collector.addAircraftType(eqp[1], page, line);
      for (const t of line.matchAll(/\b(?:TAIL(?: NO)?|ACFT):\s*([A-Z0-9]{1,4}-[A-Z0-9]{2,5})(?=\s|$)/g)) {
        collector.addRegistration(t[1], page, line);
      }

      // ── header-row layout ─────────────────────────────────────────────
      if (/^FLT:\s+LEG DATE:/.test(line)) {
        // the value row is the first of the next 3 lines that actually contains a flight-shaped token
        for (let j = i + 1; j <= i + 3 && j < lines.length; j++) {
          const tokens = lines[j].split(' ');
          const fi = tokens.findIndex((t) => FLIGHT_SHAPE.test(t));
          if (fi === -1) continue;
          readValueRow(tokens, fi, page, lines[j], collector);
          break;
        }
      }
    }
  }
}

function readValueRow(tokens: string[], flightIdx: number, page: number, rowText: string, collector: IdentityCollector): void {
  const claimed = new Set<number>();
  claimed.add(flightIdx);
  collector.addFlight(tokens[flightIdx], page, rowText, { allowNumericOnly: true });

  const dateIdx = tokens.findIndex((t, i) => i > flightIdx && DATE_SHAPE.test(t));
  if (dateIdx !== -1) {
    claimed.add(dateIdx);
    collector.addDate(tokens[dateIdx], 'MDY_SLASH', page, rowText);
  }

  // the two 3-letter tokens right after the date (or flight) are ORIG and DEST
  const from = dateIdx !== -1 ? dateIdx : flightIdx;
  const airports: number[] = [];
  for (let i = from + 1; i < tokens.length && airports.length < 2; i++) {
    if (/^[A-Z]{3}$/.test(tokens[i])) airports.push(i);
    else if (airports.length === 0) break; // must be adjacent to the date
  }
  if (airports.length === 2) {
    claimed.add(airports[0]);
    claimed.add(airports[1]);
    collector.addAirport('origin', tokens[airports[0]], page, rowText);
    collector.addAirport('destination', tokens[airports[1]], page, rowText);
  }

  tokens.forEach((t, i) => {
    if (claimed.has(i)) return;
    if (TYPE_SHAPE.test(t)) {
      claimed.add(i);
      collector.addAircraftType(t, page, rowText);
    } else if (CONFIG_SHAPE.test(t)) {
      claimed.add(i);
    }
  });
  tokens.forEach((t, i) => {
    if (claimed.has(i)) return;
    if (HYPHEN_REG_SHAPE.test(t)) collector.addRegistration(t, page, rowText);
  });
}
