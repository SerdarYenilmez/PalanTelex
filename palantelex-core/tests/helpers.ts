import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export const fixture = (name: string): string => readFileSync(join(here, 'fixtures', name), 'utf8');

/** Mimics a pdf.js text layer: every run of spaces collapsed to one. */
export const collapseSpaces = (s: string): string => s.replace(/[ \t]+/g, ' ');
