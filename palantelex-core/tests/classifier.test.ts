import { describe, expect, it } from 'vitest';
import { classifyText } from '../src/classifier/documentClassifier';
import { fixture } from './helpers';

describe('DocumentClassifier', () => {
  const cases: Array<[string, string, string?]> = [
    ['airasia_d7605_27sep.txt', 'PAX_LOADSHEET', 'AIRASIA_X'],
    ['airasia_d7605_12oct.txt', 'PAX_LOADSHEET', 'AIRASIA_X'],
    ['kuwait_ku158.txt', 'PAX_LOADSHEET', 'IATA_STANDARD'],
    ['jazeera_j28106.txt', 'PAX_LOADSHEET', 'IATA_STANDARD'],
    ['fedex_wb_4774.txt', 'CARGO_WB_MANIFEST', 'FEDEX_WB'],
    ['fedex_ocs_4774.txt', 'CARGO_ONLOAD_CONTROL', 'FEDEX_OCS'],
    ['fedex_export_4774.txt', 'EXPORT_MANIFEST', 'FEDEX_EXPORT'],
    ['fedex_dg_4774.txt', 'DG_MANIFEST', 'FEDEX_DG'],
  ];

  it.each(cases)('%s → %s', (file, docType, dialect) => {
    const r = classifyText(fixture(file));
    expect(r.docType).toBe(docType);
    if (dialect) expect(r.dialect).toBe(dialect);
    expect(r.confidence).toBeGreaterThan(0.6);
  });

  it('the W&B manifest is not confused with the onload control sheet it references (and vice versa)', () => {
    const wb = classifyText(fixture('fedex_wb_4774.txt'));
    expect(wb.docType).toBe('CARGO_WB_MANIFEST');
    expect(wb.runnerUp?.docType).not.toBe('CARGO_ONLOAD_CONTROL');
    expect(classifyText(fixture('fedex_ocs_4774.txt')).docType).toBe('CARGO_ONLOAD_CONTROL');
  });

  it('works on whitespace-collapsed text (pdf.js style)', () => {
    for (const [file, docType] of cases) {
      expect(classifyText(fixture(file).replace(/[ \t]+/g, ' ')).docType, file).toBe(docType);
    }
  });

  it('classifies handwritten-form OCR titles', () => {
    expect(classifyText('LOADING INSTRUCTION REPORT - A330\nLIR - 330\nINFORMATION CODES').docType).toBe('LIR_LOADING_REPORT');
    expect(classifyText('Break-Up Form (Point A <> Point B)\nClass Breakdown (A330 only)\nTotal Checked Baggage').docType).toBe('TRIP_INFO_BREAKUP');
  });

  it('refuses to guess on unrelated or empty text', () => {
    expect(classifyText('Hello world, this is a restaurant menu').docType).toBe('UNKNOWN');
    expect(classifyText('').docType).toBe('UNKNOWN');
    // a lone weak signal is not enough
    expect(classifyText('LOADSHEET').docType).toBe('UNKNOWN');
  });
});
