/**
 * Composes any block + page decorations into the two output formats. Knows
 * nothing about a particular block. Takes resolved params.
 */
import type { Box, BlockType } from '../core/block.ts';
import { footerCaption, pageDecorations } from '../core/decorations.ts';
import { scaleTranslate } from '../core/draw.ts';
import { fillBox, fillPage, layout, type Layout, type PageOptions, type PageSettings } from '../core/page.ts';
import { drawPdf, type PdfSink } from './pdf.ts';
import { svgDocument } from './svg.ts';

/** Stroke allowance around the block in the SVG view box, mm. */
const SVG_PAD = 0.25;

/**
 * The block on its own page. An intrinsic block is placed at its own size
 * (orientation and scale-to-fit as the page says); a fill block gets the
 * printable area as its box, under `fillPage` (auto = portrait, never scaled).
 */
export function blockLayout<P>(block: BlockType<P>, p: P, page: PageOptions): Layout {
  if (block.sizing === 'fill') {
    const box = fillBox(page);
    return layout(fillPage(page), box.w, box.h);
  }
  const { w, h } = block.size(p);
  return layout(page, w, h);
}

/** The block's box in a layout: what its `shapes` and `caption` are given. */
export const layoutBox = (L: Layout): Box => ({ w: L.gw, h: L.gh });

/** The block alone as SVG on a white backing, in its box: true size for a file, or fluid for the preview. */
export function blockSvg<P>(block: BlockType<P>, p: P, box: Box, sizing: 'file' | 'fluid'): string {
  const { w, h } = box;
  return svgDocument(block.shapes(p, box), {
    viewBox: [-SVG_PAD, -SVG_PAD, w + 2 * SVG_PAD, h + 2 * SVG_PAD],
    sizing,
    background: [0, 0, w, h],
  });
}

export interface PdfDocOptions {
  unit: 'mm';
  format: number[];
  orientation: 'portrait' | 'landscape';
}

/** A new one-page document of the page's size and orientation (`pw`, `ph`, `orient` in mm), from `create`. */
export function newPageDoc<D>(L: { pw: number; ph: number; orient: 'portrait' | 'landscape' }, create: (opts: PdfDocOptions) => D): D {
  return create({ unit: 'mm', format: [L.pw, L.ph].sort((x, y) => x - y), orientation: L.orient });
}

/** Draw the full page (block placed per layout, then caption + check bar) into a new document from `create`. */
export function blockPdf<P, D extends PdfSink>(block: BlockType<P>, p: P, page: PageSettings, create: (opts: PdfDocOptions) => D): D {
  const L = blockLayout(block, p, page);
  const doc = newPageDoc(L, create);
  const box = layoutBox(L);
  drawPdf(doc, block.shapes(p, box), scaleTranslate(L.scale, L.ox, L.oy));
  drawPdf(doc, pageDecorations(L, page.unit, footerCaption(block.caption(p, page.unit, box), L.scale)));
  return doc;
}
