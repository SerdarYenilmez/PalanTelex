import { describe, expect, it } from 'vitest';
import { mergeDocuments, parseDocument, parseDocuments, splitByFlight, type DocumentInput } from '../src/parserService';
import { fixture } from './helpers';
import { lirPayload, overlayPayload, tripInfoPayload } from './samples';

const fedex = (): DocumentInput[] => [
  { fileName: 'export.pdf', text: fixture('fedex_export_4774.txt') },
  { fileName: 'OE-IXK-4774-9-SAW-CDG-DG_MANIFEST.pdf', text: fixture('fedex_dg_4774.txt') },
  { fileName: 'OE-IXK-4774-9-SAW-CDG-FINAL.pdf', text: fixture('fedex_wb_4774.txt') },
  { fileName: 'OE-IXK-4774-1-LoadSheet.pdf', text: fixture('fedex_ocs_4774.txt') },
];

const pax = (withOverlay = true): DocumentInput[] => [
  { fileName: 'tripinfo.jpg', vision: tripInfoPayload() },
  { fileName: 'lir.jpg', vision: lirPayload() },
  { fileName: 'loadsheet.pdf', text: fixture('airasia_d7605_12oct.txt'), overlay: withOverlay ? overlayPayload() : undefined },
];

const errors = (m: ReturnType<typeof mergeDocuments>) => m.issues.filter((i) => i.severity === 'ERROR');

describe('MasterFlight — FedEx freighter (4 documents, any upload order)', () => {
  const { master } = parseDocuments(fedex());

  it('identity comes from the W&B manifest: tail OE-IXK, never 397-8040', () => {
    expect(master.category).toBe('FREIGHTER');
    expect(master.identity.registration?.value).toBe('OE-IXK');
    expect(master.identity.registration?.source.docType).toBe('CARGO_WB_MANIFEST');
    expect(master.identity.flightNumber?.value.display).toBe('4774');
    expect(master.identity.date?.value).toBe('2026-10-09');
    expect(master.identity.origin?.value).toBe('SAW');
    expect(master.identity.destination?.value).toBe('CDG');
    expect(master.identity.date?.source.docType).toBe('CARGO_WB_MANIFEST');
    expect(JSON.stringify(master.identity)).not.toMatch(/397-8040/);
  });

  it('has no errors; all 4 documents accepted', () => {
    expect(errors(master)).toEqual([]);
    expect(master.documents).toHaveLength(4);
    expect(master.rejectedDocuments).toEqual([]);
  });

  it('positions come from the W&B manifest and are completed with export-manifest destinations', () => {
    expect(master.positionsSource?.docType).toBe('CARGO_WB_MANIFEST');
    const byPos = (p: string) => master.positions.find((x) => x.position === p)!;
    expect(byPos('A')).toMatchObject({ uld: 'PAG28781FX', weightKg: 1690, destination: 'CDG' });
    expect(byPos('E')).toMatchObject({ uld: 'SAA36206FX', destination: 'MEM' });
    expect(master.positions.filter((p) => p.kind === 'ULD')).toHaveLength(12);
  });

  it('DG manifest is attached and agrees with the export manifest flag', () => {
    expect(master.dg?.value.items[0]).toMatchObject({ position: 'F3', classDiv: '3' });
    expect(master.issues.filter((i) => i.field === 'dg')).toEqual([]);
  });

  it('is independent of upload order', () => {
    const rev = parseDocuments([...fedex()].reverse()).master;
    expect(rev.identity.registration?.value).toBe('OE-IXK');
    expect(rev.positions).toEqual(master.positions);
    expect(rev.positionsSource?.docType).toBe('CARGO_WB_MANIFEST');
  });

  it('a lone DG manifest still yields OE-IXK (tail guard), never the GOC number', () => {
    const m = parseDocuments([fedex()[1]]).master;
    expect(m.identity.registration?.value).toBe('OE-IXK');
  });
});

describe('MasterFlight — cross-flight protection', () => {
  it('a Kuwait loadsheet dropped among FedEx documents is rejected, not merged', () => {
    const { master } = parseDocuments([...fedex(), { fileName: 'kuwait.txt', text: fixture('kuwait_ku158.txt') }]);
    expect(master.identity.registration?.value).toBe('OE-IXK');
    expect(master.rejectedDocuments.map((r) => r.fileName)).toEqual(['kuwait.txt']);
    expect(master.issues.some((i) => i.code === 'FLIGHT_MISMATCH' && i.severity === 'ERROR')).toBe(true);
    expect(master.passengers).toBeUndefined();
  });

  it('a loadsheet of another day of the same flight is rejected (date differs)', () => {
    const { master } = parseDocuments([
      { fileName: 'a.txt', text: fixture('airasia_d7605_12oct.txt') },
      { fileName: 'b.txt', text: fixture('airasia_d7605_27sep.txt') },
    ]);
    expect(master.rejectedDocuments).toHaveLength(1);
    expect(master.rejectedDocuments[0].reason).toMatch(/date|registration/);
  });

  it('splitByFlight groups a mixed drop into flights', () => {
    const docs = [...fedex(), { fileName: 'kuwait.txt', text: fixture('kuwait_ku158.txt') }, { fileName: 'jaz.txt', text: fixture('jazeera_j28106.txt') }].map(parseDocument);
    const groups = splitByFlight(docs);
    expect(groups).toHaveLength(3);
    expect(groups.map((g) => g.length).sort()).toEqual([1, 1, 4]);
    for (const g of groups) expect(errors(mergeDocuments(g))).toEqual([]);
  });
});

describe('MasterFlight — passenger flight (loadsheet + overlay + Trip Info + LIR)', () => {
  const { master } = parseDocuments(pax());

  it('identity comes from the loadsheet', () => {
    expect(master.category).toBe('PASSENGER');
    expect(master.identity.flightNumber?.source.docType).toBe('PAX_LOADSHEET');
    expect(master.identity.registration?.value).toBe('9M-XXJ');
    expect(master.identity.date?.value).toBe('2026-10-12');
    expect(master.identity.origin?.value).toBe('SAW');
    expect(master.identity.destination?.value).toBe('KUL');
    expect(errors(master)).toEqual([]);
  });

  it('passengers: handwritten-corrected 307/9/3 TTL 319 agrees with Trip Info — no conflict', () => {
    expect(master.passengers?.value).toMatchObject({ adult: 307, child: 9, infant: 3, total: 319 });
    expect(master.passengers?.alternatives.every((a) => a.agrees)).toBe(true);
    expect(master.issues.some((i) => i.field === 'passengers' && i.code === 'FIELD_CONFLICT')).toBe(false);
    expect(master.issues.some((i) => i.code === 'HANDWRITTEN_CORRECTION_APPLIED')).toBe(true);
  });

  it('baggage: Trip Info (2254 kg / 143 pcs) is authoritative; the loadsheet 2716 kg is a different quantity (crew + AKE tare), so no false conflict', () => {
    expect(master.baggage?.value).toEqual({ pieces: 143, weightKg: 2254 });
    expect(master.baggage?.source.docType).toBe('TRIP_INFO_BREAKUP');
    expect(master.issues.some((i) => i.field === 'baggage')).toBe(false);
    expect(master.crewBaggage?.value).toEqual({ pieces: 5, weightKg: 72 });
  });

  it('positions come from the LIR (handwritten ground truth)', () => {
    expect(master.positionsSource?.docType).toBe('LIR_LOADING_REPORT');
    expect(master.positions.find((p) => p.position === '11L')).toMatchObject({ uld: 'AKE79208R7', handwritten: true });
  });

  it('weights and compartments come from the loadsheet', () => {
    expect(master.loadsheetWeights?.value.zfw).toBe(151921);
    expect(master.compartments?.value[3]).toBe(2701);
  });

  it('without the overlay, handwritten Trip Info overrides the printed 310/9/3 and says so', () => {
    const m = parseDocuments(pax(false)).master;
    expect(m.passengers?.value).toMatchObject({ adult: 307, total: 319 });
    expect(m.passengers?.source.docType).toBe('TRIP_INFO_BREAKUP');
    expect(m.passengers?.handwrittenOverride).toBe(true);
    const w = m.issues.find((i) => i.code === 'HANDWRITTEN_CORRECTION_APPLIED' && i.field === 'passengers');
    expect(w?.message).toMatch(/El yazısı düzeltme uygulandı/);
    expect(w?.message).toMatch(/322/);
  });

  it('a secondary document never overwrites the loadsheet identity (conflict is reported, not merged)', () => {
    const wrong = tripInfoPayload({ flightNumber: { value: 'D7606', confidence: 0.9 } });
    const m = parseDocuments([{ fileName: 'ls.txt', text: fixture('airasia_d7605_12oct.txt') }, { fileName: 'trip.jpg', vision: wrong }]).master;
    expect(m.identity.flightNumber?.value.display).toBe('D7605');
    expect(m.rejectedDocuments.map((r) => r.fileName)).toEqual(['trip.jpg']);
  });

  it('loadsheet alone gives a usable master without errors', () => {
    const m = parseDocuments([{ fileName: 'ls.txt', text: fixture('airasia_d7605_12oct.txt') }]).master;
    expect(m.passengers?.value.total).toBe(322);
    expect(errors(m)).toEqual([]);
  });

  it('Trip Info alone anchors the flight but loadsheet is missing → identity completes from secondary with an INFO', () => {
    const m = parseDocuments([{ fileName: 'trip.jpg', vision: tripInfoPayload() }]).master;
    expect(m.identity.flightNumber?.value.display).toBe('D7605');
    expect(m.issues.some((i) => i.code === 'COMPLETED_FROM_SECONDARY')).toBe(true);
  });
});
