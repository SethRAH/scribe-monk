/**
 * Composes any block + page decorations into the two output formats. Knows
 * nothing about a particular block. Takes resolved params.
 */
import type { BlockType } from '../core/block.ts';
import { footerCaption, pageDecorations } from '../core/decorations.ts';
import { scaleTranslate } from '../core/draw.ts';
import { layout, type Layout, type PageOptions, type PageSettings } from '../core/page.ts';
import { drawPdf, type PdfSink } from './pdf.ts';
import { svgDocument } from './svg.ts';

/** Stroke allowance around the block in the SVG view box, mm. */
const SVG_PAD = 0.25;

export function blockLayout<P>(block: BlockType<P>, p: P, page: PageOptions): Layout {
  const { w, h } = block.size(p);
  return layout(page, w, h);
}

/** The block alone as SVG on a white backing: true size for a file, or fluid for the preview. */
export function blockSvg<P>(block: BlockType<P>, p: P, sizing: 'file' | 'fluid'): string {
  const { w, h } = block.size(p);
  return svgDocument(block.shapes(p), {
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

/** Draw the full page (block placed per layout, then caption + check bar) into a new document from `create`. */
export function blockPdf<P, D extends PdfSink>(block: BlockType<P>, p: P, page: PageSettings, create: (opts: PdfDocOptions) => D): D {
  const L = blockLayout(block, p, page);
  const doc = create({ unit: 'mm', format: [L.pw, L.ph].sort((x, y) => x - y), orientation: L.orient });
  drawPdf(doc, block.shapes(p), scaleTranslate(L.scale, L.ox, L.oy));
  drawPdf(doc, pageDecorations(L, page.unit, footerCaption(block.caption(p, page.unit), L.scale)));
  return doc;
}
