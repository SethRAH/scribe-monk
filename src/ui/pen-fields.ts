/**
 * The pen fields shared by the ruling's and the letter box's forms: Hand
 * (preset) with its pen-angle note, nib width, the four heights in nib
 * widths, and the line style. Wiring only; each form keeps its own other
 * fields (the ruling's slant and guide lines, the letter box's box).
 */
import { RULING_COPY } from '../core/ruling-copy.ts';
import { applyPreset, LINE_STYLES, PRESET_IDS, presetOf, type LineStyle, type PresetId, type RulingParams } from '../core/ruling-params.ts';
import { num, type FormHost, type FormKit } from './block-form.ts';

/** What the pen fields edit. */
export type PenParams = Pick<RulingParams, 'nib' | 'xNibs' | 'ascNibs' | 'descNibs' | 'interlineNibs' | 'lineStyle'>;

const PEN = ['nib', 'xNibs', 'ascNibs', 'descNibs', 'interlineNibs'] as const;

/**
 * Wire the pen fields (`data-f` preset, penNote, nib, xNibs, ascNibs,
 * descNibs, interlineNibs, lineStyle) and return their sync. `labels` names
 * the custom preset and the line styles.
 */
export function mountPenFields<P extends PenParams>(
  kit: FormKit,
  host: Pick<FormHost<P>, 'get' | 'set'>,
  labels: { presetCustom: string } & Record<LineStyle, string>,
): (p: P) => void {
  const { $, show, option } = kit;
  const { get, set } = host;
  $<HTMLSelectElement>('preset').append(...PRESET_IDS.map((id) => option(id, RULING_COPY.presets[id])), option('custom', labels.presetCustom));
  $<HTMLSelectElement>('lineStyle').append(...LINE_STYLES.map((s) => option(s, labels[s])));
  for (const f of PEN) $(f).addEventListener('input', () => set({ ...get(), [f]: parseFloat($(f).value) }));
  $<HTMLSelectElement>('preset').addEventListener('change', () => {
    const v = $<HTMLSelectElement>('preset').value;
    if ((PRESET_IDS as readonly string[]).includes(v)) set(applyPreset(get(), v as PresetId));
    else set(get());
  });
  $<HTMLSelectElement>('lineStyle').addEventListener('change', () => set({ ...get(), lineStyle: $<HTMLSelectElement>('lineStyle').value as LineStyle }));
  return (p) => {
    for (const f of PEN) show(f, num(p[f]));
    const preset = presetOf(p);
    $<HTMLSelectElement>('preset').value = preset;
    $<HTMLSelectElement>('lineStyle').value = p.lineStyle;
    $('penNote').textContent = preset === 'custom' ? '' : RULING_COPY.penAngle[preset];
  };
}
