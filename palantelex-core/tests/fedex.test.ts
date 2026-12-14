import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/parserService';
import { collapseSpaces, fixture } from './helpers';

const issuesAbove = (doc: ReturnType<typeof parseDocument>, sev: 'WARNING' | 'ERROR') =>
  doc.issues.filter((i) => i.severity === 'ERROR' || (sev === 'WARNING' && i.severity === 'WARNING'));

describe('FedEx W&B manifest (cargo / freighter)', () => {
  const run = (text: string) => parseDocument({ fileName: 'OE-IXK-4774-9-SAW-CDG-FINAL.pdf', text });

  it('reads identity from typed fields — tail is OE-IXK', () => {
    const d = run(fixture('fedex_wb_4774.txt'));
    expect(d.docType).toBe('CARGO_WB_MANIFEST');
    expect(d.category).toBe('FREIGHTER');
    expect(d.identity.registration?.value).toBe('OE-IXK');
    expect(d.identity.flightNumber?.value).toMatchObject({ number: '4774', daySuffix: 9, display: '4774' });
    expect(d.identity.date?.value).toBe('2026-10-09'); // 10/09/26 is MM/DD
    expect(d.identity.origin?.value).toBe('SAW');
    expect(d.identity.destination?.value).toBe('CDG');
    expect(d.identity.aircraftType?.value).toBe('B737-800');
  });

  it('reads the W&B summary and passes every arithmetic check', () => {
    const d = run(fixture('fedex_wb_4774.txt'));
    const w = d.cargoWb!.weights;
    expect(w).toMatchObject({
      cargoTotal: 21977, bow: 39569, bowMac: 8.19, zfw: 61546, zfwMax: 62731, takeoffFuel: 11800,
      tow: 73346, towMax: 77564, taxiFuel: 200, ramp: 73546, rampMax: 77790, tripFuel: 8700, lw: 64646, lwMax: 66360,
    });
    expect(d.cargoWb!.cg).toEqual({ zfcg: 18.5, tocg: 19.5, lcg: 18.7 });
    expect(d.cargoWb!.voids).toEqual(['F1', 'F2', 'A2', 'A3']);
    expect(issuesAbove(d, 'ERROR')).toEqual([]);
    expect(d.issues.filter((i) => i.code === 'WEIGHT_MATH_MISMATCH')).toEqual([]);
  });

  it('reads freighter positions: 12 main-deck ULDs + lower deck bulk/voids; completeness verified', () => {
    const d = run(fixture('fedex_wb_4774.txt'));
    const cw = d.cargoWb!;
    const ulds = cw.positions.filter((p) => p.kind === 'ULD');
    expect(ulds.map((p) => p.position)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M']);
    expect(ulds[0]).toMatchObject({ uld: 'PAG28781FX', weightKg: 1690, deck: 'MAIN' });
    expect(ulds[11]).toMatchObject({ uld: 'AKE62957FX', weightKg: 580 });
    expect(cw.positions.filter((p) => p.kind === 'BULK').map((p) => [p.position, p.weightKg])).toEqual([['F3', 750], ['A1', 844]]);
    expect(cw.positions.filter((p) => p.kind === 'VOID').map((p) => p.position)).toEqual(['F1', 'F2', 'A2', 'A3']);
    expect(cw.mainDeckTotal).toBe(20380);
    expect(cw.lowerDeckTotal).toBe(1594);
    expect(cw.pagesSeen).toEqual([1, 2, 3, 4]);
    expect(d.issues.find((i) => i.code === 'INCOMPLETE_DOCUMENT')).toBeUndefined();
    // 20380 + 1594 = 21974 vs CARGO TOTAL 21977: reported as INFO only (rounding of bulk slips)
    const ct = d.issues.find((i) => i.code === 'CARGO_TOTAL_MISMATCH');
    expect(ct?.severity).toBe('INFO');
  });

  it('page 2 alone is flagged as incomplete (2 of 4 pages missing)', () => {
    const text = fixture('fedex_wb_4774.txt');
    const parts = text.split(/^=====PAGE \d=====$/m);
    const page2only = `=====PAGE 1=====\n${parts[2]}`;
    const d = run(page2only);
    expect(d.issues.some((i) => i.code === 'INCOMPLETE_DOCUMENT')).toBe(true);
    expect(d.identity.registration?.value).toBe('OE-IXK');
  });

  it('is independent of column spacing (pdf.js text layer)', () => {
    const a = run(fixture('fedex_wb_4774.txt'));
    const b = run(collapseSpaces(fixture('fedex_wb_4774.txt')));
    expect(b.identity.registration?.value).toBe('OE-IXK');
    expect(b.cargoWb!.positions).toEqual(a.cargoWb!.positions);
    expect(b.cargoWb!.weights).toEqual(a.cargoWb!.weights);
  });

  it('detects internal arithmetic errors (misread number)', () => {
    const bad = fixture('fedex_wb_4774.txt').replace('ZERO FUEL WEIGHT......  61,546', 'ZERO FUEL WEIGHT......  61,646');
    const d = run(bad);
    expect(d.issues.some((i) => i.code === 'WEIGHT_MATH_MISMATCH' && i.field === 'ZERO FUEL WEIGHT')).toBe(true);
  });

  it('detects a position listed as VOID that carries weight', () => {
    const bad = fixture('fedex_wb_4774.txt').replace('A2  VOID            0', 'A2  BULK          120');
    const d = run(bad);
    expect(d.issues.some((i) => i.code === 'INTRA_DOCUMENT_MISMATCH' && /A2/.test(i.message))).toBe(true);
  });

  it('flags pages that disagree on tail number (stitched file)', () => {
    const text = fixture('fedex_wb_4774.txt');
    const stitched = text.replace('EQP: B737-800             TAIL: OE-IXK', 'EQP: B737-800             TAIL: OE-IXJ');
    const d = run(stitched);
    expect(d.issues.some((i) => i.code === 'INTRA_DOCUMENT_MISMATCH' && i.field === 'registration')).toBe(true);
    expect(d.identity.registration?.value).toBe('OE-IXK'); // majority wins
  });
});

describe('FedEx DG manifest — the 397-8040 regression', () => {
  const run = (text: string) => parseDocument({ fileName: 'OE-IXK-4774-9-SAW-CDG-DG_MANIFEST.pdf', text });

  it('registration is OE-IXK; the GOC phone numbers become emergency contacts only', () => {
    const d = run(fixture('fedex_dg_4774.txt'));
    expect(d.docType).toBe('DG_MANIFEST');
    expect(d.identity.registration?.value).toBe('OE-IXK');
    expect(d.identity.flightNumber?.value).toMatchObject({ number: '4774', daySuffix: 9, leg: 1 });
    expect(d.identity.date?.value).toBe('2026-10-09');
    expect(d.identity.aircraftType?.value).toBe('B737-800');
    expect(d.dg!.emergencyContacts).toEqual([
      { label: 'US', number: '(901)397-8040' },
      { label: 'NON-US', number: '(901)397-8065' },
    ]);
    expect(d.identity.registration?.value).not.toMatch(/397|8040/);
  });

  it('reads DG items and their positions', () => {
    const d = run(fixture('fedex_dg_4774.txt'));
    expect(d.dg!.items).toEqual([{ position: 'F3', asset: 'BLK000347', classDiv: '3', description: 'FLAMMABLE LIQUID', weightKg: 28 }]);
  });

  it('even if text extraction puts the GOC phone line directly under the header, the phone is never taken as tail/airport', () => {
    const text = [
      'WBDG DANGEROUS GOODS SYSTEM 10/09/26(Z)',
      'WB4WB AIRCRAFT DG MANIFEST 19:04:21(Z)',
      'FLT: LEG DATE: ORIG: DEST: EQUIP: CONFIG: ACFT: VERSION:',
      'FEDEX EXPRESS GOC - (901)397-8040 (US) / (901)397-8065 (NON-US)',
      '4774-09(1) 10/09/2026 SAW CDG 737-800 11-POS OE-IXK 1',
      'END OF AIRCRAFT SUMMARY',
    ].join('\n');
    const d = run(text);
    expect(d.identity.registration?.value).toBe('OE-IXK');
    expect(d.identity.origin?.value).toBe('SAW');
    expect(d.identity.destination?.value).toBe('CDG');
  });

  it('if the header row is missing entirely: NO registration (never a phone number) + explicit issue', () => {
    const text = [
      'WBDG DANGEROUS GOODS SYSTEM 10/09/26(Z)',
      'WB4WB AIRCRAFT DG MANIFEST 19:04:21(Z)',
      'FEDEX EXPRESS GOC - (901)397-8040 (US) / (901)397-8065 (NON-US)',
      'ACCESSIBLE 3 FLAMMABLE LIQUID 28.00000',
      'END OF AIRCRAFT SUMMARY',
    ].join('\n');
    const d = run(text);
    expect(d.identity.registration).toBeUndefined();
    expect(d.issues.some((i) => i.code === 'REGISTRATION_NOT_FOUND')).toBe(true);
  });

  it('even a labelled TAIL field containing a phone number is rejected by the guard', () => {
    const text = [
      'WB4WB AIRCRAFT DG MANIFEST',
      'DANGEROUS GOODS SYSTEM',
      'FLT: 4774-09(1) LEG DATE: 10/09/2026 ORG: SAW DEST: CDG',
      'TAIL: 397-8040',
    ].join('\n');
    const d = run(text);
    expect(d.identity.registration).toBeUndefined();
    expect(d.issues.some((i) => i.code === 'INVALID_REGISTRATION' && /397-8040/.test(i.message))).toBe(true);
  });
});

describe('FedEx export manifest', () => {
  const d = parseDocument({ fileName: 'export_1791810965746.pdf', text: fixture('fedex_export_4774.txt') });

  it('identity from the CSV-like header; leg date is NOT taken from the report-generated footer', () => {
    expect(d.docType).toBe('EXPORT_MANIFEST');
    expect(d.identity.registration?.value).toBe('OE-IXK');
    expect(d.identity.flightNumber?.value).toMatchObject({ number: '4774', daySuffix: 9 });
    expect(d.identity.origin?.value).toBe('SAW');
    expect(d.identity.destination?.value).toBe('CDG');
    expect(d.identity.date).toBeUndefined(); // footer says "Mon Oct 12" = print time, leg is 9 Oct
    expect(d.exportManifest!.reportGeneratedAt).toMatch(/Oct 12/);
  });

  it('reads ULD destinations (CDGH → CDG, MEMNZ → MEM), bulk slips and DG flag', () => {
    const p = d.exportManifest!.positions;
    const byPos = (x: string) => p.filter((e) => e.position === x);
    expect(byPos('A')[0]).toMatchObject({ uld: 'PAG28781FX', weightKg: 1690, destination: 'CDG', destinationRaw: 'CDGH' });
    expect(byPos('E')[0]).toMatchObject({ uld: 'SAA36206FX', destination: 'MEM', destinationRaw: 'MEMNZ' });
    expect(byPos('M')[0]).toMatchObject({ uld: 'AKE62957FX', destination: 'MEM' });
    expect(byPos('F3')).toHaveLength(4);
    expect(byPos('F3').find((e) => e.bulkSlip === 'BLK000347')).toMatchObject({ kind: 'BULK', weightKg: 36, hasDG: true });
    expect(byPos('A1')).toHaveLength(3);
    expect(byPos('F1')[0].kind).toBe('VOID');
    expect(p.reduce((a, e) => a + (e.weightKg ?? 0), 0)).toBe(21973);
    expect(d.issues.filter((i) => i.severity !== 'INFO')).toEqual([]);
  });
});

describe('FedEx onload control sheet (LBS)', () => {
  const d = parseDocument({ fileName: 'OE-IXK-4774-1-LoadSheet.pdf', text: fixture('fedex_ocs_4774.txt') });

  it('is NOT treated as a loadsheet; identity read; lbs converted to kg for cross-checks', () => {
    expect(d.docType).toBe('CARGO_ONLOAD_CONTROL');
    expect(d.identity.registration?.value).toBe('OE-IXK');
    expect(d.identity.date?.value).toBe('2026-10-09');
    const a = d.ocs!.positions.find((p) => p.position === 'A')!;
    expect(a).toMatchObject({ uld: 'PAG28781FX', weightLbs: 3726, weightKg: 1690 });
    expect(d.ocs!.positions).toHaveLength(12);
    expect(d.issues.some((i) => i.code === 'UNIT_CONVERSION')).toBe(true);
  });
});
