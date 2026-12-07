/**
 * A tool page for one block: the page-level controls (unit, paper,
 * orientation, scale to fit), preview, stats, errors and warnings, downloads
 * and saving. The block's own fields are its form's business (ui/block-form.ts),
 * everything else about the block comes through its BlockType. Nothing here
 * names a particular block.
 *
 * Page settings (unit, paper, orientation, scale to fit) are shared by every
 * tool (`scribe-monk:page:v1`); the block's params are its own record, which
 * also keeps a copy of the page settings. Both follow edits made in another
 * browser tab (the `storage` event).
 */
import type { BlockType } from '../core/block.ts';
import { COPY } from '../core/copy.ts';
import { fillBox, printableBox, type OrientChoice, type Paper } from '../core/page.ts';
import { PAGE_STORAGE_KEY, storageKey } from '../core/record.ts';
import { blockLayout, blockPdf, blockSvg, layoutBox } from '../render/block-output.ts';
import type { BlockForm, FormContext } from './block-form.ts';
import { downloadFile } from './download.ts';
import { loadPagePrefs, loadRecord, savePagePrefs, saveRecord } from './storage.ts';

const $ = <T extends HTMLElement = HTMLInputElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

/**
 * Mount the page for `block` into the shell; returns an unmount function
 * that removes the form and every listener this added. `seeds`: the tools
 * whose saved records may seed the shared page settings, in order.
 */
export function mountToolPage<P>(block: BlockType<P>, form: BlockForm<P>, seeds: readonly Pick<BlockType<unknown>, 'type'>[]): () => void {
  const off = new AbortController();
  const { signal } = off;
  const page = loadPagePrefs(seeds);
  let params = loadRecord(block).params;

  $('toolTitle').textContent = block.title;
  $('toolBlurb').textContent = block.blurb;
  $('toolHint').textContent = block.hint;

  // A fill block's box is the printable area: the page resolves orientation for it.
  const context = (): FormContext => ({
    unit: page.unit,
    avail: block.sizing === 'fill' ? () => fillBox(page) : (content) => printableBox(page, content),
  });
  const formBox = $('blockForm');
  formBox.replaceChildren();
  const view = form.mount(formBox, { get: () => params, set: (next) => commit(next), context });

  const pressed = (segId: string, v: string) =>
    document
      .querySelectorAll<HTMLButtonElement>(`#${segId} button`)
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));

  const syncPage = () => {
    $<HTMLSelectElement>('paper').value = page.paper;
    $<HTMLSelectElement>('orient').value = page.orient;
    $('fit').checked = page.fit;
    // A fill block always prints true size: scale to fit does not apply.
    $('fit').disabled = block.sizing === 'fill';
    pressed('units', page.unit);
  };

  const render = (errs: string[]) => {
    const err = $('err');
    err.textContent = errs.join(' ');
    err.classList.toggle('show', errs.length > 0);
    $<HTMLButtonElement>('dlPdf').disabled = $<HTMLButtonElement>('dlSvg').disabled = errs.length > 0;
    if (errs.length) {
      $('stats').innerHTML = '';
      $('warn').classList.remove('show');
      return;
    }
    const L = blockLayout(block, params, page);
    // A fill block with nothing to draw (its box is too small for anything): no blank
    // downloads. Intrinsic blocks keep downloads on whatever they draw, as before.
    if (block.sizing === 'fill')
      $<HTMLButtonElement>('dlPdf').disabled = $<HTMLButtonElement>('dlSvg').disabled = block.shapes(params, layoutBox(L)).length === 0;
    $('stats').innerHTML = [...block.statsLines(params, layoutBox(L), page.unit), COPY.pageOrient(L.orient)].join(' · ');
    const w = $('warn');
    if (L.tooBig && block.sizing === 'intrinsic') {
      w.textContent = page.fit ? COPY.scaledToFit(L.scale) : block.tooBig(params, { w: L.availW, h: L.availH }, page.unit);
      w.classList.add('show');
    } else w.classList.remove('show');

    // preview at page proportions
    $('paperBox').style.aspectRatio = `${L.pw} / ${L.ph}`;
    const pv = $('preview');
    const scaleShown = Math.min(1, L.availW / L.gw, L.availH / L.gh);
    pv.style.width = ((L.gw * scaleShown) / L.pw) * 100 + '%';
    pv.style.aspectRatio = `${L.gw} / ${L.gh}`;
    pv.innerHTML = blockSvg(block, params, layoutBox(L), 'fluid');
    savePagePrefs(page);
    saveRecord(block, { page, params });
  };

  /** Apply a change: resolve, then refresh the controls, the form and the preview. */
  function commit(next: P = params) {
    params = block.resolve(next);
    const errs = block.validate(params, page.unit);
    syncPage();
    view.sync(params, { ...context(), valid: errs.length === 0 });
    render(errs);
  }

  document.querySelectorAll<HTMLButtonElement>('#units button').forEach((b) =>
    b.addEventListener('click', () => {
      page.unit = b.dataset.v === 'in' ? 'in' : 'mm';
      commit();
    }, { signal }),
  );
  $<HTMLSelectElement>('paper').addEventListener('change', () => {
    page.paper = $<HTMLSelectElement>('paper').value as Paper;
    commit();
  }, { signal });
  $<HTMLSelectElement>('orient').addEventListener('change', () => {
    page.orient = $<HTMLSelectElement>('orient').value as OrientChoice;
    commit();
  }, { signal });
  $('fit').addEventListener('change', () => {
    page.fit = $('fit').checked;
    commit();
  }, { signal });

  // Another browser tab changed the shared page settings or this tool's record.
  window.addEventListener(
    'storage',
    (e) => {
      if (e.key === null || e.key === PAGE_STORAGE_KEY) Object.assign(page, loadPagePrefs(seeds));
      if (e.key === null || e.key === storageKey(block)) params = loadRecord(block).params;
      if (e.key === null || e.key === PAGE_STORAGE_KEY || e.key === storageKey(block)) commit();
    },
    { signal },
  );

  // ---------- downloads ----------
  const status = (t: string) => {
    $('status').textContent = t;
  };

  $('dlPdf').addEventListener('click', async () => {
    const name = block.filename(params, page.unit, 'pdf');
    let JsPDF: typeof import('jspdf').jsPDF;
    try {
      ({ jsPDF: JsPDF } = await import('jspdf'));
    } catch {
      if (!signal.aborted) status(COPY.pdfLibFailed);
      return;
    }
    // The library loads asynchronously: the user may have switched tools meanwhile.
    if (signal.aborted) return;
    try {
      const doc = blockPdf(block, params, page, (opts) => new JsPDF(opts));
      downloadFile(name, doc.output('blob'));
      status(COPY.saved(name));
    } catch {
      status(COPY.saveFailed);
    }
  }, { signal });
  $('dlSvg').addEventListener('click', () => {
    const name = block.filename(params, page.unit, 'svg');
    downloadFile(name, blockSvg(block, params, layoutBox(blockLayout(block, params, page)), 'file'), 'image/svg+xml');
    status(COPY.saved(name));
  }, { signal });

  commit();
  return () => {
    off.abort();
    formBox.replaceChildren();
    status('');
  };
}
