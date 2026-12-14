import { describe, expect, it } from 'vitest';
import fs from 'fs';
import { parseDocument } from '../src/parserService';
import { mergeDocuments } from '../src/store/masterFlightStore';
import { generateMessages } from '../src/messages';

describe('Real FedEx 4797 - OE-IMD 21 OCT (4-page manifest)', () => {
  const text = fs.readFileSync('C:/Users/hpü/.gemini/antigravity/scratch/fedex_4797_text.txt', 'utf-8');
  const doc = parseDocument({ fileName: 'OE-IMD-4797-21-SAW-LGG-FINAL.pdf', text });

  it('classifies as CARGO_WB_MANIFEST with FREIGHTER category', () => {
    expect(doc.docType).toBe('CARGO_WB_MANIFEST');
    expect(doc.category).toBe('FREIGHTER');
  });

  it('extracts flight identity correctly (OE-IMD, 4797, 21 OCT 2026, SAW-LGG, B737-800)', () => {
    expect(doc.identity.registration?.value).toBe('OE-IMD');
    expect(doc.identity.flightNumber?.value.number).toBe('4797');
    expect(doc.identity.date?.value).toBe('2026-10-21');
    expect(doc.identity.origin?.value).toBe('SAW');
    expect(doc.identity.destination?.value).toBe('LGG');
    expect(doc.identity.aircraftType?.value).toBe('B737-800');
  });

  it('extracts all weights and verifies balance arithmetic', () => {
    const w = doc.cargoWb!.weights;
    expect(w.cargoTotal).toBe(20244);
    expect(w.bow).toBe(39665);
    expect(w.zfw).toBe(59909);
    expect(w.takeoffFuel).toBe(10600);
    expect(w.tow).toBe(70509);
    expect(w.taxiFuel).toBe(200);
    expect(w.ramp).toBe(70709);
    expect(w.tripFuel).toBe(7700);
    expect(w.lw).toBe(62809);
  });

  it('extracts positions: 12 main deck ULDs + lower deck F3 bulk + voids', () => {
    const positions = doc.cargoWb!.positions;
    const ulds = positions.filter(p => p.kind === 'ULD');
    expect(ulds).toHaveLength(12);
    expect(ulds.map(p => p.position)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M']);
    expect(ulds[0]).toMatchObject({ position: 'A', uld: 'AAA10788FX', weightKg: 2215 });
    expect(ulds[11]).toMatchObject({ position: 'M', uld: 'AKE70389FX', weightKg: 530 });

    const bulk = positions.find(p => p.position === 'F3');
    expect(bulk).toMatchObject({ position: 'F3', kind: 'BULK', weightKg: 963 });

    const voids = positions.filter(p => p.kind === 'VOID').map(p => p.position);
    expect(voids).toEqual(['F1', 'F2', 'A1', 'A2', 'A3']);
  });

  it('generates complete freighter messages: MVT, LDM, CPM, UCM', () => {
    const master = mergeDocuments([doc]);
    const result = generateMessages(master);

    const mvt = result.messages.find(m => m.type === 'MVT')!;
    expect(mvt.text).toContain('FX4797/21.OEIMD.SAW');
    expect(mvt.text).toContain('PX0/0');

    const ldm = result.messages.find(m => m.type === 'LDM')!;
    expect(ldm.text).toContain('FX4797/21.OE-IMD');
    expect(ldm.text).toContain('-LGG.0/0/0.T20244');
    expect(ldm.text).toContain('MAIN DECK: 19279 KGS (12 ULD)');
    expect(ldm.text).toContain('LOWER DECK: 963 KGS (BULK F3/963 KGS)');

    const cpm = result.messages.find(m => m.type === 'CPM')!;
    expect(cpm.text).toContain('-A/AAA10788FX/LGG/2215/C');
    expect(cpm.text).toContain('-M/AKE70389FX/LGG/530/C');
    expect(cpm.text).toContain('-F1/N');
    expect(cpm.text).toContain('-F3/LGG/963/B');

    const ucm = result.messages.find(m => m.type === 'UCM' && m.title === 'UCM OUT')!;
    expect(ucm.text).toContain('.AAA10788FX.LGG');
    expect(ucm.text).toContain('.AKE70389FX.LGG');

    console.log('=== FEDEX LDM ===\n' + ldm.text);
    console.log('=== FEDEX CPM ===\n' + cpm.text);
    console.log('=== FEDEX UCM ===\n' + ucm.text);
    console.log('=== FEDEX MVT ===\n' + mvt.text);
  });
});
