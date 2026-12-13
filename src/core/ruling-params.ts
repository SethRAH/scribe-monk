/**
 * The ruling block's params, validated field by field. Nib width in mm;
 * heights in nib widths of that nib; slant spacing in mm.
 */
import { isBool, isOneOf } from './checks.ts';
import { RULING_COPY } from './ruling-copy.ts';
import { fmtU, type Unit } from './units.ts';

export const LINE_STYLES = ['thin', 'bold'] as const;
/** 'thin': thin grey, to write on the sheet. 'bold': bold black, to show through vellum or layout paper. */
export type LineStyle = (typeof LINE_STYLES)[number];

export interface RulingParams {
  /** Nib width, mm: the measured width of the pen's stroke. */
  nib: number;
  /** x-height (baseline to waistline), in nib widths. */
  xNibs: number;
  /** Ascender height above the waistline, in nib widths. Always positioned; drawn only with `showAsc`. */
  ascNibs: number;
  /** Descender depth below the baseline, in nib widths. Always positioned; drawn only with `showDesc`. */
  descNibs: number;
  /** Space from one line's baseline to the next line's waistline, in nib widths (0 = touching). */
  interlineNibs: number;
  showAsc: boolean;
  showDesc: boolean;
  /** Slant lines across the ruled area. */
  slant: boolean;
  /** Slant angle from vertical, degrees (leaning right). */
  slantAngle: number;
  /** Horizontal distance between slant lines, mm. */
  slantSpacing: number;
  /** Vertical lines at the left and right of the ruled lines. */
  bounds: boolean;
  /** A blank box beside the first line for the scribe's own nib ladder. */
  ladder: boolean;
  lineStyle: LineStyle;
}

export const PRESET_IDS = ['uncial', 'insular'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

/** Letter proportions in nib widths (owner decision, round 2); both upright. Interline defaults to one x-height. */
export const PRESETS: Readonly<Record<PresetId, Pick<RulingParams, 'xNibs' | 'ascNibs' | 'descNibs'>>> = {
  uncial: { xNibs: 4, ascNibs: 1.5, descNibs: 1.5 },
  insular: { xNibs: 3.5, ascNibs: 1, descNibs: 1 },
};

/** Start from a preset: its proportions, interline one x-height, no slant. Everything stays editable. */
export const applyPreset = <T extends Pick<RulingParams, 'xNibs' | 'ascNibs' | 'descNibs' | 'interlineNibs'> & { slant?: boolean }>(p: T, id: PresetId): T => ({
  ...p,
  ...PRESETS[id],
  interlineNibs: PRESETS[id].xNibs,
  // Params with slant lines (the ruling's) start without them.
  ...('slant' in p ? { slant: false } : {}),
});

/** The preset whose proportions these are, or 'custom'. */
export const presetOf = <T extends Pick<RulingParams, 'xNibs' | 'ascNibs' | 'descNibs'>>(p: T): PresetId | 'custom' =>
  PRESET_IDS.find((id) => {
    const q = PRESETS[id];
    return q.xNibs === p.xNibs && q.ascNibs === p.ascNibs && q.descNibs === p.descNibs;
  }) ?? 'custom';

/** Owner decisions: Uncial, 3 mm nib, baseline + waistline only, thin grey, ladder box on. */
export const RULING_DEFAULTS: Readonly<RulingParams> = {
  nib: 3,
  ...PRESETS.uncial,
  interlineNibs: PRESETS.uncial.xNibs,
  showAsc: false,
  showDesc: false,
  slant: false,
  slantAngle: 0,
  slantSpacing: 10,
  bounds: false,
  ladder: true,
  lineStyle: 'thin',
};

type NumKey = 'nib' | 'xNibs' | 'ascNibs' | 'descNibs' | 'interlineNibs' | 'slantAngle' | 'slantSpacing';

/** Allowed ranges, inclusive. `minExclusive`: the value must be greater than `min`. */
export const RANGES: Readonly<Record<NumKey, { min: number; max: number; minExclusive?: boolean }>> = {
  nib: { min: 0.1, max: 25 },
  xNibs: { min: 0, max: 20, minExclusive: true },
  ascNibs: { min: 0, max: 20, minExclusive: true },
  descNibs: { min: 0, max: 20, minExclusive: true },
  interlineNibs: { min: 0, max: 40 },
  slantAngle: { min: 0, max: 60 },
  slantSpacing: { min: 1, max: 500 },
};

export const inRange = (key: NumKey, v: unknown): v is number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  const r = RANGES[key];
  return (r.minExclusive ? v > r.min : v >= r.min) && v <= r.max;
};

const CHECKS: { [K in keyof RulingParams]: (v: unknown) => v is RulingParams[K] } = {
  nib: (v) => inRange('nib', v),
  xNibs: (v) => inRange('xNibs', v),
  ascNibs: (v) => inRange('ascNibs', v),
  descNibs: (v) => inRange('descNibs', v),
  interlineNibs: (v) => inRange('interlineNibs', v),
  showAsc: isBool,
  showDesc: isBool,
  slant: isBool,
  slantAngle: (v) => inRange('slantAngle', v),
  slantSpacing: (v) => inRange('slantSpacing', v),
  bounds: isBool,
  ladder: isBool,
  lineStyle: isOneOf(LINE_STYLES),
};

/** Params from a saved record, field by field: anything missing or invalid takes its default. Never throws. */
export function parseRulingParams(raw: unknown): RulingParams {
  const p: RulingParams = { ...RULING_DEFAULTS };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return p;
  const rec = raw as Record<string, unknown>;
  for (const key of Object.keys(CHECKS) as (keyof RulingParams)[])
    if (CHECKS[key](rec[key])) (p as Record<keyof RulingParams, unknown>)[key] = rec[key];
  return p;
}

/** The slant angle and spacing are both valid (the form keeps them visible until they are). */
export const slantFieldsValid = (p: Pick<RulingParams, 'slantAngle' | 'slantSpacing'>): boolean =>
  inRange('slantAngle', p.slantAngle) && inRange('slantSpacing', p.slantSpacing);

export function validateRuling(p: RulingParams, unit: Unit): string[] {
  const C = RULING_COPY;
  const errs: string[] = [];
  if (!inRange('nib', p.nib)) errs.push(C.nibRange(RANGES.nib.min, RANGES.nib.max));
  if (!inRange('xNibs', p.xNibs)) errs.push(C.nibsRange(C.labels.xNibs, RANGES.xNibs.max));
  if (!inRange('ascNibs', p.ascNibs)) errs.push(C.nibsRange(C.labels.ascNibs, RANGES.ascNibs.max));
  if (!inRange('descNibs', p.descNibs)) errs.push(C.nibsRange(C.labels.descNibs, RANGES.descNibs.max));
  if (!inRange('interlineNibs', p.interlineNibs)) errs.push(C.interlineRange(RANGES.interlineNibs.max));
  // Checked even with slant lines off, so a save never holds an invalid (or null) angle or spacing.
  if (!inRange('slantAngle', p.slantAngle)) errs.push(C.slantAngleRange(RANGES.slantAngle.max));
  if (!inRange('slantSpacing', p.slantSpacing))
    errs.push(C.slantSpacingRange(fmtU(RANGES.slantSpacing.min, unit), fmtU(RANGES.slantSpacing.max, unit)));
  return errs;
}
