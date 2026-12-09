/**
 * A folio (core/folio.ts) as one page: each block's shapes moved to its
 * place, then the page footer (one caption, one check bar). Never scaled,
 * never clipped. The preview (`folioPreviewSvg`) adds outlines of the text
 * block and each rect; downloads never have them. Generic: built on the same renderers and page decorations
 * as a single block's page (render/block-output.ts).
 */
import { pageDecorations } from '../core/decorations.ts';
import { gray, scaleTranslate, transformShape, type PathStyle, type RGB, type Shape } from '../core/draw.ts';
import { folioCaption, type Folio, type FolioLayout, type Rect } from '../core/folio.ts';
import { FOLIO_COPY } from '../core/folio-copy.ts';
import type { PageSettings } from '../core/page.ts';
import { newPageDoc, type PdfDocOptions } from './block-output.ts';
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
  const doc = newPageDoc(L, create);
  drawPdf(doc, folioShapes(folio, L, page));
  return doc;
}

const OUTLINE_TEXT: PathStyle = { fill: null, stroke: gray(150), width: 0.3, dash: [2, 1.5] };
const OUTLINE_BOX: RGB = [70, 120, 170];
const OUTLINE_SELECTED: RGB = [47, 93, 80];
const LABEL_SIZE = 7; // pt
/** Line pitch of the labels, mm. */
const LABEL_LINE = 3;

const rectPath = (r: Rect, style: PathStyle): Shape => ({
  kind: 'path',
  segs: [
    { op: 'M', x: r.x, y: r.y },
    { op: 'L', x: r.x + r.w, y: r.y },
    { op: 'L', x: r.x + r.w, y: r.y + r.h },
    { op: 'L', x: r.x, y: r.y + r.h },
    { op: 'Z' },
  ],
  style,
});

/**
 * Preview-only outlines, page mm: the text block, then each block's rect
 * labelled with its name ("<tab label> 2"); `selected` (a place in the list)
 * is drawn solid. Never part of a download.
 */
export function folioOutlines(L: FolioLayout, selected: number | null): Shape[] {
  const out: Shape[] = [rectPath(L.text, OUTLINE_TEXT)];
  const corners: Rect[] = [];
  for (const pb of L.blocks) {
    const on = pb.index === selected;
    const color = on ? OUTLINE_SELECTED : OUTLINE_BOX;
    out.push(rectPath(pb.rect, on ? { fill: null, stroke: color, width: 0.6 } : { fill: null, stroke: color, width: 0.35, dash: [1, 1] }));
    // Rects sharing a top-left corner stack their labels instead of overprinting them.
    const below = corners.filter((r) => Math.abs(r.x - pb.rect.x) < 1 && Math.abs(r.y - pb.rect.y) < 1).length;
    corners.push(pb.rect);
    const y = pb.rect.y + LABEL_LINE * (below + 1);
    out.push({ kind: 'text', x: pb.rect.x + 1, y, text: FOLIO_COPY.name(pb.index, pb.block.tab), size: LABEL_SIZE, color });
  }
  return out;
}

/** The page for the on-screen preview: as `folioSvg` (fluid), with `folioOutlines` drawn over it. */
export function folioPreviewSvg(folio: Folio, L: FolioLayout, page: Pick<PageSettings, 'paper' | 'unit'>, selected: number | null): string {
  return svgDocument([...folioShapes(folio, L, page), ...folioOutlines(L, selected)], {
    viewBox: [0, 0, L.pw, L.ph],
    sizing: 'fluid',
    background: [0, 0, L.pw, L.ph],
  });
}
