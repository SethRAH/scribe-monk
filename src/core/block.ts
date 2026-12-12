/**
 * The block contract. A block is one kind of drawing a page can place (see
 * src/blocks/). A block knows
 * its own parameters, size, shapes and wording. Everything about the page
 * around it (unit, paper, orientation, scale-to-fit, preview, check bar,
 * downloads, saving) is generic: see ui/tool-page.ts and render/block-output.ts,
 * which must never name a particular block.
 *
 * All lengths are mm. Except `parse` and `resolve`, every method takes
 * resolved params (the output of `resolve`).
 *
 * `sizing` says where the block's box comes from: an intrinsic block sizes
 * itself (`size`); a fill block is handed a box by the page (or, later, the
 * folio composer) and draws into it. Either way the drawing methods get the
 * box, so the page never special-cases a block.
 */
import type { Shape } from './draw.ts';
import type { CoverRect, Hidden } from './hide.ts';
import type { Unit } from './units.ts';

/** A size in mm. */
export interface Box {
  w: number;
  h: number;
}

interface BlockCommon<P> {
  /** Id; part of the storage key (`scribe-monk:<type>:v1`) and the route (`#/<type>`). */
  readonly type: string;
  /** Short name on the tool's tab. */
  readonly tab: string;
  /** Page heading (the tool's name). */
  readonly title: string;
  /** One line under the heading. */
  readonly blurb: string;
  /** Sentence appended to the page's printing hint. */
  readonly hint: string;
  /**
   * Key order of the saved record, page keys included, so existing saves
   * re-save byte-identically. Default: page keys, then the params' own order.
   * Only for an existing format; a new block leaves it out.
   */
  readonly recordOrder?: readonly string[];

  defaults(): P;
  /** Params from a saved record, field by field (with migration). Never throws; anything unusable falls back to defaults. */
  parse(raw: unknown): P;
  /** Derived values filled in for the active modes. */
  resolve(p: P): P;
  /** Human-readable problems, empty when drawable; wording uses `unit`. */
  validate(p: P, unit: Unit): string[];
  /**
   * Drawing in local mm: origin top-left, within `box`, no page knowledge.
   * `box` is the block's drawn size: `size(p)` for an intrinsic block, the
   * box the page gives it for a fill block.
   */
  shapes(p: P, box: Box): Shape[];
  /** Short caption for the page footer (the page adds any scale note). `box` as for `shapes`. */
  caption(p: P, unit: Unit, box: Box): string;
  filename(p: P, unit: Unit, ext: string): string;
  /**
   * Stats line parts, shown before the page's own part. `box` as for
   * `shapes`. The page sets them as innerHTML, so they must be trusted
   * HTML built from numbers and fixed wording (e.g. <b>): never interpolate
   * user-entered text here.
   */
  statsLines(p: P, box: Box, unit: Unit): string[];
  /** How the block draws when placed in a folio, where that differs from its own page. */
  readonly inFolio?: InFolio<P>;
}

/**
 * A block placed in a folio (core/folio.ts) beside others. Members left out
 * are the block's own; all take resolved params and the block's box.
 */
export interface InFolio<P> {
  /**
   * Drawing in the box's mm, as `shapes`, but it may reach above or below
   * the box where the block's own rules say (ruling: extenders hang outside
   * the text block). The folio checks the ink, not just the box.
   */
  shapes?(p: P, box: Box): Shape[];
  statsLines?(p: P, box: Box, unit: Unit): string[];
  /**
   * Fill blocks: the height of `box` the drawing really uses (ruling: down to
   * the last baseline), or null when nothing is drawn. When the block fills
   * the text block, the folio moves the text block's bottom up to it.
   */
  snapHeight?(p: P, box: Box): number | null;
  /**
   * Layers: the folio draws blocks in list order, and each block above this
   * one covers it (its rect plus anything it draws outside the rect). The
   * drawing (`shapes`: what the folio has, as `inFolio.shapes` gives it)
   * with what lies under `covers` removed, box mm, as pure geometry (no clip
   * paths); `all` when nothing is left visible. Null when the covers hide
   * nothing: the folio keeps `shapes` as they are (so the output is
   * byte-identical, and nothing is rebuilt or compared). Called only with
   * covers (each meets the drawing's extent, in this block's box mm). A
   * block without `hide` is drawn whole, and the folio warns about the
   * overlap instead.
   */
  hide?(p: P, box: Box, covers: readonly CoverRect[], shapes: readonly Shape[]): Hidden | null;
  /**
   * Lower side of placing (a block other blocks can be sized to): the lines
   * this block rules in `box`, box mm, or null when it rules none. Each line's
   * four heights (y, top to bottom), where they run across (x0..x1), and the
   * pen and line style they were ruled with.
   */
  guides?(p: P, box: Box): Guides | null;
  /**
   * Upper side of placing: where the block goes, given the user's rect
   * (`stored`, page mm) and the lines of the nearest block below it that has
   * `guides` and lies under that rect (page mm), or null when there is none.
   * Returns the rect to use (page mm; with null guides, `stored`), the params
   * to draw with (`shapes` runs on them), and any warnings in the block's own
   * words (the folio adds the block's name). Only the folio calls it.
   */
  place?(p: P, stored: Rect, guides: Guides | null): Placed<P>;
  /**
   * Blocks with `place`: the rect a newly added block starts with, relative
   * to the text block's top-left (so it lies over lines that fill it), mm.
   * Never the whole text block: the block sizes itself to the lines.
   */
  defaultRect?(p: P, text: Box): Rect;
}

/** A rectangle, mm: top-left x, y and size. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One ruled line's four heights, y in mm, top to bottom. */
export interface GuideLine {
  asc: number;
  waist: number;
  base: number;
  desc: number;
}

/** Ruled lines another block can be sized to (`InFolio.guides`). */
export interface Guides {
  lines: readonly GuideLine[];
  /** Where the lines run across, mm. */
  x0: number;
  x1: number;
  /** The pen width they were ruled for, mm. */
  nib: number;
  /** The line style they are drawn in (the lower block's own name for it). */
  lineStyle: string;
}

/** What `InFolio.place` returns. */
export interface Placed<P> {
  rect: Rect;
  params: P;
  warnings?: string[];
  /** The block chose not to follow the lines it was given (a free box by its own setting): the folio treats it as free, without warnings. */
  free?: boolean;
}

/** A block whose size comes from its own params. */
export interface IntrinsicBlock<P> extends BlockCommon<P> {
  readonly sizing: 'intrinsic';
  /** Natural drawn size, mm. */
  size(p: P): Box;
  /** Warning when the block is larger than the space it has (`avail`: the printable area, or its folio rect) and not scaled. */
  tooBig(p: P, avail: Box, unit: Unit): string;
}

/**
 * A block that takes the box it is given: on its own page, the
 * printable area (auto orientation = portrait, never scaled to fit; see
 * core/page.ts `fillPage`). It never sees paper or orientation, only the box.
 */
export interface FillBlock<P> extends BlockCommon<P> {
  readonly sizing: 'fill';
}

export type BlockType<P> = IntrinsicBlock<P> | FillBlock<P>;
