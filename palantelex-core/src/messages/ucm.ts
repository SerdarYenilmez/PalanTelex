import { isAirAsiaCarrier, repairUld } from '../guards/uldRepair';
import type { MasterFlight, ParseIssue } from '../types/flight';
import { dayMonOf, dayOf, flightDesignator, msgIssue, regOf } from './format';
import type { LoadPlan } from './loadPlan';
import type { Template } from './templates';
import { UNKNOWN_MARK, type GeneratedMessage, type MessageInputs } from './types';

/**
 * UCM (ULD control message).
 *  - IN  block: `.ULD/STATION/CONTENT`
 *  - OUT block: ULD number + destination ONLY (`.AKE69527R7.KUL`) — the content type (C, B, BY) is never written.
 *  - Kuwait writes IN + OUT in one message, AirAsia as two messages.
 */

export interface UcmResult {
  messages: Array<Pick<GeneratedMessage, 'title' | 'text'>>;
  issues: ParseIssue[];
}

export function buildUcm(master: MasterFlight, tpl: Template, plan: LoadPlan | undefined, inputs: MessageInputs): UcmResult {
  const issues: ParseIssue[] = [];
  const airAsia = isAirAsiaCarrier(master.identity.flightNumber?.value.carrier);
  const norm = (raw: string, where: string): string => {
    const r = repairUld(raw, { airAsia });
    if (r.ok) return r.value.uld;
    issues.push(msgIssue('INVALID_ULD', 'ERROR', `UCM ${where}: "${raw}" geçerli bir ULD numarası değil (${r.detail})`, 'UCM'));
    return UNKNOWN_MARK;
  };

  const ins = (inputs.ucm?.in ?? []).map((i) => `${norm(i.uld, 'IN')}/${i.station.toUpperCase()}${i.content ? `/${i.content.toUpperCase()}` : ''}`);
  let outs = (inputs.ucm?.out ?? []).map((o) => ({ uld: norm(o.uld, 'OUT'), dest: o.dest.toUpperCase() }));

  if (!outs.length && tpl.ucmOutDefaultsToLoad && plan?.available) {
    outs = plan.entries.filter((e) => e.kind === 'ULD' && e.uld).map((e) => ({ uld: e.uld!, dest: e.dest ?? UNKNOWN_MARK }));
    if (outs.length) issues.push(msgIssue('COMPLETED_FROM_SECONDARY', 'INFO', `UCM OUT: girdi verilmedi, ${tpl.name} uygulaması gibi uçuşa yüklenen tüm ULD'ler (${outs.length}) yazıldı`, 'UCM'));
  }

  const sep = tpl.ucmOutSeparator;
  const outTokens = outs.map((o) => `.${o.uld}${sep}${o.dest}`);
  const origin = master.identity.origin?.value ?? UNKNOWN_MARK;
  const head = tpl.cpmLongHeader ? `${flightDesignator(master)}/${dayMonOf(master)}.${regOf(master, false)}.${origin}` : `${flightDesignator(master)}/${dayOf(master)}.${regOf(master, false)}.${origin}`;

  const messages: UcmResult['messages'] = [];
  if (tpl.ucmSplit) {
    if (ins.length) messages.push({ title: 'UCM IN', text: ['UCM', head, 'IN', `.${ins.join('.')}`, 'END'].join('\n') });
    if (outTokens.length) messages.push({ title: 'UCM OUT', text: ['UCM', head, 'OUT', outTokens.join(''), 'END'].join('\n') });
    if (!messages.length) issues.push(msgIssue('MESSAGE_INPUT_MISSING', 'INFO', 'UCM: IN/OUT ULD listesi verilmedi (belgelerde yok) — UCM üretilmedi', 'UCM'));
  } else if (ins.length || outTokens.length) {
    const lines = ['UCM', head, 'IN', ins.length ? `.${ins.join('.')}` : '.N', 'OUT'];
    for (let i = 0; i < outTokens.length; i += 3) lines.push(outTokens.slice(i, i + 3).join(''));
    if (!outTokens.length) lines.push('.N');
    const dest = master.identity.destination?.value;
    if (outTokens.length && dest) lines.push(`SI ${origin}-${dest}`);
    lines.push('END');
    messages.push({ title: 'UCM', text: lines.join('\n') });
  } else {
    issues.push(msgIssue('MESSAGE_INPUT_MISSING', 'INFO', 'UCM: IN/OUT ULD listesi verilmedi — UCM üretilmedi', 'UCM'));
  }
  return { messages, issues };
}
