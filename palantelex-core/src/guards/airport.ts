import airportTable from '../data/airports.json';
import { fail, ok, type GuardResult } from './result';

/**
 * Airport guard backed by an embedded OurAirports table (IATA → ICAO, ~8.4k airports).
 *
 * Incident this exists for: `ZERO FUEL WEIGHT` was parsed so that "ZERO" became the departure
 * airport and "FUEL" the destination. A 3-letter IATA / 4-letter ICAO whitelist blocks that.
 *
 * Caveat the whitelist alone cannot solve: several loadsheet column tokens ARE real IATA codes
 * (`ADJ` Amman-Marka, `CAB` Cabinda, `MAX` …). So callers distinguish two contexts:
 *   - structural slot (FROM/TO row, ORG:/DEST: label)  → reserved tokens allowed (real airports)
 *   - anything else (free-text scan)                   → reserved tokens rejected
 */
const IATA_TO_ICAO = airportTable as Record<string, string>;
const ICAO_TO_IATA: Record<string, string> = Object.fromEntries(
  Object.entries(IATA_TO_ICAO).map(([iata, icao]) => [icao, iata]),
);

/** Words / loadsheet tokens that must never be read as an airport outside a structural slot. */
export const RESERVED_NON_AIRPORT_TOKENS: ReadonlySet<string> = new Set([
  'ZERO', 'FUEL', 'TAKE', 'OFF', 'WEIGHT', 'TOTAL', 'LOAD', 'CREW', 'DATE', 'TIME', 'FROM', 'TAXI', 'TRIP',
  'LAND', 'DRY', 'PAX', 'MAX', 'ADJ', 'TTL', 'CAB', 'SOC', 'DOI', 'LMC', 'EIC', 'LIZFW', 'NIL', 'BLKD',
  'ACTUAL', 'EDNO', 'DEST', 'SPEC', 'TAX', 'DEC', 'FWD', 'AFT', 'STAB', 'TRIM', 'BAG', 'NO', 'YES',
]);

export type AirportCodeKind = 'IATA' | 'ICAO';

export interface ResolvedAirport {
  iata: string;
  icao: string;
  input: AirportCodeKind;
}

export interface AirportOptions {
  /** True when the token sits in a structural slot (route row / ORG:/DEST: label). */
  structural?: boolean;
  /** Restrict accepted input kind. Default: either. */
  kind?: AirportCodeKind | 'EITHER';
}

export function parseAirport(raw: string | undefined | null, opts: AirportOptions = {}): GuardResult<ResolvedAirport> {
  if (raw == null) return fail('EMPTY', 'no value');
  const s = raw.trim().toUpperCase();
  if (!s) return fail('EMPTY', 'no value');
  if (!/^[A-Z]{3}$|^[A-Z0-9]{4}$/.test(s)) return fail('BAD_FORMAT', `"${raw}" is neither 3-letter IATA nor 4-char ICAO`);

  const kind = opts.kind ?? 'EITHER';
  if (RESERVED_NON_AIRPORT_TOKENS.has(s) && !(opts.structural && s.length === 3 && IATA_TO_ICAO[s])) {
    return fail('RESERVED_WORD', `"${s}" is a loadsheet heading, not an airport`);
  }

  if (s.length === 3 && kind !== 'ICAO') {
    const icao = IATA_TO_ICAO[s];
    if (!icao) return fail('UNKNOWN_AIRPORT', `"${s}" is not a known IATA code`);
    return ok({ iata: s, icao, input: 'IATA' });
  }
  if (s.length === 4 && kind !== 'IATA') {
    const iata = ICAO_TO_IATA[s];
    if (!iata) return fail('UNKNOWN_AIRPORT', `"${s}" is not a known ICAO code`);
    return ok({ iata, icao: s, input: 'ICAO' });
  }
  return fail('BAD_FORMAT', `"${raw}" does not match the expected ${kind} code length`);
}

export function isKnownIata(code: string): boolean {
  return code.length === 3 && code.toUpperCase() in IATA_TO_ICAO;
}

export function icaoToIata(icao: string): string | undefined {
  return ICAO_TO_IATA[icao.toUpperCase()];
}

export function iataToIcao(iata: string): string | undefined {
  return IATA_TO_ICAO[iata.toUpperCase()];
}

/**
 * FedEx destination tokens are `<IATA><sort suffix>` e.g. `CDGH`, `MEMNZ`.
 * Returns the IATA part only when the 3-letter head is a real airport.
 */
export function parseFedexDestination(raw: string): GuardResult<{ iata: string; suffix: string }> {
  const s = raw.trim().toUpperCase();
  if (!/^[A-Z]{3,5}$/.test(s)) return fail('BAD_FORMAT', `"${raw}" is not a FedEx destination token`);
  const head = s.slice(0, 3);
  if (!IATA_TO_ICAO[head]) return fail('UNKNOWN_AIRPORT', `"${head}" is not a known IATA code`);
  return ok({ iata: head, suffix: s.slice(3) });
}
