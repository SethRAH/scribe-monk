/**
 * The plait block's form: DOM wiring only, cloned from template#form-plait
 * into the container the page gives it; fields are found by `data-f` inside
 * that container. Every edit goes through core/sizing.ts, which resolves tile
 * size, counts and cord; wording lives in core/plait-copy.ts.
 */
import { PLAIT_COPY } from '../core/plait-copy.ts';
import type { PlaitBlockParams, Shade } from '../core/plait-params.ts';
import { gridSize } from '../core/plait.ts';
import {
  COUNT_FIELDS,
  cordRatioOf,
  editField,
  fieldText,
  fillPrintable,
  LENGTH_FIELDS,
  maxCordAllowed,
  setCordMode,
  setSizeBy,
  type CordMode,
  type SizeBy,
} from '../core/sizing.ts';
import { fmtU, fromUnit, toUnit } from '../core/units.ts';
import type { BlockForm } from './block-form.ts';

const FIELDS = [...LENGTH_FIELDS, ...COUNT_FIELDS, 'cordPct'] as const;

export const plaitForm: BlockForm<PlaitBlockParams> = {
  mount(container, host) {
    const tpl = document.getElementById('form-plait');
    if (!(tpl instanceof HTMLTemplateElement)) throw new Error('template#form-plait missing');
    container.append(tpl.content.cloneNode(true));

    const $ = <T extends HTMLElement = HTMLInputElement>(f: string): T => {
      const el = container.querySelector<T>(`[data-f="${f}"]`);
      if (!el) throw new Error(`[data-f="${f}"] missing`);
      return el;
    };
    const segButtons = (f: string) => container.querySelectorAll<HTMLButtonElement>(`[data-f="${f}"] button`);
    /** Show a value, but never rewrite the field the user is typing in. */
    const show = (f: string, v: string) => {
      const el = $(f);
      if (el !== document.activeElement && el.value !== v) el.value = v;
    };
    const pressed = (f: string, v: string) => segButtons(f).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));

    // ---------- edits ----------
    const { get, set } = host;
    const unit = () => host.context().unit;
    for (const f of FIELDS) $(f).addEventListener('input', () => set(editField(get(), f, $(f).value, unit())));
    $('ratioRange').addEventListener('input', () => set(editField(get(), 'cordPct', $('ratioRange').value, unit())));
    $('cordRange').addEventListener('input', () => set({ ...get(), cord: fromUnit(parseFloat($('cordRange').value), unit()) }));
    $('squareLock').addEventListener('change', () => set({ ...get(), squareLock: $('squareLock').checked }));
    $('fillArea').addEventListener('click', () => set(fillPrintable(get(), host.context().avail)));
    const onSeg = (f: string, apply: (v: string) => void) =>
      segButtons(f).forEach((b) => b.addEventListener('click', () => apply(b.dataset.v ?? '')));
    onSeg('sizeBy', (v) => set(setSizeBy(get(), v as SizeBy)));
    onSeg('cordMode', (v) => set(setCordMode(get(), v as CordMode)));
    $<HTMLSelectElement>('shade').addEventListener('change', () => set({ ...get(), shade: $<HTMLSelectElement>('shade').value as Shade }));
    (['outline', 'tiles'] as const).forEach((f) => $(f).addEventListener('change', () => set({ ...get(), [f]: $(f).checked })));

    return {
      sync(S, { unit, valid, place }) {
        $('fillArea').textContent = PLAIT_COPY.fillArea[place];
        const uU = (mm: number) => fmtU(mm, unit);
        const area = S.sizeBy === 'area';
        const ratio = S.cordMode === 'ratio';
        for (const f of FIELDS) {
          const v = fieldText(S, f, unit);
          if (v !== '') show(f, v);
        }
        $('tw').readOnly = $('th').readOnly = area;
        $('rows').readOnly = area && S.squareLock;
        $('areaBox').hidden = !area;
        $('squareLock').checked = S.squareLock;
        $('ratioBox').hidden = !ratio;
        $('fixedBox').hidden = ratio;
        if (Number.isFinite(S.cordRatio)) {
          show('ratioRange', String(Math.round(S.cordRatio * 100)));
        }
        const rg = $('cordRange');
        if (S.tw > 0 && S.th > 0) rg.max = toUnit(maxCordAllowed(S.tw, S.th), unit).toFixed(3);
        rg.step = unit === 'in' ? '0.01' : '0.1';
        show('cordRange', String(toUnit(S.cord, unit)));
        $<HTMLSelectElement>('shade').value = S.shade;
        $('outline').checked = S.outline;
        $('tiles').checked = S.tiles;
        pressed('sizeBy', S.sizeBy);
        pressed('cordMode', S.cordMode);

        // live notes, only for drawable params
        const { gh } = gridSize(S);
        $('tileNote').textContent = valid && area && !S.squareLock ? PLAIT_COPY.tileAspect(S.tw, S.th) : '';
        $('gridNote').textContent =
          valid && area && S.squareLock && Math.abs(gh - S.areaH) > 1e-6 ? PLAIT_COPY.gridHeightVsArea(uU(gh), uU(S.areaH)) : '';
        $('cordNote').textContent = valid ? PLAIT_COPY.cordShare(cordRatioOf(S.cord, S.tw, S.th), S.cord, unit) : '';
      },
    };
  },
};
