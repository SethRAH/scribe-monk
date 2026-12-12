/**
 * Ruling lines for lettering as a fill block (core/block.ts): it draws into
 * the box it is given and never sees paper or orientation. Geometry is in
 * core/ruling.ts, params and validation in core/ruling-params.ts, wording in
 * core/ruling-copy.ts; its form is ui/ruling-form.ts.
 */
import type { Box, FillBlock } from '../core/block.ts';
import { cutShapes } from '../core/hide.ts';
import { RULING_COPY } from '../core/ruling-copy.ts';
import { parseRulingParams, RULING_DEFAULTS, validateRuling, type RulingParams } from '../core/ruling-params.ts';
import { ruledSpan, rulingLines, rulingShapes, type RulingFit } from '../core/ruling.ts';
import type { Unit } from '../core/units.ts';

export const ruling: FillBlock<RulingParams> = {
  type: 'ruling',
  tab: RULING_COPY.tab,
  title: RULING_COPY.title,
  blurb: RULING_COPY.blurb,
  hint: RULING_COPY.hint,
  sizing: 'fill',
  defaults: () => ({ ...RULING_DEFAULTS }),
  parse: parseRulingParams,
  resolve: (p) => p,
  validate: validateRuling,
  shapes: rulingShapes,
  caption: (p, _unit, box) =>
    RULING_COPY.caption(p.nib, p.xNibs, p.ascNibs, p.descNibs, p.interlineNibs, p.nib * p.xNibs, rulingLines(p, box).lines.length),
  filename: (p, _unit, ext) => RULING_COPY.filename(p.nib, p.xNibs, p.ascNibs, p.descNibs, p.interlineNibs, ext),
  statsLines: (p, box, unit) => stats(p, box, unit, 'extenders'),
  // In a folio the box is (part of) a text block: lines fit by 'textblock', with
  // no nib ladder, so they start at the text block's edge.
  // Under an upper block, its lines are cut at the cover's edge (core/hide.ts).
  inFolio: {
    shapes: (p, box) => folioShapes(p, box),
    hide: (_p, _box, covers, shapes) => cutShapes(shapes, covers),
    statsLines: (p, box, unit) => stats(p, box, unit, 'textblock'),
    snapHeight: (p, box) => rulingLines(p, box, 'textblock').lines.at(-1)?.base ?? null,
    // A letter box above it is sized to these lines: the same text-block fit and span as the folio's drawing.
    guides: (p, box) => {
      const { lines } = rulingLines(p, box, 'textblock');
      if (!lines.length) return null;
      const { x0, x1 } = ruledSpan({ ...p, ladder: false }, box);
      return { lines, x0, x1, nib: p.nib, lineStyle: p.lineStyle };
    },
  },
};

const folioShapes = (p: RulingParams, box: Box) => rulingShapes({ ...p, ladder: false }, box, 'textblock');

function stats(p: RulingParams, box: Box, unit: Unit, fit: RulingFit): string[] {
  const { lines, pitch } = rulingLines(p, box, fit);
  return RULING_COPY.stats(lines.length, p.nib * p.xNibs, pitch, unit);
}
