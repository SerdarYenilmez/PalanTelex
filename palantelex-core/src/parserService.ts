import { classifyText } from './classifier/documentClassifier';
import { parseCargoWbManifest } from './parsers/cargoWbParser';
import { parseCargoOnloadControl } from './parsers/cargoOcsParser';
import { parseDgManifest } from './parsers/dgManifestParser';
import { parseExportManifest } from './parsers/exportManifestParser';
import { applyLoadsheetOverlay, detectPaxDialect, parsePaxLoadsheet } from './parsers/paxLoadsheetParser';
import { issue, type ParseContext } from './parsers/text';
import { mergeDocuments } from './store/masterFlightStore';
import type { ClassificationResult, DocType, MasterFlight, ParseIssue, ParsedDocument } from './types/flight';
import { normalizeOverlayPayload, normalizeVisionPayload } from './vision/visionSchema';

/**
 * parserService — the public façade of the core engine.
 *
 *   DocumentInput ──▶ classify ──▶ specialized parser ──▶ guards ──▶ ParsedDocument
 *   ParsedDocument[] ──▶ mergeDocuments (authority matrix, flight matching) ──▶ MasterFlight
 *
 * It never throws for bad documents: failures become `ParseIssue`s on the document.
 *
 * Input kinds
 *  - Digital PDFs / text:  `{ text }` or `{ pages }` (text layer from pdf.js, one string per page).
 *  - Handwritten / photographed forms (LIR, Break-Up Form): `{ vision }` = JSON returned by the vision
 *    provider (see vision/visionService.ts). It is schema-validated and guard-checked here.
 *  - Photographed loadsheet: `{ text: <OCR text>, overlay: <vision overlay JSON> }`.
 */
export interface DocumentInput {
  id?: string;
  fileName: string;
  text?: string;
  pages?: string[];
  /** Raw JSON from the vision provider (TRIP_INFO_BREAKUP / LIR_LOADING_REPORT). */
  vision?: unknown;
  /** Raw JSON of a PAX_LOADSHEET_OVERLAY (handwritten LMC / corrected pax counts). */
  overlay?: unknown;
  /** Manual override from the UI when the classifier was unsure. */
  forceDocType?: DocType;
}

let autoId = 0;
const makeId = (fileName: string) => `${fileName}#${++autoId}`;

function emptyDoc(ctx: ParseContext, classification: ClassificationResult, issues: ParseIssue[]): ParsedDocument {
  return {
    docId: ctx.docId,
    fileName: ctx.fileName,
    docType: 'UNKNOWN',
    dialect: 'UNKNOWN',
    category: null,
    classification,
    identity: {},
    issues,
  };
}

export function parseDocument(input: DocumentInput): ParsedDocument {
  const docId = input.id ?? makeId(input.fileName);
  const base: ParseContext = { docId, fileName: input.fileName, docType: 'UNKNOWN' };

  try {
    // ── vision path (handwritten / photographed) ──────────────────────────
    if (input.vision !== undefined && input.text === undefined && !input.pages) {
      return normalizeVisionPayload(input.vision, { docId, fileName: input.fileName });
    }

    const text = input.text ?? (input.pages ? input.pages.join('\f') : '');
    if (!text.trim()) {
      return emptyDoc(base, { docType: 'UNKNOWN', dialect: 'UNKNOWN', confidence: 0, matched: [] }, [
        issue('UNKNOWN_DOCUMENT', 'ERROR', `${input.fileName}: no text content (scanned image? send it through the vision path)`, { docId }),
      ]);
    }

    const classification = classifyText(text);
    const docType = input.forceDocType ?? classification.docType;
    const ctx: ParseContext = { docId, fileName: input.fileName, docType };

    let doc: ParsedDocument;
    switch (docType) {
      case 'PAX_LOADSHEET': {
        const dialect = input.forceDocType ? detectPaxDialect(text) : classification.dialect === 'AIRASIA_X' ? 'AIRASIA_X' : 'IATA_STANDARD';
        doc = parsePaxLoadsheet(ctx, text, input.pages, dialect);
        if (input.overlay !== undefined) {
          const ov = normalizeOverlayPayload(input.overlay);
          doc = ov.overlay ? applyLoadsheetOverlay(doc, ov.overlay) : doc;
          doc = { ...doc, issues: [...doc.issues, ...ov.issues.map((i) => ({ ...i, docId }))] };
        }
        break;
      }
      case 'CARGO_WB_MANIFEST':
        doc = parseCargoWbManifest(ctx, text, input.pages);
        break;
      case 'CARGO_ONLOAD_CONTROL':
        doc = parseCargoOnloadControl(ctx, text, input.pages);
        break;
      case 'EXPORT_MANIFEST':
        doc = parseExportManifest(ctx, text, input.pages);
        break;
      case 'DG_MANIFEST':
        doc = parseDgManifest(ctx, text, input.pages);
        break;
      case 'LIR_LOADING_REPORT':
      case 'TRIP_INFO_BREAKUP':
        return emptyDoc(ctx, classification, [
          issue('UNKNOWN_DOCUMENT', 'WARNING', `${input.fileName} is a ${docType}: handwritten forms must be read through the vision path ({ vision })`, { docId }),
        ]);
      default:
        return emptyDoc(ctx, classification, [
          issue('UNKNOWN_DOCUMENT', 'WARNING', `${input.fileName} could not be classified (best guess: ${classification.runnerUp?.docType ?? 'none'}). Pick a type manually.`, { docId }),
        ]);
    }
    return { ...doc, classification: { ...classification, docType, dialect: doc.dialect } };
  } catch (err) {
    return emptyDoc(base, { docType: 'UNKNOWN', dialect: 'UNKNOWN', confidence: 0, matched: [] }, [
      issue('UNKNOWN_DOCUMENT', 'ERROR', `${input.fileName}: parser crashed — ${(err as Error).message}`, { docId }),
    ]);
  }
}

export interface ParseSession {
  documents: ParsedDocument[];
  master: MasterFlight;
}

export function parseDocuments(inputs: DocumentInput[]): ParseSession {
  const documents = inputs.map(parseDocument);
  return { documents, master: mergeDocuments(documents) };
}

export { mergeDocuments, splitByFlight } from './store/masterFlightStore';
