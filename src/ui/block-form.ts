/**
 * A block's form: its own fields, mounted into a container the page gives
 * it. Forms look their fields up inside that container (no global ids), so
 * several instances can coexist on one page.
 */
import type { BlockType, Box } from '../core/block.ts';
import type { Unit } from '../core/units.ts';

/** What the page tells a block form. Block code never reads paper or orientation itself. */
export interface FormContext {
  unit: Unit;
  /** The printable area of the page that content of this size would be placed on (in a folio: the block's rect), mm. */
  avail(content: Box): Box;
  /** Where the form is: a block's own page, or a folio (where `avail` is the block's rect). For wording only. */
  place: 'page' | 'folio';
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

/** A block with its form, type parameter erased: what the folio can place and edit. */
export interface Placeable {
  readonly block: BlockType<unknown>;
  readonly form: BlockForm<unknown>;
}

export const placeable = <P>(block: BlockType<P>, form: BlockForm<P>): Placeable => ({
  block: block as BlockType<unknown>,
  form: form as unknown as BlockForm<unknown>,
});

/** Text for a plain number field: up to 3 dp, trailing zeros trimmed (empty when not a number). */
export const num = (v: number): string => (Number.isFinite(v) ? `${+v.toFixed(3)}` : '');

/** The DOM helpers every block form uses, all inside its own container (no ids). */
export interface FormKit {
  /** The field `[data-f="…"]` inside the container (throws when missing). */
  $<T extends HTMLElement = HTMLInputElement>(f: string): T;
  /** Show a value, but never rewrite the field the user is typing in. */
  show(f: string, v: string): void;
  option(value: string, text: string): HTMLOptionElement;
  /** Fill every `[data-l]` label inside the container from `labels`. */
  fillLabels(labels: Readonly<Record<string, string>>): void;
}

/** Clone `template#<templateId>` into `container`, and the helpers to find and show its fields. */
export function formKit(container: HTMLElement, templateId: string): FormKit {
  const tpl = document.getElementById(templateId);
  if (!(tpl instanceof HTMLTemplateElement)) throw new Error(`template#${templateId} missing`);
  container.append(tpl.content.cloneNode(true));
  const $ = <T extends HTMLElement = HTMLInputElement>(f: string): T => {
    const el = container.querySelector<T>(`[data-f="${f}"]`);
    if (!el) throw new Error(`[data-f="${f}"] missing`);
    return el;
  };
  return {
    $,
    show(f, v) {
      const el = $(f);
      if (el !== document.activeElement && el.value !== v) el.value = v;
    },
    option: (value, text) => Object.assign(document.createElement('option'), { value, textContent: text }),
    fillLabels(labels) {
      container.querySelectorAll<HTMLElement>('[data-l]').forEach((el) => {
        el.textContent = labels[el.dataset.l ?? ''] ?? '';
      });
    },
  };
}
