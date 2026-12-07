/**
 * Ruling lines for lettering as a fill block (core/block.ts): it draws into
 * the box it is given and never sees paper or orientation. Geometry is in
 * core/ruling.ts, params and validation in core/ruling-params.ts, wording in
 * core/ruling-copy.ts; its form is ui/ruling-form.ts.
 */
import type { FillBlock } from '../core/block.ts';
import { RULING_COPY } from '../core/ruling-copy.ts';
import { parseRulingParams, RULING_DEFAULTS, validateRuling, type RulingParams } from '../core/ruling-params.ts';
import { rulingLines, rulingShapes } from '../core/ruling.ts';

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
  statsLines: (p, L, unit) => {
    const { lines, pitch } = rulingLines(p, { w: L.gw, h: L.gh });
    return RULING_COPY.stats(lines.length, p.nib * p.xNibs, pitch, unit);
  },
};
