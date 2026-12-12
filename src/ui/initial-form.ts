/**
 * The letter box's form: DOM wiring only, cloned from template#form-initial
 * into the container the page gives it; fields are found by `data-f` inside
 * that container, and every label (`data-l`) is filled from
 * core/initial-copy.ts. The pen fields (Hand, nib, heights, line style) are
 * shared with the ruling (ui/pen-fields.ts). Free (stay at its own box over
 * ruled lines) shows only in a folio.
 */
import { INITIAL_COPY } from '../core/initial-copy.ts';
import { BOTTOMS, TOPS, WIDTH_MODES, type Bottom, type InitialParams, type Top, type WidthMode } from '../core/initial-params.ts';
import { fmt, fromUnit } from '../core/units.ts';
import { formKit, num, type BlockForm } from './block-form.ts';
import { mountPenFields } from './pen-fields.ts';

/** Number fields entered as typed (counts; the gap in nib widths). */
const PLAIN = ['lines', 'startLine', 'gapNibs'] as const;
/** Lengths in the page unit. */
const LENGTHS = ['width', 'hang'] as const;
const CHECKS = ['outline', 'free'] as const;

export const initialForm: BlockForm<InitialParams> = {
  mount(container, host) {
    const kit = formKit(container, 'form-initial');
    const { $, show, option } = kit;
    const L = INITIAL_COPY.labels;
    kit.fillLabels(L);
    $<HTMLSelectElement>('top').append(...TOPS.map((v) => option(v, L[v])));
    $<HTMLSelectElement>('bottom').append(...BOTTOMS.map((v) => option(v, L[v])));
    $<HTMLSelectElement>('widthMode').append(...WIDTH_MODES.map((v) => option(v, L[v])));
    const syncPen = mountPenFields(kit, host, L);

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

    return {
      sync(p, { unit, place }) {
        syncPen(p);
        for (const f of PLAIN) show(f, num(p[f]));
        for (const f of LENGTHS) show(f, Number.isFinite(p[f]) ? fmt(p[f], unit) : '');
        for (const f of CHECKS) $(f).checked = p[f];
        $<HTMLSelectElement>('top').value = p.top;
        $<HTMLSelectElement>('bottom').value = p.bottom;
        $<HTMLSelectElement>('widthMode').value = p.widthMode;
        $('widthLabel').textContent = INITIAL_COPY.widthLabel(unit);
        $('hangLabel').textContent = INITIAL_COPY.hangLabel(unit);
        // The set width shows when it is used, or when a bad value there needs fixing.
        $('widthBox').hidden = p.widthMode === 'square' && Number.isFinite(p.width) && p.width > 0;
        $('freeBox').hidden = place !== 'folio';
        $('ownNote').textContent = INITIAL_COPY.penNote[place];
      },
    };
  },
};
