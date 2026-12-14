/**
 * Prompts for the vision provider. They request TRANSCRIPTION in the JSON contract of
 * `visionTypes.ts`; all interpretation happens downstream, behind the guards.
 */
const COMMON = `You are a transcription engine for airport ramp paperwork. Transcribe exactly what is written.
Rules:
- Return ONLY one JSON object, no prose, no markdown.
- NEVER guess, compute, round or "fix" a value. If a value is illegible or missing use null and a low confidence.
- Handwritten corrections: for every numeric cell give "final" (the value that stands: circled, or the last one written),
  and "struckValues" (all crossed-out values, oldest first). "316+3" means final=316, plusInfants=3.
- Give a "confidence" between 0 and 1 for every field.
- "orientation": say whether the printed form title is upright in THIS image. If not, give "rotationNeededDeg"
  (clockwise degrees: 90, 180 or 270) that makes it upright. Landscape forms are often photographed in portrait.
- "titleText": copy the printed form title verbatim.`;

export const TRIP_INFO_PROMPT = `${COMMON}

Document: AirAsia "Break-Up Form (Point A <> Point B)". Return:
{ "docKind":"TRIP_INFO_BREAKUP","titleText":string,"orientation":{"upright":bool,"rotationNeededDeg":0|90|180|270,"confidence":number},
  "flightNumber":{"value":string|null,"confidence":number},"sector":{"value":"SAW-KUL","confidence":number},
  "date":{"value":"DD/MM/YYYY","confidence":number},"aircraftVariant":{"value":string|null,"confidence":number},
  "zones":[{"zone":1..4,"adult":Cell,"child":Cell,"infant":Cell,"total":Cell}],
  "totalsRow":{"adult":Cell,"child":Cell,"infant":Cell,"total":Cell},
  "classBreakdown":{"c":Cell,"y":Cell,"total":Cell},
  "baggage":{"pieces":Cell,"weightKg":Cell},"crewBaggage":{"pieces":Cell,"weightKg":Cell},
  "preparedBy":{"value":string|null,"confidence":number} }
Cell = {"final":number|null,"plusInfants":number?,"struckValues":number[]?,"circled":bool?,"confidence":number}.
Crew baggage is written "pieces / kg" (e.g. 5/72).`;

export const LIR_PROMPT = `${COMMON}

Document: AirAsia X "Loading Instruction Report - A330" (LIR). Read the form as a strict GRID, not as running text.
Transcribe the lower "Loading Report" (what was actually loaded). The middle "Loading Plan" is only a fallback.

SPATIAL RULES (never guess these):
1. LEFT / RIGHT: look at the far RIGHT EDGE of the table where the arrows labelled "L" and "R" are printed.
   The boxes in the UPPER row are ALWAYS "L" (left) positions, the boxes in the LOWER row are ALWAYS "R" (right) positions.
   Wide boxes in the lower part are "P" (pallet) positions. Build position names accordingly: 11L, 11R, 24P ...
2. PIECES: the form has NO "pcs" label. Small stand-alone handwritten numbers (e.g. 45, 37, 39, 40, 44) written above,
   below or beside an ULD number are the BAGGAGE PIECE COUNT of that ULD -> "pieces". Always capture them.
3. EMPTY: a box containing "N" (or left completely blank) is EMPTY -> entry "NIL". Never invent an ULD number for it
   and never shift a number in from the neighbouring column. (Positions 21 and 22 marked N stay empty.)
4. A row is either L+R or P, never both. If you see ULD numbers in both 24L and 24R, report 24P as NIL.
5. If a Report box is illegible, still report what you can see (or null) and ALSO transcribe the plan row in "loadingPlan".

Return:
{ "docKind":"LIR_LOADING_REPORT","titleText":string,"orientation":{...},
  "header":{"flightNumber":F,"registration":F,"origin":F,"destination":F,"date":F,"preparedBy":F},
  "loadingReport":[{"position":"11L","entry":"ULD"|"NIL"|"BULK"|"TEXT","uldNumber":string|null,"contentCode":string|null,
                    "destination":string|null,"weightKg":number|null,"pieces":number|null,"remark":string|null,
                    "struck":bool,"confidence":number}],
  "loadingPlan":[ same entry shape, optional ],
  "crossChecked":bool,"specialInstructions":string|null }
F = {"value":string|null,"confidence":number}.
contentCode = the load code written next to the ULD (B, BY, C, M, E, X ...). remark = free text such as "FAK".
ULD numbers look like AKE79208R7 (3 letters, 5 digits, 2 characters; the owner code may be missing).
Copy characters exactly (do not turn O into 0 or S into 5, the software does that); copy the ULD number as written.`;
export const LOADSHEET_OVERLAY_PROMPT = `${COMMON}

Document: a printed loadsheet with handwriting on it. Transcribe ONLY the ink: LMC rows and any struck/rewritten passenger counts. Return:
{ "docKind":"PAX_LOADSHEET_OVERLAY","titleText":string,"orientation":{...},
  "lmc":[{"dest":string|null,"spec":string|null,"clCpt":string|null,"weight":number(signed),"paxType":"ADULT"|"CHILD"|"INFANT"|null,"paxDelta":number|null}],
  "lmcTotal":number|null,
  "passengers":{"adult":Cell,"child":Cell,"infant":Cell,"total":Cell} }
Use the sign written on the paper for weight/paxDelta ("-3 ADULT 231kg" → weight -231, paxType ADULT, paxDelta -3).`;
