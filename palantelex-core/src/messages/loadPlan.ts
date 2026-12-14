import { holdOf, resolveRowConflicts, rowOf, sideOf } from '../guards/positionRows';
import type { MasterFlight, ParseIssue, PositionLoad } from '../types/flight';
import { msgIssue } from './format';
import type { Template } from './templates';
import type { MessageInputs } from './types';

/**
 * Deterministic load computation behind the CPM (and the cross-checks of the LDM).
 *
 *  ALGORITHM 1 — empty AKEs and FAK (EIC)
 *     empty AKE       = 65 kg, content code X (never shown as a letter weight)
 *     FAK AKE         = loadsheet EIC − (empty AKEs × 65)
 *  ALGORITHM 2 — individual baggage AKEs (NEVER "compartment ÷ AKE count")
 *     kg per bag      = Trip Info baggage kg ÷ Trip Info pieces
 *     AKE gross       = round(pieces on the LIR × kg per bag + 65)
 *     last AKE of a hold (door end) = loadsheet hold total − everything else in that hold
 *     (averages are used only when the LIR carries no piece count at all)
 *  RECONCILIATION
 *     loadsheet baggage − Trip Info baggage = crew baggage + (baggage AKEs × 65)
 */

export const EMPTY_AKE_KG = 65;

export type Role = 'FAK' | 'EMPTY' | 'BAG' | 'CARGO' | 'BULK' | 'OTHER';

export interface PlanEntry {
  position: string;
  hold: number;
  kind: 'ULD' | 'BULK';
  role: Role;
  uld?: string;
  dest?: string;
  weightKg?: number;
  /** Content code as written in the CPM. */
  code: string;
  pieces?: number;
  crewBag?: boolean;
  /** How the weight was obtained (for the summary / audit trail). */
  how: string;
}

export interface LoadPlan {
  /** False when no LIR was available — no CPM can be built. */
  available: boolean;
  entries: PlanEntry[];
  /** Positions the LIR explicitly marks empty ("N"). */
  nil: string[];
  perBagKg?: number;
  crewBagEntry?: PlanEntry;
  summary: string[];
  issues: ParseIssue[];
}

const SIDE_ORDER: Record<string, number> = { L: 0, R: 1, P: 2, '': 0 };
export const positionOrder = (position: string): number => Number(rowOf(position)) * 10 + SIDE_ORDER[sideOf(position)];

function classify(p: PositionLoad): Role {
  if (p.kind === 'BULK') return 'BULK';
  const code = (p.contentCode ?? '').toUpperCase();
  const remark = (p.remark ?? '').toUpperCase();
  if (/\bFAK\b|\bEIC\b/.test(remark) || /FAK/.test(code)) return 'FAK';
  if (/^X/.test(code) || /\bEMPTY\b|\bMT\b/.test(remark)) return 'EMPTY';
  if (/^E/.test(code)) return 'FAK';
  if (/[CM]/.test(code) && !/B/.test(code)) return 'CARGO';
  if (/B/.test(code) || p.pieces !== undefined) return 'BAG';
  return 'OTHER';
}

const sum = (xs: Array<number | undefined>): number => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

export function buildLoadPlan(master: MasterFlight, tpl: Template, inputs: MessageInputs): LoadPlan {
  const issues: ParseIssue[] = [];
  const summary: string[] = [];
  const plan: LoadPlan = { available: false, entries: [], nil: [], summary, issues };

  if (!master.positions.length || master.positionsSource?.docType !== 'LIR_LOADING_REPORT') {
    issues.push(msgIssue('MISSING_FIELD', 'ERROR', 'LIR (Loading Report) bulunamadı veya okunamadı — CPM üretilemez', 'LIR'));
    return plan;
  }
  plan.available = true;

  const rc = resolveRowConflicts(master.positions);
  issues.push(...rc.issues);
  const flightDest = master.identity.destination?.value;

  // ── 1. entries ────────────────────────────────────────────────────────────
  let destDefaulted = false;
  for (const p of rc.positions) {
    if (p.kind === 'EMPTY' || p.kind === 'VOID') {
      plan.nil.push(p.position);
      continue;
    }
    if (p.kind !== 'ULD' && p.kind !== 'BULK') {
      issues.push(msgIssue('MISSING_FIELD', 'WARNING', `Pozisyon ${p.position}: LIR girdisi yorumlanamadı, CPM'e yazılmadı`, `position ${p.position}`));
      continue;
    }
    const role = classify(p);
    if (!p.destination) destDefaulted = true;
    let code = (p.contentCode ?? '').toUpperCase();
    let weightKg: number | undefined;
    let how = '';
    switch (role) {
      case 'EMPTY':
        code = 'X';
        weightKg = EMPTY_AKE_KG;
        how = 'boş AKE = 65 kg';
        break;
      case 'FAK':
        code = 'E.FAK';
        how = 'EIC − boş AKE × 65';
        break;
      case 'BAG':
        code = code || 'BY';
        how = 'parça sayısı';
        break;
      case 'CARGO':
        code = code || 'C';
        weightKg = p.weightKg;
        how = 'LIR ağırlığı';
        break;
      case 'BULK':
        code = code || 'B';
        weightKg = p.weightKg;
        how = 'LIR ağırlığı';
        break;
      default:
        weightKg = p.weightKg;
        how = 'LIR ağırlığı';
    }
    plan.entries.push({
      position: p.position,
      hold: holdOf(p.position),
      kind: p.kind,
      role,
      uld: p.uld,
      dest: p.destination ?? flightDest,
      weightKg,
      code,
      pieces: p.pieces,
      how,
    });
  }
  plan.entries.sort((a, b) => a.hold - b.hold || positionOrder(a.position) - positionOrder(b.position));
  if (destDefaulted) issues.push(msgIssue('COMPLETED_FROM_SECONDARY', 'INFO', `LIR'da varış yazılmayan ULD'ler için uçuş varışı (${flightDest ?? '???'}) kullanıldı`, 'destination'));

  const ls = master.loadsheet?.value;
  const comps = master.compartments?.value;
  const eic = ls?.eic;

  // ── 2. empty AKEs + FAK (algorithm 1) ───────────────────────────────────────
  const empties = plan.entries.filter((e) => e.role === 'EMPTY');
  const faks = plan.entries.filter((e) => e.role === 'FAK');
  if (eic === undefined) {
    if (faks.length || empties.length) issues.push(msgIssue('MISSING_FIELD', 'ERROR', "Loadsheet'te EIC ağırlığı okunamadı — FAK AKE ağırlığı hesaplanamadı", 'EIC'));
  } else {
    const fakKg = eic - empties.length * EMPTY_AKE_KG;
    summary.push(`FAK: EIC ${eic} − (${empties.length} boş AKE × ${EMPTY_AKE_KG}) = ${fakKg} kg`);
    if (faks.length === 0) {
      if (fakKg !== 0) issues.push(msgIssue('MISSING_FIELD', 'WARNING', `EIC ${eic} kg içinden ${fakKg} kg hiçbir AKE'ye yerleştirilemedi: LIR'da FAK AKE işaretli değil (içerik kodu E / not "FAK")`, 'FAK'));
    } else if (faks.length > 1) {
      issues.push(msgIssue('INTRA_DOCUMENT_MISMATCH', 'ERROR', `LIR'da birden fazla FAK AKE var (${faks.map((f) => f.position).join(', ')}) — ağırlık dağıtılmadı`, 'FAK'));
    } else if (fakKg < 0) {
      issues.push(msgIssue('WEIGHT_MATH_MISMATCH', 'ERROR', `Boş AKE tarası (${empties.length} × 65 = ${empties.length * EMPTY_AKE_KG}) EIC ${eic} kg'ı aşıyor — boş AKE sayısı veya EIC hatalı`, 'FAK'));
    } else {
      faks[0].weightKg = fakKg;
      summary.push(`FAK AKE ${faks[0].position}${faks[0].uld ? ` (${faks[0].uld})` : ''} = ${fakKg} kg`);
      if (fakKg === 0) issues.push(msgIssue('WEIGHT_MATH_MISMATCH', 'WARNING', 'FAK AKE ağırlığı 0 çıktı — tüm EIC boş AKE tarasına eşit, FAK AKE gerçekten var mı?', 'FAK'));
    }
  }

  // ── 3. baggage per piece ─────────────────────────────────────────────────────
  const ti = master.tripInfo?.value;
  const tiBag = ti?.baggage;
  const perBag = tiBag && tiBag.pieces > 0 ? tiBag.weightKg / tiBag.pieces : undefined;
  plan.perBagKg = perBag;
  if (perBag !== undefined && tiBag) summary.push(`Tek bagaj ağırlığı: ${tiBag.weightKg} kg ÷ ${tiBag.pieces} parça = ${perBag.toFixed(4)} kg`);
  const bagEntries = plan.entries.filter((e) => e.role === 'BAG');
  const docHasPieces = plan.entries.some((e) => (e.role === 'BAG' || e.role === 'BULK') && e.pieces !== undefined);
  if (bagEntries.length && perBag === undefined && docHasPieces) {
    issues.push(msgIssue('MISSING_FIELD', 'ERROR', "Trip Info bagaj adet/kg okunamadı — AKE bagaj ağırlıkları parça sayısıyla hesaplanamadı", 'baggage'));
  }

  // ── 4. hold by hold ──────────────────────────────────────────────────────────
  const bucket = tpl.eicBucketHold;
  const target = (k: number): number | undefined => {
    const v = comps ? comps[k as 1 | 2 | 3 | 4 | 5] : undefined;
    if (v === undefined) return undefined;
    return bucket === k && eic !== undefined ? v - eic : v;
  };
  if (bucket !== undefined && eic !== undefined && comps && (comps[bucket as 1 | 2 | 3 | 4 | 5] ?? Infinity) < eic) {
    issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `Loadsheet CP${bucket} (${comps[bucket as 1 | 2 | 3 | 4 | 5]} kg) EIC ${eic} kg'dan küçük — EIC bu kompartımanda toplanmış varsayımı tutmuyor`, `CP${bucket}`));
  }

  for (let k = 1; k <= 5; k++) {
    const inHold = plan.entries.filter((e) => e.hold === k);
    if (!inHold.length) {
      const t = target(k);
      if (t !== undefined && t !== 0) issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `Loadsheet CP${k} ${t} kg gösteriyor ama LIR'da bu kompartımanda yük yok`, `CP${k}`));
      continue;
    }
    const tgt = target(k);
    const equipmentCounts = bucket === undefined; // physical mode: FAK/empties count in their own hold
    const bulk = inHold.filter((e) => e.role === 'BULK');
    const bags = inHold.filter((e) => e.role === 'BAG');
    const fixedItems = inHold.filter((e) => e.role === 'CARGO' || e.role === 'OTHER');
    const equipment = equipmentCounts ? inHold.filter((e) => e.role === 'FAK' || e.role === 'EMPTY') : [];

    // bulk: a single loaded bulk position takes the loadsheet hold weight
    if (bulk.length === 1 && !bags.length && !fixedItems.length && tgt !== undefined) {
      const b = bulk[0];
      if (b.weightKg !== undefined && b.weightKg !== tgt) {
        issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `Bulk ${b.position}: LIR ${b.weightKg} kg ≠ Loadsheet CP${k} ${tgt} kg — loadsheet esas alındı`, `position ${b.position}`));
      }
      b.weightKg = tgt;
      b.how = `Loadsheet CP${k}`;
    }
    for (const x of [...bulk, ...fixedItems]) {
      if (x.weightKg === undefined) issues.push(msgIssue('MISSING_FIELD', 'ERROR', `Pozisyon ${x.position}: LIR'da ağırlık yok (${x.code}) — CPM'de ??? bırakıldı`, `position ${x.position}`));
    }
    const fixedSum = sum([...bulk, ...fixedItems, ...equipment].map((x) => x.weightKg));

    if (bags.length) {
      bags.sort((a, b) => positionOrder(a.position) - positionOrder(b.position));
      const est = (e: PlanEntry): number | undefined => (perBag !== undefined && e.pieces !== undefined ? Math.round(e.pieces * perBag + EMPTY_AKE_KG) : undefined);
      const last = bags[bags.length - 1];
      const others = bags.slice(0, -1);

      if (!docHasPieces) {
        // the LIR carries no piece count at all: averaging is the only option
        if (tgt === undefined) {
          issues.push(msgIssue('MISSING_FIELD', 'ERROR', `CP${k}: ne parça sayısı ne loadsheet kompartıman ağırlığı var — AKE ağırlıkları belirlenemedi`, `CP${k}`));
        } else {
          const base = tgt - fixedSum;
          const each = Math.floor(base / bags.length);
          bags.forEach((b, i) => {
            b.weightKg = i === bags.length - 1 ? base - each * (bags.length - 1) : each;
            b.how = 'ortalama (LIR\'da parça sayısı yok)';
          });
          issues.push(msgIssue('LOW_CONFIDENCE', 'WARNING', `CP${k}: LIR'da hiç parça sayısı yok — AKE ağırlıkları ortalamayla dağıtıldı, gerçek ağırlıklar farklı olabilir`, `CP${k}`));
        }
      } else {
        for (const b of others) {
          b.weightKg = est(b);
          if (b.weightKg === undefined && perBag !== undefined) issues.push(msgIssue('MISSING_FIELD', 'ERROR', `Pozisyon ${b.position} (${b.uld}): LIR'da parça sayısı okunamadı — ağırlık hesaplanamadı`, `position ${b.position}`));
        }
        const lastEst = est(last);
        if (tgt !== undefined && others.every((o) => o.weightKg !== undefined)) {
          const eq = tgt - fixedSum - sum(others.map((o) => o.weightKg));
          last.weightKg = eq;
          last.how = 'son AKE eşitlemesi';
          if (eq < EMPTY_AKE_KG) {
            issues.push(msgIssue('COMPARTMENT_MISMATCH', 'ERROR', `CP${k}: son AKE ${last.position} için eşitleme ${eq} kg çıktı (dara 65 kg'ın altında) — parça sayıları veya Loadsheet CP${k} hatalı`, `position ${last.position}`));
          }
          if (lastEst !== undefined) {
            const adj = eq - lastEst;
            summary.push(`CP${k}: Loadsheet ${tgt} kg → son AKE ${last.position} = ${eq} kg (parça tahmini ${lastEst}, fark ${adj >= 0 ? '+' : ''}${adj})`);
            if (Math.abs(adj) > 150) {
              issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `CP${k}: son AKE ${last.position} eşitlemesi parça tahmininden ${adj >= 0 ? '+' : ''}${adj} kg farklı — parça sayılarını ve Loadsheet kompartıman ağırlığını kontrol edin`, `position ${last.position}`));
            }
          } else {
            summary.push(`CP${k}: Loadsheet ${tgt} kg → son AKE ${last.position} = ${eq} kg (parça sayısı yok, eşitlemeyle bulundu)`);
          }
        } else {
          last.weightKg = lastEst;
          if (tgt === undefined) issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `Loadsheet CP${k} okunamadı — son AKE eşitlemesi yapılamadı`, `CP${k}`));
        }
      }
    } else if (tgt !== undefined && [...bulk, ...fixedItems, ...equipment].every((x) => x.weightKg !== undefined)) {
      if (fixedSum !== tgt) issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `CP${k}: LIR toplamı ${fixedSum} kg ≠ Loadsheet ${tgt} kg`, `CP${k}`));
    }

    // final per-hold check (bucket mode: equipment is not part of the hold)
    const all = inHold.filter((e) => e.role !== 'FAK' && e.role !== 'EMPTY' ? true : equipmentCounts);
    if (tgt !== undefined && all.every((e) => e.weightKg !== undefined) && sum(all.map((e) => e.weightKg)) !== tgt) {
      issues.push(msgIssue('COMPARTMENT_MISMATCH', 'WARNING', `CP${k}: CPM toplamı ${sum(all.map((e) => e.weightKg))} kg ≠ Loadsheet ${tgt} kg`, `CP${k}`));
    }
  }

  // ── 5. crew baggage ──────────────────────────────────────────────────────────
  const crew = ti?.crewBaggage;
  const lastBag = [...bagEntries].sort((a, b) => a.hold - b.hold || positionOrder(a.position) - positionOrder(b.position)).pop();
  const wantedCrewPos = inputs.crewBagPosition?.toUpperCase();
  const wantedEntry = wantedCrewPos ? bagEntries.find((e) => e.position === wantedCrewPos) : undefined;
  const crewEntry = wantedEntry ?? (crew && crew.pieces > 0 ? lastBag : undefined);
  if (wantedCrewPos && !wantedEntry) {
    issues.push(msgIssue('MISSING_FIELD', 'WARNING', `Ekip bagajı için verilen pozisyon ${wantedCrewPos} LIR'da bir bagaj AKE'si değil`, 'crewBaggage'));
  }
  if (crewEntry) {
    crewEntry.crewBag = true;
    if (tpl.crewBagCode) crewEntry.code = tpl.crewBagCode;
    plan.crewBagEntry = crewEntry;
    if (!inputs.crewBagPosition) issues.push(msgIssue('COMPLETED_FROM_SECONDARY', 'INFO', `Ekip bagajı konumu belirtilmedi: son bagaj AKE'si ${crewEntry.position} varsayıldı`, 'crewBaggage'));
  }

  // ── 6. reconciliation ────────────────────────────────────────────────────────
  const lsBag = ls?.baggage?.weight;
  if (lsBag !== undefined && tiBag) {
    const diff = lsBag - tiBag.weightKg;
    const crewKg = crew?.weightKg ?? 0;
    const n = bagEntries.length;
    const expected = crewKg + n * EMPTY_AKE_KG;
    const ok = diff === expected;
    summary.push(`Bagaj eşitliği: Loadsheet ${lsBag} − Trip Info ${tiBag.weightKg} = ${diff}; ekip ${crewKg} + (${n} bagaj AKE × 65) = ${expected} ${ok ? '✓' : '✗'}`);
    if (!ok) {
      const impliedN = (diff - crewKg) / EMPTY_AKE_KG;
      issues.push(
        msgIssue(
          'BAG_EQUATION_MISMATCH',
          'WARNING',
          `Bagaj eşitliği tutmuyor: Loadsheet ${lsBag} − Trip Info ${tiBag.weightKg} = ${diff} kg, ancak ekip bagajı ${crewKg} + ${n} AKE × 65 = ${expected} kg. ${Number.isInteger(impliedN) && impliedN >= 0 ? `Denklem ${impliedN} bagaj AKE'si ile tutardı (LIR'da ${n}).` : 'Fark tam AKE sayısına bölünmüyor: bagaj kg, ekip bagajı veya LIR okuması hatalı olabilir.'}`,
          'baggage',
        ),
      );
    }
  } else if (bagEntries.length) {
    issues.push(msgIssue('MISSING_FIELD', 'WARNING', 'Bagaj eşitliği kontrol edilemedi: Loadsheet veya Trip Info bagaj ağırlığı yok', 'baggage'));
  }
  if (tiBag && docHasPieces) {
    const pcs = sum(plan.entries.filter((e) => e.role === 'BAG' || e.role === 'BULK').map((e) => e.pieces));
    if (pcs !== tiBag.pieces) {
      issues.push(msgIssue('CROSS_CHECK_MISMATCH', 'WARNING', `LIR parça toplamı ${pcs} ≠ Trip Info ${tiBag.pieces} parça — LIR'daki küçük rakamları kontrol edin`, 'pieces'));
    } else summary.push(`Parça toplamı: LIR ${pcs} = Trip Info ${tiBag.pieces} ✓`);
  }

  return plan;
}
