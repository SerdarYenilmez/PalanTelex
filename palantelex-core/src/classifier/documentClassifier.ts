import type { ClassificationResult, Dialect, DocType } from '../types/flight';
import { normalizeForClassification } from '../parsers/text';

/**
 * Step 1 of the pipeline: decide WHAT the document is before any field extraction runs.
 * The file name is never trusted (the FedEx onload control sheet is called "...-LoadSheet.pdf"
 * but is not a loadsheet). Each document type has weighted signatures, some anchored on
 * title lines so that cross-references ("ONLOAD CONTROL SHEET DATA & WEIGHT AND BALANCE
 * VERIFICATION MANIFEST MATCH" in the W&B signature block) can't mislead us.
 */
interface Signal {
  re: RegExp;
  weight: number;
  label: string;
  dialect?: Dialect;
}

interface Signature {
  docType: Exclude<DocType, 'UNKNOWN'>;
  defaultDialect: Dialect;
  signals: Signal[];
}

const SIGNATURES: Signature[] = [
  {
    docType: 'PAX_LOADSHEET',
    defaultDialect: 'IATA_STANDARD',
    signals: [
      { re: /AIRASIA X LOADSHEET/, weight: 10, label: 'AIRASIA X LOADSHEET title', dialect: 'AIRASIA_X' },
      { re: /\bL O A D S H E E T\b/, weight: 9, label: 'spaced L O A D S H E E T title', dialect: 'IATA_STANDARD' },
      { re: /\bLOADSHEET\b/, weight: 4, label: 'LOADSHEET word' },
      { re: /PASSENGER\/CABIN BAG/, weight: 6, label: 'PASSENGER/CABIN BAG row' },
      { re: /DRY OPERATING WEIGHT/, weight: 3, label: 'DRY OPERATING WEIGHT' },
      { re: /ZERO FUEL WEIGHT ACTUAL/, weight: 3, label: 'ZERO FUEL WEIGHT ACTUAL' },
      { re: /UNDERLOAD BEFORE LMC/, weight: 3, label: 'UNDERLOAD BEFORE LMC' },
    ],
  },
  {
    docType: 'CARGO_WB_MANIFEST',
    defaultDialect: 'FEDEX_WB',
    signals: [
      { re: /\*{3} FEDERAL EXPRESS WEIGHT AND BALANCE VERIFICATION MANIFEST \*{3}/, weight: 12, label: 'FEDERAL EXPRESS W&B VERIFICATION MANIFEST title' },
      { re: /CARGO TOTAL\.{2,}/, weight: 6, label: 'CARGO TOTAL leader row' },
      { re: /BOW WEIGHT\.{2,}/, weight: 5, label: 'BOW WEIGHT leader row' },
      { re: /RAMP GROSS WEIGHT\.{2,}/, weight: 4, label: 'RAMP GROSS WEIGHT leader row' },
      { re: /\bVOIDS:/, weight: 2, label: 'VOIDS line' },
    ],
  },
  {
    docType: 'CARGO_ONLOAD_CONTROL',
    defaultDialect: 'FEDEX_OCS',
    signals: [
      { re: /ONLOAD CONTROL SHEET\s+TIME PRINTED/, weight: 12, label: 'ONLOAD CONTROL SHEET title row' },
      { re: /ANTI-TIP CHECK/, weight: 5, label: 'ANTI-TIP CHECK' },
      { re: /\(LBS\)/, weight: 3, label: 'weights in LBS' },
      { re: /LOAD CAPTAIN SIGNATURE/, weight: 2, label: 'LOAD CAPTAIN SIGNATURE' },
    ],
  },
  {
    docType: 'EXPORT_MANIFEST',
    defaultDialect: 'FEDEX_EXPORT',
    signals: [
      { re: /POS ULD CD WEIGHT DEST CB SERVICE CD/, weight: 10, label: 'export manifest column header' },
      { re: /ALL PAPER COPIES ARE FOR REFERENCE ONLY/, weight: 5, label: 'reference-only footer' },
      { re: /\bCONS#/, weight: 4, label: 'CONS# column' },
      { re: /SCREEN METHOD/, weight: 3, label: 'SCREEN METHOD column' },
      { re: /SECURITY SEAL/, weight: 3, label: 'SECURITY SEAL column' },
      { re: /^\d{3,4}-\d{1,2},LEG \d+,/m, weight: 5, label: 'CSV-like header line' },
    ],
  },
  {
    docType: 'DG_MANIFEST',
    defaultDialect: 'FEDEX_DG',
    signals: [
      { re: /DANGEROUS GOODS SYSTEM/, weight: 8, label: 'DANGEROUS GOODS SYSTEM banner' },
      { re: /AIRCRAFT DG (MANIFEST|POSITION SUMMARY)/, weight: 10, label: 'AIRCRAFT DG MANIFEST / POSITION SUMMARY' },
      { re: /FEDEX EXPRESS GOC/, weight: 3, label: 'FedEx GOC line' },
      { re: /END OF (AIRCRAFT|POSITION) SUMMARY/, weight: 4, label: 'end-of-summary marker' },
      { re: /I CERTIFY THAT ALL DGS/, weight: 3, label: 'DG certification text' },
    ],
  },
  {
    docType: 'LIR_LOADING_REPORT',
    defaultDialect: 'AIRASIA_LIR',
    signals: [
      { re: /LOADING INSTRUCTION REPORT/, weight: 12, label: 'LOADING INSTRUCTION REPORT title' },
      { re: /\bLIR\s*-\s*3\d{2}\b/, weight: 6, label: 'LIR-330 tag' },
      { re: /INFORMATION CODES/, weight: 3, label: 'INFORMATION CODES legend' },
      { re: /LOADING REPORT/, weight: 2, label: 'LOADING REPORT block' },
    ],
  },
  {
    docType: 'TRIP_INFO_BREAKUP',
    defaultDialect: 'AIRASIA_BREAKUP',
    signals: [
      { re: /BREAK-? ?UP FORM/, weight: 12, label: 'Break-Up Form title' },
      { re: /POINT A\s*<>\s*POINT B/, weight: 6, label: 'Point A <> Point B' },
      { re: /CLASS BREAKDOWN/, weight: 4, label: 'CLASS BREAKDOWN block' },
      { re: /TOTAL CHECKED BAGGAGE/, weight: 5, label: 'TOTAL CHECKED BAGGAGE row' },
      { re: /CO-MAIL \/ RUSH TAG/, weight: 3, label: 'Co-Mail / Rush Tag row' },
    ],
  },
];

const MIN_SCORE = 8;
const MIN_MARGIN = 0.3;

export function classifyText(rawText: string): ClassificationResult {
  const text = normalizeForClassification(rawText);

  const scored = SIGNATURES.map((sig) => {
    let score = 0;
    const matched: string[] = [];
    let dialect: Dialect = sig.defaultDialect;
    let dialectWeight = -1;
    for (const s of sig.signals) {
      if (s.re.test(text)) {
        score += s.weight;
        matched.push(s.label);
        if (s.dialect && s.weight > dialectWeight) {
          dialect = s.dialect;
          dialectWeight = s.weight;
        }
      }
    }
    return { sig, score, matched, dialect };
  }).sort((a, b) => b.score - a.score);

  const top = scored[0];
  const second = scored[1];
  const margin = top.score > 0 ? (top.score - second.score) / top.score : 0;

  if (top.score < MIN_SCORE || margin < MIN_MARGIN) {
    return {
      docType: 'UNKNOWN',
      dialect: 'UNKNOWN',
      confidence: 0,
      matched: top.matched,
      runnerUp: top.score > 0 ? { docType: top.sig.docType, score: top.score } : undefined,
    };
  }

  const confidence = Math.round((Math.min(1, top.score / 14) * 0.6 + margin * 0.4) * 100) / 100;
  return {
    docType: top.sig.docType,
    dialect: top.dialect,
    confidence,
    matched: top.matched,
    runnerUp: second.score > 0 ? { docType: second.sig.docType, score: second.score } : undefined,
  };
}
