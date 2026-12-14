import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/parserService';
import { collapseSpaces, fixture } from './helpers';

const run = (file: string, text = fixture(file)) => parseDocument({ fileName: file, text });
const bad = (d: ReturnType<typeof run>) => d.issues.filter((i) => i.severity !== 'INFO');

describe('AirAsia X loadsheet (PDF, 27 SEP — 9M-XXK)', () => {
  const d = run('airasia_d7605_27sep.txt');

  it('identity', () => {
    expect(d.docType).toBe('PAX_LOADSHEET');
    expect(d.dialect).toBe('AIRASIA_X');
    expect(d.category).toBe('PASSENGER');
    expect(d.identity.flightNumber?.value).toMatchObject({ carrier: 'D7', number: '605', display: 'D7605' });
    expect(d.identity.date?.value).toBe('2026-09-27'); // "27SEP/2026" variant
    expect(d.identity.registration?.value).toBe('9M-XXK');
    expect(d.identity.aircraftType?.value).toBe('A330-343');
    expect(d.identity.origin?.value).toBe('SAW'); // LTFJ
    expect(d.identity.destination?.value).toBe('KUL'); // WMKK
  });

  it('data + arithmetic', () => {
    const l = d.paxLoadsheet!;
    expect(l.edno).toBe(1);
    expect(l.checkedBy).toBe('TORANOGLU');
    expect(l.cabin).toEqual({ C: 12, Y: 365 });
    expect(l.crew).toBe('3/8');
    expect(l.timeGenerated).toBe('1641LT');
    expect(l.weights).toMatchObject({ dow: 125398, payload: 27705, zfw: 153103, zfwMax: 173000, takeoffFuel: 63182, tow: 216285, towMax: 235000, tripFuel: 55736, lw: 160549, lwMax: 187000, underload: 18715, taxiFuel: 418, taxiWeight: 216703, taxiWeightMax: 235900 });
    expect(l.compartments).toEqual({ 1: 480, 2: 0, 3: 3300, 4: 0, 5: 6 });
    expect(l.compartmentTotal).toBe(3786);
    expect(l.passengers).toEqual({ adult: 307, child: 8, infant: 1, total: 316 });
    expect(l.zones).toEqual({ A: 5, B: 48, C: 142, D: 120 });
    expect(l.baggage).toEqual({ weight: 2706 });
    expect(l.eic).toBe(1080);
    expect(l.notocRequired).toBe(false);
    expect(l.fuelDensity).toBe(0.8);
    expect(bad(d)).toEqual([]);
  });

  it('is independent of column spacing', () => {
    const b = run('x', collapseSpaces(fixture('airasia_d7605_27sep.txt')));
    expect(b.identity.registration?.value).toBe('9M-XXK');
    expect(b.paxLoadsheet).toEqual(d.paxLoadsheet);
    expect(bad(b)).toEqual([]);
  });
});

describe('AirAsia X loadsheet (photo transcription, 12 OCT — 9M-XXJ)', () => {
  const d = run('airasia_d7605_12oct.txt');
  it('identity and arithmetic', () => {
    expect(d.identity.registration?.value).toBe('9M-XXJ');
    expect(d.identity.date?.value).toBe('2026-10-12');
    expect(d.identity.flightNumber?.value.display).toBe('D7605');
    const l = d.paxLoadsheet!;
    expect(l.passengers).toEqual({ adult: 310, child: 9, infant: 3, total: 322 });
    expect(l.compartments).toEqual({ 1: 480, 2: 0, 3: 2701, 4: 0, 5: 15 });
    expect(l.baggage).toEqual({ weight: 2716 });
    expect(l.eic).toBe(480);
    expect(l.zones).toEqual({ A: 3, B: 49, C: 135, D: 132 });
    expect(l.checkedBy).toBe('M.CAN D7-055/04/26');
    expect(l.edno).toBe(1);
    expect(bad(d)).toEqual([]);
  });
});

describe('IATA-standard text loadsheets', () => {
  it('Kuwait Airways KU158 (SAW-KWI, 9K-APN)', () => {
    const d = run('kuwait_ku158.txt');
    expect(d.dialect).toBe('IATA_STANDARD');
    expect(d.identity.flightNumber?.value).toMatchObject({ carrier: 'KU', number: '158', daySuffix: 10 });
    expect(d.identity.date?.value).toBe('2026-10-10');
    expect(d.identity.registration?.value).toBe('9K-APN');
    expect(d.identity.origin?.value).toBe('SAW');
    expect(d.identity.destination?.value).toBe('KWI');
    const l = d.paxLoadsheet!;
    expect(l.edno).toBe(2);
    expect(l.checkedBy).toBe('SAW TEST');
    expect(l.cabin).toEqual({ J: 32, Y: 246 });
    expect(l.crew).toBe('2/8');
    expect(l.passengers).toEqual({ adult: 231, child: 5, infant: 1, total: 237 });
    expect(l.classSplit).toEqual({ premium: 32, economy: 204 });
    expect(l.compartments).toEqual({ 1: 0, 2: 0, 3: 3671, 4: 4221, 5: 954 });
    expect(l.compartmentTotal).toBe(8846);
    expect(l.baggage).toEqual({ pieces: 380, weight: 7261 });
    expect(l.weights).toMatchObject({ dow: 134320, payload: 26356, zfw: 160676, zfwMax: 177000, takeoffFuel: 35300, tow: 195976, towMax: 251000, tripFuel: 15800, lw: 180176, lwMax: 191000, taxiFuel: 400, taxiWeight: 196376, taxiWeightMax: 251900, underload: 10824 });
    expect(l.notocRequired).toBe(true);
    expect(l.fuelDensity).toBe(0.79);
    expect(bad(d)).toEqual([]);
  });

  it('Jazeera J28106 (SAW-GYD, LY-PNG, B737-class)', () => {
    const d = run('jazeera_j28106.txt');
    expect(d.identity.flightNumber?.value).toMatchObject({ carrier: 'J2', number: '8106', daySuffix: 10 });
    expect(d.identity.registration?.value).toBe('LY-PNG');
    expect(d.identity.origin?.value).toBe('SAW');
    expect(d.identity.destination?.value).toBe('GYD');
    const l = d.paxLoadsheet!;
    expect(l.cabin).toEqual({ C: 12, Y: 144 });
    expect(l.passengers).toEqual({ adult: 130, child: 5, infant: 0, total: 135 });
    expect(l.compartmentTotal).toBe(1666);
    expect(l.compartments[1]).toBe(1666);
    expect(l.weights).toMatchObject({ dow: 43417, payload: 12761, zfw: 56178, tow: 66278, lw: 60025 });
    expect(l.edno).toBe(1);
    expect(l.notocRequired).toBe(false);
    expect(bad(d)).toEqual([]);
  });
});

describe('loadsheet guard behaviour', () => {
  it('REGRESSION: a phone number in the identity row can never become the registration', () => {
    const text = fixture('airasia_d7605_12oct.txt').replace('9M-XXJ', '397-8040');
    const d = run('x', text);
    expect(d.identity.registration).toBeUndefined();
    expect(d.issues.some((i) => i.code === 'INVALID_REGISTRATION')).toBe(true);
    expect(d.issues.some((i) => i.code === 'REGISTRATION_NOT_FOUND')).toBe(true);
    // the rest of the identity is still read
    expect(d.identity.flightNumber?.value.display).toBe('D7605');
  });

  it('REGRESSION: "ZERO FUEL WEIGHT ACTUAL" is never an airport pair', () => {
    for (const f of ['airasia_d7605_12oct.txt', 'kuwait_ku158.txt', 'jazeera_j28106.txt']) {
      const d = run(f);
      expect(['ZERO', 'FUEL']).not.toContain(d.identity.origin?.value);
      expect(['ZERO', 'FUEL']).not.toContain(d.identity.destination?.value);
    }
    // even if the route row is replaced by the weight row
    const evil = fixture('kuwait_ku158.txt').replace('SAW KWI KU158/10', 'ZERO FUEL KU158/10');
    const d = run('x', evil);
    expect(d.identity.origin).toBeUndefined();
    expect(d.identity.destination).toBeUndefined();
    expect(d.issues.filter((i) => i.code === 'INVALID_AIRPORT')).toHaveLength(2);
  });

  it('catches a misread weight through the printed arithmetic', () => {
    const text = fixture('kuwait_ku158.txt').replace('DRY OPERATING WEIGHT 134320', 'DRY OPERATING WEIGHT 134820');
    const d = run('x', text);
    expect(d.issues.some((i) => i.code === 'WEIGHT_MATH_MISMATCH' && i.field === 'ZERO FUEL WEIGHT')).toBe(true);
  });

  it('flags exceeded structural limits', () => {
    const text = fixture('kuwait_ku158.txt').replace('ZERO FUEL WEIGHT ACTUAL 160676 MAX 177000', 'ZERO FUEL WEIGHT ACTUAL 160676 MAX 150000');
    const d = run('x', text);
    expect(d.issues.some((i) => i.code === 'LIMIT_EXCEEDED' && i.field === 'ZFW')).toBe(true);
  });

  it('flags passenger total inconsistent with A/C/I split', () => {
    const text = fixture('kuwait_ku158.txt').replace('TTL 237', 'TTL 240');
    expect(run('x', text).issues.some((i) => i.code === 'PAX_COUNT_MISMATCH')).toBe(true);
  });

  it('flags a flight-day suffix that disagrees with the date', () => {
    const text = fixture('kuwait_ku158.txt').replace('KU158/10', 'KU158/11');
    expect(run('x', text).issues.some((i) => i.code === 'DAY_SUFFIX_MISMATCH')).toBe(true);
  });

  it('a real IATA code like ADJ is accepted as destination only from the route row', () => {
    const text = fixture('kuwait_ku158.txt').replace('SAW KWI KU158/10', 'SAW ADJ KU158/10');
    const d = run('x', text);
    expect(d.identity.destination?.value).toBe('ADJ');
  });
});
