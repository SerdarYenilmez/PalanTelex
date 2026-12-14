import { describe, expect, it } from 'vitest';
import { repairUld } from '../src/guards';
import { generateMessages, renderReport, type MessageInputs } from '../src/messages';
import { parseDocument, parseDocuments, type DocumentInput } from '../src/parserService';
import { fixture } from './helpers';
import { bagAke, lir12Oct, lirPayload, overlayPayload, tripInfoPayload } from './samples';

const docs12Oct = (opts: { lir?: unknown; trip?: unknown; overlay?: boolean } = {}): DocumentInput[] => [
  { fileName: 'loadsheet.pdf', text: fixture('airasia_d7605_12oct.txt'), overlay: opts.overlay === false ? undefined : overlayPayload() },
  { fileName: 'tripinfo.jpg', vision: opts.trip ?? tripInfoPayload() },
  { fileName: 'lir.jpg', vision: opts.lir ?? lir12Oct() },
];

const run = (inputs: MessageInputs = {}, opts: Parameters<typeof docs12Oct>[0] = {}) => generateMessages(parseDocuments(docs12Oct(opts)).master, inputs);
const text = (r: ReturnType<typeof run>, title: string) => r.messages.find((m) => m.title === title)?.text;
const problems = (r: ReturnType<typeof run>) => r.issues.filter((i) => i.severity !== 'INFO');

const FULL_INPUTS: MessageInputs = {
  times: { offBlock: '1446', airborne: '1500', eta: '0120' },
  delays: [
    { code: '20', minutes: 15 },
    { code: '16', minutes: 5 },
    { code: '93', minutes: 3 },
    { code: '41', minutes: 8 },
  ],
  ucm: {
    in: [
      { uld: 'PMC78793R7', station: 'SAW', content: 'C' },
      { uld: 'AKE69527R7', station: 'SAW', content: 'E' },
    ],
    out: [
      { uld: 'AKE69527R7', dest: 'KUL' },
      { uld: 'PMC71971R7', dest: 'KUL' },
    ],
  },
};

describe('AirAsia X — 12 OCT D7605 end to end (real loadsheet + Trip Info numbers, synthetic LIR)', () => {
  const r = run(FULL_INPUTS);

  it('picks the AirAsia X template', () => {
    expect(r.template).toBe('AIRASIA_X');
  });

  it('MVT', () => {
    expect(text(r, 'MVT')).toBe(['MVT', 'D7605/12.9MXXJ.SAW', 'AD1446/1500 EA0120 KUL', 'DL20/16/93/41/0015/0005/0003/0008', 'PX316+3'].join('\n'));
  });

  it('LDM: loadsheet compartments, Zone A = Business, B/C/M/E/DAA split, Trip Info baggage', () => {
    expect(text(r, 'LDM')).toBe(
      [
        'LDM',
        'D7605/12.9M-XXJ.C12Y365.3/8',
        '-KUL.307/9/03.T3196.1/480.3/2701.5/15',
        '.PAX/3/313.PAD/0/0',
        'SI .B/2716 .C/0 .M/0 .E/480 .DAA/0',
        'BGE : 143 PCS /2254 KGS',
        'CREW BGE: 05 PCS /72 KGS',
        'NOTOC : NIL',
        'END',
      ].join('\n'),
    );
  });

  it('CPM: FAK 350, empties 65/X, individual AKE weights from pieces, last AKE equalised to the loadsheet', () => {
    expect(text(r, 'CPM')).toBe(
      [
        'CPM',
        'D7605/12OCT.9MXXJ.SAW',
        '-11L/AKE11111R7/KUL/350/E.FAK-11R/N',
        '-12P/N',
        '-21L/AKE22222R7/KUL/65/X-21R/N',
        '-22L/AKE33333R7/KUL/65/X-22R/N',
        '-23L/N-23R/N',
        '-24P/N',
        '-31L/AKE40001R7/KUL/459/BY-31R/AKE40002R7/KUL/443/BY',
        '-32L/AKE40003R7/KUL/443/BY-32R/AKE40004R7/KUL/443/BY',
        '-33L/AKE40005R7/KUL/428/BY-33R/AKE40006R7/KUL/485/BS',
        '-41L/N-41R/N',
        '-42L/N-42R/N',
        '-43L/N-43R/N',
        '-51/X',
        '-52/KUL/15/B',
        '-53/X',
        'SI',
        '-05 PCS CREW BGE AT POSN 33R/AKE40006R7',
        'END',
      ].join('\n'),
    );
  });

  it('CPM weights add up to the loadsheet: hold 3 = 2701, bulk = 15, equipment = EIC 480', () => {
    const e = r.plan!.entries;
    const sumHold = (h: number, roles: string[]) => e.filter((x) => x.hold === h && roles.includes(x.role)).reduce((a, x) => a + (x.weightKg ?? 0), 0);
    expect(sumHold(3, ['BAG'])).toBe(2701);
    expect(sumHold(5, ['BULK'])).toBe(15);
    expect(e.filter((x) => x.role === 'FAK' || x.role === 'EMPTY').reduce((a, x) => a + (x.weightKg ?? 0), 0)).toBe(480);
  });

  it('never averages: individual weights differ', () => {
    const w = r.plan!.entries.filter((x) => x.role === 'BAG').map((x) => x.weightKg);
    expect(new Set(w).size).toBeGreaterThan(2);
  });

  it('UCM: IN with content codes, OUT without content type', () => {
    expect(text(r, 'UCM IN')).toBe(['UCM', 'D7605/12OCT.9MXXJ.SAW', 'IN', '.PMC78793R7/SAW/C.AKE69527R7/SAW/E', 'END'].join('\n'));
    expect(text(r, 'UCM OUT')).toBe(['UCM', 'D7605/12OCT.9MXXJ.SAW', 'OUT', '.AKE69527R7.KUL.PMC71971R7.KUL', 'END'].join('\n'));
  });

  it('summary shows the computations and nothing needs attention', () => {
    const s = r.summary.join('\n');
    expect(s).toMatch(/FAK: EIC 480 − \(2 boş AKE × 65\) = 350 kg/);
    expect(s).toMatch(/Tek bagaj ağırlığı: 2254 kg ÷ 143 parça = 15\.76/);
    expect(s).toMatch(/Bagaj eşitliği: Loadsheet 2716 − Trip Info 2254 = 462; ekip 72 \+ \(6 bagaj AKE × 65\) = 462 ✓/);
    expect(s).toMatch(/CP3: Loadsheet 2701 kg → son AKE 33R = 485 kg/);
    expect(s).toMatch(/Parça toplamı: LIR 143 = Trip Info 143 ✓/);
    // the only warnings left are the handwritten corrections that were applied (and announced)
    expect(problems(r).every((i) => i.code === 'HANDWRITTEN_CORRECTION_APPLIED' || i.code === 'PAX_COUNT_MISMATCH')).toBe(true);
    expect(r.messages.every((m) => m.status === 'OK')).toBe(true);
  });

  it('report layout: 📊 / ⚠️ / 📋', () => {
    const rep = renderReport(r);
    expect(rep.indexOf('📊 DOĞRULAMA VE HESAP ÖZETİ')).toBeLessThan(rep.indexOf('⚠️ KONTROL GEREKTİREN ALANLAR'));
    expect(rep.indexOf('⚠️ KONTROL GEREKTİREN ALANLAR')).toBeLessThan(rep.indexOf('📋 MESAJLAR'));
    expect(rep).toMatch(/El yazısı/);
  });
});

describe('missing operational inputs become visible placeholders, never guesses', () => {
  it('MVT without times / delays', () => {
    const r = run();
    const mvt = r.messages.find((m) => m.type === 'MVT')!;
    expect(mvt.text).toContain('AD----/---- EA---- KUL');
    expect(mvt.text).not.toContain('DL');
    expect(mvt.status).toBe('NEEDS_REVIEW');
    expect(r.issues.some((i) => i.code === 'MESSAGE_INPUT_MISSING' && /off-block/.test(i.message))).toBe(true);
    expect(renderReport(r)).not.toContain('✅ Tüm belgeler doğrulandı');
  });

  it('UCM is not invented', () => {
    const r = run();
    expect(r.messages.some((m) => m.type === 'UCM')).toBe(false);
  });

  it('no LIR → no CPM, explicit error', () => {
    const r = generateMessages(parseDocuments(docs12Oct().filter((d) => d.fileName !== 'lir.jpg')).master);
    expect(r.messages.some((m) => m.type === 'CPM')).toBe(false);
    expect(r.issues.some((i) => i.severity === 'ERROR' && /LIR/.test(i.message))).toBe(true);
  });

  it('no loadsheet → no LDM', () => {
    const r = generateMessages(parseDocuments(docs12Oct().filter((d) => d.fileName !== 'loadsheet.pdf')).master);
    expect(r.messages.some((m) => m.type === 'LDM')).toBe(false);
  });
});

describe('LIR reading rules enforced in code', () => {
  const lirDoc = (loadingReport: unknown[], header: Record<string, unknown> = {}) => {
    const p = lirPayload({ loadingReport });
    return parseDocument({ fileName: 'lir.jpg', vision: { ...p, header: { ...(p.header as object), ...header } } });
  };

  it('AirAsia: missing owner code gets R7 — only for AirAsia', () => {
    const d = lirDoc([{ position: '11L', entry: 'ULD', uldNumber: 'AKE79208', confidence: 0.9 }]);
    expect(d.lir!.positions[0].uld).toBe('AKE79208R7');
    const kw = lirDoc([{ position: '11L', entry: 'ULD', uldNumber: 'AKE79208', confidence: 0.9 }], { flightNumber: { value: 'KU158', confidence: 0.9 } });
    expect(kw.lir!.positions).toHaveLength(0);
    expect(kw.issues.some((i) => i.code === 'INVALID_ULD')).toBe(true);
  });

  it('OCR shield: S→5, O→0, B→8 in the serial digits only', () => {
    const d = lirDoc([{ position: '11L', entry: 'ULD', uldNumber: 'AKE7S2O8R7', confidence: 0.9 }, { position: '11R', entry: 'ULD', uldNumber: 'AKE4B1O0R7', confidence: 0.9 }]);
    expect(d.lir!.positions.map((p) => p.uld)).toEqual(['AKE75208R7', 'AKE48100R7']);
    expect(d.issues.filter((i) => i.code === 'OCR_CORRECTION')).toHaveLength(4); // one note per repaired character
    // the 3-letter type and the owner code are never "repaired"
    expect(repairUld('5KE79208R7').ok).toBe(false);
    const r = repairUld('AKE79208BS');
    expect(r.ok && r.value.uld).toBe('AKE79208BS');
  });

  it('N shield: a box marked N stays empty even if a ULD number was read into it', () => {
    const d = lirDoc([{ position: '21L', entry: 'NIL', uldNumber: 'AKE12345R7', confidence: 0.9 }]);
    expect(d.lir!.positions[0]).toMatchObject({ position: '21L', kind: 'EMPTY' });
    expect(d.lir!.positions[0].uld).toBeUndefined();
    expect(d.issues.some((i) => i.code === 'INTRA_DOCUMENT_MISMATCH' && /marked N/.test(i.message))).toBe(true);
  });

  it('A330 has no position 44', () => {
    const d = lirDoc([{ position: '44L', entry: 'ULD', uldNumber: 'AKE12345R7', confidence: 0.9 }]);
    expect(d.lir!.positions).toHaveLength(0);
    expect(d.issues.some((i) => i.code === 'INVALID_POSITION')).toBe(true);
  });

  it('24L + 24R loaded ⇒ 24P can never be written', () => {
    const d = lirDoc([
      { position: '24L', entry: 'ULD', uldNumber: 'AKE10001R7', confidence: 0.9 },
      { position: '24R', entry: 'ULD', uldNumber: 'AKE10002R7', confidence: 0.9 },
      { position: '24P', entry: 'ULD', uldNumber: 'PMC10003R7', confidence: 0.9 },
    ]);
    expect(d.lir!.positions.map((p) => p.position)).toEqual(['24L', '24R']);
    expect(d.issues.some((i) => i.code === 'INTRA_DOCUMENT_MISMATCH' && /24P/.test(i.message))).toBe(true);
  });

  it('an illegible report entry is read from the plan, with a warning; the report stays the authority', () => {
    const p = lirPayload({
      loadingReport: [{ position: '11L', entry: 'ULD', uldNumber: null, confidence: 0.2 }, { position: '11R', entry: 'ULD', uldNumber: 'AKE10002R7', confidence: 0.9 }],
      loadingPlan: [{ position: '11L', entry: 'ULD', uldNumber: 'AKE10001R7', confidence: 0.9 }, { position: '11R', entry: 'ULD', uldNumber: 'AKE99999R7', confidence: 0.9 }],
    });
    const d = parseDocument({ fileName: 'lir.jpg', vision: p });
    expect(d.lir!.positions.map((x) => x.uld)).toEqual(['AKE10001R7', 'AKE10002R7']);
    expect(d.issues.some((i) => i.code === 'LOW_CONFIDENCE' && /Loading Plan/.test(i.message))).toBe(true);
  });

  it('piece counts are captured from the small numbers beside the ULD', () => {
    const d = lirDoc([bagAke('31L', 'AKE40001R7', 45)]);
    expect(d.lir!.positions[0].pieces).toBe(45);
    const bad = lirDoc([bagAke('31L', 'AKE40001R7', 4500)]);
    expect(bad.lir!.positions[0].pieces).toBeUndefined();
    expect(bad.issues.some((i) => i.code === 'LOW_CONFIDENCE' && /implausible/.test(i.message))).toBe(true);
  });
});

describe('CPM algorithm guards', () => {
  it('+1 engineer: loadsheet is the base, no handwritten override, INFO not warning', () => {
    const trip = tripInfoPayload({
      zones: [
        { zone: 1, adult: { final: 3, confidence: 0.9 }, child: { final: 0, confidence: 0.9 }, infant: { final: 0, confidence: 0.9 }, total: { final: 3, confidence: 0.9 } },
        { zone: 2, adult: { final: 45, confidence: 0.9 }, child: { final: 2, confidence: 0.9 }, infant: { final: 0, confidence: 0.9 }, total: { final: 47, confidence: 0.9 } },
        { zone: 3, adult: { final: 133, confidence: 0.9 }, child: { final: 4, confidence: 0.9 }, infant: { final: 0, confidence: 0.9 }, total: { final: 137, confidence: 0.9 } },
        { zone: 4, adult: { final: 128, confidence: 0.9 }, child: { final: 3, confidence: 0.9 }, infant: { final: 3, confidence: 0.9 }, total: { final: 131, confidence: 0.9 } },
      ],
    });
    const m = parseDocuments(docs12Oct({ trip, overlay: false })).master;
    expect(m.passengers?.value).toEqual({ adult: 310, child: 9, infant: 3, total: 322 });
    expect(m.passengers?.handwrittenOverride).toBeUndefined();
    const e = m.issues.find((i) => i.code === 'ENGINEER_ON_BOARD');
    expect(e?.severity).toBe('INFO');
    expect(e?.message).toMatch(/322.*321/);
  });

  it('wrong number of baggage AKEs breaks the equation and says how many would fit', () => {
    const lir = lir12Oct();
    (lir.loadingReport as unknown[]).splice(6, 1); // remove 31L
    const r = run({}, { lir });
    const i = r.issues.find((x) => x.code === 'BAG_EQUATION_MISMATCH');
    expect(i?.severity).toBe('WARNING');
    expect(i?.message).toMatch(/6 bagaj AKE'si ile tutardı \(LIR'da 5\)/);
  });

  it('without any piece count the weights are averaged — and flagged', () => {
    const lir = lir12Oct();
    for (const e of lir.loadingReport as Array<Record<string, unknown>>) delete e.pieces;
    const r = run({}, { lir });
    const bags = r.plan!.entries.filter((x) => x.role === 'BAG');
    expect(bags.reduce((a, x) => a + (x.weightKg ?? 0), 0)).toBe(2701);
    expect(r.issues.some((i) => i.code === 'LOW_CONFIDENCE' && /ortalama/.test(i.message))).toBe(true);
  });

  it('piece total that disagrees with Trip Info is reported', () => {
    const lir = lir12Oct();
    (lir.loadingReport as Array<Record<string, unknown>>)[6].pieces = 30;
    const r = run({}, { lir });
    expect(r.issues.some((i) => i.code === 'CROSS_CHECK_MISMATCH' && /148 ≠ Trip Info 143/.test(i.message))).toBe(true);
  });

  it('a bag AKE with no piece count (while others have) is an error, not an average', () => {
    const lir = lir12Oct();
    delete (lir.loadingReport as Array<Record<string, unknown>>)[7].pieces; // 31R
    const r = run({}, { lir });
    expect(r.issues.some((i) => i.severity === 'ERROR' && /31R/.test(i.message))).toBe(true);
    expect(text(r, 'CPM')).toContain('???');
    expect(r.messages.find((m) => m.type === 'CPM')!.status).toBe('NEEDS_REVIEW');
  });

  it('two FAK AKEs are refused instead of splitting the weight', () => {
    const lir = lir12Oct();
    (lir.loadingReport as Array<Record<string, unknown>>)[1] = { position: '11R', entry: 'ULD', uldNumber: 'AKE11112R7', contentCode: 'E', remark: 'FAK', destination: 'KUL', confidence: 0.9 };
    const r = run({}, { lir });
    expect(r.issues.some((i) => i.severity === 'ERROR' && /birden fazla FAK/.test(i.message))).toBe(true);
  });

  it('a position outside the template grid is appended and flagged — never dropped', () => {
    const lir = lir12Oct();
    (lir.loadingReport as unknown[]).push({ position: '13P', entry: 'ULD', uldNumber: 'PMC55555R7', contentCode: 'C', destination: 'KUL', weightKg: 100, confidence: 0.9 });
    const r = run({}, { lir });
    expect(text(r, 'CPM')).toContain('-13P/PMC55555R7/KUL/100/C');
    expect(r.issues.some((i) => i.code === 'TEMPLATE_ADAPTED' && /13P/.test(i.message))).toBe(true);
  });
});

describe('other carriers', () => {
  it('Kuwait Airways: own LDM / MVT layout, UCM OUT = all loaded ULDs without content type', () => {
    const r = generateMessages(parseDocuments([{ fileName: 'ku.txt', text: fixture('kuwait_ku158.txt') }]).master, { times: { offBlock: '1113', airborne: '1125', eta: '1428' }, delays: [{ code: '93', minutes: 6 }, { code: '89', minutes: 2 }] });
    expect(r.template).toBe('KUWAIT');
    const mvt = text(r, 'MVT')!.split('\n');
    expect(mvt).toEqual(['MVT', 'KU158/10.9KAPN.SAW', 'AD1113/1125 EA1428 KWI', 'DL93/89 0006 0002', 'PX 236/1']);
    const ldm = text(r, 'LDM')!.split('\n');
    expect(ldm[1]).toBe('KU158/10.9KAPN.J32Y246.2/8');
    expect(ldm[2]).toBe('-KWI.231/5/1.0.T8846.3/3671.4/4221.5/954.PAX/32/204');
    expect(r.issues.some((i) => i.code === 'TEMPLATE_ADAPTED' && /Kuwait LDM/.test(i.message))).toBe(true);
  });

  it('unknown carrier falls back to the adapted generic template and says so', () => {
    const r = generateMessages(parseDocuments([{ fileName: 'j2.txt', text: fixture('jazeera_j28106.txt') }]).master);
    expect(r.template).toBe('GENERIC_IATA');
    expect(r.issues.some((i) => i.code === 'TEMPLATE_ADAPTED' && /uyarlanmış genel şablon/.test(i.message))).toBe(true);
    expect(text(r, 'LDM')).toMatch(/^LDM\nJ28106\/10\.LYPNG\./);
  });

  it('freighter: generates cargo/freighter messages (MVT, LDM, CPM, UCM)', () => {
    const fed: DocumentInput[] = [
      { fileName: 'wb.pdf', text: fixture('fedex_wb_4774.txt') },
      { fileName: 'dg.pdf', text: fixture('fedex_dg_4774.txt') },
    ];
    const r = generateMessages(parseDocuments(fed).master);
    expect(r.messages.length).toBeGreaterThanOrEqual(4);
    expect(r.messages.some((m) => m.type === 'MVT')).toBe(true);
    expect(r.messages.some((m) => m.type === 'LDM')).toBe(true);
    expect(r.messages.some((m) => m.type === 'CPM')).toBe(true);
    expect(r.messages.some((m) => m.type === 'UCM')).toBe(true);
  });
});
