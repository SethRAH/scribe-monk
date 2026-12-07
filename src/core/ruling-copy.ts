/**
 * All of the ruling block's wording in one place: heading, tab, field labels
 * (the form fills template#form-ruling's `data-l` slots from `labels`),
 * preset names and pen-angle hints, validation errors, stats and caption.
 */
import { fmtU, type Unit } from './units.ts';

/** A length in the page unit, with mm in brackets when the unit is inches: "0.472 in (12 mm)". */
export const withMm = (mm: number, unit: Unit): string => (unit === 'in' ? `${fmtU(mm, 'in')} (${fmtU(mm, 'mm')})` : fmtU(mm, 'mm'));

/** A number of nib widths, trailing zeros trimmed. */
const nw = (n: number): string => `${+n.toFixed(2)}`;

export const RULING_COPY = {
  // ---- page heading, tab and hint ----
  tab: 'Ruling lines',
  title: 'Ruling Lines',
  blurb: 'Guide lines for lettering, measured in nib widths of your own pen.',
  hint: 'Lines fill the page from the top. Before you write, fill the box beside the first line with a nib ladder to check the heights against your pen.',

  // ---- form labels (legends, field labels, options, checkboxes) ----
  labels: {
    preset: 'Hand',
    presetCustom: 'Custom',
    nibLegend: 'Nib',
    nib: 'Nib width, mm (measure a full-width stroke)',
    heightsLegend: 'Letter heights, in nib widths',
    xNibs: 'x-height',
    ascNibs: 'Ascender',
    descNibs: 'Descender',
    interlineNibs: 'Space between lines (baseline to next waistline)',
    linesLegend: 'Guide lines',
    showAsc: 'Ascender line',
    showDesc: 'Descender line',
    bounds: 'Vertical lines at both ends',
    ladder: 'Box for a nib ladder beside the first line',
    slantLegend: 'Slant lines',
    slant: 'Show slant lines',
    slantAngle: 'Angle from vertical, degrees',
    styleLegend: 'Line style',
    lineStyle: 'Print as',
    thin: 'Thin grey (to write on this sheet)',
    bold: 'Bold black (a guide sheet under vellum or layout paper)',
  },
  /** The spacing field's label names the page unit. */
  slantSpacingLabel: (unit: Unit) => `Spacing, ${unit}`,
  presets: {
    uncial: 'Uncial',
    insular: 'Insular majuscule',
  },
  /** Pen angle: hint text only. */
  penAngle: {
    uncial: 'Upright, with short ascenders and descenders. Hold the pen at about 20°. The pen angle is a note for you; it isn’t drawn.',
    insular: 'Upright; x-height 3.5–4 nib widths, ascenders and descenders about 1. Hold the pen nearly flat, about 0–5°. The pen angle is a note for you; it isn’t drawn.',
  },

  // ---- validation ----
  nibRange: (max: number) => `Nib width must be more than 0 and at most ${max} mm.`,
  nibsRange: (what: string, max: number) => `${what} must be more than 0 and at most ${max} nib widths.`,
  interlineRange: (max: number) => `Space between lines must be from 0 to ${max} nib widths.`,
  slantAngleRange: (max: number) => `Slant angle must be from 0° to ${max}°.`,
  slantSpacingRange: (min: string, max: string) => `Slant line spacing must be from ${min} to ${max}.`,

  // ---- stats, live note and caption ----
  /** Stats parts: trusted HTML from numbers only. */
  stats: (lines: number, xMm: number, pitchMm: number, unit: Unit): string[] => [
    lines === 0 ? '<b>No line fits</b> — try a smaller nib or fewer nib widths' : `<b>${lines} ${lines === 1 ? 'line' : 'lines'}</b>`,
    `x-height <b>${withMm(xMm, unit)}</b>`,
    `baseline to baseline ${withMm(pitchMm, unit)}`,
  ],
  heights: (xMm: number, ascMm: number, descMm: number, unit: Unit) =>
    `x-height ${withMm(xMm, unit)} · ascender ${withMm(ascMm, unit)} · descender ${withMm(descMm, unit)}`,
  caption: (nibMm: number, x: number, asc: number, desc: number, interline: number, xMm: number, lines: number) =>
    `Ruling  ·  nib ${fmtU(nibMm, 'mm')}  ·  x ${nw(x)} nw (${fmtU(xMm, 'mm')})  ·  asc ${nw(asc)} / desc ${nw(desc)}  ·  interline ${nw(interline)} nw  ·  ${lines} ${lines === 1 ? 'line' : 'lines'}`,
  filename: (nibMm: number, x: number, asc: number, desc: number, interline: number, ext: string) =>
    `ruling-nib${+nibMm.toFixed(2)}mm-x${nw(x)}-asc${nw(asc)}-desc${nw(desc)}-gap${nw(interline)}.${ext}`,
} as const;
