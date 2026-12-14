import type { MasterFlight, ParseIssue } from '../types/flight';
import { dayOf, flightDesignator, hhmmOk, msgIssue, pad4, regOf } from './format';
import type { Template } from './templates';
import { UNKNOWN_MARK, type MessageInputs } from './types';

export interface SimpleResult {
  text: string;
  issues: ParseIssue[];
}

const durationHHMM = (minutes: number): string => pad4(Math.floor(minutes / 60) * 100 + (minutes % 60));

export function buildMvt(master: MasterFlight, tpl: Template, inputs: MessageInputs): SimpleResult {
  const issues: ParseIssue[] = [];
  const origin = master.identity.origin?.value ?? UNKNOWN_MARK;
  const dest = master.identity.destination?.value ?? UNKNOWN_MARK;
  if (!master.identity.origin) issues.push(msgIssue('MESSAGE_INPUT_MISSING', 'ERROR', 'MVT: kalkış meydanı bulunamadı', 'origin'));
  if (!master.identity.destination) issues.push(msgIssue('MESSAGE_INPUT_MISSING', 'ERROR', 'MVT: varış meydanı bulunamadı', 'destination'));

  const t = inputs.times ?? {};
  const time = (label: string, v: string | undefined): string => {
    if (hhmmOk(v)) return v;
    issues.push(msgIssue('MESSAGE_INPUT_MISSING', v ? 'ERROR' : 'WARNING', v ? `MVT: ${label} saati "${v}" HHMM biçiminde değil` : `MVT: ${label} saati belgelerde yok — MessageInputs.times ile girilmeli`, label));
    return '----';
  };
  const ad = `AD${time('off-block', t.offBlock)}/${time('airborne', t.airborne)}`;
  const ea = `EA${time('ETA', t.eta)}`;

  const lines = ['MVT', `${flightDesignator(master)}/${dayOf(master)}.${regOf(master, false)}.${origin}`, `${ad} ${ea} ${dest}`];

  const delays = inputs.delays ?? [];
  if (delays.length) {
    const codes = delays.map((d) => d.code).join('/');
    if (tpl.mvtDelay === 'SLASHED') lines.push(`DL${codes}/${delays.map((d) => durationHHMM(d.minutes)).join('/')}`);
    else lines.push(`DL${codes} ${delays.map((d) => durationHHMM(d.minutes)).join(' ')}`);
  }

  const pax = master.passengers?.value;
  if (pax) {
    const ac = pax.adult + pax.child;
    lines.push(tpl.mvtPx === 'PLUS' ? `PX${ac}+${pax.infant}` : `PX ${ac}/${pax.infant}`);
  } else {
    lines.push(`PX${UNKNOWN_MARK}`);
    issues.push(msgIssue('MESSAGE_INPUT_MISSING', 'ERROR', 'MVT: yolcu sayısı bulunamadı', 'passengers'));
  }
  if (inputs.mvtSi) lines.push(`SI ${inputs.mvtSi}`);
  return { text: lines.join('\n'), issues };
}
