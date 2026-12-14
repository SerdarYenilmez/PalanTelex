import { parseUld } from '../guards';
import { lbsToKg } from '../guards/weights';
import { profileFor } from '../aircraft/profiles';
import type { OcsData, ParseIssue, ParsedDocument, PositionLoad } from '../types/flight';
import { collectFedexIdentity } from './fedexCommon';
import { IdentityCollector } from './identity';
import { issue, toInt, toPageTexts, type ParseContext } from './text';

/**
 * FedEx Onload Control Sheet (OCS). Weights are printed in **LBS**.
 * Only upper-deck ULD rows are read (lower-deck bulk is on slips). It is a secondary source:
 * identity completion and cross-check of ULD numbers/weights against the W&B manifest.
 */
const ROW_RE = /(?:^|\s)([A-Z]\d?)\s+([A-Z]{3}\d{4,5}[A-Z0-9]{2})\s+([\d,]+)(?:\s+(?:LCK|[A-Z]{2,3}))?(?=\s|$)/g;

export function parseCargoOnloadControl(ctx: ParseContext, text: string, pages: string[] | undefined): ParsedDocument {
  const pageTexts = toPageTexts(text, pages);
  const collector = new IdentityCollector(ctx);
  const issues: ParseIssue[] = [];
  const data: OcsData = { units: 'LBS', positions: [] };

  collectFedexIdentity(pageTexts, collector);
  const profile = profileFor('FREIGHTER', collector.peek('aircraftType'));

  for (const p of pageTexts) {
    const hdr = p.lines.findIndex((l) => /^POS ULD WEIGHT\b/.test(l));
    if (hdr === -1) continue;
    for (let i = hdr + 1; i < p.lines.length; i++) {
      const line = p.lines[i];
      if (/^LOAD VERIFIER SIGNATURE/.test(line)) break;
      for (const m of line.matchAll(ROW_RE)) {
        const pos = m[1];
        const info = profile.describe(pos);
        const uld = parseUld(m[2]);
        if (!info || !uld.ok) {
          issues.push(issue('INVALID_POSITION', 'WARNING', `OCS row "${m[0].trim()}" rejected`, { docId: ctx.docId }));
          continue;
        }
        const lbs = toInt(m[3]);
        const entry: PositionLoad = {
          position: pos,
          deck: info.deck,
          kind: 'ULD',
          uld: uld.value,
          weightLbs: lbs,
          weightKg: lbs !== undefined ? lbsToKg(lbs) : undefined,
          page: p.page,
          confidence: 0.95,
        };
        data.positions.push(entry);
      }
    }
  }
  if (data.positions.length) {
    issues.push(issue('UNIT_CONVERSION', 'INFO', 'Onload Control Sheet weights are in LBS; kg values are derived (×0.45359237) and used for cross-checks only', { docId: ctx.docId }));
  }

  return {
    docId: ctx.docId,
    fileName: ctx.fileName,
    docType: 'CARGO_ONLOAD_CONTROL',
    dialect: 'FEDEX_OCS',
    category: 'FREIGHTER',
    classification: { docType: 'CARGO_ONLOAD_CONTROL', dialect: 'FEDEX_OCS', confidence: 1, matched: [] },
    identity: collector.finalize(),
    ocs: data,
    issues: [...collector.issues, ...issues],
  };
}
