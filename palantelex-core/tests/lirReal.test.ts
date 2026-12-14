import { describe, expect, it } from 'vitest';
import { PROFILES } from '../src/aircraft/profiles';
import { generateMessages } from '../src/messages';
import { parseDocument, parseDocuments } from '../src/parserService';
import { lirReal21Oct } from './samples';

describe('real LIR photo - D7605 SAW-KUL 21 OCT (transcription of the user upload)', () => {
  const doc = parseDocument({ fileName: 'lir_21oct.jpg', vision: lirReal21Oct() });
  const byPos = (p: string) => doc.lir!.positions.find((x) => x.position === p)!;

  it('identity', () => {
    expect(doc.docType).toBe('LIR_LOADING_REPORT');
    expect(doc.identity.flightNumber?.value.display).toBe('D7605');
    expect(doc.identity.registration?.value).toBe('9M-XXK');
    expect(doc.identity.date?.value).toBe('2026-10-21');
  });

  it('reads every box: L above R, P pallets, N boxes stay empty', () => {
    const p = doc.lir!.positions;
    expect(p).toHaveLength(19);
    expect(byPos('11L').kind).toBe('EMPTY');
    expect(byPos('12P').kind).toBe('EMPTY');
    expect(byPos('11R')).toMatchObject({ uld: 'AKE69016R7', contentCode: 'E', remark: 'FAK' });
    expect(byPos('43L')).toMatchObject({ uld: 'AKE68826R7', pieces: 37 });
    expect(byPos('43R')).toMatchObject({ uld: 'AKE31933R7', pieces: 13 });
    expect(byPos('32P')).toMatchObject({ uld: 'PMC50416R7', contentCode: 'C' });
    expect(byPos('24P').uld).toBe('PMC27309R9'); // owner code R9 kept as written
    expect(byPos('53').kind).toBe('BULK');
  });

  it('AirAsia R7 is appended where the form shows only the five digits (and nowhere else)', () => {
    const akes = doc.lir!.positions.filter((x) => x.uld?.startsWith('AKE')).map((x) => x.uld);
    expect(akes.every((u) => /R7$/.test(u!))).toBe(true);
    expect(byPos('22P').uld).toBe('PMC34673R9');
  });

  it('piece counts of the six baggage AKEs add up to 184', () => {
    const pcs = ['41L', '41R', '42L', '42R', '43L', '43R'].map((p) => byPos(p).pieces!);
    expect(pcs).toEqual([42, 15, 35, 42, 37, 13]);
    expect(pcs.reduce((a, b) => a + b, 0)).toBe(184);
  });

  it('report vs plan disagreement on 34R (38660 vs 38667) is surfaced, report wins', () => {
    expect(byPos('34R').uld).toBe('AKE38660R7');
    const w = doc.issues.filter((i) => i.code === 'INTRA_DOCUMENT_MISMATCH');
    expect(w).toHaveLength(1);
    expect(w[0].message).toMatch(/34R.*AKE38660R7.*AKE38667R7/);
    expect(doc.issues.filter((i) => i.code === 'LOW_CONFIDENCE').map((i) => i.field)).toContain('position 34R');
  });

  it('positions 25 and 26 exist on the A330 form', () => {
    expect(PROFILES.A330_PAX.describe('26L')).toMatchObject({ compartment: 2 });
    expect(PROFILES.A330_PAX.describe('25R')).toMatchObject({ compartment: 2 });
    expect(PROFILES.A330_PAX.describe('44L')).toBeNull();
  });

  it('CPM from the LIR alone: structure is right, unknown weights are ??? and the message needs review', () => {
    const r = generateMessages(parseDocuments([{ fileName: 'lir.jpg', vision: lirReal21Oct() }]).master);
    const cpm = r.messages.find((m) => m.type === 'CPM')!;
    expect(cpm.status).toBe('NEEDS_REVIEW');
    const lines = cpm.text.split('\n');
    expect(lines.slice(0, 2)).toEqual(['CPM', 'D7605/21OCT.9MXXK.SAW']);
    expect(lines).toContain('-11L/N-11R/AKE69016R7/KUL/???/E.FAK');
    expect(lines).toContain('-12P/N');
    expect(lines).toContain('-21L/AKE78375R7/KUL/???/C-21R/AKE67208R7/KUL/???/C');
    // a pallet loaded on a row whose default form is L/R switches the row to the P form
    expect(lines).toContain('-22P/PMC34673R9/KUL/???/C');
    expect(lines).toContain('-23P/PMC78793R7/KUL/???/C');
    expect(lines).toContain('-24P/PMC27309R9/KUL/???/C');
    expect(lines).toContain('-31P/PMC88053R7/KUL/???/C');
    expect(lines).toContain('-32P/PMC50416R7/KUL/???/C');
    // Operational Rule: when 34L/34R are loaded, physical pallet bay 33P is occupied by them and must NEVER be printed as empty ("-33P/N")
    expect(lines).not.toContain('-33P/N');
    // 34 exists on this form and is written because it is loaded; 25/26/13 are not written
    expect(lines).toContain('-34L/AKE83303R7/KUL/???/C-34R/AKE38660R7/KUL/???/C');
    expect(lines.some((l) => l.startsWith('-25') || l.startsWith('-26') || l.startsWith('-13'))).toBe(false);
    expect(lines).toContain('-41L/AKE79120R7/KUL/???/B-41R/AKE81776R7/KUL/???/B');
    expect(lines).toContain('-51/X');
    expect(lines).toContain('-53/KUL/???/B');
    // no loadsheet / Trip Info: every missing number is reported, nothing is invented
    expect(r.issues.some((i) => i.severity === 'ERROR' && /EIC/.test(i.message))).toBe(true);
    expect(r.issues.some((i) => i.severity === 'ERROR' && /Trip Info/.test(i.message))).toBe(true);
    expect(r.issues.filter((i) => i.severity === 'ERROR' && /a\u011f\u0131rl\u0131k yok/.test(i.message)).length).toBeGreaterThanOrEqual(9);
    expect(r.issues.some((i) => i.code === 'TEMPLATE_ADAPTED')).toBe(false); // every loaded position fits the AirAsia grid
  });
});
