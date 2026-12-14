import { describe, expect, it } from 'vitest';
import { parseDocument } from '../src/parserService';
import { fixture } from './helpers';

describe('parserService.parseDocument', () => {
  it('never throws; unreadable input becomes an issue', () => {
    expect(parseDocument({ fileName: 'empty.pdf', text: '   ' }).issues[0].code).toBe('UNKNOWN_DOCUMENT');
    expect(parseDocument({ fileName: 'none.pdf' }).docType).toBe('UNKNOWN');
  });

  it('an unclassifiable text is UNKNOWN with a hint, not parsed blindly', () => {
    const d = parseDocument({ fileName: 'memo.txt', text: 'Dear all, the cafeteria is closed on Friday. Call (901)397-8040.' });
    expect(d.docType).toBe('UNKNOWN');
    expect(d.identity).toEqual({});
    expect(d.issues[0].code).toBe('UNKNOWN_DOCUMENT');
  });

  it('accepts pdf.js style pages[]', () => {
    const pages = fixture('fedex_wb_4774.txt').split(/^=====PAGE \d=====$/m).slice(1);
    expect(pages).toHaveLength(4);
    const d = parseDocument({ fileName: 'wb.pdf', pages });
    expect(d.docType).toBe('CARGO_WB_MANIFEST');
    expect(d.identity.registration?.value).toBe('OE-IXK');
  });

  it('handwritten doc types arriving as text are redirected to the vision path', () => {
    const d = parseDocument({ fileName: 'tripinfo.txt', text: 'Break-Up Form (Point A <> Point B) Zone 1 Zone 2 Zone 3 Zone 4 Baggage', forceDocType: 'TRIP_INFO_BREAKUP' });
    expect(d.docType).toBe('UNKNOWN');
    expect(d.issues.some((i) => /vision path/.test(i.message))).toBe(true);
  });

  it('forceDocType overrides the classifier', () => {
    const text = fixture('fedex_dg_4774.txt');
    expect(parseDocument({ fileName: 'x', text }).docType).toBe('DG_MANIFEST');
    const forced = parseDocument({ fileName: 'x', text, forceDocType: 'CARGO_WB_MANIFEST' });
    expect(forced.docType).toBe('CARGO_WB_MANIFEST');
  });

  it('carries the classification result and a stable id', () => {
    const d = parseDocument({ fileName: 'ku.txt', text: fixture('kuwait_ku158.txt'), id: 'doc-1' });
    expect(d.docId).toBe('doc-1');
    expect(d.classification.docType).toBe('PAX_LOADSHEET');
    expect(d.classification.confidence).toBeGreaterThan(0.5);
  });
});
