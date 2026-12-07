/**
 * A folio (core/folio.ts) as one page: each block's shapes moved to its
 * place, then the page footer (one caption, one check bar). Never scaled,
 * never clipped. Generic: built on the same renderers and page decorations
 * as a single block's page (render/block-output.ts).
 */
import { pageDecorations } from '../core/decorations.ts';
import { scaleTranslate, transformShape, type Shape } from '../core/draw.ts';
import { folioCaption, type Folio, type FolioLayout } from '../core/folio.ts';
import type { PageSettings } from '../core/page.ts';
import type { PdfDocOptions } from './block-output.ts';
import { drawPdf, type PdfSink } from './pdf.ts';
import { svgDocument } from './svg.ts';

/** The whole page's shapes in page mm, in draw order: each block's, then the footer. */
export function folioShapes(folio: Folio, L: FolioLayout, page: Pick<PageSettings, 'paper' | 'unit'>): Shape[] {
  const blocks = L.blocks.flatMap((pb) => pb.shapes.map((s) => transformShape(s, scaleTranslate(1, pb.x, pb.y))));
  return [...blocks, ...pageDecorations(L, page.unit, folioCaption(folio, page, L.blocks.length))];
}

/** The page as SVG on a white sheet: true size for a file, or fluid for the preview. */
export function folioSvg(folio: Folio, L: FolioLayout, page: Pick<PageSettings, 'paper' | 'unit'>, sizing: 'file' | 'fluid'): string {
  return svgDocument(folioShapes(folio, L, page), { viewBox: [0, 0, L.pw, L.ph], sizing, background: [0, 0, L.pw, L.ph] });
}

/** The page as PDF, into a new document from `create`. */
export function folioPdf<D extends PdfSink>(folio: Folio, L: FolioLayout, page: Pick<PageSettings, 'paper' | 'unit'>, create: (opts: PdfDocOptions) => D): D {
  const doc = create({ unit: 'mm', format: [L.pw, L.ph].sort((x, y) => x - y), orientation: L.orient });
  drawPdf(doc, folioShapes(folio, L, page));
  return doc;
}
