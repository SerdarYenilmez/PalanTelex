import { describe, expect, it } from 'vitest';
import {
  isKnownIata,
  parseAircraftType,
  parseAirport,
  parseDate,
  parseFedexDestination,
  parseFlightNumber,
  parseLoadsheetDateToken,
  parseRegistration,
  parseUld,
} from '../src/guards';

describe('registration guard', () => {
  it.each(['TC-JNE', '9M-XXU', '9M-XXJ', 'OE-IXK', '9K-APN', 'LY-PNG', 'HZ-AKB', 'A6-EEA', 'D-AIZZ', 'G-EUUU', 'B-6075', 'RA-73008', 'VT-ANA'])(
    'accepts %s',
    (reg) => {
      const r = parseRegistration(reg);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.value).toBe(reg);
    },
  );

  it('REGRESSION: rejects the FedEx GOC phone number that was once read as the tail', () => {
    for (const raw of ['397-8040', '(901)397-8040', '(901) 397-8040', '901-397-8040', '3978040', '397-8065']) {
      const r = parseRegistration(raw);
      expect(r.ok, raw).toBe(false);
    }
  });

  it('the naive regex would have accepted 397-8040 (documenting why it is not enough)', () => {
    expect(/^[A-Z0-9]{1,3}-[A-Z0-9]{1,5}$/.test('397-8040')).toBe(true);
    expect(parseRegistration('397-8040').ok).toBe(false);
  });

  it('rejects numeric-only / coordinate / unknown prefix / bad suffix', () => {
    expect(parseRegistration('12345').ok).toBe(false);
    expect(parseRegistration('41.2753').ok).toBe(false);
    expect(parseRegistration('XX-ABC').ok).toBe(false); // not an ITU prefix
    expect(parseRegistration('OE-123').ok).toBe(false); // digits-only suffix on a letter state
    expect(parseRegistration('OE-I').ok).toBe(false); // too short
    expect(parseRegistration('').ok).toBe(false);
    expect(parseRegistration(null).ok).toBe(false);
    expect(parseRegistration('A330-343').ok).toBe(false); // aircraft type, not a registration
    expect(parseRegistration('737-800').ok).toBe(false);
  });

  it('normalizes dashes, spacing and case', () => {
    expect(parseRegistration(' oe\u2013ixk ')).toEqual({ ok: true, value: 'OE-IXK' });
  });

  it('hyphen-less only on request', () => {
    expect(parseRegistration('9MXXU').ok).toBe(false);
    expect(parseRegistration('9MXXU', { allowHyphenless: true })).toEqual({ ok: true, value: '9M-XXU' });
    expect(parseRegistration('3978040', { allowHyphenless: true }).ok).toBe(false);
  });

  it('accepts US N-numbers', () => {
    expect(parseRegistration('N123AB')).toEqual({ ok: true, value: 'N123AB' });
  });
});

describe('flight number guard', () => {
  it('parses IATA and ICAO styles', () => {
    expect(parseFlightNumber('D7605')).toMatchObject({ ok: true, value: { carrier: 'D7', number: '605', display: 'D7605' } });
    expect(parseFlightNumber('KU158/10')).toMatchObject({ ok: true, value: { carrier: 'KU', number: '158', daySuffix: 10 } });
    expect(parseFlightNumber('J28106/10')).toMatchObject({ ok: true, value: { carrier: 'J2', number: '8106', daySuffix: 10 } });
    expect(parseFlightNumber('AXM605')).toMatchObject({ ok: true, value: { carrier: 'AXM', number: '605' } });
  });

  it('FedEx numeric form: day suffix and leg are not part of the number', () => {
    expect(parseFlightNumber('4774-09', { allowNumericOnly: true })).toMatchObject({ ok: true, value: { number: '4774', daySuffix: 9, display: '4774' } });
    expect(parseFlightNumber('4774-09(1)', { allowNumericOnly: true })).toMatchObject({ ok: true, value: { number: '4774', daySuffix: 9, leg: 1 } });
    expect(parseFlightNumber('4774-9', { allowNumericOnly: true })).toMatchObject({ ok: true, value: { daySuffix: 9 } });
    expect(parseFlightNumber('4774').ok).toBe(false); // numeric only requires opt-in
  });

  it('rejects form headings, registrations and garbage', () => {
    for (const w of ['WEIGHT', 'TOTAL', 'CREW', 'BAGGAGE', 'DATE', 'ZERO', 'FUEL', 'MAX']) expect(parseFlightNumber(w).ok, w).toBe(false);
    expect(parseFlightNumber('9M-XXK').ok).toBe(false);
    expect(parseFlightNumber('397-8040').ok).toBe(false);
    expect(parseFlightNumber('D7-055').ok).toBe(false);
    expect(parseFlightNumber('12345').ok).toBe(false);
    expect(parseFlightNumber('').ok).toBe(false);
  });
});

describe('airport guard', () => {
  it('resolves IATA and ICAO', () => {
    expect(parseAirport('SAW')).toMatchObject({ ok: true, value: { iata: 'SAW', icao: 'LTFJ' } });
    expect(parseAirport('LTFJ')).toMatchObject({ ok: true, value: { iata: 'SAW', input: 'ICAO' } });
    expect(parseAirport('WMKK')).toMatchObject({ ok: true, value: { iata: 'KUL' } });
    expect(parseAirport('OKKK')).toMatchObject({ ok: true, value: { iata: 'KWI' } });
    expect(isKnownIata('CDG')).toBe(true);
  });

  it('REGRESSION: "ZERO FUEL WEIGHT" can never yield airports', () => {
    for (const w of ['ZERO', 'FUEL', 'WEIGHT', 'TAKE', 'TOTAL', 'LOAD', 'CREW']) {
      expect(parseAirport(w).ok, w).toBe(false);
      expect(parseAirport(w, { structural: true }).ok, w).toBe(false);
    }
  });

  it('loadsheet column tokens that are real IATA codes (ADJ, CAB…) are only accepted in structural slots', () => {
    expect(isKnownIata('ADJ')).toBe(true); // Amman-Marka is a real airport
    expect(parseAirport('ADJ').ok).toBe(false);
    expect(parseAirport('ADJ', { structural: true }).ok).toBe(true);
    expect(parseAirport('MAX').ok).toBe(false);
    expect(parseAirport('TTL').ok).toBe(false);
  });

  it('rejects unknown codes and wrong shapes', () => {
    expect(parseAirport('XXX').ok).toBe(false);
    expect(parseAirport('ABCD').ok).toBe(false);
    expect(parseAirport('SA').ok).toBe(false);
    expect(parseAirport('123').ok).toBe(false);
  });

  it('FedEx destination tokens carry a sort suffix', () => {
    expect(parseFedexDestination('CDGH')).toEqual({ ok: true, value: { iata: 'CDG', suffix: 'H' } });
    expect(parseFedexDestination('MEMNZ')).toEqual({ ok: true, value: { iata: 'MEM', suffix: 'NZ' } });
    expect(parseFedexDestination('ZZZH').ok).toBe(false);
  });
});

describe('date guard (explicit formats only)', () => {
  it('FedEx MM/DD vs AirAsia DD/MM', () => {
    expect(parseDate('10/09/26', 'MDY_SLASH')).toEqual({ ok: true, value: '2026-10-09' });
    expect(parseDate('10/09/2026', 'MDY_SLASH')).toEqual({ ok: true, value: '2026-10-09' });
    expect(parseDate('12/10/2026', 'DMY_SLASH')).toEqual({ ok: true, value: '2026-10-12' });
  });
  it('loadsheet tokens', () => {
    expect(parseLoadsheetDateToken('12OCT2026')).toEqual({ ok: true, value: '2026-10-12' });
    expect(parseLoadsheetDateToken('27SEP/2026')).toEqual({ ok: true, value: '2026-09-27' });
    expect(parseLoadsheetDateToken('10OCT26')).toEqual({ ok: true, value: '2026-10-10' });
  });
  it('rejects impossible dates', () => {
    expect(parseDate('31/02/2026', 'DMY_SLASH').ok).toBe(false);
    expect(parseDate('13/13/26', 'MDY_SLASH').ok).toBe(false);
    expect(parseLoadsheetDateToken('12XXX2026').ok).toBe(false);
  });
});

describe('aircraft type / ULD guards', () => {
  it('types', () => {
    expect(parseAircraftType('A330-343')).toEqual({ ok: true, value: 'A330-343' });
    expect(parseAircraftType('B737-800')).toEqual({ ok: true, value: 'B737-800' });
    expect(parseAircraftType('737-800')).toEqual({ ok: true, value: 'B737-800' });
    expect(parseAircraftType('OE-IXK').ok).toBe(false);
    expect(parseAircraftType('397-8040').ok).toBe(false);
  });
  it('ULDs', () => {
    for (const u of ['AKE79208R7', 'PAG28781FX', 'SAA32054FX', 'AAA10582FX', 'AKE62957FX']) expect(parseUld(u).ok, u).toBe(true);
    for (const u of ['BLK000347', '12345', 'AKE1', '']) expect(parseUld(u).ok, u).toBe(false);
  });
});
