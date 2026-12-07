/**
 * The plait block's params (schema v1 fields, minus the page's), validated
 * field by field. All lengths in mm.
 */
import { isBool, isOneOf } from './checks.ts';
import { PLAIT_COPY } from './plait-copy.ts';
import { maxCord, type PlaitParams, type PlaitStyle } from './plait.ts';
import {
  CORD_MODES,
  cordRatioOf,
  isCordLen,
  isCount,
  isPosNum,
  isRatio,
  withinMaxRatio,
  isDrawableTile,
  MAX_RATIO,
  SIZE_BY,
  type CordMode,
  type SizeBy,
} from './sizing.ts';
import { MM_PER_IN, type Unit } from './units.ts';

export const SHADES = ['235', '205', '165', 'none'] as const;
export type Shade = (typeof SHADES)[number];

export interface PlaitBlockParams extends PlaitParams {
  shade: Shade;
  outline: boolean;
  tiles: boolean;
  /** Which values the user edits: tile size, or the area (tile size = area ÷ count). */
  sizeBy: SizeBy;
  /** Area size, mm. In tile mode kept equal to tw·cols × th·rows. */
  areaW: number;
  areaH: number;
  /** Area mode: square tiles, tiles down follows from the area height. */
  squareLock: boolean;
  /** 'ratio': cord = cordRatio × maxCord, so it scales with the tile. 'fixed': `cord` as entered. */
  cordMode: CordMode;
  /** cord ÷ maxCord = cord ÷ (cord + gap), 0 … 0.98. */
  cordRatio: number;
}

const D_TILE = 0.75 * MM_PER_IN;
const D_CORD = 0.25 * MM_PER_IN;

/** Owner decision: round inch sizes (stored in mm like everything else); proportional cord. */
export const PLAIT_DEFAULTS: Readonly<PlaitBlockParams> = {
  tw: D_TILE,
  th: D_TILE,
  cols: 8,
  rows: 5,
  cord: D_CORD,
  shade: '205',
  outline: true,
  tiles: true,
  sizeBy: 'tile',
  areaW: D_TILE * 8,
  areaH: D_TILE * 5,
  squareLock: true,
  cordMode: 'ratio',
  cordRatio: cordRatioOf(D_CORD, D_TILE, D_TILE),
};

const CHECKS: { [K in keyof PlaitBlockParams]: (v: unknown) => v is PlaitBlockParams[K] } = {
  tw: isPosNum,
  th: isPosNum,
  cols: isCount,
  rows: isCount,
  cord: isCordLen,
  shade: isOneOf(SHADES),
  outline: isBool,
  tiles: isBool,
  sizeBy: isOneOf(SIZE_BY),
  areaW: isPosNum,
  areaH: isPosNum,
  squareLock: isBool,
  cordMode: isOneOf(CORD_MODES),
  cordRatio: isRatio,
};

/**
 * Plait params from a saved record. Anything that is not an object yields
 * the defaults; within one each invalid or missing field falls back to its
 * default, except the sizing fields added later, which are derived from the
 * saved drawing so saves from before them draw exactly as they did:
 * area = tile size × count, cord ratio = cord ÷ maxCord, and cord mode is
 * proportional unless that ratio is above the 98% the ratio control allows
 * (allowing for float noise at the boundary).
 * The result is not resolved yet (see sizing.ts).
 */
const finiteOr = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);

export function parsePlaitParams(raw: unknown): PlaitBlockParams {
  const out: PlaitBlockParams = { ...PLAIT_DEFAULTS };
  if (typeof raw !== 'object' || raw === null) return out;
  const rec = raw as Record<string, unknown>;
  const has = (key: keyof PlaitBlockParams): boolean => CHECKS[key](rec[key]);
  for (const key of Object.keys(CHECKS) as (keyof PlaitBlockParams)[]) {
    if (has(key)) (out as Record<keyof PlaitBlockParams, unknown>)[key] = rec[key];
  }
  // A tile × count that overflows (e.g. 1e308 × 200) keeps the default area, never Infinity (saved as null).
  if (!has('areaW')) out.areaW = finiteOr(out.tw * out.cols, PLAIT_DEFAULTS.areaW);
  if (!has('areaH')) out.areaH = finiteOr(out.th * out.rows, PLAIT_DEFAULTS.areaH);
  const savedRatio = cordRatioOf(out.cord, out.tw, out.th);
  if (!has('cordRatio')) out.cordRatio = Math.min(savedRatio, MAX_RATIO);
  if (!has('cordMode')) out.cordMode = withinMaxRatio(savedRatio) ? 'ratio' : 'fixed';
  return out;
}

export const plaitParams = (s: PlaitParams): PlaitParams => ({ tw: s.tw, th: s.th, cols: s.cols, rows: s.rows, cord: s.cord });

export const plaitStyle = (s: Pick<PlaitBlockParams, 'shade' | 'outline' | 'tiles'>): PlaitStyle => ({
  shade: s.shade === 'none' ? null : +s.shade,
  outline: s.outline,
  tiles: s.tiles,
});

/**
 * Human-readable problems with resolved params (empty when drawable). Each
 * message names fields the user can edit in the active modes; tile mode with
 * a fixed cord has the prototype's rules and wording.
 */
export function validatePlait(S: PlaitBlockParams, unit: Unit): string[] {
  const errs: string[] = [];
  const area = S.sizeBy === 'area';
  if (area) {
    const areaOk = isPosNum(S.areaW) && isPosNum(S.areaH);
    const countsOk = S.squareLock ? isCount(S.cols) : isCount(S.cols) && isCount(S.rows);
    if (!areaOk) errs.push(PLAIT_COPY.areaSizePositive);
    if (!countsOk) errs.push(S.squareLock ? PLAIT_COPY.colsRange : PLAIT_COPY.countsRange);
    // The tile is derived here, so it can still come out undrawable (e.g. underflow to 0).
    if (areaOk && countsOk && !isDrawableTile(S.tw, S.th)) errs.push(PLAIT_COPY.areaTileOutOfRange);
  } else {
    if (!(S.tw > 0 && S.th > 0)) errs.push(PLAIT_COPY.tileSizePositive);
    // A grid whose size overflows (tile × count = Infinity) can't be drawn or saved either;
    // checked only with valid counts, so an empty count field gets just the counts message.
    else if (
      !isDrawableTile(S.tw, S.th) ||
      (isCount(S.cols) && isCount(S.rows) && (!Number.isFinite(S.tw * S.cols) || !Number.isFinite(S.th * S.rows)))
    )
      errs.push(PLAIT_COPY.tileSizeOutOfRange);
    if (!(isCount(S.cols) && isCount(S.rows))) errs.push(PLAIT_COPY.countsRange);
  }
  if (!isDrawableTile(S.tw, S.th)) return errs;
  if (S.cordMode === 'ratio') {
    if (!isRatio(S.cordRatio)) errs.push(PLAIT_COPY.cordRatioRange);
  } else if (!(S.cord >= 0)) errs.push(PLAIT_COPY.cordNegative);
  else if (S.cord >= maxCord(S.tw, S.th))
    errs.push((area ? PLAIT_COPY.cordTooThickArea : PLAIT_COPY.cordTooThick)(maxCord(S.tw, S.th), unit));
  return errs;
}
