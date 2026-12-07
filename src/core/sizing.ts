/**
 * Sizing: the one place that turns what the user edits (tile size or area,
 * counts, cord thickness or cord ratio) into the resolved plait parameters.
 *
 * `resolveSettings` is pure. Its result has `tw`, `th`, `cols`, `rows` and
 * `cord` matching the active modes, so layout, validation, caption and
 * filename all read the same values. It never writes NaN: if an input is
 * invalid (e.g. mid-typing), the values derived from it are left as they
 * were and `validatePlait` reports the input.
 *
 * Derived values are only rewritten when they really disagree with the
 * inputs (beyond float noise), so repeated edits and mode switches don't
 * drift through float round trips.
 */
import type { Box } from './block.ts';
import { maxCord } from './plait.ts';
import type { PlaitBlockParams } from './plait-params.ts';
import { fmt, fromUnit, type Unit } from './units.ts';

export const SIZE_BY = ['tile', 'area'] as const;
export type SizeBy = (typeof SIZE_BY)[number];
export const CORD_MODES = ['ratio', 'fixed'] as const;
export type CordMode = (typeof CORD_MODES)[number];

export const MAX_COUNT = 200;
/** Highest cord ratio (cord ÷ (cord + gap)) the form and validation allow. */
export const MAX_RATIO = 0.98;

export const isPosNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
export const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_COUNT;
export const isRatio = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_RATIO;
/** A computed ratio (cord ÷ maxCord) within 98% allowing for float noise, e.g. (0.98 × max) ÷ max = 0.9800000000000001. */
export const withinMaxRatio = (r: number): boolean => r >= 0 && r <= MAX_RATIO + 1e-12;

/**
 * Can the geometry draw this tile? Both sides positive and finite, and the
 * term the gap geometry uses, 1/W² + 1/H², finite and non-zero (it isn't for
 * sides beyond about 1e±154 mm, or for a derived tile that underflows to 0).
 */
export function isDrawableTile(tw: number, th: number): boolean {
  if (!(isPosNum(tw) && isPosNum(th))) return false;
  const k = 1 / (tw * tw) + 1 / (th * th);
  return Number.isFinite(k) && k > 0;
}
export const isCordLen = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Relative tolerance below which a derived value counts as unchanged. */
const DRIFT = 1e-12;
const same = (a: number, b: number): boolean => Math.abs(a - b) <= DRIFT * Math.max(Math.abs(a), Math.abs(b));

type LenKey = 'tw' | 'th' | 'areaW' | 'areaH' | 'cord';
const setLen = (s: PlaitBlockParams, key: LenKey, v: number): void => {
  if (Number.isFinite(v) && !(Number.isFinite(s[key]) && same(s[key], v))) s[key] = v;
};

/** Square tiles in a locked area: as many rows as fit inside the area height (at least 1, at most 200). */
export const lockedRows = (areaH: number, tile: number): number =>
  Math.min(MAX_COUNT, Math.max(1, Math.floor(areaH / tile + 1e-9)));

/** Are these tile sides equal (to float noise)? */
export const isSquare = (tw: number, th: number): boolean => same(tw, th);

/** The params with tile size, counts, area and cord resolved for the active modes. */
export function resolveSettings(input: PlaitBlockParams): PlaitBlockParams {
  const s: PlaitBlockParams = { ...input };
  if (s.sizeBy === 'area') {
    if (isPosNum(s.areaW) && isCount(s.cols)) {
      setLen(s, 'tw', s.areaW / s.cols);
      if (s.squareLock) {
        setLen(s, 'th', s.tw);
        if (isPosNum(s.areaH)) s.rows = lockedRows(s.areaH, s.tw);
      } else if (isPosNum(s.areaH) && isCount(s.rows)) setLen(s, 'th', s.areaH / s.rows);
    }
  } else {
    if (isPosNum(s.tw) && isCount(s.cols)) setLen(s, 'areaW', s.tw * s.cols);
    if (isPosNum(s.th) && isCount(s.rows)) setLen(s, 'areaH', s.th * s.rows);
  }
  if (isPosNum(s.tw) && isPosNum(s.th)) {
    const m = maxCord(s.tw, s.th);
    if (s.cordMode === 'ratio') {
      if (isRatio(s.cordRatio)) setLen(s, 'cord', s.cordRatio * m);
    } else if (isCordLen(s.cord) && withinMaxRatio(s.cord / m)) {
      // Fixed mode keeps the ratio in step with the drawing while the cord is within 98% of the
      // maximum. Above that the last in-range ratio is kept; switching to proportional then
      // uses the live thickness clamped to 98% (setCordMode).
      const r = Math.min(MAX_RATIO, s.cord / m);
      if (!same(r, s.cordRatio)) s.cordRatio = r;
    }
  }
  return s;
}

/** The cord ratio for a thickness: cord ÷ maxCord = cord ÷ (cord + gap). */
export const cordRatioOf = (cord: number, tw: number, th: number): number => cord / maxCord(tw, th);

/** The thickest cord the controls allow for a tile (the 98% ratio limit), mm. */
export const maxCordAllowed = (tw: number, th: number): number => maxCord(tw, th) * MAX_RATIO;

/** Switch "size by" without changing the drawing: the current values carry over. */
export function setSizeBy(input: PlaitBlockParams, sizeBy: SizeBy): PlaitBlockParams {
  const s = resolveSettings(input);
  if (s.sizeBy === sizeBy) return s;
  s.sizeBy = sizeBy;
  // Non-square tiles would be squared by the lock, so it starts off for them.
  if (sizeBy === 'area' && s.squareLock && !isSquare(s.tw, s.th)) s.squareLock = false;
  return resolveSettings(s);
}

/** Switch cord mode, keeping the current thickness (clamped to the ratio range). */
export function setCordMode(input: PlaitBlockParams, cordMode: CordMode): PlaitBlockParams {
  const s = resolveSettings(input);
  if (s.cordMode === cordMode) return s;
  if (cordMode === 'ratio' && isCordLen(s.cord) && isPosNum(s.tw) && isPosNum(s.th)) {
    const r = Math.min(MAX_RATIO, cordRatioOf(s.cord, s.tw, s.th));
    if (!same(r, s.cordRatio)) s.cordRatio = r;
  }
  s.cordMode = cordMode;
  return resolveSettings(s);
}

/**
 * Area mode, area = the page's printable area. `avail` is the page's
 * printable area for content of a given size: under "auto" orientation the
 * page turns to match the current area's shape (wider than tall →
 * landscape; the page supplies it). Then the square lock and the
 * 200-tile limit apply as usual.
 */
export function fillPrintable(input: PlaitBlockParams, avail: (content: Box) => Box): PlaitBlockParams {
  const s = setSizeBy(input, 'area');
  const { w, h } = avail({ w: s.areaW, h: s.areaH });
  return resolveSettings({ ...s, areaW: w, areaH: h });
}

// ---------- form fields ----------

/** Form fields that take typed numbers: lengths in the display unit, counts, and the cord share in %. */
export const LENGTH_FIELDS = ['tw', 'th', 'areaW', 'areaH', 'cord'] as const;
export const COUNT_FIELDS = ['cols', 'rows'] as const;
export type Field = (typeof LENGTH_FIELDS)[number] | (typeof COUNT_FIELDS)[number] | 'cordPct';

const isLengthField = (f: Field): f is (typeof LENGTH_FIELDS)[number] => (LENGTH_FIELDS as readonly string[]).includes(f);

/** A field's value as the form shows it in `unit` ('' when the stored value isn't a number). */
export function fieldText(s: PlaitBlockParams, f: Field, unit: Unit): string {
  const v = f === 'cordPct' ? s.cordRatio : s[f];
  if (!Number.isFinite(v)) return '';
  if (f === 'cordPct') return (+(v * 100).toFixed(1)).toString();
  return isLengthField(f) ? fmt(v, unit) : String(v);
}

/**
 * Apply typed text (in `unit`) to a field and resolve. Re-entering the value the form
 * shows is a no-op, so stored mm never drifts through display rounding.
 */
export function editField(input: PlaitBlockParams, f: Field, text: string, unit: Unit): PlaitBlockParams {
  const n = parseFloat(text);
  if (Number.isFinite(n) && n === parseFloat(fieldText(input, f, unit))) return resolveSettings(input);
  const s: PlaitBlockParams = { ...input };
  if (f === 'cordPct') s.cordRatio = n / 100;
  else if (isLengthField(f)) s[f] = fromUnit(n, unit);
  else s[f] = Math.round(n);
  return resolveSettings(s);
}
