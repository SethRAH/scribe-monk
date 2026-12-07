/**
 * A tool page for one block: the page-level controls (unit, paper,
 * orientation, scale to fit), preview, stats, errors and warnings, downloads
 * and saving. The block's own fields are its form's business (ui/block-form.ts),
 * everything else about the block comes through its BlockType. Nothing here
 * names a particular block.
 */
import type { BlockType } from '../core/block.ts';
import { COPY } from '../core/copy.ts';
import { printableBox, type OrientChoice, type Paper } from '../core/page.ts';
import { blockLayout, blockPdf, blockSvg } from '../render/block-output.ts';
import type { BlockForm, FormContext } from './block-form.ts';
import { downloadFile } from './download.ts';
import { loadRecord, saveRecord } from './storage.ts';

const $ = <T extends HTMLElement = HTMLInputElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

export function startToolPage<P>(block: BlockType<P>, form: BlockForm<P>): void {
  const saved = loadRecord(block);
  const page = saved.page;
  let params = saved.params;

  $('toolTitle').textContent = block.title;
  $('toolBlurb').textContent = block.blurb;
  $('toolHint').textContent = block.hint;

  const context = (): FormContext => ({ unit: page.unit, avail: (content) => printableBox(page, content) });
  const view = form.mount($('blockForm'), { get: () => params, set: (next) => commit(next), context });

  const pressed = (segId: string, v: string) =>
    document
      .querySelectorAll<HTMLButtonElement>(`#${segId} button`)
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));

  const syncPage = () => {
    $<HTMLSelectElement>('paper').value = page.paper;
    $<HTMLSelectElement>('orient').value = page.orient;
    $('fit').checked = page.fit;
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
    $('stats').innerHTML = [...block.statsLines(params, L, page.unit), COPY.pageOrient(L.orient)].join(' · ');
    const w = $('warn');
    if (L.tooBig) {
      w.textContent = page.fit ? COPY.scaledToFit(L.scale) : block.tooBig(params, L.availW, L.availH, page.unit);
      w.classList.add('show');
    } else w.classList.remove('show');

    // preview at page proportions
    $('paperBox').style.aspectRatio = `${L.pw} / ${L.ph}`;
    const pv = $('preview');
    const scaleShown = Math.min(1, L.availW / L.gw, L.availH / L.gh);
    pv.style.width = ((L.gw * scaleShown) / L.pw) * 100 + '%';
    pv.style.aspectRatio = `${L.gw} / ${L.gh}`;
    pv.innerHTML = blockSvg(block, params, 'fluid');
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
    }),
  );
  $<HTMLSelectElement>('paper').addEventListener('change', () => {
    page.paper = $<HTMLSelectElement>('paper').value as Paper;
    commit();
  });
  $<HTMLSelectElement>('orient').addEventListener('change', () => {
    page.orient = $<HTMLSelectElement>('orient').value as OrientChoice;
    commit();
  });
  $('fit').addEventListener('change', () => {
    page.fit = $('fit').checked;
    commit();
  });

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
      status(COPY.pdfLibFailed);
      return;
    }
    try {
      const doc = blockPdf(block, params, page, (opts) => new JsPDF(opts));
      downloadFile(name, doc.output('blob'));
      status(COPY.saved(name));
    } catch {
      status(COPY.saveFailed);
    }
  });
  $('dlSvg').addEventListener('click', () => {
    const name = block.filename(params, page.unit, 'svg');
    downloadFile(name, blockSvg(block, params, 'file'), 'image/svg+xml');
    status(COPY.saved(name));
  });

  commit();
}
