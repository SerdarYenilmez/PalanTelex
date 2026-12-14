/**
 * Vision payloads that model what a vision provider would transcribe for the 12 Oct D7605 flight.
 *
 * Provenance of the numbers:
 *  - REAL (read from the photographed Break-Up Form): sector, date, zone totals 3/47/134/132(+3), baggage 143 pcs / 2254 kg,
 *    crew bag 5 / 72, "316+3", stale TOTAL-row adult 310, struck zone-D total 135.
 *  - SYNTHETIC: the adult/child split inside a zone (only the sums 307 adult / 9 child are real), and everything on
 *    the LIR (ULD numbers on the photographed LIR could not be read reliably).
 */

export const cell = (final: number | null, extra: Record<string, unknown> = {}) => ({ final, confidence: 0.9, ...extra });

export const upright = { upright: true, rotationNeededDeg: 0, confidence: 0.95 };

export const tripInfoPayload = (over: Record<string, unknown> = {}) => ({
  docKind: 'TRIP_INFO_BREAKUP',
  titleText: 'Break-Up Form (Point A <> Point B)',
  orientation: upright,
  flightNumber: { value: 'D7605', confidence: 0.95 },
  sector: { value: 'SAW-KUL', confidence: 0.95 },
  date: { value: '12/10/2026', confidence: 0.95 },
  zones: [
    { zone: 1, adult: cell(3), child: cell(0), infant: cell(0), total: cell(3) },
    { zone: 2, adult: cell(45), child: cell(2), infant: cell(0), total: cell(47) },
    { zone: 3, adult: cell(130), child: cell(4), infant: cell(0), total: cell(134) },
    { zone: 4, adult: cell(129), child: cell(3), infant: cell(null), total: cell(132, { struckValues: [135], plusInfants: 3 }) },
  ],
  totalsRow: { adult: cell(310), child: cell(9), infant: cell(3), total: cell(319) },
  baggage: { pieces: cell(143), weightKg: cell(2254) },
  crewBaggage: { pieces: cell(5), weightKg: cell(72) },
  ...over,
});

export const lirPayload = (over: Record<string, unknown> = {}) => ({
  docKind: 'LIR_LOADING_REPORT',
  titleText: 'Loading Instruction / Report',
  orientation: upright,
  header: {
    flightNumber: { value: 'D7605', confidence: 0.9 },
    registration: { value: '9M-XXJ', confidence: 0.9 },
    origin: { value: 'SAW', confidence: 0.9 },
    destination: { value: 'KUL', confidence: 0.9 },
    date: { value: '12/10/2026', confidence: 0.9 },
  },
  loadingReport: [
    { position: '11L', entry: 'ULD', uldNumber: 'AKE79208R7', contentCode: 'B', destination: 'KUL', weightKg: 480, confidence: 0.9 },
    { position: '32', entry: 'ULD', uldNumber: 'AKE41100AK', contentCode: 'B', destination: 'KUL', weightKg: 1350, confidence: 0.9 },
    { position: '33', entry: 'NIL', confidence: 0.9 },
    { position: '52', entry: 'BULK', contentCode: 'B', weightKg: 15, confidence: 0.85 },
  ],
  crossChecked: true,
  ...over,
});

/** LMC "-3 ADULT -231 kg" and the struck/rewritten pax figure 322 → 319. */
export const overlayPayload = (over: Record<string, unknown> = {}) => ({
  docKind: 'PAX_LOADSHEET_OVERLAY',
  titleText: 'AIRASIA X LOADSHEET',
  orientation: upright,
  lmc: [{ spec: 'ADULT', weight: -231, paxType: 'ADULT', paxDelta: -3 }],
  lmcTotal: -231,
  passengers: { total: cell(319, { struckValues: [322] }) },
  ...over,
});

/**
 * SYNTHETIC LIR for the 12 Oct D7605 flight, built to be consistent with the REAL loadsheet and Trip Info numbers:
 *   loadsheet  CP1 480 (= EIC) / CP3 2701 / CP5 15, baggage 2716, EIC 480
 *   trip info  143 pcs / 2254 kg, crew 5 pcs / 72 kg   =>   2716 - 2254 = 462 = 72 + 6 x 65
 * Layout: FAK 11L, two empty AKEs, six baggage AKEs in hold 3 (142 pcs) and one bulk bag (1 pc) at 52.
 */
export const bagAke = (position: string, uld: string, pieces: number) => ({
  position,
  entry: 'ULD',
  uldNumber: uld,
  contentCode: 'BY',
  destination: 'KUL',
  pieces,
  confidence: 0.9,
});

export const lir12Oct = (over: Record<string, unknown> = {}) =>
  lirPayload({
    loadingReport: [
      { position: '11L', entry: 'ULD', uldNumber: 'AKE11111R7', contentCode: 'E', remark: 'FAK', destination: 'KUL', confidence: 0.9 },
      { position: '11R', entry: 'NIL', confidence: 0.9 },
      { position: '21L', entry: 'ULD', uldNumber: 'AKE22222R7', contentCode: 'X', destination: 'KUL', confidence: 0.9 },
      { position: '21R', entry: 'NIL', confidence: 0.9 },
      { position: '22L', entry: 'ULD', uldNumber: 'AKE33333R7', contentCode: 'X', destination: 'KUL', confidence: 0.9 },
      { position: '22R', entry: 'NIL', confidence: 0.9 },
      bagAke('31L', 'AKE40001R7', 25),
      bagAke('31R', 'AKE40002R7', 24),
      bagAke('32L', 'AKE40003R7', 24),
      bagAke('32R', 'AKE40004R7', 24),
      bagAke('33L', 'AKE40005R7', 23),
      bagAke('33R', 'AKE40006R7', 22),
      { position: '52', entry: 'BULK', contentCode: 'B', destination: 'KUL', pieces: 1, weightKg: 15, confidence: 0.85 },
    ],
    ...over,
  });

/**
 * REAL LIR: photo of the A330 "Loading Instruction Report" of D7605 SAW-KUL, 21 OCT (uploaded by the user).
 * This is MY transcription of the handwriting from a 1024x576 photo, i.e. what a vision provider would return.
 * Honest uncertainty (confidence < 0.7): reg 9M-XXK, date year, 11L "N" (struck?), 34L 83303, 34R 38660 (the plan says 38667),
 * bulk 53 "10" (pieces assumed), and the suffixes B4/B5/B7 after the piece counts (meaning unknown, kept as `remark`).
 * The report carries NO weights and no destinations: they must come from loadsheet / Trip Info / cargo documents.
 */
const ake = (position: string, uld: string, extra: Record<string, unknown> = {}) => ({ position, entry: 'ULD', uldNumber: uld, confidence: 0.8, ...extra });
const pmc = (position: string, uld: string) => ({ position, entry: 'ULD', uldNumber: uld, contentCode: 'C', confidence: 0.85 });

export const lirReal21Oct = (over: Record<string, unknown> = {}) => ({
  docKind: 'LIR_LOADING_REPORT',
  titleText: 'LIR - 330 LOADING INSTRUCTION REPORT - A330',
  orientation: upright,
  header: {
    flightNumber: { value: 'D7605', confidence: 0.85 },
    registration: { value: '9M-XXK', confidence: 0.6 },
    origin: { value: 'SAW', confidence: 0.9 },
    destination: { value: 'KUL', confidence: 0.9 },
    date: { value: '21/10/2026', confidence: 0.6 },
  },
  loadingReport: [
    { position: '11L', entry: 'NIL', confidence: 0.6 },
    ake('11R', 'AKE69016', { contentCode: 'E', remark: 'FAK', confidence: 0.7 }),
    { position: '12P', entry: 'NIL', confidence: 0.9 },
    ake('21L', 'AKE78375', { contentCode: 'C', confidence: 0.75 }),
    ake('21R', 'AKE67208', { contentCode: 'C', confidence: 0.75 }),
    pmc('22P', 'PMC34673R9'),
    pmc('23P', 'PMC78793R7'),
    pmc('24P', 'PMC27309R9'),
    pmc('31P', 'PMC88053R7'),
    pmc('32P', 'PMC50416R7'),
    ake('34L', 'AKE83303', { contentCode: 'C', confidence: 0.7 }),
    ake('34R', 'AKE38660', { contentCode: 'C', confidence: 0.55 }),
    ake('41L', 'AKE79120', { contentCode: 'B', pieces: 42, remark: 'B4' }),
    ake('41R', 'AKE81776', { contentCode: 'B', pieces: 15, remark: 'B7' }),
    ake('42L', 'AKE16479', { contentCode: 'B', pieces: 35, remark: 'B4' }),
    ake('42R', 'AKE16543', { contentCode: 'B', pieces: 42, remark: 'B7' }),
    ake('43L', 'AKE68826', { contentCode: 'B', pieces: 37, remark: 'B7' }),
    ake('43R', 'AKE31933', { contentCode: 'B', pieces: 13, remark: 'B5' }),
    { position: '53', entry: 'BULK', contentCode: 'B', pieces: 10, confidence: 0.5 },
  ],
  loadingPlan: [
    ake('11R', 'AKE69016R7'),
    ake('21L', 'AKE78375R7'),
    ake('21R', 'AKE67208R7'),
    ake('34L', 'AKE83303R7'),
    ake('34R', 'AKE38667R7', { confidence: 0.6 }),
    pmc('32P', 'PMC50416R7'),
  ],
  crossChecked: true,
  ...over,
});
