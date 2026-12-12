/**
 * The letter box (a box for an initial letter) as a fill block
 * (core/block.ts). On its own page it draws the box over a few ruled lines
 * of its own pen; in a folio it sits on top of a ruling and sizes itself to
 * that ruling's lines (`inFolio.place`), or stays a free box at its own rect.
 * Geometry is in core/initial.ts, params and validation in
 * core/initial-params.ts, wording in core/initial-copy.ts.
 */
import type { Box, FillBlock, Guides, Placed, Rect } from '../core/block.ts';
import { isOneOf } from '../core/checks.ts';
import { INITIAL_COPY } from '../core/initial-copy.ts';
import { INITIAL_DEFAULTS, parseInitialParams, validateInitial, type InitialParams } from '../core/initial-params.ts';
import { gapMm, initialShapes, letterBox, outlineIn, outlineShapes, ownPage } from '../core/initial.ts';
import { inRange, LINE_STYLES } from '../core/ruling-params.ts';
import { LINE_STYLE, linePitch, rulingLines } from '../core/ruling.ts';

/** In a folio: the outline inside its rect, without the gap (the gap is in its pen's nib widths). */
const folioOutline = (p: InitialParams, box: Box) => outlineIn({ x: 0, y: 0, w: box.w, h: box.h }, gapMm(p, p.nib));

/**
 * Sized to the lines below it: the rect from those lines, drawn with their
 * pen (for the gap) and line style. Without lines, a free box at `stored`.
 */
function place(p: InitialParams, stored: Rect, guides: Guides | null): Placed<InitialParams> {
  // Free (its own setting): stays at its rect, whatever lines there are.
  if (p.free) return { rect: stored, params: p, free: true };
  if (!guides) return { rect: stored, params: p };
  const nib = inRange('nib', guides.nib) ? guides.nib : p.nib;
  const lineStyle = isOneOf(LINE_STYLES)(guides.lineStyle) ? guides.lineStyle : p.lineStyle;
  const lb = letterBox(p, guides.lines, guides.x0, nib);
  if (!lb) return { rect: stored, params: p };
  const warnings: string[] = [];
  if (lb.startPast) warnings.push(INITIAL_COPY.startPast(guides.lines.length));
  if (lb.endPast) warnings.push(INITIAL_COPY.endPast(guides.lines.length));
  return { rect: lb.rect, params: { ...p, nib, lineStyle }, ...(warnings.length ? { warnings } : {}) };
}

export const initial: FillBlock<InitialParams> = {
  type: 'initial',
  tab: INITIAL_COPY.tab,
  title: INITIAL_COPY.title,
  blurb: INITIAL_COPY.blurb,
  hint: INITIAL_COPY.hint,
  sizing: 'fill',
  defaults: () => ({ ...INITIAL_DEFAULTS }),
  parse: parseInitialParams,
  resolve: (p) => p,
  validate: validateInitial,
  shapes: initialShapes,
  caption: (p, unit, box) => {
    const page = ownPage(p, box);
    const o = page?.box.outline;
    return INITIAL_COPY.caption(o?.w ?? 0, o?.h ?? 0, (page?.box.first ?? p.startLine - 1) + 1, (page?.box.last ?? p.startLine + p.lines - 2) + 1, p.nib, p.xNibs, unit);
  },
  filename: (p, _unit, ext) => INITIAL_COPY.filename(p.lines, p.nib, ext),
  statsLines: (p, box, unit) => {
    const page = ownPage(p, box);
    if (!page) return [INITIAL_COPY.noFit];
    const { outline: o, gap, first, last } = page.box;
    return INITIAL_COPY.stats(o.w, o.h, gap, first + 1, last + 1, p.nib, unit);
  },
  inFolio: {
    shapes: (p, box) => outlineShapes(p, folioOutline(p, box), LINE_STYLE[p.lineStyle]),
    statsLines: (p, box, unit) => {
      const o = folioOutline(p, box);
      return [INITIAL_COPY.folioStats(o?.w ?? 0, o?.h ?? 0, gapMm(p, p.nib), unit)];
    },
    place,
    // A new box in a folio: at the text block's top-left, as big as its own lines make it (its defaults: 2 lines, square).
    defaultRect: (p, text) => {
      const lines = rulingLines(p, { w: 1, h: Math.max(1, p.lines) * linePitch(p) }, 'textblock').lines;
      const lb = letterBox({ ...p, startLine: 1 }, lines, 0, p.nib);
      // Never larger than the text block (a small page, or a large nib).
      return { x: 0, y: 0, w: Math.min(lb ? lb.outline.w + lb.gap : 20, text.w), h: Math.min(lb ? lb.outline.h : 20, text.h) };
    },
  },
};
