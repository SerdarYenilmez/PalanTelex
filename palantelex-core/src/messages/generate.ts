import type { MasterFlight, ParseIssue } from '../types/flight';
import { buildCpm } from './cpm';
import { msgIssue } from './format';
import { generateFreighterMessages } from './freighter';
import { buildLdm } from './ldm';
import { buildLoadPlan } from './loadPlan';
import { buildMvt } from './mvt';
import { chooseTemplate } from './templates';
import { buildUcm } from './ucm';
import { UNKNOWN_MARK, type GeneratedMessage, type MessageInputs, type MessageSet } from './types';

/**
 * MasterFlight → MVT / LDM / CPM / UCM.
 * Pure and deterministic: the vision model only transcribes, every number below is computed here
 * and can therefore be unit-tested.
 */
export function generateMessages(master: MasterFlight, inputs: MessageInputs = {}): MessageSet {
  if (master.category === 'FREIGHTER') {
    return generateFreighterMessages(master, inputs);
  }

  const carrier = master.identity.flightNumber?.value.carrier;
  const { template: tpl, adapted } = chooseTemplate(carrier, inputs.template);
  const issues: ParseIssue[] = [];
  const summary: string[] = [];
  const messages: GeneratedMessage[] = [];

  const set = (extra?: Partial<MessageSet>): MessageSet => ({ template: tpl.id, messages, summary, issues: dedupe([...master.issues, ...issues]), ...extra });
  if (adapted) {
    issues.push(msgIssue('TEMPLATE_ADAPTED', 'WARNING', `${carrier ?? 'Bilinmeyen havayolu'} için tanımlı şablon yok: IATA standardına göre AirAsia X düzeninden uyarlanmış genel şablon kullanıldı — havayolunun kendi formatıyla karşılaştırın`, 'template'));
  }

  // header facts
  const id = master.identity;
  summary.push(
    `Uçuş: ${id.flightNumber?.value.display ?? UNKNOWN_MARK} / ${id.date?.value ?? UNKNOWN_MARK} / ${id.registration?.value ?? UNKNOWN_MARK} / ${id.origin?.value ?? UNKNOWN_MARK}→${id.destination?.value ?? UNKNOWN_MARK} (şablon: ${tpl.name})`,
  );
  if (master.passengers) {
    const p = master.passengers.value;
    summary.push(`Yolcu: ${p.adult}/${p.child}/${p.infant} TTL ${p.total} — kaynak ${master.passengers.source.docType}${master.passengers.handwrittenOverride || p.handwritten ? ' (el yazısı düzeltme uygulandı)' : ''}`);
  }

  const mvt = buildMvt(master, tpl, inputs);
  issues.push(...mvt.issues);
  messages.push(toMessage('MVT', 'MVT', mvt.text));

  const ldm = buildLdm(master, tpl, inputs);

  const plan = buildLoadPlan(master, tpl, inputs);
  issues.push(...plan.issues);

  if (ldm) {
    issues.push(...ldm.issues);
    messages.push(toMessage('LDM', 'LDM', ldm.text));
    summary.push(...ldm.summary);
  } else {
    issues.push(msgIssue('MISSING_FIELD', 'ERROR', 'Loadsheet bulunamadığı için LDM üretilmedi', 'loadsheet'));
  }
  summary.push(...plan.summary);

  const cpm = buildCpm(master, tpl, plan);
  if (cpm) {
    issues.push(...cpm.issues);
    messages.push(toMessage('CPM', 'CPM', cpm.text));
  }

  const ucm = buildUcm(master, tpl, plan, inputs);
  issues.push(...ucm.issues);
  for (const m of ucm.messages) messages.push(toMessage('UCM', m.title, m.text));

  return set({ plan });
}

function toMessage(type: GeneratedMessage['type'], title: string, text: string): GeneratedMessage {
  return { type, title, text, status: text.includes(UNKNOWN_MARK) || text.includes('----') ? 'NEEDS_REVIEW' : 'OK' };
}

function dedupe(list: ParseIssue[]): ParseIssue[] {
  const seen = new Set<string>();
  return list.filter((i) => {
    const key = `${i.code}|${i.field ?? ''}|${i.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const INFO_IN_SUMMARY = new Set<ParseIssue['code']>(['ENGINEER_ON_BOARD', 'OCR_CORRECTION']);

/**
 * Human-readable report in the mandated layout:
 *   📊 DOĞRULAMA VE HESAP ÖZETİ / ⚠️ KONTROL GEREKTİREN ALANLAR / 📋 MESAJLAR
 */
export function renderReport(result: MessageSet): string {
  const out: string[] = [];
  out.push('📊 DOĞRULAMA VE HESAP ÖZETİ:');
  for (const s of result.summary) out.push(`- ${s}`);
  for (const i of result.issues) if (i.severity === 'INFO' && INFO_IN_SUMMARY.has(i.code)) out.push(`- ℹ️ ${i.message}`);

  out.push('', '⚠️ KONTROL GEREKTİREN ALANLAR:');
  const attention = result.issues.filter((i) => i.severity !== 'INFO');
  const reviewMsgs = result.messages.filter((m) => m.status === 'NEEDS_REVIEW');
  if (!attention.length && !reviewMsgs.length) out.push('✅ Tüm belgeler doğrulandı');
  for (const i of attention) out.push(`- ${i.severity === 'ERROR' ? '❌' : '⚠️'} ${i.message}`);
  for (const m of reviewMsgs) out.push(`- ⚠️ ${m.title}: ${UNKNOWN_MARK} / ---- içeriyor, gönderilmeden önce tamamlanmalı`);

  out.push('', '📋 MESAJLAR:');
  for (const m of result.messages) out.push('', m.text);
  return out.join('\n');
}
