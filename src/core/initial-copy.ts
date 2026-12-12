/**
 * All of the letter box's wording in one place: heading, tab, labels used in
 * errors, validation errors, placing warnings, stats, caption and filename.
 */
import { withMm } from './ruling-copy.ts';
import { fmtU, type Unit } from './units.ts';

/** A number of nib widths, trailing zeros trimmed. */
const nw = (n: number): string => `${+n.toFixed(2)}`;
/** "line 2", "lines 1–3". */
const span = (first: number, last: number): string => (first === last ? `line ${first}` : `lines ${first}–${last}`);
/** "1 ruled line", "3 ruled lines". */
const ruled = (n: number): string => `${n} ruled ${n === 1 ? 'line' : 'lines'}`;

export const INITIAL_COPY = {
  // ---- page heading, tab and hint ----
  tab: 'Letter box',
  title: 'Letter box',
  blurb: 'A box for an initial letter, sized to a number of ruled lines, with the lines beside it.',
  hint: 'The box spans the ruled lines it is set to; the lines under it and the gap to its right are left blank.',

  labels: {
    lines: 'Lines it spans',
    startLine: 'Start line',
    xNibs: 'x-height',
    ascNibs: 'Ascender',
    descNibs: 'Descender',
  },

  // ---- validation ----
  wholeRange: (what: string, min: number, max: number) => `${what} must be a whole number from ${min} to ${max}.`,
  badChoice: 'One of the letter box’s choices isn’t one it knows. Choose it again.',
  widthRange: (max: string) => `The box’s width must be more than 0 and at most ${max}.`,
  hangRange: (max: string) => `How far it hangs into the margin must be from 0 to ${max}.`,
  gapRange: (max: number) => `The gap to its right must be from 0 to ${max} nib widths.`,
  nibRange: (min: number, max: number) => `Nib width must be from ${min} to ${max} mm.`,
  nibsRange: (what: string, max: number) => `${what} must be more than 0 and at most ${max} nib widths.`,
  interlineRange: (max: number) => `Space between lines must be from 0 to ${max} nib widths.`,

  // ---- placing in a folio (the folio adds the block's name) ----
  startPast: (n: number) =>
    `Its start line is past the last of the ${ruled(n)} under it, so it sits on the last line only. Choose an earlier start line, or make the box of the lines under it taller.`,
  endPast: (n: number) =>
    `It would run past the last of the ${ruled(n)} under it, so it ends on the last line. Have it span fewer lines, start it on an earlier line, or make the box of the lines under it taller.`,

  // ---- stats and caption ----
  /** Stats parts: trusted HTML from numbers only. */
  stats: (w: number, h: number, gap: number, first: number, last: number, nib: number, unit: Unit): string[] => [
    `Box <b>${fmtU(w, unit)} × ${fmtU(h, unit)}</b>`,
    `spans ${span(first, last)}`,
    `gap ${withMm(gap, unit)} to its right`,
    `nib ${fmtU(nib, 'mm')}`,
  ],
  /** In a folio: the outline's size and the gap beside it (trusted HTML from numbers only). */
  folioStats: (w: number, h: number, gap: number, unit: Unit) => `Box <b>${fmtU(w, unit)} × ${fmtU(h, unit)}</b> · gap ${withMm(gap, unit)} to its right`,
  /** Its own page when the lines or the box don't fit (the page then disables the downloads). */
  noFit:
    '<b>The box and its lines don’t fit on the page</b>, so there is nothing to download. Try a smaller nib, fewer lines, an earlier start line, less hang, a narrower box or a larger paper.',
  caption: (w: number, h: number, first: number, last: number, nib: number, x: number, unit: Unit) =>
    `Letter box  ·  ${fmtU(w, unit)} × ${fmtU(h, unit)}  ·  ${span(first, last)}  ·  nib ${fmtU(nib, 'mm')}  ·  x ${nw(x)} nw`,
  filename: (lines: number, nib: number, ext: string) => `letter-box-${lines}-${lines === 1 ? 'line' : 'lines'}-nib${+nib.toFixed(2)}mm.${ext}`,
} as const;
