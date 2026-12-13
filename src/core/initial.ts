/**
 * The letter box's geometry (mm, origin top-left, y down): a box for an
 * initial letter sized to ruled lines. Its top sits on the start line's
 * waistline (or ascender line), its bottom on the last spanned line's
 * baseline (or descender line); it hangs `hang` left of where the lines
 * start, and keeps a gap of `gapNibs` nib widths clear to its right.
 *
 * The rect it takes (on its page and in a folio) is the outline grown by
 * EDGE_PAD on every side, plus the gap on the right. The rect is what hides
 * the lines beneath (core/hide.ts cuts only what is strictly inside a cover),
 * so the pad makes lines lying exactly on the outline's edges (a waistline
 * along its top, a baseline along its bottom, a bounds line along its left)
 * disappear rather than double the outline.
 */
import type { Box, GuideLine, Rect } from './block.ts';
import { lineSegs, rectSegs, transformShape, scaleTranslate, type PathStyle, type Shape } from './draw.ts';
import { EPS } from './geom.ts';
import { cutShapes } from './hide.ts';
import type { InitialParams } from './initial-params.ts';
import { ASC_DESC_DASH, LINE_STYLE, linePitch, lineHeight, rulingLines } from './ruling.ts';

/** How far the rect reaches past the outline on every side, mm: more than EPS, so lines on the outline's edges are cut. */
export const EDGE_PAD = 10 * EPS;

/** The gap to the right, mm, in nib widths of `nib`. */
export const gapMm = (p: Pick<InitialParams, 'gapNibs'>, nib: number): number => p.gapNibs * nib;

/** The box on `lines` (y top to bottom) starting at x0, and which lines it spans (from 0); clamped to the lines there are. */
export interface LetterBox {
  /** The outline, mm. */
  outline: Rect;
  /** The rect it takes: the outline grown by EDGE_PAD, plus `gap` on the right, mm. */
  rect: Rect;
  gap: number;
  /** First and last line spanned, from 0. */
  first: number;
  last: number;
  /** The start line, or the end, was past the last line and was pulled back to it. */
  startPast: boolean;
  endPast: boolean;
}

/** The box sized to `lines` (at least one), lines starting at `x0`, with a gap of gapNibs × `nib`. */
export function letterBox(p: InitialParams, lines: readonly GuideLine[], x0: number, nib: number): LetterBox | null {
  const n = lines.length;
  // Unvalidated params (a start line or line count below 1) never index past the lines.
  if (!n || !(Number.isInteger(p.startLine) && Number.isInteger(p.lines) && p.startLine >= 1 && p.lines >= 1)) return null;
  const first = Math.min(p.startLine, n) - 1;
  const last = Math.min(first + p.lines - 1, n - 1);
  const top = p.top === 'asc' ? lines[first]!.asc : lines[first]!.waist;
  const bottom = p.bottom === 'desc' ? lines[last]!.desc : lines[last]!.base;
  const h = bottom - top;
  const w = p.widthMode === 'square' ? h : p.width;
  const gap = gapMm(p, nib);
  if (![top, h, w, gap, x0].every(Number.isFinite) || !(h > 0) || !(w > 0)) return null;
  const outline = { x: x0 - p.hang, y: top, w, h };
  return {
    outline,
    rect: { x: outline.x - EDGE_PAD, y: top - EDGE_PAD, w: w + gap + 2 * EDGE_PAD, h: h + 2 * EDGE_PAD },
    gap,
    first,
    last,
    startPast: p.startLine > n,
    endPast: p.startLine <= n && first + p.lines - 1 > n - 1,
  };
}

/** The outline inside a rect it takes (as `letterBox` makes them), or null when there is no room for one. */
export function outlineIn(rect: Rect, gap: number): Rect | null {
  const o = { x: rect.x + EDGE_PAD, y: rect.y + EDGE_PAD, w: rect.w - 2 * EDGE_PAD - gap, h: rect.h - 2 * EDGE_PAD };
  return o.w > EPS && o.h > EPS ? o : null;
}

/** The outline's shape in `style`, or none when it is blank (`outline` off) or has no room. */
export function outlineShapes(p: Pick<InitialParams, 'outline'>, o: Rect | null, style: PathStyle): Shape[] {
  return p.outline && o ? [{ kind: 'path', segs: rectSegs(o.x, o.y, o.w, o.h), style }] : [];
}

/** Lines ruled on the letter box's own page: as many as it spans past its start, and two more. */
export const sampleLineCount = (p: Pick<InitialParams, 'startLine' | 'lines'>): number => p.startLine + p.lines + 1;

/**
 * Its own page in `box`: `sampleLineCount` ruled lines (whole lines inside
 * the box, as the ruling page's 'extenders' fit), starting `hang` from the
 * left so the box, at the left, stays inside; the box over its lines, with
 * the lines under it and its gap cut away. Null when the lines or the box
 * don't fit.
 */
export function ownPage(p: InitialParams, box: Box): { lines: GuideLine[]; box: LetterBox } | null {
  if (!(Number.isFinite(box.w) && Number.isFinite(box.h) && box.w > 0 && box.h > 0)) return null;
  if (!(Number.isInteger(p.startLine) && Number.isInteger(p.lines) && p.startLine >= 1 && p.lines >= 1)) return null;
  const n = sampleLineCount(p);
  const ruledBox = { w: box.w - p.hang, h: (n - 1) * linePitch(p) + lineHeight(p) };
  if (!(ruledBox.w > 0) || ruledBox.h > box.h + EPS) return null;
  const { lines } = rulingLines(p, ruledBox);
  if (lines.length !== n) return null;
  const lb = letterBox(p, lines, p.hang, p.nib);
  if (!lb || lb.outline.x + lb.outline.w + lb.gap > box.w + EPS) return null;
  return { lines, box: lb };
}

/** The shapes of its own page in `box` (see `ownPage`); none when nothing fits. */
export function initialShapes(p: InitialParams, box: Box): Shape[] {
  const page = ownPage(p, box);
  if (!page) return [];
  const style = LINE_STYLE[p.lineStyle];
  const dashed: PathStyle = { ...style, dash: ASC_DESC_DASH };
  const x1 = box.w - p.hang;
  const across = (y: number): [number, number, number, number] => [0, y, x1, y];
  const ruled: Shape[] = [];
  // The ascender (descender) line is drawn when the box's top (bottom) sits on it.
  if (p.top === 'asc') ruled.push({ kind: 'path', segs: lineSegs(page.lines.map((l) => across(l.asc))), style: dashed });
  if (p.bottom === 'desc') ruled.push({ kind: 'path', segs: lineSegs(page.lines.map((l) => across(l.desc))), style: dashed });
  ruled.push({ kind: 'path', segs: lineSegs(page.lines.flatMap((l) => [across(l.waist), across(l.base)])), style });
  const shifted = ruled.map((s) => transformShape(s, scaleTranslate(1, p.hang, 0)));
  const cover = page.box.rect;
  const cut = cutShapes(shifted, [cover])?.shapes ?? shifted;
  return [...cut, ...outlineShapes(p, page.box.outline, style)];
}
