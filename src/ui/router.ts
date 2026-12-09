/**
 * Tabs and hash routes (`#/<type>`, core/route.ts). The tabs are built from
 * the tab list; changing the hash unmounts the current page and mounts the
 * new one. Each tab has a shell (the elements marked `data-shell` in
 * index.html): the current tab's is shown, the others hidden. Names no block.
 */
import type { BlockType } from '../core/block.ts';
import { routeFor, routeHash } from '../core/route.ts';
import type { BlockForm } from './block-form.ts';
import { mountToolPage } from './tool-page.ts';

/** The tools whose saved records may seed the shared page settings, in order. */
export type Seeds = readonly Pick<BlockType<unknown>, 'type'>[];

/** A tab: a block's own page (with its form; the type parameter stays inside), or another page such as the folio. */
export interface Tool {
  readonly type: string;
  readonly tab: string;
  /** Which `data-shell` elements this tab shows. */
  readonly shell: string;
  mount(seeds: Seeds): () => void;
}

/** The shell every single-block page shares (ui/tool-page.ts). */
export const TOOL_SHELL = 'tool';

export const tool = <P>(block: BlockType<P>, form: BlockForm<P>): Tool => ({
  type: block.type,
  tab: block.tab,
  shell: TOOL_SHELL,
  mount: (seeds) => mountToolPage(block, form, seeds),
});

/** Build the tabs into `nav` and show the tab the hash names (the first otherwise). */
export function startRouter(tools: readonly Tool[], nav: HTMLElement, seeds: Seeds): void {
  const types = tools.map((t) => t.type);
  const links = tools.map((t) => {
    const a = document.createElement('a');
    a.href = routeHash(t.type);
    a.textContent = t.tab;
    a.dataset.tool = t.type;
    return a;
  });
  nav.replaceChildren(...links);

  let current: { type: string; unmount: () => void } | null = null;
  const show = () => {
    const type = routeFor(location.hash, types);
    if (current?.type === type) return;
    current?.unmount();
    const t = tools.find((x) => x.type === type)!;
    for (const a of links) {
      if (a.dataset.tool === type) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    document.querySelectorAll<HTMLElement>('[data-shell]').forEach((el) => {
      el.hidden = el.dataset.shell !== t.shell;
    });
    current = { type, unmount: t.mount(seeds) };
  };
  window.addEventListener('hashchange', show);
  show();
}
