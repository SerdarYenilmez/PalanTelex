import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/parserService';
import { fixture } from './helpers';
import { overlayPayload } from './samples';

const base = () => parseDocument({ fileName: 'ls.txt', text: fixture('airasia_d7605_12oct.txt') });
const withOverlay = (overlay: unknown) => parseDocument({ fileName: 'ls.txt', text: fixture('airasia_d7605_12oct.txt'), overlay });

describe('handwritten loadsheet overlay (12 OCT D7605 — LMC −3 ADULT −231 kg)', () => {
  it('prints 310/9/3 TTL 322 without the overlay', () => {
    expect(base().paxLoadsheet!.passengers).toEqual({ adult: 310, child: 9, infant: 3, total: 322 });
  });

  it('applies the handwritten LMC and corrected count as ground truth, with a visible warning', () => {
    const d = withOverlay(overlayPayload());
    const l = d.paxLoadsheet!;
    expect(l.passengers).toEqual({ adult: 307, child: 9, infant: 3, total: 319, handwritten: true });
    expect(l.passengersPrinted).toEqual({ adult: 310, child: 9, infant: 3, total: 322 });
    expect(l.lmcTotal).toBe(-231);
    expect(l.postLmc?.zfw).toBe(151690);
    const warn = d.issues.filter((i) => i.code === 'HANDWRITTEN_CORRECTION_APPLIED');
    expect(warn.length).toBeGreaterThanOrEqual(2); // LMC + passengers
    expect(warn.every((w) => w.severity === 'WARNING' && /El yazısı/.test(w.message))).toBe(true);
  });

  it('derives the new adult count from the LMC pax delta when the total is not rewritten', () => {
    const d = withOverlay(overlayPayload({ passengers: undefined }));
    expect(d.paxLoadsheet!.passengers).toMatchObject({ adult: 307, total: 319, handwritten: true });
  });

  it('flags a handwritten total that disagrees with its parts', () => {
    const d = withOverlay(overlayPayload({ passengers: { total: { final: 320, confidence: 0.9 } } }));
    expect(d.issues.some((i) => i.code === 'PAX_COUNT_MISMATCH')).toBe(true);
  });

  it('rejects a malformed overlay without touching the printed data', () => {
    const d = withOverlay({ docKind: 'SOMETHING_ELSE' });
    expect(d.issues.some((i) => i.code === 'VISION_SCHEMA_ERROR' && i.severity === 'ERROR')).toBe(true);
    expect(d.paxLoadsheet!.passengers).toEqual({ adult: 310, child: 9, infant: 3, total: 322 });
  });

  it('ignores an LMC row with an implausible weight', () => {
    const d = withOverlay(overlayPayload({ lmc: [{ spec: 'ADULT', weight: 231000 }], lmcTotal: undefined, passengers: undefined }));
    expect(d.paxLoadsheet!.lmcTotal).toBeUndefined();
    expect(d.issues.some((i) => i.code === 'VISION_SCHEMA_ERROR')).toBe(true);
  });
});
