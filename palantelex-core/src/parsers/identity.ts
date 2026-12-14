import {
  parseAircraftType,
  parseAirport,
  parseDate,
  parseFlightNumber,
  parseLoadsheetDateToken,
  parseRegistration,
  type DateFormat,
  type FlightNumberOptions,
} from '../guards';
import type { Candidate, FlightNumber, IdentityFields, IdentityKey, ParseIssue } from '../types/flight';
import { issue, prov, type ParseContext } from './text';

/**
 * Collects identity candidates (flight, date, reg, type, route) with guard validation and
 * majority voting across the pages of ONE document.
 *
 * - Every raw value must pass its guard; failures become issues, never values.
 * - If a multi-page document prints different values on different pages we keep the majority
 *   value and raise INTRA_DOCUMENT_MISMATCH (stitched / wrong-page scan).
 */
type AnyValue = string | FlightNumber;

interface Vote {
  key: string;
  count: number;
  candidate: Candidate<AnyValue>;
}

const FIELD_LABEL: Record<IdentityKey, string> = {
  flightNumber: 'Flight number',
  date: 'Date',
  registration: 'Registration',
  aircraftType: 'Aircraft type',
  origin: 'Origin',
  destination: 'Destination',
};

export class IdentityCollector {
  private votes = new Map<IdentityKey, Map<string, Vote>>();
  readonly issues: ParseIssue[] = [];

  constructor(private ctx: ParseContext) {}

  private vote(field: IdentityKey, key: string, value: AnyValue, page: number | undefined, evidence: string, confidence: number) {
    let m = this.votes.get(field);
    if (!m) {
      m = new Map();
      this.votes.set(field, m);
    }
    const existing = m.get(key);
    if (existing) {
      existing.count++;
    } else {
      m.set(key, { key, count: 1, candidate: { value, source: prov(this.ctx, page, evidence, confidence) } });
    }
  }

  private reject(code: ParseIssue['code'], field: IdentityKey, raw: string, detail: string, page: number | undefined) {
    this.issues.push(
      issue(code, 'WARNING', `${FIELD_LABEL[field]} "${raw}" rejected: ${detail}`, {
        field,
        docId: this.ctx.docId,
        evidence: page ? `p${page}: ${raw}` : raw,
      }),
    );
  }

  addFlight(raw: string, page: number | undefined, evidence: string, opts: FlightNumberOptions = {}, confidence = 0.95): boolean {
    const r = parseFlightNumber(raw, opts);
    if (!r.ok) {
      this.reject('INVALID_FLIGHT_NUMBER', 'flightNumber', raw, r.detail, page);
      return false;
    }
    this.vote('flightNumber', r.value.display, r.value, page, evidence, confidence);
    return true;
  }

  addDate(raw: string, format: DateFormat | 'LOADSHEET', page: number | undefined, evidence: string, confidence = 0.95): boolean {
    const r = format === 'LOADSHEET' ? parseLoadsheetDateToken(raw) : parseDate(raw, format);
    if (!r.ok) {
      this.reject('INVALID_DATE', 'date', raw, r.detail, page);
      return false;
    }
    this.vote('date', r.value, r.value, page, evidence, confidence);
    return true;
  }

  addRegistration(raw: string, page: number | undefined, evidence: string, confidence = 0.97): boolean {
    const r = parseRegistration(raw);
    if (!r.ok) {
      this.reject('INVALID_REGISTRATION', 'registration', raw, r.detail, page);
      return false;
    }
    this.vote('registration', r.value, r.value, page, evidence, confidence);
    return true;
  }

  addAircraftType(raw: string, page: number | undefined, evidence: string, confidence = 0.95): boolean {
    const r = parseAircraftType(raw);
    if (!r.ok) {
      this.reject('INVALID_AIRCRAFT_TYPE', 'aircraftType', raw, r.detail, page);
      return false;
    }
    this.vote('aircraftType', r.value, r.value, page, evidence, confidence);
    return true;
  }

  /** Route points always come from structural slots (route row, ORG:/DEST: labels). */
  addAirport(field: 'origin' | 'destination', raw: string, page: number | undefined, evidence: string, confidence = 0.95): boolean {
    const r = parseAirport(raw, { structural: true });
    if (!r.ok) {
      this.reject('INVALID_AIRPORT', field, raw, r.detail, page);
      return false;
    }
    this.vote(field, r.value.iata, r.value.iata, page, evidence, confidence);
    return true;
  }

  has(field: IdentityKey): boolean {
    return (this.votes.get(field)?.size ?? 0) > 0;
  }

  /** Current majority value as a string (flight → display), without emitting mismatch issues. */
  peek(field: IdentityKey): string | undefined {
    const m = this.votes.get(field);
    if (!m || m.size === 0) return undefined;
    return [...m.values()].sort((a, b) => b.count - a.count)[0].key;
  }

  finalize(): IdentityFields {
    const out: IdentityFields = {};
    for (const [field, m] of this.votes) {
      const sorted = [...m.values()].sort((a, b) => b.count - a.count);
      const winner = sorted[0];
      if (sorted.length > 1) {
        this.issues.push(
          issue(
            'INTRA_DOCUMENT_MISMATCH',
            'ERROR',
            `${FIELD_LABEL[field]} differs between pages of the same document: ${sorted.map((v) => `${v.key}×${v.count}`).join(' vs ')}. Using "${winner.key}".`,
            { field, docId: this.ctx.docId },
          ),
        );
      }
      (out as Record<string, Candidate<AnyValue>>)[field] = winner.candidate;
    }
    return out;
  }
}
