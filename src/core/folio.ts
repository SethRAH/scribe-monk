/**
 * The folio: one page holding several blocks, each in its own rectangle.
 * Pure model: types, margins and the text block, parsing a saved folio,
 * placing its blocks on the sheet, and the placement checks. Output is in
 * render/folio-output.ts.
 *
 * Generic: it never names a block. What a block does differently in a folio
 * comes from its `inFolio` member (core/block.ts); which blocks exist comes
 * from the caller (a lookup by type).
 *
 * All lengths mm. Rects with anchor 'text' are relative to the text block's
 * top-left (so they move with the margins); 'page' rects are relative to the
 * page's top-left (pieces in the margins). Rect 'textblock' is the text
 * block itself, following margin changes.
 */
import type { BlockType, Box, Guides, Rect } from './block.ts';
import { isOneOf } from './checks.ts';
import { shapesBounds, type Shape } from './draw.ts';
import { FOLIO_COPY } from './folio-copy.ts';
import { EPS } from './geom.ts';
import { cutShapes } from './hide.ts';
import { fillPage, footerTop, FOOTER, MARGIN, PAPER_NAMES, PAPERS, printableArea, type Orientation, type PageSettings } from './page.ts';
import { fmtU, type Unit } from './units.ts';

export const ANCHORS = ['text', 'page'] as const;
export type Anchor = (typeof ANCHORS)[number];

export type { Rect } from './block.ts';

export interface FolioBlock {
  /** Unique within the folio; regenerated on load, never trusted from a file. */
  id: string;
  /** The block's `type`. */
  type: string;
  /** What a numeric rect is relative to. Ignored for 'textblock'. */
  anchor: Anchor;
  /** The block's box: the text block, or a rect relative to `anchor`. */
  rect: 'textblock' | Rect;
  /** The block's params, as its `parse` and `resolve` give them. */
  params: unknown;
}

export const MARGIN_KINDS = ['canon', 'equal', 'custom'] as const;
export type MarginKind = (typeof MARGIN_KINDS)[number];

/**
 * 'canon' (owner default): Van de Graaf on any paper: top and inner are a
 * ninth of the page's height and width, bottom and outer two ninths. A single
 * sheet is a recto, so inner is the left margin.
 */
export type Margins =
  | { kind: 'canon' }
  | { kind: 'equal'; m: number }
  | { kind: 'custom'; top: number; bottom: number; inner: number; outer: number };

export interface Folio {
  margins: Margins;
  /** List order is draw order. */
  blocks: FolioBlock[];
}

/** Each margin in mm. Inner is the left (a single sheet is a recto). */
export interface MarginsMm {
  top: number;
  bottom: number;
  inner: number;
  outer: number;
}

/** Most blocks a folio holds (also the cap on a loaded file). */
export const MAX_BLOCKS = 30;
/** Ink closer than this to the paper's edge is warned about, mm. */
export const NEAR_EDGE = 5;
/** Starting margin for 'equal' and 'custom' (and for an unusable saved value), mm: one inch, which clears the footer. */
export const DEFAULT_MARGIN = 25.4;
/** The least bottom margin: the text block must end above the footer, mm. */
export const MIN_BOTTOM = MARGIN + FOOTER;

/**
 * The largest paper side, mm. A rect's size is at most this and its position
 * within ± this: anything bigger can't be on any page, and would only cost
 * time to draw (a loaded file is untrusted).
 */
export const RECT_LIMIT = Math.max(...Object.values(PAPERS).flat());

/** A usable rect: finite position within ±RECT_LIMIT, size more than 0 and at most RECT_LIMIT. For parsing and (later) the rect fields. */
export const isRect = (r: { x: unknown; y: unknown; w: unknown; h: unknown }): r is Rect =>
  [r.x, r.y].every((v) => typeof v === 'number' && Math.abs(v) <= RECT_LIMIT) &&
  [r.w, r.h].every((v) => typeof v === 'number' && v > 0 && v <= RECT_LIMIT);


export const emptyFolio = (): Folio => ({ margins: { kind: 'canon' }, blocks: [] });

/** The blocks a folio can place, by type. */
export type BlockLookup = (type: string) => BlockType<unknown> | undefined;
export const lookupIn =
  (blocks: readonly BlockType<unknown>[]): BlockLookup =>
  (type) =>
    blocks.find((b) => b.type === type);

// ---------- sheet, margins, text block ----------

/** The folio's sheet: paper and orientation from the page settings ('auto' = portrait); a folio is never scaled. */
export function folioSheet(page: Pick<PageSettings, 'paper' | 'orient'>): { pw: number; ph: number; orient: Orientation } {
  const { paper, orient } = fillPage({ paper: page.paper, orient: page.orient, fit: false });
  const { pw, ph } = printableArea(paper, orient);
  return { pw, ph, orient };
}

export function marginsMm(m: Margins, pw: number, ph: number): MarginsMm {
  switch (m.kind) {
    case 'canon':
      return { top: ph / 9, bottom: (2 * ph) / 9, inner: pw / 9, outer: (2 * pw) / 9 };
    case 'equal':
      return { top: m.m, bottom: m.m, inner: m.m, outer: m.m };
    case 'custom':
      return { top: m.top, bottom: m.bottom, inner: m.inner, outer: m.outer };
  }
}

/** The page minus the margins, page mm. */
export const textBlockRect = (mm: MarginsMm, pw: number, ph: number): Rect => ({
  x: mm.inner,
  y: mm.top,
  w: pw - mm.inner - mm.outer,
  h: ph - mm.top - mm.bottom,
});

/** Problems with the margins on this sheet, empty when usable: each 0 or more, room left, text block ending above the footer. */
export function validateMargins(m: Margins, pw: number, ph: number, unit: Unit): string[] {
  const mm = marginsMm(m, pw, ph);
  if (!Object.values(mm).every((v) => Number.isFinite(v) && v >= 0)) return [FOLIO_COPY.marginRange];
  const tb = textBlockRect(mm, pw, ph);
  if (!(tb.w > 0 && tb.h > 0)) return [FOLIO_COPY.noRoom];
  if (tb.y + tb.h > footerTop(ph) + EPS) return [FOLIO_COPY.bottomOverFooter(MIN_BOTTOM, unit)];
  return [];
}

// ---------- placing blocks ----------

export interface PlacedBlock {
  /** Position in `folio.blocks` (draw order). */
  index: number;
  fb: FolioBlock;
  block: BlockType<unknown>;
  /** Resolved params. */
  params: unknown;
  /** The block's rect on the page, page mm: where it was placed (`InFolio.place`), else its stored rect. */
  rect: Rect;
  /** The user's rect on the page (`fb.rect` made absolute), page mm; the same as `rect` unless the block was placed. */
  stored: Rect;
  /** How a block with `InFolio.place` was placed; null for any other block. */
  place: Placing | null;
  /** What the block draws into: the rect's size for a fill block, its own size for an intrinsic one. */
  box: Box;
  /** Where the box's top-left is on the page, page mm (intrinsic: centred across the rect, at its top). */
  x: number;
  y: number;
  /** The block's own validation errors; a block with errors draws nothing. */
  errors: string[];
  /** Drawing in the box's mm (see `InFolio.shapes`), with what the blocks above it cover hidden (`InFolio.hide`). */
  shapes: Shape[];
  /** Extent of the drawn points on the page (after hiding), page mm, or null when nothing is drawn. */
  ink: Rect | null;
  /**
   * What this block covers of the blocks beneath it, page mm: its rect plus
   * anything it draws outside it (`union(rect, ink)`, ink after its own
   * hiding); null for a block with errors (it draws nothing).
   */
  cover: Rect | null;
  /** The blocks above it hide all of it. */
  hidden: boolean;
}

/** How a block that places itself (`InFolio.place`) was placed. */
export interface Placing {
  /** The block (its place in `folio.blocks`) whose lines it follows, or null when it is a free box at its stored rect. */
  follows: number | null;
  /** Free because the nearest block with lines under its stored rect has errors or no lines: that block's place, else null. */
  unusable: number | null;
  /** It had lines to follow, but the rect it asked for can't be used (`isRect`), so it is a free box. */
  unfit: boolean;
  /** The block's own warnings about its placing (its words; the folio adds its name). */
  warnings: string[];
}

export interface FolioLayout {
  pw: number;
  ph: number;
  orient: Orientation;
  /** Margins in mm; the bottom includes any growth from snapping. */
  margins: MarginsMm;
  /** The text block on the page, after snapping, page mm. */
  text: Rect;
  /** The block the text block's bottom snapped to, and how much the bottom margin grew, mm; null when none. */
  snap: { index: number; grew: number } | null;
  /** Margin errors (blocks are still placed, but nothing should be output). */
  errors: string[];
  /** Known blocks, in draw order. */
  blocks: PlacedBlock[];
}

/** Extent of the shapes' points placed at (x, y), page mm, or null when nothing is drawn. */
const inkOf = (shapes: readonly Shape[], x: number, y: number): Rect | null => {
  const b = shapesBounds(shapes, { a: 1, b: 0, c: 0, d: 1, e: x, f: y });
  return b && { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 };
};

/** Smallest rect holding both. */
const union = (a: Rect, b: Rect | null): Rect => {
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/**
 * The covers that reach into `extent` (a lower block's rect and ink, page
 * mm) with positive area, moved into its box mm (box top-left at x, y).
 * Covers that only touch it (EPS) are dropped. They are not cut to the
 * extent: a cut would add an edge, and ink lying on a cover's edge is kept.
 */
export function coversIn(covers: readonly Rect[], extent: Rect, x: number, y: number): Rect[] {
  return covers.filter((c) => overlaps(c, extent)).map((c) => ({ x: c.x - x, y: c.y - y, w: c.w, h: c.h }));
}

/** What the block draws into: the rect's size for a fill block, its own size for an intrinsic one. */
const boxOf = (block: BlockType<unknown>, params: unknown, rect: Rect): Box =>
  block.sizing === 'fill' ? { w: rect.w, h: rect.h } : block.size(params);

/** How far the box's left edge is from the rect's (intrinsic: centred across it). */
const boxOffset = (pb: Pick<PlacedBlock, 'block' | 'rect' | 'box'>): number => (pb.block.sizing === 'fill' ? 0 : (pb.rect.w - pb.box.w) / 2);

/** Guides from a block's box mm moved to the page (box top-left at x, y). */
const guidesOnPage = (g: Guides, x: number, y: number): Guides => ({
  ...g,
  lines: g.lines.map((l) => ({ asc: l.asc + y, waist: l.waist + y, base: l.base + y, desc: l.desc + y })),
  x0: g.x0 + x,
  x1: g.x1 + x,
});

/** Does this block fill the text block and want to snap it (a fill block with `inFolio.snapHeight`)? */
const snaps = (fb: FolioBlock, block: BlockType<unknown> | undefined): block is BlockType<unknown> =>
  fb.rect === 'textblock' && block?.sizing === 'fill' && !!block.inFolio?.snapHeight;

/**
 * Lay the folio out on its sheet. When a block that snaps (one with
 * `inFolio.snapHeight`) fills the text block, the first such block in draw
 * order moves the text block's bottom up to the height it uses and the
 * bottom margin grows by the rest; every 'textblock' rect follows.
 *
 * Then, in order: each block's stored rect; placing, bottom to top: a
 * block with `inFolio.place` is handed the lines (`inFolio.guides`, moved to
 * page mm) of the nearest block below it whose rect lies under its stored
 * rect and that has no errors and at least one line (no link is stored, so
 * reordering, deleting and reloading can't leave one dangling), and takes
 * the rect it returns (a rect that fails `isRect` makes it a free box at its
 * stored rect); then each block's box, drawing and ink; then the layers.
 * The snap only moves the text block's bottom, so the lines placing follows
 * don't move with it.
 */
export function folioLayout(folio: Folio, page: Pick<PageSettings, 'paper' | 'orient' | 'unit'>, lookup: BlockLookup): FolioLayout {
  const { pw, ph, orient } = folioSheet(page);
  const margins = marginsMm(folio.margins, pw, ph);
  const errors = validateMargins(folio.margins, pw, ph, page.unit);
  let text = textBlockRect(margins, pw, ph);
  let snap: FolioLayout['snap'] = null;

  // The first block in draw order that wants to snap and can: valid, with a usable height.
  if (!errors.length)
    for (const [index, fb] of folio.blocks.entries()) {
      const block = lookup(fb.type);
      if (!snaps(fb, block)) continue;
      const p = block.resolve(fb.params);
      const h = block.validate(p, page.unit).length ? null : (block.inFolio?.snapHeight?.(p, { w: text.w, h: text.h }) ?? null);
      if (h === null || !Number.isFinite(h) || !(h > 0) || h > text.h + EPS) continue;
      const grew = Math.max(0, text.h - h);
      text = { ...text, h: text.h - grew };
      margins.bottom += grew;
      snap = { index, grew };
      break;
    }

  // 1. Rects: each known block's stored rect on the page, its params resolved and checked.
  const blocks: PlacedBlock[] = [];
  folio.blocks.forEach((fb, index) => {
    const block = lookup(fb.type);
    if (!block) return;
    const params = block.resolve(fb.params);
    const stored: Rect =
      fb.rect === 'textblock'
        ? { ...text }
        : fb.anchor === 'text'
          ? { x: text.x + fb.rect.x, y: text.y + fb.rect.y, w: fb.rect.w, h: fb.rect.h }
          : { ...fb.rect };
    const errors = block.validate(params, page.unit);
    const box = boxOf(block, params, stored);
    blocks.push({ index, fb, block, params, rect: stored, stored, place: null, box, x: 0, y: 0, errors, shapes: [], ink: null, cover: null, hidden: false });
  });

  // 2. Placing, bottom to top, so each block sees the final rect of the blocks under it.
  for (const [k, pb] of blocks.entries()) {
    const place = pb.block.inFolio?.place;
    if (!place) continue;
    const placing: Placing = { follows: null, unusable: null, unfit: false, warnings: [] };
    pb.place = placing;
    if (pb.errors.length) continue;
    let guides: Guides | null = null;
    // The nearest block below with lines whose rect lies under the stored rect; one with errors or no lines is passed over.
    for (let j = k - 1; j >= 0 && !guides; j--) {
      const lower = blocks[j]!;
      const of = lower.block.inFolio?.guides;
      if (!of || !overlaps(lower.rect, pb.stored)) continue;
      const g = lower.errors.length ? null : of(lower.params, lower.box);
      if (g && g.lines.length) {
        guides = guidesOnPage(g, lower.rect.x + boxOffset(lower), lower.rect.y);
        placing.follows = lower.index;
      } else placing.unusable ??= lower.index;
    }
    if (guides) placing.unusable = null;
    const r = place(pb.params, pb.stored, guides);
    if (guides && !(isRect(r.rect) && [r.rect.x, r.rect.y, r.rect.w, r.rect.h].every(Number.isFinite))) {
      // The lines asked for a rect no page could hold: a free box at the stored rect instead.
      const free = place(pb.params, pb.stored, null);
      Object.assign(placing, { unfit: true, follows: null });
      pb.rect = { ...free.rect };
      pb.params = free.params;
    } else {
      pb.rect = { ...r.rect };
      pb.params = r.params;
      placing.warnings = [...(r.warnings ?? [])];
    }
    pb.box = boxOf(pb.block, pb.params, pb.rect);
  }

  // 3. Each block's box on the page, its drawing and its ink.
  for (const pb of blocks) {
    pb.x = pb.rect.x + boxOffset(pb);
    pb.y = pb.rect.y;
    pb.shapes = pb.errors.length ? [] : pb.block.inFolio?.shapes ? pb.block.inFolio.shapes(pb.params, pb.box) : pb.block.shapes(pb.params, pb.box);
    pb.ink = inkOf(pb.shapes, pb.x, pb.y);
  }

  // Layers: list order is draw order, last on top. From the top down, each block is hidden under the
  // covers of the blocks above it, then its own cover (rect plus ink left after hiding) joins them.
  const above: Rect[] = [];
  for (let k = blocks.length - 1; k >= 0; k--) {
    const pb = blocks[k]!;
    if (pb.errors.length) continue;
    const hide = pb.block.inFolio?.hide;
    if (hide && above.length) {
      const covers = coversIn(above, union(pb.rect, pb.ink), pb.x, pb.y);
      if (covers.length) {
        // Null: nothing hidden, the shapes stay as they are (same objects, byte-identical output).
        const h = hide(pb.params, pb.box, covers, pb.shapes);
        if (h) {
          pb.shapes = h.shapes;
          pb.ink = inkOf(h.shapes, pb.x, pb.y);
          pb.hidden = h.all;
        }
      }
    }
    pb.cover = union(pb.rect, pb.ink);
    above.push(pb.cover);
  }

  return { pw, ph, orient, margins, text, snap, errors, blocks };
}

// ---------- checks ----------

/** Overlap with positive area (touching edges is not overlap). */
const overlaps = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > EPS && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > EPS;

/** Blocks with lines above the block at `i` (in the list), lying under its stored rect. */
const wrongWayUp = (L: FolioLayout, i: number): PlacedBlock[] =>
  L.blocks.slice(i + 1).filter((up) => up.block.inFolio?.guides && overlaps(up.rect, L.blocks[i]!.stored));

/** Does `mid`'s cover hide any of `lower`'s own drawing inside `rect` (page mm)? */
function hidesLinesIn(lower: PlacedBlock, mid: PlacedBlock, rect: Rect): boolean {
  if (!mid.cover || lower.errors.length) return false;
  const c = mid.cover;
  const x = Math.max(c.x, rect.x);
  const y = Math.max(c.y, rect.y);
  const w = Math.min(c.x + c.w, rect.x + rect.w) - x;
  const h = Math.min(c.y + c.h, rect.y + rect.h) - y;
  if (!(w > EPS && h > EPS)) return false;
  const drawn = lower.block.inFolio?.shapes ? lower.block.inFolio.shapes(lower.params, lower.box) : lower.block.shapes(lower.params, lower.box);
  return cutShapes(drawn, [{ x: x - lower.x, y: y - lower.y, w, h }]) !== null;
}

/** "<its tab label> 2": the label and place in the list. */
const nameOf = (pb: PlacedBlock): string => FOLIO_COPY.name(pb.index, pb.block.tab);

/**
 * Placement warnings (the folio still draws): a block larger than its rect;
 * off the page; within NEAR_EDGE of the paper's edge; into the footer;
 * completely hidden by the blocks above it; two blocks overlapping where
 * the lower one can't hide what is under the upper (no `inFolio.hide`);
 * more than one block snapping the text block. Each block is measured by
 * its rect and its ink (after hiding) together. For a block that places
 * itself (`inFolio.place`): under a block with lines instead of over it; free
 * because no block with lines is under it, or the one there has errors or no
 * lines, or its rect couldn't be used; its own placing warnings; a block
 * between it and the lines it follows that covers them where it is.
 */
export function folioWarnings(L: FolioLayout, unit: Unit): string[] {
  const out: string[] = [];
  const extent = L.blocks.map((pb) => union(pb.rect, pb.ink));
  const foot = footerTop(L.ph);
  L.blocks.forEach((pb, i) => {
    const e = extent[i]!;
    const name = nameOf(pb);
    if (pb.block.sizing === 'intrinsic' && (pb.box.w > pb.rect.w + EPS || pb.box.h > pb.rect.h + EPS))
      out.push(FOLIO_COPY.largerThanBox(name, fmtU(pb.rect.w, unit), fmtU(pb.rect.h, unit)));
    if (e.x < -EPS || e.y < -EPS || e.x + e.w > L.pw + EPS || e.y + e.h > L.ph + EPS) out.push(FOLIO_COPY.offPage(name));
    else if (e.x < NEAR_EDGE || e.y < NEAR_EDGE || e.x + e.w > L.pw - NEAR_EDGE || e.y + e.h > L.ph - NEAR_EDGE)
      out.push(FOLIO_COPY.nearEdge(name, fmtU(NEAR_EDGE, unit)));
    if (e.y + e.h > foot + EPS) out.push(FOLIO_COPY.overFooter(name));
    if (pb.hidden) out.push(FOLIO_COPY.hidden(name));
  });
  // Placing (`inFolio.place`): what it follows, and why not.
  const byIndex = (index: number | null) => L.blocks.find((pb) => pb.index === index);
  L.blocks.forEach((pb, i) => {
    const pl = pb.place;
    if (!pl || pb.errors.length) return;
    const name = nameOf(pb);
    const followed = byIndex(pl.follows);
    const unusable = byIndex(pl.unusable);
    // Free, with a block with lines above it, under its stored rect: it is the wrong way up (said instead of the
    // overlap warning). A box that follows lines lower down is where it should be.
    const aboveIt = followed ? [] : wrongWayUp(L, i);
    for (const up of aboveIt) out.push(FOLIO_COPY.placeBelow(name, nameOf(up)));
    if (pl.unfit) out.push(FOLIO_COPY.placeUnfit(name));
    else if (unusable) out.push(FOLIO_COPY.placeUnusable(name, nameOf(unusable)));
    else if (!followed && !aboveIt.length) out.push(FOLIO_COPY.placeFree(name));
    for (const w of pl.warnings) out.push(FOLIO_COPY.blockSays(name, w));
    // A block between them that covers the lines it follows, where it is.
    if (followed)
      for (let m = L.blocks.indexOf(followed) + 1; m < i; m++) {
        const mid = L.blocks[m]!;
        if (!mid.errors.length && hidesLinesIn(followed, mid, pb.rect)) out.push(FOLIO_COPY.placeCovered(nameOf(mid), name, nameOf(followed)));
      }
  });
  // Layers: a lower block that can hide (`inFolio.hide`) is meant to be overlapped; one that can't is drawn whole, so warn
  // (unless it places itself and the upper one has lines: that is said above).
  for (let i = 0; i < L.blocks.length; i++)
    for (let j = i + 1; j < L.blocks.length; j++) {
      const [lo, up] = [L.blocks[i]!, L.blocks[j]!];
      if (lo.place && lo.place.follows === null && !lo.errors.length && wrongWayUp(L, i).includes(up)) continue;
      if (!lo.block.inFolio?.hide && overlaps(extent[i]!, extent[j]!)) out.push(FOLIO_COPY.overlap(nameOf(lo), nameOf(up)));
    }
  if (L.blocks.filter((pb) => snaps(pb.fb, pb.block)).length > 1) {
    const snapped = L.snap && L.blocks.find((pb) => pb.index === L.snap!.index);
    out.push(snapped ? FOLIO_COPY.severalSnap(nameOf(snapped)) : FOLIO_COPY.severalNoSnap);
  }
  return out;
}

/** The footer caption: "Folio · Letter · canon margins · 2 blocks". */
export function folioCaption(folio: Folio, page: Pick<PageSettings, 'paper' | 'unit'>, blockCount: number): string {
  const m = folio.margins;
  const margins = m.kind === 'canon' ? FOLIO_COPY.canon : m.kind === 'equal' ? FOLIO_COPY.equal(m.m, page.unit) : FOLIO_COPY.custom;
  return FOLIO_COPY.caption(PAPER_NAMES[page.paper], margins, blockCount);
}

// ---------- saving and loading ----------

export const FOLIO_VERSION = 1;

/** The Folio tab's saved folio (localStorage), `serializeFolio` JSON. Namespaced like the tools' keys. */
export const FOLIO_STORAGE_KEY = `scribe-monk:folio:v${FOLIO_VERSION}`;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isMargin = (v: unknown): v is number => isFiniteNum(v) && v >= 0;
/** Counts the fields that were present but unusable (each falls back to its default). */
interface Fallbacks {
  n: number;
}

function parseMargins(raw: unknown, bad: Fallbacks): Margins {
  const margin = (v: unknown): number => {
    if (isMargin(v)) return v;
    bad.n++;
    return DEFAULT_MARGIN;
  };
  if (raw === undefined) return { kind: 'canon' };
  if (!isObject(raw)) {
    bad.n++;
    return { kind: 'canon' };
  }
  const kind = isOneOf(MARGIN_KINDS)(raw.kind) ? raw.kind : 'canon';
  if (kind !== raw.kind) bad.n++;
  switch (kind) {
    case 'canon':
      return { kind };
    case 'equal':
      return { kind, m: margin(raw.m) };
    case 'custom':
      return { kind, top: margin(raw.top), bottom: margin(raw.bottom), inner: margin(raw.inner), outer: margin(raw.outer) };
  }
}

/** A usable numeric rect (`isRect`), copied field by field, or 'textblock' for anything else (counted in `bad` unless missing or 'textblock'). */
function parseRect(raw: unknown, bad: Fallbacks): FolioBlock['rect'] {
  if (raw === undefined || raw === 'textblock') return 'textblock';
  const r = isObject(raw) ? { x: raw.x, y: raw.y, w: raw.w, h: raw.h } : null;
  if (r && isRect(r)) return { x: r.x, y: r.y, w: r.w, h: r.h };
  bad.n++;
  return 'textblock';
}

/** Ids for a loaded folio: never taken from the file. */
export const blockId = (i: number): string => `b${i + 1}`;

/**
 * A folio from saved data (a parsed JSON value), field by field. Never
 * throws: anything not a v1 object gives an empty folio. Blocks of an
 * unknown type are dropped, at most MAX_BLOCKS are kept (each with a note),
 * each block's params go through its own `parse` then `resolve`, and ids are
 * regenerated. A margin, rect, anchor or blocks list that is present but unusable falls
 * back to its default, with one note for them all (a block's own params fall
 * back silently, as on its own tab).
 */
export function parseFolio(raw: unknown, lookup: BlockLookup): { folio: Folio; notes: string[] } {
  if (!isObject(raw) || raw.v !== FOLIO_VERSION) return { folio: emptyFolio(), notes: [] };
  const notes: string[] = [];
  const blocks: FolioBlock[] = [];
  let unknown = 0;
  let capped = false;
  const bad: Fallbacks = { n: 0 };
  // A blocks value that is there but not a list is a setting reset (to no blocks), like a non-object margins.
  if (raw.blocks !== undefined && !Array.isArray(raw.blocks)) bad.n++;
  for (const item of Array.isArray(raw.blocks) ? raw.blocks : []) {
    const block = isObject(item) && typeof item.type === 'string' ? lookup(item.type) : undefined;
    if (!isObject(item) || !block) {
      unknown++;
      continue;
    }
    if (blocks.length === MAX_BLOCKS) {
      capped = true;
      break;
    }
    const rect = parseRect(item.rect, bad);
    if (item.anchor !== undefined && !isOneOf(ANCHORS)(item.anchor)) bad.n++;
    blocks.push({
      id: blockId(blocks.length),
      type: block.type,
      // A 'textblock' rect is always anchored to the text block (the anchor only places numeric rects).
      anchor: rect !== 'textblock' && isOneOf(ANCHORS)(item.anchor) ? item.anchor : 'text',
      rect,
      params: block.resolve(block.parse(item.params)),
    });
  }
  const margins = parseMargins(raw.margins, bad);
  if (unknown) notes.push(FOLIO_COPY.unknownDropped(unknown));
  if (capped) notes.push(FOLIO_COPY.tooMany(MAX_BLOCKS));
  if (bad.n) notes.push(FOLIO_COPY.fieldsReset(bad.n));
  return { folio: { margins, blocks }, notes };
}

/** The largest folio file the Folio tab opens, bytes (checked before the file is read). */
export const MAX_FOLIO_FILE_BYTES = 256 * 1024;

/** Is a file of this many bytes too big to open? */
export const folioFileTooBig = (bytes: number): boolean => !(bytes <= MAX_FOLIO_FILE_BYTES);

/** Why a folio file could not be opened. */
export type FolioFileProblem = 'tooBig' | 'notJson' | 'notFolio';

/**
 * A folio from a file's text: the same path as storage (`parseFolio`: field
 * by field, unknown blocks dropped, at most MAX_BLOCKS, ids regenerated),
 * but a file that is too big, not JSON, or not a v1 folio object with a
 * blocks list is a problem rather than an empty folio, so a failed open
 * changes nothing. (Storage is more forgiving: a non-list blocks value there
 * is a setting reset, with a note.)
 */
export function readFolioFile(
  text: string,
  lookup: BlockLookup,
): { ok: true; folio: Folio; notes: string[] } | { ok: false; problem: FolioFileProblem } {
  // A string's length never exceeds its UTF-8 size: a safety net behind the size check before reading.
  if (folioFileTooBig(text.length)) return { ok: false, problem: 'tooBig' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, problem: 'notJson' };
  }
  // A folio file always has a blocks list (serializeFolio writes one, even empty): without it, it is some other
  // v1 file (a tool's record, say) and must not replace the page as an empty folio.
  if (!isObject(data) || data.v !== FOLIO_VERSION || !Array.isArray(data.blocks)) return { ok: false, problem: 'notFolio' };
  const { folio, notes } = parseFolio(data, lookup);
  return { ok: true, folio, notes };
}

/** The folio as saved JSON: `{ v: 1, margins, blocks: [{ type, anchor, rect, params }] }` (ids are not saved). */
export function serializeFolio(folio: Folio): string {
  return JSON.stringify({
    v: FOLIO_VERSION,
    margins: folio.margins,
    blocks: folio.blocks.map((b) => ({ type: b.type, anchor: b.anchor, rect: b.rect, params: b.params })),
  });
}
