import type { AircraftCategory, DeckKind } from '../types/flight';

/**
 * Aircraft profiles model the operational difference between a passenger widebody
 * (numbered hold positions 11L … 53) and a freighter (upper-deck A–M, lower-deck F1–F3 / A1–A3).
 * A position is only accepted if the profile says it exists, so "Zone A" can never be read as
 * cargo position A and vice versa.
 */
export interface PositionInfo {
  deck: DeckKind;
  /** Hold / compartment number for passenger belly layouts (1..5). */
  compartment?: number;
}

export interface AircraftProfile {
  id: string;
  category: AircraftCategory;
  describe(position: string): PositionInfo | null;
  /** Human-readable list for UI / errors. */
  layout: string;
}

const A330_PAX: AircraftProfile = {
  id: 'A330_PAX',
  category: 'PASSENGER',
  layout: 'Hold 1: 11-13 · Hold 2: 21-26 · Hold 3: 31-34 · Hold 4: 41-43 · Bulk hold 5: 51-53 (L/R/P suffixes)',
  describe(position) {
    const m = position.toUpperCase().match(/^(1[1-3]|2[1-6]|3[1-4]|4[1-3]|5[1-3])([LRP])?$/);
    if (!m) return null;
    const hold = Number(m[1][0]);
    return { deck: hold === 5 ? 'BULK' : 'HOLD', compartment: hold };
  },
};

/** FedEx B737-800 freighter: main deck A–M (no I), belly F1-F3 forward / A1-A3 aft. */
const B737_800_FREIGHTER: AircraftProfile = {
  id: 'B737_800_FREIGHTER',
  category: 'FREIGHTER',
  layout: 'Main deck: A B C D E F G H J K L M · Lower deck: F1 F2 F3 / A1 A2 A3',
  describe(position) {
    const p = position.toUpperCase();
    if (/^[A-HJ-M]$/.test(p)) return { deck: 'MAIN' };
    if (/^[FA][1-3]$/.test(p)) return { deck: 'LOWER' };
    return null;
  },
};

/** Unknown freighter type: shape-check only (never "anything goes"). */
const GENERIC_FREIGHTER: AircraftProfile = {
  id: 'GENERIC_FREIGHTER',
  category: 'FREIGHTER',
  layout: 'Main deck: single letter · Lower deck: letter+digit',
  describe(position) {
    const p = position.toUpperCase();
    if (/^[A-Z]$/.test(p)) return { deck: 'MAIN' };
    if (/^[A-Z][1-9]$/.test(p)) return { deck: 'LOWER' };
    return null;
  },
};

const GENERIC_PAX: AircraftProfile = {
  id: 'GENERIC_PAX',
  category: 'PASSENGER',
  layout: 'Numbered hold positions',
  describe(position) {
    const m = position.toUpperCase().match(/^(\d{2})([LRP])?$/);
    if (!m) return null;
    return { deck: 'HOLD', compartment: Number(m[1][0]) };
  },
};

export function profileFor(category: AircraftCategory | null, aircraftType?: string): AircraftProfile {
  const t = (aircraftType ?? '').toUpperCase();
  if (category === 'FREIGHTER') return t.startsWith('B737') ? B737_800_FREIGHTER : GENERIC_FREIGHTER;
  if (t.startsWith('A330')) return A330_PAX;
  return GENERIC_PAX;
}

export const PROFILES = { A330_PAX, B737_800_FREIGHTER, GENERIC_FREIGHTER, GENERIC_PAX };
