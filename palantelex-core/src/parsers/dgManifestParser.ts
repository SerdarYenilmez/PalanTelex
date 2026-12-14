import type { DgData, DgItem, EmergencyContact, ParseIssue, ParsedDocument } from '../types/flight';
import { collectFedexIdentity } from './fedexCommon';
import { IdentityCollector } from './identity';
import { issue, toFloat, toPageTexts, type ParseContext } from './text';

/**
 * FedEx Aircraft DG Manifest / DG Position Summary.
 *
 * Contains the line that caused the "Tail = 397-8040" incident:
 *     FEDEX EXPRESS GOC - (901)397-8040 (US) / (901)397-8065 (NON-US)
 * Phone numbers are parsed here into `emergencyContacts` and NOWHERE else. Identity comes only from
 * the typed header row via `collectFedexIdentity`, where every token is guard-validated.
 */
const PHONE_RE = /(\(\d{3}\)\s?\d{3}-\d{4})\s*\(([A-Z][A-Z -]*)\)/g;
const SUMMARY_ROW = /^(ACCESSIBLE|INACCESSIBLE)?\s*(\d(?:\.\d)?)\s+([A-Z][A-Z /-]*?)\s+(\d+\.\d+)$/;
const POSITION_ROW = /^([A-Z]\d?)\s+((?:BLK\d{6})|(?:[A-Z]{3}\d{4,5}[A-Z0-9]{2}))\s+(\d(?:\.\d)?)\s+(.+?)\s*\|[^|]*?\s(\d+\.\d+)$/;

export function parseDgManifest(ctx: ParseContext, text: string, pages: string[] | undefined): ParsedDocument {
  const pageTexts = toPageTexts(text, pages);
  const collector = new IdentityCollector(ctx);
  const issues: ParseIssue[] = [];
  const data: DgData = { items: [], emergencyContacts: [] };

  collectFedexIdentity(pageTexts, collector);

  const summaryItems: DgItem[] = [];
  const positionItems: DgItem[] = [];
  for (const p of pageTexts) {
    for (const line of p.lines) {
      if (/GOC/.test(line)) {
        for (const m of line.matchAll(PHONE_RE)) {
          const c: EmergencyContact = { label: m[2].trim(), number: m[1].replace(/\s/g, '') };
          if (!data.emergencyContacts.some((x) => x.number === c.number)) data.emergencyContacts.push(c);
        }
      }
      const pr = line.match(POSITION_ROW);
      if (pr) {
        positionItems.push({ position: pr[1], asset: pr[2], classDiv: pr[3], description: pr[4].trim(), weightKg: toFloat(pr[5]) ?? 0 });
        continue;
      }
      const sr = line.match(SUMMARY_ROW);
      if (sr) {
        summaryItems.push({
          accessible: sr[1] ? sr[1] === 'ACCESSIBLE' : undefined,
          classDiv: sr[2],
          description: sr[3].trim(),
          weightKg: toFloat(sr[4]) ?? 0,
        });
      }
    }
  }
  data.items = positionItems.length ? positionItems : summaryItems;

  const identity = collector.finalize();
  if (!identity.registration) {
    issues.push(issue('REGISTRATION_NOT_FOUND', 'WARNING', 'No valid registration in the DG manifest header (phone numbers are never accepted as registration)', { docId: ctx.docId }));
  }

  return {
    docId: ctx.docId,
    fileName: ctx.fileName,
    docType: 'DG_MANIFEST',
    dialect: 'FEDEX_DG',
    category: 'FREIGHTER',
    classification: { docType: 'DG_MANIFEST', dialect: 'FEDEX_DG', confidence: 1, matched: [] },
    identity,
    dg: data,
    issues: [...collector.issues, ...issues],
  };
}
