/**
 * Tool tabs and hash routes (`#/<type>`, core/route.ts). The tabs are built
 * from the tool list; changing the hash unmounts the current tool's page and
 * mounts the new one. Names no block.
 */
import type { BlockType } from '../core/block.ts';
import { routeFor, routeHash } from '../core/route.ts';
import type { BlockForm } from './block-form.ts';
import { mountToolPage } from './tool-page.ts';

/** A block with its form, ready to mount; the type parameter stays inside. */
export interface Tool {
  readonly type: string;
  readonly tab: string;
  mount(seeds: readonly Pick<BlockType<unknown>, 'type'>[]): () => void;
}

export const tool = <P>(block: BlockType<P>, form: BlockForm<P>): Tool => ({
  type: block.type,
  tab: block.tab,
  mount: (seeds) => mountToolPage(block, form, seeds),
});

/** Build the tabs into `nav` and show the tool the hash names (the first tool otherwise). */
export function startRouter(tools: readonly Tool[], nav: HTMLElement): void {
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
    current = { type, unmount: t.mount(tools) };
  };
  window.addEventListener('hashchange', show);
  show();
}
