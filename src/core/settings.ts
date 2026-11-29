/** User settings (schema v1), validated field by field. All lengths in mm. */
import { PAPERS, type OrientChoice, type Paper } from './page.ts';
import { COPY } from './copy.ts';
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
  resolveSettings,
  SIZE_BY,
  type CordMode,
  type SizeBy,
} from './sizing.ts';
import { MM_PER_IN, type Unit } from './units.ts';

export const STORAGE_KEY = 'scribe-monk:plait:v1';
export const SCHEMA_VERSION = 1;

export const SHADES = ['235', '205', '165', 'none'] as const;
export type Shade = (typeof SHADES)[number];
export const ORIENTS = ['auto', 'portrait', 'landscape'] as const satisfies readonly OrientChoice[];

export interface Settings extends PlaitParams {
  unit: Unit;
  shade: Shade;
  outline: boolean;
  tiles: boolean;
  paper: Paper;
  orient: OrientChoice;
  fit: boolean;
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

/** Owner decision: inches + Letter, round inch sizes (stored in mm like everything else); proportional cord. */
export const DEFAULTS: Readonly<Settings> = {
  unit: 'in',
  tw: D_TILE,
  th: D_TILE,
  cols: 8,
  rows: 5,
  cord: D_CORD,
  shade: '205',
  outline: true,
  tiles: true,
  paper: 'letter',
  orient: 'auto',
  fit: false,
  sizeBy: 'tile',
  areaW: D_TILE * 8,
  areaH: D_TILE * 5,
  squareLock: true,
  cordMode: 'ratio',
  cordRatio: cordRatioOf(D_CORD, D_TILE, D_TILE),
};

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isOneOf =
  <T extends string>(xs: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === 'string' && (xs as readonly string[]).includes(v);

const CHECKS: { [K in keyof Settings]: (v: unknown) => v is Settings[K] } = {
  unit: isOneOf(['mm', 'in'] as const),
  tw: isPosNum,
  th: isPosNum,
  cols: isCount,
  rows: isCount,
  cord: isCordLen,
  shade: isOneOf(SHADES),
  outline: isBool,
  tiles: isBool,
  paper: isOneOf(Object.keys(PAPERS) as Paper[]),
  orient: isOneOf(ORIENTS),
  fit: isBool,
  sizeBy: isOneOf(SIZE_BY),
  areaW: isPosNum,
  areaH: isPosNum,
  squareLock: isBool,
  cordMode: isOneOf(CORD_MODES),
  cordRatio: isRatio,
};

/**
 * Parse saved settings. Anything that is not a v1 object yields the
 * defaults; within a v1 object each invalid or missing field falls back to
 * its default, except the sizing fields added later, which are derived from
 * the saved drawing so saves from before them draw exactly as they did:
 * area = tile size × count, cord ratio = cord ÷ maxCord, and cord mode is
 * proportional unless that ratio is above the 98% the ratio control allows
 * (allowing for float noise at the boundary).
 * The result is resolved (see sizing.ts).
 */
export function parseSettings(raw: string | null): Settings {
  const out: Settings = { ...DEFAULTS };
  let data: unknown;
  try {
    data = raw === null ? null : JSON.parse(raw);
  } catch {
    return out;
  }
  if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== SCHEMA_VERSION) return out;
  const rec = data as Record<string, unknown>;
  const has = (key: keyof Settings): boolean => CHECKS[key](rec[key]);
  for (const key of Object.keys(CHECKS) as (keyof Settings)[]) {
    if (has(key)) (out as Record<keyof Settings, unknown>)[key] = rec[key];
  }
  if (!has('areaW')) out.areaW = out.tw * out.cols;
  if (!has('areaH')) out.areaH = out.th * out.rows;
  const savedRatio = cordRatioOf(out.cord, out.tw, out.th);
  if (!has('cordRatio')) out.cordRatio = Math.min(savedRatio, MAX_RATIO);
  if (!has('cordMode')) out.cordMode = withinMaxRatio(savedRatio) ? 'ratio' : 'fixed';
  return resolveSettings(out);
}

export function serializeSettings(s: Settings): string {
  return JSON.stringify({ v: SCHEMA_VERSION, ...s });
}

export const plaitParams = (s: Settings): PlaitParams => ({ tw: s.tw, th: s.th, cols: s.cols, rows: s.rows, cord: s.cord });

export const plaitStyle = (s: Settings): PlaitStyle => ({
  shade: s.shade === 'none' ? null : +s.shade,
  outline: s.outline,
  tiles: s.tiles,
});

/**
 * Human-readable problems with resolved settings (empty when drawable). Each
 * message names fields the user can edit in the active modes; tile mode with
 * a fixed cord has the prototype's rules and wording.
 */
export function validateSettings(S: Settings): string[] {
  const errs: string[] = [];
  const area = S.sizeBy === 'area';
  if (area) {
    const areaOk = isPosNum(S.areaW) && isPosNum(S.areaH);
    const countsOk = S.squareLock ? isCount(S.cols) : isCount(S.cols) && isCount(S.rows);
    if (!areaOk) errs.push(COPY.areaSizePositive);
    if (!countsOk) errs.push(S.squareLock ? COPY.colsRange : COPY.countsRange);
    // The tile is derived here, so it can still come out undrawable (e.g. underflow to 0).
    if (areaOk && countsOk && !isDrawableTile(S.tw, S.th)) errs.push(COPY.areaTileOutOfRange);
  } else {
    if (!(S.tw > 0 && S.th > 0)) errs.push(COPY.tileSizePositive);
    else if (!isDrawableTile(S.tw, S.th)) errs.push(COPY.tileSizeOutOfRange);
    if (!(isCount(S.cols) && isCount(S.rows))) errs.push(COPY.countsRange);
  }
  if (!isDrawableTile(S.tw, S.th)) return errs;
  if (S.cordMode === 'ratio') {
    if (!isRatio(S.cordRatio)) errs.push(COPY.cordRatioRange);
  } else if (!(S.cord >= 0)) errs.push(COPY.cordNegative);
  else if (S.cord >= maxCord(S.tw, S.th))
    errs.push((area ? COPY.cordTooThickArea : COPY.cordTooThick)(maxCord(S.tw, S.th), S.unit));
  return errs;
}
