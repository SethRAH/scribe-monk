/**
 * The letter box's params (an initial letter's box), validated field by
 * field. Its own pen and letter heights (nib, heights in nib widths, line
 * style) use the ruling's ranges: they draw its own page's sample lines, and
 * size the gap when it is free in a folio; while it follows a ruling in a
 * folio, that ruling's lines, nib and line style are used instead.
 */
import { isBool, isOneOf } from './checks.ts';
import { INITIAL_COPY } from './initial-copy.ts';
import { RECT_LIMIT } from './page.ts';
import { inRange, LINE_STYLES, RANGES as RULING_RANGES, RULING_DEFAULTS, type LineStyle } from './ruling-params.ts';
import { fmtU, type Unit } from './units.ts';

export const TOPS = ['waist', 'asc'] as const;
/** Where the box's top sits on the start line: its waistline (default) or ascender line. */
export type Top = (typeof TOPS)[number];
export const BOTTOMS = ['base', 'desc'] as const;
/** Where the box's bottom sits on the last line: its baseline (default) or descender line. */
export type Bottom = (typeof BOTTOMS)[number];
export const WIDTH_MODES = ['square', 'set'] as const;
/** 'square': as wide as it is tall; 'set': `width` mm. */
export type WidthMode = (typeof WIDTH_MODES)[number];

export interface InitialParams {
  /** How many ruled lines the box spans (k). */
  lines: number;
  /** The line its top sits on, from 1. */
  startLine: number;
  top: Top;
  bottom: Bottom;
  widthMode: WidthMode;
  /** The box's width when `widthMode` is 'set', mm. */
  width: number;
  /** How far it hangs left out of the ruled lines into the margin, mm. */
  hang: number;
  /** Space kept clear to its right, in nib widths of the lines it sits on. */
  gapNibs: number;
  /** Draw the box's outline (else it is a blank knock-out). */
  outline: boolean;
  /** In a folio: stay a free box at its own rect even over ruled lines (Free). */
  free: boolean;
  /** Its own pen and letter heights (as the ruling's): its page's sample lines, and its gap when free. */
  nib: number;
  xNibs: number;
  ascNibs: number;
  descNibs: number;
  interlineNibs: number;
  lineStyle: LineStyle;
}

/** Owner decisions: 2 lines from line 1, top on the waistline, bottom on the baseline, square, a gap of 1 nib width, outlined; the ruling's own defaults for the pen. */
export const INITIAL_DEFAULTS: Readonly<InitialParams> = {
  lines: 2,
  startLine: 1,
  top: 'waist',
  bottom: 'base',
  widthMode: 'square',
  width: 20,
  hang: 0,
  gapNibs: 1,
  outline: true,
  free: false,
  nib: RULING_DEFAULTS.nib,
  xNibs: RULING_DEFAULTS.xNibs,
  ascNibs: RULING_DEFAULTS.ascNibs,
  descNibs: RULING_DEFAULTS.descNibs,
  interlineNibs: RULING_DEFAULTS.interlineNibs,
  lineStyle: RULING_DEFAULTS.lineStyle,
};

/** Allowed ranges of its own fields, inclusive. `int`: whole numbers only; `minExclusive`: more than `min`. */
export const RANGES = {
  lines: { min: 1, max: 20, int: true },
  startLine: { min: 1, max: 2000, int: true },
  // At most the largest paper side, so a file can't ask for a box no page could hold.
  width: { min: 0, max: RECT_LIMIT, minExclusive: true },
  hang: { min: 0, max: 100 },
  gapNibs: { min: 0, max: 10 },
} as const satisfies Record<string, { min: number; max: number; int?: boolean; minExclusive?: boolean }>;

type OwnKey = keyof typeof RANGES;

const ownInRange = (key: OwnKey, v: unknown): v is number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  const r: { min: number; max: number; int?: boolean; minExclusive?: boolean } = RANGES[key];
  return (!r.int || Number.isInteger(v)) && (r.minExclusive ? v > r.min : v >= r.min) && v <= r.max;
};

const CHECKS: { [K in keyof InitialParams]: (v: unknown) => v is InitialParams[K] } = {
  lines: (v) => ownInRange('lines', v),
  startLine: (v) => ownInRange('startLine', v),
  top: isOneOf(TOPS),
  bottom: isOneOf(BOTTOMS),
  widthMode: isOneOf(WIDTH_MODES),
  width: (v) => ownInRange('width', v),
  hang: (v) => ownInRange('hang', v),
  gapNibs: (v) => ownInRange('gapNibs', v),
  outline: isBool,
  free: isBool,
  nib: (v) => inRange('nib', v),
  xNibs: (v) => inRange('xNibs', v),
  ascNibs: (v) => inRange('ascNibs', v),
  descNibs: (v) => inRange('descNibs', v),
  interlineNibs: (v) => inRange('interlineNibs', v),
  lineStyle: isOneOf(LINE_STYLES),
};

/** Params from a saved record, field by field: anything missing or invalid takes its default. Never throws. */
export function parseInitialParams(raw: unknown): InitialParams {
  const p: InitialParams = { ...INITIAL_DEFAULTS };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return p;
  const rec = raw as Record<string, unknown>;
  for (const key of Object.keys(CHECKS) as (keyof InitialParams)[])
    if (CHECKS[key](rec[key])) (p as Record<keyof InitialParams, unknown>)[key] = rec[key];
  return p;
}

export function validateInitial(p: InitialParams, unit: Unit): string[] {
  const C = INITIAL_COPY;
  const L = C.labels;
  const errs: string[] = [];
  if (!ownInRange('lines', p.lines)) errs.push(C.wholeRange(L.lines, RANGES.lines.min, RANGES.lines.max));
  if (!ownInRange('startLine', p.startLine)) errs.push(C.wholeRange(L.startLine, RANGES.startLine.min, RANGES.startLine.max));
  if (!isOneOf(TOPS)(p.top) || !isOneOf(BOTTOMS)(p.bottom) || !isOneOf(WIDTH_MODES)(p.widthMode) || !isBool(p.outline) || !isBool(p.free) || !isOneOf(LINE_STYLES)(p.lineStyle))
    errs.push(C.badChoice);
  // Checked even when square, so a save never holds an unusable width.
  if (!ownInRange('width', p.width)) errs.push(C.widthRange(fmtU(RANGES.width.max, unit)));
  if (!ownInRange('hang', p.hang)) errs.push(C.hangRange(fmtU(RANGES.hang.max, unit)));
  if (!ownInRange('gapNibs', p.gapNibs)) errs.push(C.gapRange(RANGES.gapNibs.max));
  if (!inRange('nib', p.nib)) errs.push(C.nibRange(RULING_RANGES.nib.min, RULING_RANGES.nib.max));
  if (!inRange('xNibs', p.xNibs)) errs.push(C.nibsRange(L.xNibs, RULING_RANGES.xNibs.max));
  if (!inRange('ascNibs', p.ascNibs)) errs.push(C.nibsRange(L.ascNibs, RULING_RANGES.ascNibs.max));
  if (!inRange('descNibs', p.descNibs)) errs.push(C.nibsRange(L.descNibs, RULING_RANGES.descNibs.max));
  if (!inRange('interlineNibs', p.interlineNibs)) errs.push(C.interlineRange(RULING_RANGES.interlineNibs.max));
  return errs;
}
