import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/parserService';
import { extractFromImage, type VisionImage, type VisionProvider } from '../src/vision/visionService';
import { cell, lirPayload, tripInfoPayload, upright } from './samples';

const trip = (over: Record<string, unknown> = {}) => parseDocument({ fileName: 'tripinfo.jpg', vision: tripInfoPayload(over) });
const lir = (over: Record<string, unknown> = {}) => parseDocument({ fileName: 'lir.jpg', vision: lirPayload(over) });

describe('Trip Info (Break-Up Form) — vision payload', () => {
  it('normalizes identity, zones, baggage and crew baggage', () => {
    const d = trip();
    expect(d.docType).toBe('TRIP_INFO_BREAKUP');
    expect(d.identity.flightNumber?.value.display).toBe('D7605');
    expect(d.identity.date?.value).toBe('2026-10-12'); // DD/MM/YYYY
    expect(d.identity.origin?.value).toBe('SAW');
    expect(d.identity.destination?.value).toBe('KUL');
    const t = d.tripInfo!;
    expect(t.zones.map((z) => z.total)).toEqual([3, 47, 134, 132]);
    expect(t.passengers).toEqual({ adult: 307, child: 9, infant: 3, total: 319, handwritten: true });
    expect(t.baggage).toEqual({ pieces: 143, weightKg: 2254 });
    expect(t.crewBaggage).toEqual({ pieces: 5, weightKg: 72 });
  });

  it('reports the struck-and-rewritten value and the stale TOTAL row', () => {
    const d = trip();
    const hw = d.issues.find((i) => i.code === 'HANDWRITTEN_CORRECTION_APPLIED');
    expect(hw?.severity).toBe('WARNING');
    expect(hw?.message).toMatch(/El yazısı düzeltme uygulandı/);
    expect(hw?.message).toMatch(/135→132/);
    const stale = d.issues.find((i) => i.field === 'totalsRow');
    expect(stale?.code).toBe('PAX_COUNT_MISMATCH');
    expect(stale?.message).toMatch(/310/);
  });

  it('rejects a wrong sector made of weight words (ZERO-FUEL class of bug)', () => {
    const d = trip({ sector: { value: 'ZERO-FUEL', confidence: 0.9 } });
    expect(d.identity.origin).toBeUndefined();
    expect(d.identity.destination).toBeUndefined();
    expect(d.issues.filter((i) => i.code === 'INVALID_AIRPORT').length).toBeGreaterThanOrEqual(2);
  });

  it('rejects a phone number as flight number', () => {
    const d = trip({ flightNumber: { value: '(901)397-8040', confidence: 0.9 } });
    expect(d.identity.flightNumber).toBeUndefined();
    expect(d.issues.some((i) => i.code === 'INVALID_FLIGHT_NUMBER')).toBe(true);
  });

  it('warns on an unconfirmed orientation and on low confidence', () => {
    const d = trip({ orientation: { upright: false, confidence: 0.3 }, baggage: { pieces: cell(143, { confidence: 0.3 }), weightKg: cell(2254) } });
    expect(d.issues.filter((i) => i.code === 'LOW_CONFIDENCE').length).toBeGreaterThanOrEqual(2);
  });

  it('flags an implausible baggage average (digit misread)', () => {
    const d = trip({ baggage: { pieces: cell(143), weightKg: cell(22540) } });
    expect(d.issues.some((i) => i.code === 'LOW_CONFIDENCE' && i.field === 'baggage')).toBe(true);
  });

  it('flags zone arithmetic that does not add up', () => {
    const d = trip({ zones: [{ zone: 1, adult: cell(3), child: cell(0), infant: cell(0), total: cell(5) }] });
    expect(d.issues.some((i) => i.code === 'PAX_COUNT_MISMATCH' && i.field === 'zone 1')).toBe(true);
  });
});

describe('LIR (Loading Instruction Report) — vision payload', () => {
  it('normalizes header and loading-report positions (synthetic ULD numbers)', () => {
    const d = lir();
    expect(d.docType).toBe('LIR_LOADING_REPORT');
    expect(d.identity.registration?.value).toBe('9M-XXJ');
    const p = d.lir!.positions;
    expect(p.map((x) => [x.position, x.kind])).toEqual([['11L', 'ULD'], ['32', 'ULD'], ['33', 'EMPTY'], ['52', 'BULK']]);
    expect(p[0]).toMatchObject({ uld: 'AKE79208R7', destination: 'KUL', weightKg: 480, handwritten: true });
    expect(d.lir!.crossChecked).toBe(true);
  });

  it('rejects ULD numbers and positions that cannot exist', () => {
    const d = lir({
      loadingReport: [
        { position: '99', entry: 'ULD', uldNumber: 'AKE79208R7', confidence: 0.9 },
        { position: '11L', entry: 'ULD', uldNumber: '397-8040', confidence: 0.9 },
        { position: '32', entry: 'ULD', uldNumber: 'AKE41100AK', destination: 'ZERO', confidence: 0.9 },
      ],
    });
    expect(d.issues.some((i) => i.code === 'INVALID_POSITION')).toBe(true);
    expect(d.issues.some((i) => i.code === 'INVALID_ULD')).toBe(true);
    expect(d.issues.some((i) => i.code === 'INVALID_AIRPORT')).toBe(true);
    expect(d.lir!.positions.map((p) => p.position)).toEqual(['32']);
    expect(d.lir!.positions[0].destination).toBeUndefined();
  });

  it('skips struck-out entries (superseded by the rewritten one)', () => {
    const d = lir({
      loadingReport: [
        { position: '11L', entry: 'ULD', uldNumber: 'AKE11111AK', struck: true, confidence: 0.9 },
        { position: '11L', entry: 'ULD', uldNumber: 'AKE79208R7', confidence: 0.9 },
      ],
    });
    expect(d.lir!.positions).toHaveLength(1);
    expect(d.lir!.positions[0].uld).toBe('AKE79208R7');
    expect(d.issues.some((i) => i.code === 'INTRA_DOCUMENT_MISMATCH')).toBe(false);
  });

  it('flags the same position listed twice', () => {
    const d = lir({
      loadingReport: [
        { position: '11L', entry: 'ULD', uldNumber: 'AKE79208R7', confidence: 0.9 },
        { position: '11L', entry: 'ULD', uldNumber: 'AKE41100AK', confidence: 0.9 },
      ],
    });
    expect(d.issues.some((i) => i.code === 'INTRA_DOCUMENT_MISMATCH')).toBe(true);
  });
});

describe('vision schema errors', () => {
  it.each([null, 'text', 42, [], {}, { docKind: 'WHATEVER' }])('payload %j → UNKNOWN + VISION_SCHEMA_ERROR', (v) => {
    const d = parseDocument({ fileName: 'x.jpg', vision: v });
    expect(d.docType).toBe('UNKNOWN');
    expect(d.issues.some((i) => i.code === 'VISION_SCHEMA_ERROR' && i.severity === 'ERROR')).toBe(true);
  });

  it('survives wrong field types without throwing', () => {
    const d = trip({ zones: 'many', baggage: 5, totalsRow: 'x', flightNumber: 7 });
    expect(d.docType).toBe('TRIP_INFO_BREAKUP');
    expect(d.issues.some((i) => i.code === 'MISSING_FIELD')).toBe(true);
  });
});

describe('extractFromImage — automatic orientation', () => {
  const img: VisionImage = { data: 'AAAA', mimeType: 'image/jpeg' };
  const sideways = { ...lirPayload(), orientation: { upright: false, rotationNeededDeg: 90, confidence: 0.9 } };
  const ok = { ...lirPayload(), orientation: upright };

  it('returns immediately when the first read is upright', async () => {
    const calls: number[] = [];
    const provider: VisionProvider = { extract: async (r) => (calls.push(r.rotationDeg), ok) };
    const r = await extractFromImage(img, provider, { instructions: 'x' });
    expect(calls).toEqual([0]);
    expect(r.rotationDeg).toBe(0);
    expect(r.issues).toEqual([]);
  });

  it('landscape LIR photographed in portrait: rotates as the model advised and reads again', async () => {
    const calls: number[] = [];
    const rotated: number[] = [];
    const provider: VisionProvider = { extract: async (r) => (calls.push(r.rotationDeg), r.rotationDeg === 90 ? ok : sideways) };
    const r = await extractFromImage(img, provider, { instructions: 'x', rotate: async (i, deg) => (rotated.push(deg), { ...i, name: `rot${deg}` }) });
    expect(calls).toEqual([0, 90]);
    expect(rotated).toEqual([90]);
    expect(r.rotationDeg).toBe(90);
    expect(r.attempts).toBe(2);
    expect(r.issues.some((i) => i.code === 'ORIENTATION_CORRECTED')).toBe(true);
    expect(parseDocument({ fileName: 'lir.jpg', vision: r.payload }).docType).toBe('LIR_LOADING_REPORT');
  });

  it('sweeps 90 → 270 → 180 when the model gives no advice, and stops after maxAttempts', async () => {
    const calls: number[] = [];
    const lost = { ...lirPayload(), orientation: { upright: false, confidence: 0.2 } };
    const provider: VisionProvider = { extract: async (r) => (calls.push(r.rotationDeg), lost) };
    const r = await extractFromImage(img, provider, { instructions: 'x', rotate: async (i) => i });
    expect(calls).toEqual([0, 90, 270, 180]);
    expect(r.issues.some((i) => i.code === 'LOW_CONFIDENCE')).toBe(true);
  });

  it('without a rotator it reports that it cannot fix a sideways image', async () => {
    const provider: VisionProvider = { extract: async () => sideways };
    const r = await extractFromImage(img, provider, { instructions: 'x' });
    expect(r.issues.some((i) => i.code === 'ORIENTATION_CORRECTED' && i.severity === 'WARNING')).toBe(true);
    expect(r.attempts).toBe(1);
  });
});
