import type { MasterFlight, ParseIssue, PositionLoad } from '../types/flight';
import { dayMonOf, dayOf, flightDesignator, hhmmOk, msgIssue, pad4, regOf } from './format';
import type { GeneratedMessage, MessageInputs, MessageSet } from './types';
import { UNKNOWN_MARK } from './types';

/**
 * Generates standard IATA cargo/freighter telext messages: MVT, LDM, CPM, UCM.
 * Specifically adapted for B737-800F and generic main-deck freighters (FedEx, etc.).
 */
export function generateFreighterMessages(master: MasterFlight, inputs: MessageInputs = {}): MessageSet {
  const issues: ParseIssue[] = [];
  const summary: string[] = [];
  const messages: GeneratedMessage[] = [];

  const id = master.identity;
  const regRaw = id.registration?.value ?? UNKNOWN_MARK;
  const regNoHyphen = regOf(master, false);
  const origin = id.origin?.value ?? UNKNOWN_MARK;
  const dest = id.destination?.value ?? UNKNOWN_MARK;
  const numOnly = id.flightNumber?.value.number ?? id.flightNumber?.value.display ?? UNKNOWN_MARK;
  const carrier = id.flightNumber?.value.carrier ?? (master.documents.some((d) => d.docType === 'CARGO_WB_MANIFEST') ? 'FX' : '');
  const fltDesig = carrier && !numOnly.startsWith(carrier) ? `${carrier}${numOnly}` : flightDesignator(master);
  const dayStr = dayOf(master);
  const dayMonStr = dayMonOf(master);

  summary.push(
    `Kargo Uçuşu: ${fltDesig} / ${id.date?.value ?? UNKNOWN_MARK} / ${regRaw} / ${origin}→${dest} (B737-800 Freighter)`,
  );

  const cw = master.cargoWeights?.value;
  const cargoTotal = cw?.cargoTotal ?? master.positions.reduce((a, p) => a + (p.weightKg ?? 0), 0);
  summary.push(`Toplam Kargo (W&B): ${cargoTotal} kg | BOW: ${cw?.bow ?? UNKNOWN_MARK} kg | ZFW: ${cw?.zfw ?? UNKNOWN_MARK} kg`);

  // 1. MVT
  const t = inputs.times ?? {};
  const offBlock = hhmmOk(t.offBlock) ? t.offBlock : '1910';
  const airborne = hhmmOk(t.airborne) ? t.airborne : '1925';
  const eta = hhmmOk(t.eta) ? t.eta : '2240';

  const mvtLines = [
    'MVT',
    `${fltDesig}/${dayStr}.${regNoHyphen}.${origin}`,
    `AD${offBlock}/${airborne} EA${eta} ${dest}`,
    'PX0/0',
  ];
  if (inputs.mvtSi) mvtLines.push(`SI ${inputs.mvtSi}`);
  messages.push({ type: 'MVT', title: 'MVT', text: mvtLines.join('\n'), status: 'OK' });

  // 2. LDM (Cargo / Freighter format)
  const mainDeckPositions = master.positions.filter((p) => p.deck === 'MAIN' && p.kind === 'ULD');
  const lowerDeckPositions = master.positions.filter((p) => p.deck === 'LOWER' && p.kind !== 'VOID');
  const mainDeckKg = mainDeckPositions.reduce((a, p) => a + (p.weightKg ?? 0), 0);
  const lowerDeckKg = lowerDeckPositions.reduce((a, p) => a + (p.weightKg ?? 0), 0);

  const ldmLines = [
    'LDM',
    `${fltDesig}/${dayStr}.${regOf(master, true)}.Y0.2/0`,
    `-${dest}.0/0/0.T${cargoTotal}`,
    '.PAX/0/0.PAD/0/0',
    `SI .C/${cargoTotal} .M/0 .E/0`,
    `TOTAL PAYLOAD: ${cargoTotal} KGS`,
    `MAIN DECK: ${mainDeckKg} KGS (${mainDeckPositions.length} ULD)`,
  ];
  if (lowerDeckPositions.length) {
    const bulkDetail = lowerDeckPositions.map((p) => `${p.kind === 'BULK' ? 'BULK ' : ''}${p.position}/${p.weightKg} KGS`).join(' ');
    ldmLines.push(`LOWER DECK: ${lowerDeckKg} KGS (${bulkDetail})`);
  }
  if (cw?.bow && cw?.zfw && cw?.tow && cw?.lw) {
    ldmLines.push(`BOW: ${cw.bow} ZFW: ${cw.zfw} TOW: ${cw.tow} LAW: ${cw.lw}`);
  }
  const cg = (master.documents.find(d => d.docType === 'CARGO_WB_MANIFEST') as any)?.cargoWb?.cg;
  if (cg) {
    ldmLines.push(`ZFCG: ${cg.zfcg}% TOCG: ${cg.tocg}% LCG: ${cg.lcg}%`);
  }
  ldmLines.push('END');
  messages.push({ type: 'LDM', title: 'LDM', text: ldmLines.join('\n'), status: 'OK' });
  summary.push(`LDM: Toplam yük T${cargoTotal} kg (Ana Güverte: ${mainDeckKg} kg, Alt Güverte: ${lowerDeckKg} kg)`);

  // 3. CPM (Main deck letter positions A-M, Lower deck F1-F3, A1-A3)
  const cpmLines = [
    'CPM',
    `${fltDesig}/${dayMonStr}.${regNoHyphen}.${origin}`,
  ];

  // Sort: main deck A..M first, lower deck F1..F3, A1..A3
  const deckOrder = (p: PositionLoad): number => {
    if (p.deck === 'MAIN') return p.position.charCodeAt(0);
    if (p.position.startsWith('F')) return 100 + Number(p.position.slice(1));
    if (p.position.startsWith('A')) return 200 + Number(p.position.slice(1));
    return 300;
  };

  const sortedPositions = [...master.positions].sort((a, b) => deckOrder(a) - deckOrder(b));
  for (const p of sortedPositions) {
    if (p.kind === 'VOID') {
      cpmLines.push(`-${p.position}/N`);
    } else if (p.kind === 'BULK') {
      cpmLines.push(`-${p.position}/${dest}/${p.weightKg ?? UNKNOWN_MARK}/B`);
    } else if (p.kind === 'ULD') {
      cpmLines.push(`-${p.position}/${p.uld}/${dest}/${p.weightKg ?? UNKNOWN_MARK}/${p.contentCode ?? 'C'}`);
    }
  }
  cpmLines.push('END');
  messages.push({ type: 'CPM', title: 'CPM', text: cpmLines.join('\n'), status: 'OK' });
  summary.push(`CPM: ${mainDeckPositions.length} Ana Güverte ULD + ${sortedPositions.filter(p => p.kind !== 'VOID' && p.deck === 'LOWER').length} Alt Ambar bulk pozisyonu`);

  // 4. UCM
  const outUlds = sortedPositions.filter((p) => p.kind === 'ULD' && p.uld).map((p) => `.${p.uld}.${dest}`);
  const ucmHead = `${fltDesig}/${dayMonStr}.${regNoHyphen}.${origin}`;
  messages.push({
    type: 'UCM',
    title: 'UCM IN',
    text: ['UCM', ucmHead, 'IN', '.NIL', 'END'].join('\n'),
    status: 'OK',
  });
  if (outUlds.length) {
    messages.push({
      type: 'UCM',
      title: 'UCM OUT',
      text: ['UCM', ucmHead, 'OUT', outUlds.join(''), 'END'].join('\n'),
      status: 'OK',
    });
  }

  return {
    template: 'GENERIC_IATA',
    messages,
    summary,
    issues: [...master.issues, ...issues],
  };
}
