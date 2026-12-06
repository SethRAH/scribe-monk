/**
 * The block contract. A block is one kind of drawing a page can place (see
 * src/blocks/; ruling lines and an initial-letter box are next). A block knows
 * its own parameters, size, shapes and wording. Everything about the page
 * around it (unit, paper, orientation, scale-to-fit, preview, check bar,
 * downloads, saving) is generic: see ui/tool-page.ts and render/block-output.ts,
 * which must never name a particular block.
 *
 * All lengths are mm. Except `parse` and `resolve`, every method takes
 * resolved params (the output of `resolve`).
 */
import type { Shape } from './draw.ts';
import type { Layout } from './page.ts';
import type { Unit } from './units.ts';

/** A size in mm. */
export interface Box {
  w: number;
  h: number;
}

export interface BlockType<P> {
  /** Id; part of the storage key (`scribe-monk:<type>:v1`). */
  readonly type: string;
  /** Page heading (the tool's name). */
  readonly title: string;
  /** One line under the heading. */
  readonly blurb: string;
  /** Sentence appended to the page's printing hint. */
  readonly hint: string;
  /**
   * 'intrinsic': the block's size comes from its own params (e.g. an initial box).
   * 'fill': it takes the size of the box it is given (ruling lines). Declared
   * now; only intrinsic blocks exist so far.
   */
  readonly sizing: 'intrinsic' | 'fill';
  /**
   * Key order of the saved record, page keys included, so existing saves
   * re-save byte-identically. Default: page keys, then the params' own order.
   */
  readonly recordOrder?: readonly string[];

  defaults(): P;
  /** Params from a saved record, field by field (with migration). Never throws; anything unusable falls back to defaults. */
  parse(raw: unknown): P;
  /** Derived values filled in for the active modes. */
  resolve(p: P): P;
  /** Human-readable problems, empty when drawable; wording uses `unit`. */
  validate(p: P, unit: Unit): string[];
  /** Natural drawn size, mm. */
  size(p: P): Box;
  /** Drawing in local mm: origin top-left, within `size`, no page knowledge. */
  shapes(p: P): Shape[];
  /** Short caption for the page footer (the page adds any scale note). */
  caption(p: P, unit: Unit): string;
  filename(p: P, unit: Unit, ext: string): string;
  /**
   * Stats line parts, shown before the page's own part. The page sets them as
   * innerHTML, so they must be trusted HTML built from numbers and fixed
   * wording (e.g. <b>): never interpolate user-entered text here.
   */
  statsLines(p: P, L: Layout, unit: Unit): string[];
  /** Warning when the block is larger than the printable area and not scaled to fit. */
  tooBig(p: P, availW: number, availH: number, unit: Unit): string;
}
