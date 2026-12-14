import type { ParseIssue } from '../types/flight';
import type { LoadPlan } from './loadPlan';

export type TemplateId = 'AIRASIA_X' | 'KUWAIT' | 'GENERIC_IATA';
export type MessageType = 'MVT' | 'LDM' | 'CPM' | 'UCM';

/** Placeholder written wherever a value could not be established. A message containing it is never "OK". */
export const UNKNOWN_MARK = '???';

/**
 * Operational data that is NOT on any of the uploaded documents (movement times, delay codes …).
 * Whatever is missing becomes a visible placeholder + a MESSAGE_INPUT_MISSING issue — never a guess.
 */
export interface MessageInputs {
  /** Force a template instead of choosing by carrier. */
  template?: TemplateId;
  /** `HHMM` (UTC as the airline files it). */
  times?: { offBlock?: string; airborne?: string; eta?: string };
  delays?: Array<{ code: string; minutes: number }>;
  /** Free text for the MVT `SI` line. */
  mvtSi?: string;
  /** Position that holds the crew baggage (default: the last baggage AKE). */
  crewBagPosition?: string;
  /** Dead-head passengers `.PAD/c/y`. Default 0/0. */
  deadhead?: { c: number; y: number };
  /** Extra airline-specific LDM lines that cannot be derived from the documents (BW/BI, pantry, signature …). */
  extraLdmLines?: string[];
  ucm?: {
    /** ULDs received: `.ULD/STATION/CONTENT` */
    in?: Array<{ uld: string; station: string; content?: string }>;
    /** ULDs removed / sent: `.ULD.DEST` (content type is never written in an OUT block). */
    out?: Array<{ uld: string; dest: string }>;
  };
}

export interface GeneratedMessage {
  type: MessageType;
  /** Several UCMs can exist (IN / OUT); the title tells them apart. */
  title: string;
  text: string;
  /** NEEDS_REVIEW when the text contains a placeholder. */
  status: 'OK' | 'NEEDS_REVIEW';
}

export interface MessageSet {
  template: TemplateId;
  messages: GeneratedMessage[];
  /** Verified numbers and how they were derived (Turkish, one line each). */
  summary: string[];
  /** Everything that deserves a human look (message-generation issues + master-store issues). */
  issues: ParseIssue[];
  plan?: LoadPlan;
}
