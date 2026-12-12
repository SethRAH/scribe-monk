/**
 * The Celtic plait grid as a block (core/block.ts). Geometry is in
 * core/plait.ts, sizing in core/sizing.ts, params and validation in
 * core/plait-params.ts, wording in core/plait-copy.ts; its form is
 * ui/plait-form.ts.
 */
import type { Box, IntrinsicBlock } from '../core/block.ts';
import type { PageSettings } from '../core/page.ts';
import { PLAIT_COPY } from '../core/plait-copy.ts';
import { parsePlaitParams, PLAIT_DEFAULTS, plaitParams, plaitStyle, validatePlait, type PlaitBlockParams } from '../core/plait-params.ts';
import { gridSize, plaitHide, plaitShapes, type PlaitParams } from '../core/plait.ts';
import { resolveSettings } from '../core/sizing.ts';
import { fmt, fmtU, type Unit } from '../core/units.ts';

/** In area mode the caption and filename name the area as entered (it is often rounder than the tile). */
const captionArea = (p: PlaitBlockParams): Box | undefined => (p.sizeBy === 'area' ? { w: p.areaW, h: p.areaH } : undefined);

export function plaitLabel(p: PlaitParams, unit: Unit, area?: Box): string {
  const size = area
    ? `area ${fmtU(area.w, unit)} × ${fmtU(area.h, unit)}  ·  ${p.cols} × ${p.rows} tiles of ${fmtU(p.tw, unit)} × ${fmtU(p.th, unit)}`
    : `tiles ${fmtU(p.tw, unit)} × ${fmtU(p.th, unit)}  ·  ${p.cols} × ${p.rows} tiles`;
  return `Plait grid  ·  ${size}  ·  cord ${fmtU(p.cord, unit)}`;
}

export function plaitFilename(p: PlaitParams, unit: Unit, ext: string, area?: Box): string {
  const size = area ? `area${fmt(area.w, unit)}x${fmt(area.h, unit)}` : `${fmt(p.tw, unit)}x${fmt(p.th, unit)}`;
  return `plait-grid-${p.cols}x${p.rows}-${size}${unit}-cord${fmt(p.cord, unit)}.${ext}`;
}

/** Key order of the saved record from before blocks, so old saves re-save byte-identically. */
const RECORD_ORDER = [
  'unit',
  'tw',
  'th',
  'cols',
  'rows',
  'cord',
  'shade',
  'outline',
  'tiles',
  'paper',
  'orient',
  'fit',
  'sizeBy',
  'areaW',
  'areaH',
  'squareLock',
  'cordMode',
  'cordRatio',
] as const satisfies readonly (keyof PageSettings | keyof PlaitBlockParams)[];

export const plait: IntrinsicBlock<PlaitBlockParams> = {
  type: 'plait',
  title: PLAIT_COPY.title,
  blurb: PLAIT_COPY.blurb,
  hint: PLAIT_COPY.hint,
  tab: PLAIT_COPY.tab,
  sizing: 'intrinsic',
  recordOrder: RECORD_ORDER,
  defaults: () => ({ ...PLAIT_DEFAULTS }),
  parse: parsePlaitParams,
  resolve: resolveSettings,
  validate: validatePlait,
  size: (p) => {
    const { gw, gh } = gridSize(p);
    return { w: gw, h: gh };
  },
  shapes: (p) => plaitShapes(plaitParams(p), plaitStyle(p)),
  caption: (p, unit) => plaitLabel(p, unit, captionArea(p)),
  filename: (p, unit, ext) => plaitFilename(p, unit, ext, captionArea(p)),
  statsLines: (_p, box, unit) => [PLAIT_COPY.grid(fmtU(box.w, unit), fmtU(box.h, unit))],
  tooBig: (p, avail, unit) => (p.sizeBy === 'area' ? PLAIT_COPY.tooBigArea : PLAIT_COPY.tooBig)(fmtU(avail.w, unit), fmtU(avail.h, unit)),
  // Under an upper block, whole tiles are hidden (core/plait.ts, plaitHide).
  inFolio: {
    hide: (p, _box, covers) => plaitHide(plaitParams(p), plaitStyle(p), covers),
  },
};
