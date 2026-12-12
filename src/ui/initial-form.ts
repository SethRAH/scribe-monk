/**
 * The letter box's form: DOM wiring only, cloned from template#form-initial
 * into the container the page gives it; fields are found by `data-f` inside
 * that container, and every label (`data-l`) is filled from
 * core/initial-copy.ts. Free (stay at its own box over ruled lines) shows
 * only in a folio.
 */
import { INITIAL_COPY } from '../core/initial-copy.ts';
import { BOTTOMS, TOPS, WIDTH_MODES, type Bottom, type InitialParams, type Top, type WidthMode } from '../core/initial-params.ts';
import { RULING_COPY } from '../core/ruling-copy.ts';
import { LINE_STYLES, PRESET_IDS, PRESETS, presetOf, type LineStyle, type PresetId } from '../core/ruling-params.ts';
import { fmt, fromUnit } from '../core/units.ts';
import type { BlockForm } from './block-form.ts';

/** Number fields entered as typed (counts, nib in mm, heights and gap in nib widths). */
const PLAIN = ['lines', 'startLine', 'gapNibs', 'nib', 'xNibs', 'ascNibs', 'descNibs', 'interlineNibs'] as const;
/** Lengths in the page unit. */
const LENGTHS = ['width', 'hang'] as const;
const CHECKS = ['outline', 'free'] as const;

/** Text for a plain number field: up to 3 dp, trailing zeros trimmed. */
const num = (v: number): string => (Number.isFinite(v) ? `${+v.toFixed(3)}` : '');

export const initialForm: BlockForm<InitialParams> = {
  mount(container, host) {
    const tpl = document.getElementById('form-initial');
    if (!(tpl instanceof HTMLTemplateElement)) throw new Error('template#form-initial missing');
    container.append(tpl.content.cloneNode(true));

    const $ = <T extends HTMLElement = HTMLInputElement>(f: string): T => {
      const el = container.querySelector<T>(`[data-f="${f}"]`);
      if (!el) throw new Error(`[data-f="${f}"] missing`);
      return el;
    };
    const L = INITIAL_COPY.labels;
    const labels: Record<string, string> = L;
    container.querySelectorAll<HTMLElement>('[data-l]').forEach((el) => {
      el.textContent = labels[el.dataset.l ?? ''] ?? '';
    });
    const option = (value: string, text: string) => Object.assign(document.createElement('option'), { value, textContent: text });
    $<HTMLSelectElement>('top').append(...TOPS.map((v) => option(v, L[v])));
    $<HTMLSelectElement>('bottom').append(...BOTTOMS.map((v) => option(v, L[v])));
    $<HTMLSelectElement>('widthMode').append(...WIDTH_MODES.map((v) => option(v, L[v])));
    $<HTMLSelectElement>('preset').append(...PRESET_IDS.map((id) => option(id, RULING_COPY.presets[id])), option('custom', L.presetCustom));
    $<HTMLSelectElement>('lineStyle').append(...LINE_STYLES.map((s) => option(s, L[s])));

    /** Show a value, but never rewrite the field the user is typing in. */
    const show = (f: string, v: string) => {
      const el = $(f);
      if (el !== document.activeElement && el.value !== v) el.value = v;
    };

    // ---------- edits ----------
    const { get, set } = host;
    const unit = () => host.context().unit;
    for (const f of PLAIN) $(f).addEventListener('input', () => set({ ...get(), [f]: parseFloat($(f).value) }));
    for (const f of LENGTHS) $(f).addEventListener('input', () => set({ ...get(), [f]: fromUnit(parseFloat($(f).value), unit()) }));
    for (const f of CHECKS) $(f).addEventListener('change', () => set({ ...get(), [f]: $(f).checked }));
    $<HTMLSelectElement>('top').addEventListener('change', () => set({ ...get(), top: $<HTMLSelectElement>('top').value as Top }));
    $<HTMLSelectElement>('bottom').addEventListener('change', () => set({ ...get(), bottom: $<HTMLSelectElement>('bottom').value as Bottom }));
    $<HTMLSelectElement>('widthMode').addEventListener('change', () =>
      set({ ...get(), widthMode: $<HTMLSelectElement>('widthMode').value as WidthMode }),
    );
    $<HTMLSelectElement>('preset').addEventListener('change', () => {
      const v = $<HTMLSelectElement>('preset').value;
      // As the ruling's presets: the hand's proportions, interline one x-height.
      if ((PRESET_IDS as readonly string[]).includes(v)) {
        const q = PRESETS[v as PresetId];
        set({ ...get(), ...q, interlineNibs: q.xNibs });
      } else set(get());
    });
    $<HTMLSelectElement>('lineStyle').addEventListener('change', () =>
      set({ ...get(), lineStyle: $<HTMLSelectElement>('lineStyle').value as LineStyle }),
    );

    return {
      sync(p, { unit, place }) {
        for (const f of PLAIN) show(f, num(p[f]));
        for (const f of LENGTHS) show(f, Number.isFinite(p[f]) ? fmt(p[f], unit) : '');
        for (const f of CHECKS) $(f).checked = p[f];
        $<HTMLSelectElement>('top').value = p.top;
        $<HTMLSelectElement>('bottom').value = p.bottom;
        $<HTMLSelectElement>('widthMode').value = p.widthMode;
        $<HTMLSelectElement>('lineStyle').value = p.lineStyle;
        $('widthLabel').textContent = INITIAL_COPY.widthLabel(unit);
        $('hangLabel').textContent = INITIAL_COPY.hangLabel(unit);
        // The set width shows when it is used, or when a bad value there needs fixing.
        $('widthBox').hidden = p.widthMode === 'square' && Number.isFinite(p.width) && p.width > 0;
        $('freeBox').hidden = place !== 'folio';
        const preset = presetOf(p);
        $<HTMLSelectElement>('preset').value = preset;
        $('penNote').textContent = preset === 'custom' ? '' : RULING_COPY.penAngle[preset];
        $('ownNote').textContent = INITIAL_COPY.penNote[place];
      },
    };
  },
};
