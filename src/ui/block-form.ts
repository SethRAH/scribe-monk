/**
 * A block's form: its own fields, mounted into a container the page gives
 * it. Forms look their fields up inside that container (no global ids), so
 * several instances can coexist on one page.
 */
import type { Box } from '../core/block.ts';
import type { Unit } from '../core/units.ts';

/** What the page tells a block form. Block code never reads paper or orientation itself. */
export interface FormContext {
  unit: Unit;
  /** The printable area of the page that content of this size would be placed on, mm. */
  avail(content: Box): Box;
}

export interface FormHost<P> {
  /** Current (resolved) params. */
  get(): P;
  /** Apply new params; the page resolves them and re-renders, which calls `sync`. */
  set(next: P): void;
  context(): FormContext;
}

export interface FormView<P> {
  /** Show resolved params. `valid`: they pass validation (live notes show only then). */
  sync(p: P, ctx: FormContext & { valid: boolean }): void;
}

export interface BlockForm<P> {
  mount(container: HTMLElement, host: FormHost<P>): FormView<P>;
}
