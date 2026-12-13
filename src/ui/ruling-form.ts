/**
 * The ruling block's form: DOM wiring only, cloned from template#form-ruling
 * into the container the page gives it; fields are found by `data-f` inside
 * that container, and every label (`data-l`) is filled from
 * core/ruling-copy.ts, so the wording lives in one place. The pen fields
 * (Hand, nib, heights, line style) are shared with the letter box (ui/pen-fields.ts).
 */
import { RULING_COPY } from '../core/ruling-copy.ts';
import { slantFieldsValid, type RulingParams } from '../core/ruling-params.ts';
import { fmt, fromUnit } from '../core/units.ts';
import { formKit, num, type BlockForm } from './block-form.ts';
import { mountPenFields } from './pen-fields.ts';

const CHECKS = ['showAsc', 'showDesc', 'bounds', 'ladder', 'slant'] as const;

export const rulingForm: BlockForm<RulingParams> = {
  mount(container, host) {
    const kit = formKit(container, 'form-ruling');
    const { $, show } = kit;
    kit.fillLabels(RULING_COPY.labels);
    const syncPen = mountPenFields(kit, host, RULING_COPY.labels);

    // ---------- edits ----------
    const { get, set } = host;
    const unit = () => host.context().unit;
    $('slantAngle').addEventListener('input', () => set({ ...get(), slantAngle: parseFloat($('slantAngle').value) }));
    $('slantSpacing').addEventListener('input', () => set({ ...get(), slantSpacing: fromUnit(parseFloat($('slantSpacing').value), unit()) }));
    for (const f of CHECKS) $(f).addEventListener('change', () => set({ ...get(), [f]: $(f).checked }));

    return {
      sync(p, { unit, valid }) {
        syncPen(p);
        show('slantAngle', num(p.slantAngle));
        show('slantSpacing', Number.isFinite(p.slantSpacing) ? fmt(p.slantSpacing, unit) : '');
        for (const f of CHECKS) $(f).checked = p[f];
        // Hidden with slant off, unless an invalid value there needs fixing.
        $('slantBox').hidden = !p.slant && slantFieldsValid(p);
        $('slantSpacingLabel').textContent = RULING_COPY.slantSpacingLabel(unit);
        $('heightsNote').textContent = valid ? RULING_COPY.heights(p.nib * p.xNibs, p.nib * p.ascNibs, p.nib * p.descNibs, unit) : '';
      },
    };
  },
};
