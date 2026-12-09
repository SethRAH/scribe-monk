/**
 * Ruling lines for lettering: pure geometry in the box the block is given
 * (mm, origin top-left, y down). Lines start at the top of the box and as
 * many whole lines as fit are ruled; the rest of the box stays blank.
 *
 * Every line is positioned from its ascender line, whether or not the
 * ascender and descender lines are drawn, so turning them on or off never
 * moves a baseline.
 */
import type { Box } from './block.ts';
import { gray, lineSegs, rectSegs, type PathStyle, type Shape } from './draw.ts';
import type { LineStyle, RulingParams } from './ruling-params.ts';

/** One written line's guide positions, y in mm from the top of the box. */
export interface RuledLine {
  asc: number;
  waist: number;
  base: number;
  desc: number;
}

/** What positions the lines: nib and the four heights. */
export type LineParams = Pick<RulingParams, 'nib' | 'xNibs' | 'ascNibs' | 'descNibs' | 'interlineNibs'>;

/**
 * Hard limit on lines in one box, whatever the params: a safety net for callers
 * that don't validate (the smallest valid nib on the tallest paper needs ~500).
 */
export const MAX_LINES = 2000;

/**
 * Hard limit on slant lines in one box, the same safety net: valid params on
 * the largest paper need ~1200 (1 mm spacing, 60°).
 */
export const MAX_SLANT_LINES = 10000;

/** Tolerance for "fits", mm (floating point only). */
const EPS = 1e-9;

/** Height of one line from ascender to descender, mm. */
export const lineHeight = (p: LineParams): number => p.nib * (p.ascNibs + p.xNibs + p.descNibs);

/** Baseline to baseline (= waistline to waistline), mm: one x-height plus the interline. */
export const linePitch = (p: LineParams): number => p.nib * (p.xNibs + p.interlineNibs);

/**
 * How the lines fit the box. 'extenders' (the ruling page): the whole line,
 * ascender to descender, is inside the box. 'textblock' (the folio): the box
 * is a text block, so line 1's waistline is its top and the last baseline is
 * inside it; ascenders and descenders hang outside (line 1's ascender line
 * has a negative y).
 */
export type RulingFit = 'extenders' | 'textblock';

/**
 * The lines that fit in `box`, top-aligned, ruled every pitch: under
 * 'extenders' line i's ascender line is at i × pitch and a line fits when its
 * descender line is inside the box; under 'textblock' its waistline is at
 * i × pitch and it fits when its baseline is inside the box.
 * For the folio composer and the initial-letter box as well as the drawing.
 * This is the one place the fit rule lives: shapes, stats and caption all
 * count lines through it.
 */
export function rulingLines(p: LineParams, box: Box, fit: RulingFit = 'extenders'): { lines: RuledLine[]; pitch: number } {
  const pitch = linePitch(p);
  const h = lineHeight(p);
  const asc = p.nib * p.ascNibs;
  const x = p.nib * p.xNibs;
  // What must be inside the box, and where line 0's ascender line sits.
  const [need, top0] = fit === 'textblock' ? [x, -asc] : [h, 0];
  // Unchecked callers (composer, initial box) must never loop or get NaN: no lines
  // for a non-finite or non-positive pitch or height, and never more than MAX_LINES.
  if (!(Number.isFinite(pitch) && pitch > 0 && Number.isFinite(h) && h > 0 && Number.isFinite(asc) && Number.isFinite(x)) || !(box.h + EPS >= need))
    return { lines: [], pitch };
  const n = Math.min(MAX_LINES, Math.floor((box.h - need + EPS) / pitch) + 1);
  const lines: RuledLine[] = [];
  for (let i = 0; i < n; i++) {
    const top = top0 + i * pitch;
    const line = { asc: top, waist: top + asc, base: top + asc + x, desc: top + h };
    if (!Object.values(line).every(Number.isFinite)) return { lines: [], pitch };
    lines.push(line);
  }
  return { lines, pitch };
}

/** Width of the ladder box, in nib widths, and the space after it. */
export const LADDER_NIBS = 3;
export const LADDER_GAP_NIBS = 1;

/** Where the ruled lines run across the box, mm: right of the ladder box when there is one. */
export function ruledSpan(p: Pick<RulingParams, 'nib' | 'ladder'>, box: Box): { x0: number; x1: number } {
  const x0 = p.ladder ? p.nib * (LADDER_NIBS + LADDER_GAP_NIBS) : 0;
  return { x0: Math.min(x0, box.w), x1: box.w };
}

/** The blank ladder box beside the first line (ascender to descender), or null. */
export function ladderBox(p: Pick<RulingParams, 'nib' | 'ladder'>, first: RuledLine | undefined): { x: number; y: number; w: number; h: number } | null {
  if (!p.ladder || !first) return null;
  return { x: 0, y: first.asc, w: p.nib * LADDER_NIBS, h: first.desc - first.asc };
}

/**
 * Clip the segment a→b to the rectangle [x0,x1]×[y0,y1] (Liang–Barsky).
 * Null when nothing of it is inside.
 */
export function clipSegment(
  a: readonly [number, number],
  b: readonly [number, number],
  r: { x0: number; y0: number; x1: number; y1: number },
): [number, number, number, number] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, a[0] - r.x0],
    [dx, r.x1 - a[0]],
    [-dy, a[1] - r.y0],
    [dy, r.y1 - a[1]],
  ];
  for (const [pp, q] of edges) {
    if (pp === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / pp;
    if (pp < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [a[0] + t0 * dx, a[1] + t0 * dy, a[0] + t1 * dx, a[1] + t1 * dy];
}

/**
 * Slant lines over the rectangle x0..x1 × top..bottom, `angle` degrees from
 * vertical leaning right, `spacing` mm apart measured along the bottom edge
 * from x0. Clipped to the rectangle.
 */
export function slantLines(x0: number, x1: number, bottom: number, angle: number, spacing: number, top = 0): [number, number, number, number][] {
  if (!(bottom > top) || !(x1 > x0) || !(spacing > 0)) return [];
  const lean = (bottom - top) * Math.tan((angle * Math.PI) / 180);
  const rect = { x0, y0: top, x1, y1: bottom };
  const out: [number, number, number, number][] = [];
  const kFirst = Math.floor(-lean / spacing);
  // Unchecked callers (a folio rect from a file) must never loop: at most MAX_SLANT_LINES.
  const kLast = Math.min(Math.floor((x1 - x0) / spacing + EPS), kFirst + MAX_SLANT_LINES - 1);
  if (!(Number.isFinite(kFirst) && Number.isFinite(kLast))) return [];
  for (let k = kFirst; k <= kLast; k++) {
    const xb = x0 + k * spacing;
    const seg = clipSegment([xb, bottom], [xb + lean, top], rect);
    if (seg && Math.hypot(seg[2] - seg[0], seg[3] - seg[1]) > EPS) out.push(seg);
  }
  return out;
}

/** Line styles (owner decision): thin mid-grey to write on; bold black to show through vellum. */
export const LINE_STYLE: Readonly<Record<LineStyle, PathStyle>> = {
  thin: { fill: null, stroke: gray(150), width: 0.12 },
  bold: { fill: null, stroke: gray(0), width: 0.35 },
};

/** Dash for the ascender and descender lines, page mm. */
export const ASC_DESC_DASH = [2, 1.5] as const;

/** The ruled sheet's shapes in `box`, lines fitted by `fit` (under 'textblock' they reach outside the box). */
export function rulingShapes(p: RulingParams, box: Box, fit: RulingFit = 'extenders'): Shape[] {
  // An unusable box (NaN, infinite, empty) draws nothing rather than NaN coordinates.
  if (!(Number.isFinite(box.w) && Number.isFinite(box.h) && box.w > 0 && box.h > 0)) return [];
  const style = LINE_STYLE[p.lineStyle];
  const { lines } = rulingLines(p, box, fit);
  const { x0, x1 } = ruledSpan(p, box);
  const shapes: Shape[] = [];
  const add = (segs: [number, number, number, number][], s: PathStyle = style) => {
    if (segs.length) shapes.push({ kind: 'path', segs: lineSegs(segs), style: s });
  };
  const across = (y: number): [number, number, number, number] => [x0, y, x1, y];
  const last = lines[lines.length - 1];
  // Slant and bound lines run from the first ascender line to the last descender line.
  const top = lines[0]?.asc ?? 0;
  const bottom = last ? last.desc : 0;

  if (p.slant) add(slantLines(x0, x1, bottom, p.slantAngle, p.slantSpacing, top));
  if (p.bounds && last)
    add([
      [x0, top, x0, bottom],
      [x1, top, x1, bottom],
    ]);
  const lb = ladderBox(p, lines[0]);
  if (lb && lb.w <= box.w) shapes.push({ kind: 'path', segs: rectSegs(lb.x, lb.y, lb.w, lb.h), style });
  const dashed: PathStyle = { ...style, dash: ASC_DESC_DASH };
  if (p.showAsc) add(lines.map((l) => across(l.asc)), dashed);
  if (p.showDesc) add(lines.map((l) => across(l.desc)), dashed);
  add(lines.flatMap((l) => [across(l.waist), across(l.base)]));
  return shapes;
}
