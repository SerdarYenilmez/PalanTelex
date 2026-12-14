import type { DocType, ParseIssue, Provenance } from '../types/flight';

/**
 * Text utilities shared by all parsers.
 * Parsers are written against *normalized* lines (single spaces, trimmed) so the same code
 * works for pdfplumber-style layout text and for pdf.js text runs joined per line.
 */

export interface ParseContext {
  docId: string;
  fileName: string;
  docType: DocType;
}

export interface PageText {
  page: number; // 1-based
  lines: string[]; // normalized, empty lines removed
}

export function normalizeLine(line: string): string {
  return line
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/\t/g, ' ')
    .replace(/\r/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}

const PAGE_MARKER = /^={3,}\s*PAGE\s+\d+\s*={3,}$/im;

/** Accepts explicit pages, form-feed separated text, or `=====PAGE n=====` marked text. */
export function splitPages(text: string, pages?: string[]): string[] {
  if (pages && pages.length) return pages;
  if (text.includes('\f')) return text.split('\f');
  if (PAGE_MARKER.test(text)) {
    return text
      .split(/^={3,}\s*PAGE\s+\d+\s*={3,}\s*$/im)
      .map((p) => p)
      .filter((p, i) => i > 0 || p.trim().length > 0);
  }
  return [text];
}

export function toPageTexts(text: string, pages?: string[]): PageText[] {
  return splitPages(text, pages).map((p, i) => ({
    page: i + 1,
    lines: p
      .split(/\n/)
      .map(normalizeLine)
      .filter((l) => l.length > 0),
  }));
}

export function allLines(pages: PageText[]): Array<{ line: string; page: number }> {
  return pages.flatMap((p) => p.lines.map((line) => ({ line, page: p.page })));
}

/** Uppercase, normalized lines joined with \n (keeps `^` multiline anchors usable). */
export function normalizeForClassification(text: string): string {
  return text
    .split(/\r?\n|\f/)
    .map(normalizeLine)
    .filter((l) => l.length > 0)
    .join('\n')
    .toUpperCase();
}

export function toInt(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.replace(/[,\s]/g, '');
  if (!/^-?\d+$/.test(cleaned)) return undefined;
  return Number(cleaned);
}

export function toFloat(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return undefined;
  return Number(cleaned);
}

export function snippet(s: string, max = 140): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function prov(
  ctx: ParseContext,
  page: number | undefined,
  evidence: string,
  confidence = 0.95,
  extra: Partial<Pick<Provenance, 'handwritten' | 'derived'>> = {},
): Provenance {
  return {
    docId: ctx.docId,
    docType: ctx.docType,
    fileName: ctx.fileName,
    page,
    evidence: snippet(evidence),
    confidence,
    ...extra,
  };
}

export function findLine(
  lines: Array<{ line: string; page: number }>,
  re: RegExp,
): { m: RegExpMatchArray; line: string; page: number; idx: number } | null {
  for (let idx = 0; idx < lines.length; idx++) {
    const m = lines[idx].line.match(re);
    if (m) return { m, line: lines[idx].line, page: lines[idx].page, idx };
  }
  return null;
}

/** First non-empty line after a header line (index within the same flat list). */
export function lineAfter(lines: Array<{ line: string; page: number }>, idx: number, offset = 1): { line: string; page: number } | null {
  const l = lines[idx + offset];
  return l ?? null;
}

export const issue = (
  code: ParseIssue['code'],
  severity: ParseIssue['severity'],
  message: string,
  extra: Partial<ParseIssue> = {},
): ParseIssue => ({ code, severity, message, ...extra });
