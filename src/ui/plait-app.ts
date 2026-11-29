/**
 * The plait grid form: DOM wiring only. Every edit goes through
 * core/sizing.ts, which resolves tile size, counts and cord; geometry and
 * output live in core/ and render/; wording lives in core/copy.ts.
 */
import { COPY } from '../core/copy.ts';
import { maxCord } from '../core/plait.ts';
import { validateSettings, type Settings } from '../core/settings.ts';
import {
  fillPrintable,
  MAX_RATIO,
  resolveSettings,
  setCordMode,
  setSizeBy,
  type CordMode,
  type SizeBy,
} from '../core/sizing.ts';
import { fmt, fmtU, fromUnit, toUnit } from '../core/units.ts';
import { downloadName, plaitLayout, plaitPdf, plaitSvg } from '../render/plait-output.ts';
import { downloadFile } from './download.ts';
import { loadSettings, saveSettings } from './storage.ts';

const $ = <T extends HTMLElement = HTMLInputElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

/** Length inputs, edited in the display unit and stored in mm. */
const LENGTHS = ['tw', 'th', 'areaW', 'areaH', 'cord'] as const;
const COUNTS = ['cols', 'rows'] as const;

export function startPlaitApp(): void {
  const S: Settings = loadSettings();
  const u = (mm: number) => fmt(mm, S.unit);
  const uU = (mm: number) => fmtU(mm, S.unit);
  const pct = (r: number) => (+(r * 100).toFixed(1)).toString();

  /** Show a value, but never rewrite the field the user is typing in. */
  const show = (id: string, v: string) => {
    const el = $(id);
    if (el !== document.activeElement && el.value !== v) el.value = v;
  };
  const pressed = (segId: string, v: string) =>
    document
      .querySelectorAll<HTMLButtonElement>(`#${segId} button`)
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));

  const syncInputs = () => {
    const area = S.sizeBy === 'area';
    const ratio = S.cordMode === 'ratio';
    for (const id of LENGTHS) if (Number.isFinite(S[id])) show(id, u(S[id]));
    for (const id of COUNTS) if (Number.isFinite(S[id])) show(id, String(S[id]));
    $('tw').step = $('th').step = $('cord').step = S.unit === 'in' ? '0.0625' : '0.5';
    $('tw').readOnly = $('th').readOnly = area;
    $('rows').readOnly = area && S.squareLock;
    $('areaBox').hidden = !area;
    $('squareLock').checked = S.squareLock;
    $('ratioBox').hidden = !ratio;
    $('fixedBox').hidden = ratio;
    if (Number.isFinite(S.cordRatio)) {
      show('cordPct', pct(S.cordRatio));
      show('ratioRange', String(Math.round(S.cordRatio * 100)));
    }
    const rg = $('cordRange');
    if (S.tw > 0 && S.th > 0) rg.max = toUnit(maxCord(S.tw, S.th) * MAX_RATIO, S.unit).toFixed(3);
    rg.step = S.unit === 'in' ? '0.01' : '0.1';
    show('cordRange', String(toUnit(S.cord, S.unit)));
    $<HTMLSelectElement>('shade').value = S.shade;
    $('outline').checked = S.outline;
    $('tiles').checked = S.tiles;
    $<HTMLSelectElement>('paper').value = S.paper;
    $<HTMLSelectElement>('orient').value = S.orient;
    $('fit').checked = S.fit;
    pressed('units', S.unit);
    pressed('sizeBy', S.sizeBy);
    pressed('cordMode', S.cordMode);
  };

  const notes = (on: boolean) => {
    const area = S.sizeBy === 'area';
    const gh = S.th * S.rows;
    $('tileNote').textContent = on && area && !S.squareLock ? COPY.tileAspect(S.tw, S.th) : '';
    $('gridNote').textContent =
      on && area && S.squareLock && Math.abs(gh - S.areaH) > 1e-6 ? COPY.gridHeightVsArea(uU(gh), uU(S.areaH)) : '';
    $('cordNote').textContent = on ? COPY.cordShare(S.cord / maxCord(S.tw, S.th), S.cord, S.unit) : '';
  };

  const render = () => {
    const errs = validateSettings(S);
    const err = $('err');
    err.textContent = errs.join(' ');
    err.classList.toggle('show', errs.length > 0);
    $<HTMLButtonElement>('dlPdf').disabled = $<HTMLButtonElement>('dlSvg').disabled = errs.length > 0;
    notes(errs.length === 0);
    if (errs.length) {
      $('stats').innerHTML = '';
      $('warn').classList.remove('show');
      return;
    }
    const L = plaitLayout(S);
    $('stats').innerHTML = COPY.stats(uU(L.gw), uU(L.gh), L.orient);
    const w = $('warn');
    if (L.tooBig) {
      w.textContent = S.fit
        ? COPY.scaledToFit(L.scale)
        : (S.sizeBy === 'area' ? COPY.tooBigArea : COPY.tooBig)(uU(L.availW), uU(L.availH));
      w.classList.add('show');
    } else w.classList.remove('show');

    // preview at page proportions
    $('paperBox').style.aspectRatio = `${L.pw} / ${L.ph}`;
    const pv = $('preview');
    const scaleShown = Math.min(1, L.availW / L.gw, L.availH / L.gh);
    pv.style.width = ((L.gw * scaleShown) / L.pw) * 100 + '%';
    pv.style.aspectRatio = `${L.gw} / ${L.gh}`;
    pv.innerHTML = plaitSvg(S, 'fluid');
    saveSettings(S);
  };

  /** Apply a change: resolve, then refresh the form and the preview. */
  const commit = (next: Settings = S) => {
    Object.assign(S, resolveSettings(next));
    syncInputs();
    render();
  };

  for (const id of LENGTHS)
    $(id).addEventListener('input', () => {
      S[id] = fromUnit(parseFloat($(id).value), S.unit);
      commit();
    });
  for (const id of COUNTS)
    $(id).addEventListener('input', () => {
      S[id] = Math.round(parseFloat($(id).value));
      commit();
    });
  for (const id of ['cordPct', 'ratioRange'])
    $(id).addEventListener('input', () => {
      S.cordRatio = parseFloat($(id).value) / 100;
      commit();
    });
  $('cordRange').addEventListener('input', () => {
    S.cord = fromUnit(parseFloat($('cordRange').value), S.unit);
    commit();
  });
  $('squareLock').addEventListener('change', () => {
    S.squareLock = $('squareLock').checked;
    commit();
  });
  $('fillArea').addEventListener('click', () => commit(fillPrintable(S)));
  const onSeg = (segId: string, apply: (v: string) => void) =>
    document.querySelectorAll<HTMLButtonElement>(`#${segId} button`).forEach((b) =>
      b.addEventListener('click', () => apply(b.dataset.v ?? '')),
    );
  onSeg('sizeBy', (v) => commit(setSizeBy(S, v as SizeBy)));
  onSeg('cordMode', (v) => commit(setCordMode(S, v as CordMode)));
  onSeg('units', (v) => {
    S.unit = v === 'in' ? 'in' : 'mm';
    commit();
  });
  const onSelect = <K extends 'shade' | 'paper' | 'orient'>(id: K) =>
    $<HTMLSelectElement>(id).addEventListener('change', () => {
      S[id] = $<HTMLSelectElement>(id).value as Settings[K];
      commit();
    });
  onSelect('shade');
  onSelect('paper');
  onSelect('orient');
  (['outline', 'tiles', 'fit'] as const).forEach((id) =>
    $(id).addEventListener('change', () => {
      S[id] = $(id).checked;
      commit();
    }),
  );

  // ---------- downloads ----------
  const status = (t: string) => {
    $('status').textContent = t;
  };

  $('dlPdf').addEventListener('click', async () => {
    const name = downloadName(S, 'pdf');
    let JsPDF: typeof import('jspdf').jsPDF;
    try {
      ({ jsPDF: JsPDF } = await import('jspdf'));
    } catch {
      status(COPY.pdfLibFailed);
      return;
    }
    try {
      const doc = plaitPdf(S, (opts) => new JsPDF(opts));
      downloadFile(name, doc.output('blob'));
      status(COPY.saved(name));
    } catch {
      status(COPY.saveFailed);
    }
  });
  $('dlSvg').addEventListener('click', () => {
    const name = downloadName(S, 'svg');
    downloadFile(name, plaitSvg(S, 'file'), 'image/svg+xml');
    status(COPY.saved(name));
  });

  commit();
}
