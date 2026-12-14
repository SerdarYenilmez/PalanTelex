import type { DocType, ParseIssue } from '../types/flight';
import type { Rotation, VisionPayload } from './visionTypes';
import { issue } from '../parsers/text';

/**
 * Vision extraction service (provider-agnostic, no network code in here).
 *
 * The app injects a `VisionProvider` (Claude / Gemini / on-device model). This module:
 *   1. asks the provider to transcribe the image into the JSON contract in `visionTypes.ts`,
 *   2. checks the model's own orientation verdict and, if the photo is sideways/upside-down
 *      (landscape LIR photographed in portrait!), rotates the image and asks again,
 *   3. returns the raw payload for `normalizeVisionPayload` (which applies guards).
 */

export interface VisionImage {
  /** base64 (no data: prefix) or raw bytes */
  data: string | Uint8Array;
  mimeType: string;
  name?: string;
}

export interface VisionRequest {
  image: VisionImage;
  /** Rotation already applied to `image` relative to the original upload. */
  rotationDeg: Rotation;
  hint?: DocType;
  /** Prompt text for the model (see prompts.ts). */
  instructions: string;
}

export interface VisionProvider {
  /** Must resolve with the parsed JSON object the model produced (not a string). */
  extract(req: VisionRequest): Promise<unknown>;
}

/** Rotates an image clockwise by `deg`. Browser implementation: `canvasRotator` in orientation.ts. */
export type ImageRotator = (image: VisionImage, deg: 90 | 180 | 270) => Promise<VisionImage>;

export interface ExtractOptions {
  hint?: DocType;
  instructions: string;
  rotate?: ImageRotator;
  /** Minimum orientation confidence to accept an "upright" verdict. Default 0.6 */
  minOrientationConfidence?: number;
  /** Hard cap on provider calls per image. Default 4 (0°, hinted, then 90°/270°/180°) */
  maxAttempts?: number;
}

export interface ExtractResult {
  payload: unknown;
  /** Total rotation applied to reach the accepted attempt. */
  rotationDeg: Rotation;
  attempts: number;
  issues: ParseIssue[];
}

interface OrientationVerdict {
  upright: boolean;
  needed?: Rotation;
  confidence: number;
}

function verdictOf(payload: unknown): OrientationVerdict {
  const o = (payload as { orientation?: { upright?: unknown; rotationNeededDeg?: unknown; confidence?: unknown } } | null)?.orientation;
  const needed = o?.rotationNeededDeg;
  return {
    upright: o?.upright === true,
    needed: needed === 90 || needed === 180 || needed === 270 || needed === 0 ? (needed as Rotation) : undefined,
    confidence: typeof o?.confidence === 'number' ? o.confidence : 0,
  };
}

const norm = (deg: number): Rotation => ((((deg % 360) + 360) % 360) as Rotation);

export async function extractFromImage(image: VisionImage, provider: VisionProvider, opts: ExtractOptions): Promise<ExtractResult> {
  const minConf = opts.minOrientationConfidence ?? 0.6;
  const maxAttempts = opts.maxAttempts ?? 4;
  const issues: ParseIssue[] = [];
  const tried = new Set<Rotation>();
  const results: Array<{ payload: unknown; rotation: Rotation; verdict: OrientationVerdict }> = [];

  let current: Rotation = 0;
  let queue: Rotation[] = [];

  while (results.length < maxAttempts) {
    tried.add(current);
    let img = image;
    if (current !== 0) {
      if (!opts.rotate) {
        issues.push(issue('ORIENTATION_CORRECTED', 'WARNING', 'Image appears rotated but no rotator is available in this environment'));
        break;
      }
      img = await opts.rotate(image, current as 90 | 180 | 270);
    }
    const payload = await provider.extract({ image: img, rotationDeg: current, hint: opts.hint, instructions: opts.instructions });
    const verdict = verdictOf(payload);
    results.push({ payload, rotation: current, verdict });

    if (verdict.upright && verdict.confidence >= minConf) break;

    // model tells us how to fix it → try that first, otherwise sweep 90, 270, 180
    queue = [];
    if (verdict.needed !== undefined && verdict.needed !== 0) queue.push(norm(current + verdict.needed));
    queue.push(...([90, 270, 180] as Rotation[]).map((d) => norm(d)));
    const next = queue.find((r) => !tried.has(r));
    if (next === undefined) break;
    current = next;
  }

  // pick the first accepted attempt, else the one the model was most sure was upright
  const accepted = results.find((r) => r.verdict.upright && r.verdict.confidence >= minConf);
  const best = accepted ?? [...results].sort((a, b) => Number(b.verdict.upright) - Number(a.verdict.upright) || b.verdict.confidence - a.verdict.confidence)[0];
  if (!best) return { payload: null, rotationDeg: 0, attempts: 0, issues: [...issues, issue('LOW_CONFIDENCE', 'ERROR', 'No vision attempt succeeded')] };

  if (best.rotation !== 0) {
    issues.push(issue('ORIENTATION_CORRECTED', 'INFO', `Image was rotated ${best.rotation}° automatically before reading`));
  }
  if (!accepted) {
    issues.push(issue('LOW_CONFIDENCE', 'WARNING', 'Could not confirm the image orientation; readings may be unreliable'));
  }
  return { payload: best.payload, rotationDeg: best.rotation, attempts: results.length, issues };
}

export type { VisionPayload };
