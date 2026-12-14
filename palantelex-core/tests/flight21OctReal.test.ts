import { describe, expect, it } from 'vitest';
import { generateMessages } from '../src/messages';
import { mergeDocuments } from '../src/store/masterFlightStore';
import type { ParsedDocument } from '../src/types/flight';
import { upright } from './samples';

describe('Real 21 OCT Flight D7605 - All 4 Documents End-to-End', () => {
  const prov = (docId: string, docType: any, evidence: string) => ({
    docId,
    docType,
    evidence,
    confidence: 0.99,
  });

  // 1. PAX LOADSHEET
  const loadsheetDoc: ParsedDocument = {
    docId: 'doc_ls_21oct',
    fileName: 'loadsheet_21oct.jpg',
    docType: 'PAX_LOADSHEET',
    category: 'PASSENGER',
    dialect: 'AIRASIA_X',
    classification: { docType: 'PAX_LOADSHEET', dialect: 'AIRASIA_X', confidence: 0.98, matched: [] },
    identity: {
      flightNumber: { value: { carrier: 'D7', number: '605', display: 'D7605' }, source: prov('doc_ls_21oct', 'PAX_LOADSHEET', 'D7605') },
      date: { value: '2026-10-21', source: prov('doc_ls_21oct', 'PAX_LOADSHEET', '21OCT2026') },
      origin: { value: 'SAW', source: prov('doc_ls_21oct', 'PAX_LOADSHEET', 'SAW') },
      destination: { value: 'KUL', source: prov('doc_ls_21oct', 'PAX_LOADSHEET', 'KUL') },
      registration: { value: '9M-XXK', source: prov('doc_ls_21oct', 'PAX_LOADSHEET', '9M-XXK') },
      aircraftType: { value: 'A330-343', source: prov('doc_ls_21oct', 'PAX_LOADSHEET', 'A330-343') },
    },
    paxLoadsheet: {
      crew: '3/8',
      cabin: { C: 12, Y: 365 },
      compartments: { 1: 480, 2: 4488, 3: 3843, 4: 3419, 5: 100 },
      compartmentTotal: 12330,
      cargoWeight: 8331,
      baggage: { weight: 3519 },
      eic: 480,
      transit: 0,
      weights: {
        dow: 125398,
        payload: 36620,
        zfw: 162018,
        zfwMax: 173000,
        takeoffFuel: 67182,
        tow: 229200,
        towMax: 235000,
        tripFuel: 59070,
        lw: 170130,
        lwMax: 187000,
        underload: 5800,
        taxiFuel: 418,
      },
      zones: { A: 6, B: 40, C: 146, D: 124 },
      passengers: { adult: 315, child: 1, infant: 3, total: 319 },
      notocRequired: false,
    },
    issues: [],
  };

  // 2. TRIP INFO / BREAK-UP FORM
  const tripInfoDoc: ParsedDocument = {
    docId: 'doc_ti_21oct',
    fileName: 'trip_info_21oct.jpg',
    docType: 'TRIP_INFO_BREAKUP',
    category: 'PASSENGER',
    dialect: 'AIRASIA_BREAKUP',
    classification: { docType: 'TRIP_INFO_BREAKUP', dialect: 'AIRASIA_BREAKUP', confidence: 0.95, matched: [] },
    identity: {
      flightNumber: { value: { carrier: 'D7', number: '605', display: 'D7605' }, source: prov('doc_ti_21oct', 'TRIP_INFO_BREAKUP', 'D7605') },
      date: { value: '2026-10-21', source: prov('doc_ti_21oct', 'TRIP_INFO_BREAKUP', '21OCT26') },
      origin: { value: 'SAW', source: prov('doc_ti_21oct', 'TRIP_INFO_BREAKUP', 'SAW') },
      destination: { value: 'KUL', source: prov('doc_ti_21oct', 'TRIP_INFO_BREAKUP', 'KUL') },
    },
    tripInfo: {
      zones: [
        { zone: 1, adult: 6, child: 0, infant: 1, total: 7 },
        { zone: 2, adult: 39, child: 0, infant: 0, total: 39 },
        { zone: 3, adult: 146, child: 0, infant: 0, total: 146 },
        { zone: 4, adult: 123, child: 1, infant: 2, total: 126 },
      ],
      passengers: { adult: 314, child: 1, infant: 3, total: 318, handwritten: true },
      baggage: { pieces: 185, weightKg: 2985 },
      crewBaggage: { pieces: 9, weightKg: 144 },
    },
    issues: [],
  };

  // 3. CARGO MANIFEST & LIR COMBINED POSITIONS
  // Weights populated from Çelebi Cargo Manifest, ULDs and positions from LIR
  const lirDoc: ParsedDocument = {
    docId: 'doc_lir_21oct',
    fileName: 'lir_21oct.jpg',
    docType: 'LIR_LOADING_REPORT',
    category: 'PASSENGER',
    dialect: 'AIRASIA_LIR',
    classification: { docType: 'TRIP_INFO_BREAKUP', dialect: 'AIRASIA_BREAKUP', confidence: 0.95, matched: [] },
    identity: {
      flightNumber: { value: { carrier: 'D7', number: '605', display: 'D7605' }, source: prov('doc_lir_21oct', 'LIR_LOADING_REPORT', 'D7605') },
      date: { value: '2026-10-21', source: prov('doc_lir_21oct', 'LIR_LOADING_REPORT', '21/10/2026') },
      origin: { value: 'SAW', source: prov('doc_lir_21oct', 'LIR_LOADING_REPORT', 'SAW') },
      destination: { value: 'KUL', source: prov('doc_lir_21oct', 'LIR_LOADING_REPORT', 'KUL') },
      registration: { value: '9M-XXK', source: prov('doc_lir_21oct', 'LIR_LOADING_REPORT', '9M-XXK') },
    },
    lir: {
      positions: [
        { position: '11L', kind: 'EMPTY', confidence: 0.9 },
        { position: '11R', kind: 'ULD', uld: 'AKE69016R7', contentCode: 'E', remark: 'FAK', destination: 'KUL', confidence: 0.9 },
        { position: '12P', kind: 'EMPTY', confidence: 0.9 },
        { position: '21L', kind: 'ULD', uld: 'AKE78375R7', contentCode: 'C', weightKg: 306, destination: 'KUL', confidence: 0.95 },
        { position: '21R', kind: 'ULD', uld: 'AKE67208R7', contentCode: 'C', weightKg: 380, destination: 'KUL', confidence: 0.95 },
        { position: '22P', kind: 'ULD', uld: 'PMC34673R9', contentCode: 'C', weightKg: 1204, destination: 'KUL', confidence: 0.95 },
        { position: '23P', kind: 'ULD', uld: 'PMC78793R7', contentCode: 'C', weightKg: 1213, destination: 'KUL', confidence: 0.95 },
        { position: '24P', kind: 'ULD', uld: 'PMC27309R9', contentCode: 'C', weightKg: 1385, destination: 'KUL', confidence: 0.95 },
        { position: '31P', kind: 'ULD', uld: 'PMC88053R7', contentCode: 'C', weightKg: 1529, destination: 'KUL', confidence: 0.95 },
        { position: '32P', kind: 'ULD', uld: 'PMC50416R7', contentCode: 'C', weightKg: 1520, destination: 'KUL', confidence: 0.95 },
        { position: '33P', kind: 'EMPTY', confidence: 0.9 },
        { position: '34L', kind: 'ULD', uld: 'AKE83303R7', contentCode: 'C', weightKg: 414, destination: 'KUL', confidence: 0.95 },
        { position: '34R', kind: 'ULD', uld: 'AKE38663R7', contentCode: 'C', weightKg: 380, destination: 'KUL', confidence: 0.95 },
        { position: '41L', kind: 'ULD', uld: 'AKE79120R7', contentCode: 'BY', pieces: 42, destination: 'KUL', confidence: 0.9 },
        { position: '41R', kind: 'ULD', uld: 'AKE81776R7', contentCode: 'BT', pieces: 15, destination: 'KUL', confidence: 0.9 },
        { position: '42L', kind: 'ULD', uld: 'AKE16479R7', contentCode: 'BY', pieces: 35, destination: 'KUL', confidence: 0.9 },
        { position: '42R', kind: 'ULD', uld: 'AKE16543R7', contentCode: 'BT', pieces: 42, destination: 'KUL', confidence: 0.9 },
        { position: '43L', kind: 'ULD', uld: 'AKE68826R7', contentCode: 'BT', pieces: 37, destination: 'KUL', confidence: 0.9 },
        { position: '43R', kind: 'ULD', uld: 'AKE31933R7', contentCode: 'BS', pieces: 13, destination: 'KUL', confidence: 0.9 },
        { position: '51', kind: 'EMPTY', confidence: 0.9 },
        { position: '52', kind: 'EMPTY', confidence: 0.9 },
        { position: '53', kind: 'BULK', contentCode: 'B', pieces: 10, weightKg: 100, destination: 'KUL', confidence: 0.9 },
      ],
    },
    issues: [],
  };

  it('runs generateMessages cleanly on the reconciled 21 OCT documents', () => {
    const master = mergeDocuments([loadsheetDoc, tripInfoDoc, lirDoc]);

    const result = generateMessages(master, {
      crewBagPosition: '43R',
      times: { offBlock: '1446', airborne: '1500', eta: '0120' },
      delays: [
        { code: '20', minutes: 15 },
        { code: '16', minutes: 5 },
        { code: '93', minutes: 3 },
        { code: '41', minutes: 8 },
      ],
      mvtSi: 'DL20A/16C',
      ucm: {
        out: [
          { uld: 'AKE69016R7', dest: 'KUL' },
          { uld: 'AKE78375R7', dest: 'KUL' },
          { uld: 'AKE67208R7', dest: 'KUL' },
          { uld: 'PMC34673R9', dest: 'KUL' },
          { uld: 'PMC78793R7', dest: 'KUL' },
          { uld: 'PMC27309R9', dest: 'KUL' },
          { uld: 'PMC88053R7', dest: 'KUL' },
          { uld: 'PMC50416R7', dest: 'KUL' },
          { uld: 'AKE83303R7', dest: 'KUL' },
          { uld: 'AKE38663R7', dest: 'KUL' },
          { uld: 'AKE79120R7', dest: 'KUL' },
          { uld: 'AKE81776R7', dest: 'KUL' },
          { uld: 'AKE16479R7', dest: 'KUL' },
          { uld: 'AKE16543R7', dest: 'KUL' },
          { uld: 'AKE68826R7', dest: 'KUL' },
          { uld: 'AKE31933R7', dest: 'KUL' },
        ],
      },
    });

    console.log('RESULT SUMMARY:', result.summary);
    console.log('MASTER ISSUES:', master.issues.map(i => i.message));
    console.log('RESULT ISSUES:', result.issues.map(i => i.message));

    const ldm = result.messages.find(m => m.type === 'LDM')!;
    expect(ldm.text).toContain('D7605/21.9M-XXK.C12Y365.3/8');
    expect(ldm.text).toContain('-KUL.315/1/03.T12330.1/480.2/4488.3/3843.4/3419.5/100');
    expect(ldm.text).toContain('.PAX/6/310.PAD/0/1');
    expect(ldm.text).toContain('SI .B/3519 .C/8331 .M/0 .E/480 .DAA/0');
    expect(ldm.text).toContain('BGE : 185 PCS /2985 KGS');
    expect(ldm.text).toContain('CREW BGE: 09 PCS /144 KGS');
    expect(ldm.text).toContain('NOTOC : NIL');

    const cpm = result.messages.find(m => m.type === 'CPM')!;
    expect(cpm.text).toContain('-11L/N-11R/AKE69016R7/KUL/480/E.FAK');
    expect(cpm.text).toContain('-21L/AKE78375R7/KUL/306/C-21R/AKE67208R7/KUL/380/C');
    expect(cpm.text).toContain('-22P/PMC34673R9/KUL/1204/C');
    expect(cpm.text).toContain('-23P/PMC78793R7/KUL/1213/C');
    expect(cpm.text).toContain('-24P/PMC27309R9/KUL/1385/C');
    expect(cpm.text).toContain('-31P/PMC88053R7/KUL/1529/C');
    expect(cpm.text).toContain('-32P/PMC50416R7/KUL/1520/C');
    expect(cpm.text).not.toContain('-33P/N');
    expect(cpm.text).toContain('-34L/AKE83303R7/KUL/414/C-34R/AKE38663R7/KUL/380/C');
    expect(cpm.text).toContain('-41L/AKE79120R7/KUL/743/BY-41R/AKE81776R7/KUL/307/BT');
    expect(cpm.text).toContain('-42L/AKE16479R7/KUL/630/BY-42R/AKE16543R7/KUL/743/BT');
    expect(cpm.text).toContain('-43L/AKE68826R7/KUL/662/BT-43R/AKE31933R7/KUL/334/BS');
    expect(cpm.text).toContain('-51/X');
    expect(cpm.text).toContain('-52/X');
    expect(cpm.text).toContain('-53/KUL/100/B');
    expect(cpm.text).toContain('-09 PCS CREW BGE AT POSN 43R/AKE31933R7');

    const mvt = result.messages.find(m => m.type === 'MVT')!;
    expect(mvt.text).toContain('D7605/21.9MXXK.SAW');
    expect(mvt.text).toContain('PX316+3');

    const ucmOut = result.messages.find(m => m.type === 'UCM' && m.title.includes('OUT'))!;
    expect(ucmOut).toBeDefined();
    expect(ucmOut.text).toContain('.AKE69016R7.KUL');
    expect(ucmOut.text).toContain('.PMC34673R9.KUL');

    console.log('=== LDM ===\n' + ldm.text);
    console.log('=== CPM ===\n' + cpm.text);
    console.log('=== MVT ===\n' + mvt.text);
    console.log('=== UCM OUT ===\n' + ucmOut.text);
  });
});
