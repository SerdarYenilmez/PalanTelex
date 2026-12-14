import type { MasterFlight, ParseIssue } from '../types/flight';
import { headerKey, msgIssue, pad2 } from './format';
import type { Template } from './templates';
import { UNKNOWN_MARK, type MessageInputs } from './types';

const CLASS_ORDER = ['F', 'J', 'C', 'W', 'Y'];

/** `{C:12, Y:365}` → `C12Y365` */
export function cabinVersion(cabin: Record<string, number> | undefined): string {
  if (!cabin) return UNKNOWN_MARK;
  const keys = Object.keys(cabin).sort((a, b) => {
    const ia = CLASS_ORDER.indexOf(a);
    const ib = CLASS_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  return keys.map((k) => `${k}${cabin[k]}`).join('');
}

const miss = (field: string): ParseIssue => msgIssue('MESSAGE_INPUT_MISSING', 'ERROR', `LDM: ${field} bulunamadı — mesajda ${UNKNOWN_MARK} bırakıldı`, field);

export interface LdmResult {
  text: string;
  issues: ParseIssue[];
  summary: string[];
}

export function buildLdm(master: MasterFlight, tpl: Template, inputs: MessageInputs): LdmResult | null {
  const issues: ParseIssue[] = [];
  const summary: string[] = [];
  const ls = master.loadsheet?.value;
  if (!ls) {
    issues.push(msgIssue('MISSING_FIELD', 'ERROR', 'LDM için Loadsheet bulunamadı — LDM üretilmedi', 'loadsheet'));
    return null;
  }
  const pax = master.passengers?.value;
  if (!pax) issues.push(miss('yolcu sayıları'));
  const dest = master.identity.destination?.value ?? UNKNOWN_MARK;
  if (!master.identity.destination) issues.push(miss('varış meydanı'));

  // compartments ---------------------------------------------------------------
  const comps = ls.compartments;
  const compEntries = ([1, 2, 3, 4, 5] as const).filter((k) => (comps[k] ?? 0) > 0).map((k) => `${k}/${comps[k]}`);
  const total = ([1, 2, 3, 4, 5] as const).reduce((a, k) => a + (comps[k] ?? 0), 0);
  if (ls.compartmentTotal !== undefined && ls.compartmentTotal !== total) {
    issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `Kompartıman toplamı ${total} ≠ Loadsheet "LOAD IN COMPARTMENTS" ${ls.compartmentTotal}`, 'compartments'));
  }

  // passenger split: Business = Zone A of the loadsheet, Y = adult + child − A ---------
  let paxLine = UNKNOWN_MARK;
  if (pax) {
    const zoneA = ls.zones?.A ?? ls.classSplit?.premium;
    const ac = pax.adult + pax.child;
    if (zoneA === undefined) {
      issues.push(miss("Loadsheet 'PAX PER ZONE' A satırı (Business sayısı)"));
      paxLine = `.PAX/${UNKNOWN_MARK}/${UNKNOWN_MARK}`;
    } else {
      const fromZone = ls.zones?.A !== undefined;
      paxLine = `.PAX/${zoneA}/${ac - zoneA}`;
      summary.push(`PAX/C/Y: ${fromZone ? 'Zone A' : 'Loadsheet sınıf dağılımı'} ${zoneA} (Business) / ${ac} − ${zoneA} = ${ac - zoneA} (Y)`);
      if (!fromZone) issues.push(msgIssue('COMPLETED_FROM_SECONDARY', 'INFO', "Loadsheet'te PAX PER ZONE satırı yok; Business sayısı sınıf dağılımından alındı", 'zones'));
      if (ls.zones) {
        const zsum = Object.values(ls.zones).reduce((a, b) => a + b, 0);
        if (zsum !== ac) {
          issues.push(msgIssue('PAX_COUNT_MISMATCH', 'INFO', `Loadsheet zone toplamı ${zsum} ≠ nihai yetişkin+çocuk ${ac} (el yazısı/LMC düzeltmesi zone satırına yansımamış olabilir) — Y = ${ac} − ${zoneA} olarak yazıldı`, 'zones'));
        }
      }
    }
  }

  const infant = pax ? (tpl.ldmInfantPad2 ? pad2(pax.infant) : String(pax.infant)) : UNKNOWN_MARK;
  const paxTriple = pax ? `${pax.adult}/${pax.child}/${infant}` : `${UNKNOWN_MARK}/${UNKNOWN_MARK}/${UNKNOWN_MARK}`;

  // crew / version --------------------------------------------------------------
  const version = cabinVersion(ls.cabin);
  if (!ls.cabin) issues.push(miss('kabin konfigürasyonu'));
  const crew = ls.crew ?? UNKNOWN_MARK;
  if (!ls.crew) issues.push(miss('mürettebat (crew)'));

  // baggage / SI numbers ---------------------------------------------------------
  const E = ls.eic ?? 0;
  const C = ls.cargoWeight ?? 0;
  const M = 0;
  let B = ls.baggage?.weight;
  if (B === undefined) {
    B = total - C - M - E;
    issues.push(msgIssue('COMPLETED_FROM_SECONDARY', 'INFO', `Loadsheet bagaj ağırlığı okunamadı; B = T − C − M − E = ${B} kg olarak türetildi`, 'baggage'));
  }
  if (B + C + M + E !== total) {
    issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `SI dağılımı B ${B} + C ${C} + M ${M} + E ${E} = ${B + C + M + E} ≠ toplam yük T${total}`, 'SI'));
  } else {
    summary.push(`Yük dağılımı: B ${B} + C ${C} + M ${M} + E ${E} = T${total} ✓`);
  }

  const ti = master.tripInfo?.value;
  const bgePcs = ti?.baggage?.pieces;
  const bgeKg = ti?.baggage?.weightKg;
  if (bgePcs === undefined || bgeKg === undefined) issues.push(msgIssue('MESSAGE_INPUT_MISSING', 'WARNING', `Trip Info bagaj adet/kg yok — "BGE" satırı ${UNKNOWN_MARK}`, 'baggage'));
  const crewBag = ti?.crewBaggage;

  const notoc = ls.notocRequired;
  if (notoc === null || notoc === undefined) issues.push(msgIssue('MESSAGE_INPUT_MISSING', 'WARNING', `NOTOC durumu loadsheet'ten okunamadı — ${UNKNOWN_MARK}`, 'NOTOC'));

  const eobCount = ls.engineerOnBoard ?? (master.issues.some((i) => i.code === 'ENGINEER_ON_BOARD') ? 1 : 0);
  const dh = inputs.deadhead ?? { c: 0, y: eobCount };
  if (eobCount > 0 && !inputs.deadhead) {
    summary.push(`PAD: uçakta ${eobCount} mühendis (EOB) bulunduğu için PAD/0/${eobCount} olarak düzenlendi`);
  }
  const head = headerKey(master, tpl.ldmRegHyphen);
  const lines: string[] = ['LDM'];

  if (tpl.id === 'KUWAIT') {
    lines.push(`${head}.${version}.${crew}`);
    lines.push(`-${dest}.${paxTriple}.${ls.transit ?? 0}.T${total}.${compEntries.join('.')}${paxLine}`);
    lines.push(`.PAD/${dh.c}/${dh.y}`);
    lines.push(`NOTOC: ${notoc === true ? 'YES' : notoc === false ? 'NO' : UNKNOWN_MARK}`);
    if (ls.cabin) lines.push(`SALEABLE CONFIGURATION ${CLASS_ORDER.filter((k) => ls.cabin![k] !== undefined).map((k) => `${ls.cabin![k]}${k}`).join('/')}`);
    for (const x of inputs.extraLdmLines ?? []) lines.push(x);
    issues.push(
      msgIssue(
        'TEMPLATE_ADAPTED',
        'WARNING',
        "Kuwait LDM'in belgelerden türetilemeyen satırları (SI CREW CODE, CHECKED BAGGAGE PIECES sınıf kırılımı, BW/BI, DEDUCTIONS/ADD, PANTRY, imza, FKT/CSU) yazılmadı — gerekiyorsa MessageInputs.extraLdmLines ile ekleyin",
        'LDM',
      ),
    );
    if (!inputs.extraLdmLines?.length) summary.push('Kuwait LDM: yalnızca belgelerden türetilebilen satırlar üretildi');
  } else {
    lines.push(`${head}.${version}.${crew}`);
    lines.push(`-${dest}.${paxTriple}.T${total}.${compEntries.join('.')}`);
    lines.push(`${paxLine}.PAD/${dh.c}/${dh.y}`);
    lines.push(`SI .B/${B} .C/${C} .M/${M} .E/${E}${tpl.id === 'AIRASIA_X' ? ' .DAA/0' : ''}`);
    lines.push(`BGE : ${bgePcs ?? UNKNOWN_MARK} PCS /${bgeKg ?? UNKNOWN_MARK} KGS`);
    lines.push(`CREW BGE: ${crewBag ? pad2(crewBag.pieces) : UNKNOWN_MARK} PCS /${crewBag ? crewBag.weightKg : UNKNOWN_MARK} KGS`);
    lines.push(`NOTOC : ${notoc === true ? 'YES' : notoc === false ? 'NIL' : UNKNOWN_MARK}`);
    for (const x of inputs.extraLdmLines ?? []) lines.push(x);
  }
  lines.push('END');
  return { text: lines.join('\n'), issues, summary };
}
