/**
 * The ruling block's form: DOM wiring only, cloned from template#form-ruling
 * into the container the page gives it; fields are found by `data-f` inside
 * that container, and every label (`data-l`) is filled from
 * core/ruling-copy.ts, so the wording lives in one place.
 */
import { RULING_COPY } from '../core/ruling-copy.ts';
import { applyPreset, LINE_STYLES, PRESET_IDS, presetOf, slantFieldsValid, type LineStyle, type PresetId, type RulingParams } from '../core/ruling-params.ts';
import { fmt, fromUnit } from '../core/units.ts';
import type { BlockForm } from './block-form.ts';

/** Number fields entered as typed (nib in mm, heights in nib widths, angle in degrees). */
const PLAIN = ['nib', 'xNibs', 'ascNibs', 'descNibs', 'interlineNibs', 'slantAngle'] as const;
const CHECKS = ['showAsc', 'showDesc', 'bounds', 'ladder', 'slant'] as const;

/** Text for a plain number field: up to 3 dp, trailing zeros trimmed. */
const num = (v: number): string => (Number.isFinite(v) ? `${+v.toFixed(3)}` : '');

export const rulingForm: BlockForm<RulingParams> = {
  mount(container, host) {
    const tpl = document.getElementById('form-ruling');
    if (!(tpl instanceof HTMLTemplateElement)) throw new Error('template#form-ruling missing');
    container.append(tpl.content.cloneNode(true));

    const $ = <T extends HTMLElement = HTMLInputElement>(f: string): T => {
      const el = container.querySelector<T>(`[data-f="${f}"]`);
      if (!el) throw new Error(`[data-f="${f}"] missing`);
      return el;
    };
    const labels: Record<string, string> = RULING_COPY.labels;
    container.querySelectorAll<HTMLElement>('[data-l]').forEach((el) => {
      el.textContent = labels[el.dataset.l ?? ''] ?? '';
    });
    const option = (value: string, text: string) => Object.assign(document.createElement('option'), { value, textContent: text });
    $<HTMLSelectElement>('preset').append(
      ...PRESET_IDS.map((id) => option(id, RULING_COPY.presets[id])),
      option('custom', RULING_COPY.labels.presetCustom),
    );
    $<HTMLSelectElement>('lineStyle').append(...LINE_STYLES.map((s) => option(s, RULING_COPY.labels[s])));

    /** Show a value, but never rewrite the field the user is typing in. */
    const show = (f: string, v: string) => {
      const el = $(f);
      if (el !== document.activeElement && el.value !== v) el.value = v;
    };

    // ---------- edits ----------
    const { get, set } = host;
    const unit = () => host.context().unit;
    for (const f of PLAIN) $(f).addEventListener('input', () => set({ ...get(), [f]: parseFloat($(f).value) }));
    $('slantSpacing').addEventListener('input', () => set({ ...get(), slantSpacing: fromUnit(parseFloat($('slantSpacing').value), unit()) }));
    for (const f of CHECKS) $(f).addEventListener('change', () => set({ ...get(), [f]: $(f).checked }));
    $<HTMLSelectElement>('preset').addEventListener('change', () => {
      const v = $<HTMLSelectElement>('preset').value;
      if ((PRESET_IDS as readonly string[]).includes(v)) set(applyPreset(get(), v as PresetId));
      else set(get());
    });
    $<HTMLSelectElement>('lineStyle').addEventListener('change', () =>
      set({ ...get(), lineStyle: $<HTMLSelectElement>('lineStyle').value as LineStyle }),
    );

    return {
      sync(p, { unit, valid }) {
        for (const f of PLAIN) show(f, num(p[f]));
        show('slantSpacing', Number.isFinite(p.slantSpacing) ? fmt(p.slantSpacing, unit) : '');
        for (const f of CHECKS) $(f).checked = p[f];
        // Hidden with slant off, unless an invalid value there needs fixing.
        $('slantBox').hidden = !p.slant && slantFieldsValid(p);
        $('slantSpacingLabel').textContent = RULING_COPY.slantSpacingLabel(unit);
        const preset = presetOf(p);
        $<HTMLSelectElement>('preset').value = preset;
        $<HTMLSelectElement>('lineStyle').value = p.lineStyle;
        $('penNote').textContent = preset === 'custom' ? '' : RULING_COPY.penAngle[preset];
        $('heightsNote').textContent = valid ? RULING_COPY.heights(p.nib * p.xNibs, p.nib * p.ascNibs, p.nib * p.descNibs, unit) : '';
      },
    };
  },
};
