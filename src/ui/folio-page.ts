/**
 * The Folio tab (`#/folio`): one page holding several blocks, each in its
 * own rect (core/folio.ts). Page settings (unit, paper, orientation) are the
 * shared ones; then the margins, the block list (add, select, delete,
 * reorder; shown top layer first, a reversed view of the draw and storage
 * order), the selected block's rect and anchor, and that block's own form, mounted with
 * `avail` = its rect. The preview outlines the text block and every rect;
 * downloads never do.
 *
 * Its own shell: elements are found by `data-fo` inside the `data-shell="folio"`
 * elements of index.html, never by the tool page's ids, and never by the block
 * forms' `data-f`. Labels come from FOLIO_UI (core/folio-copy.ts).
 *
 * Generic: it never names a block. The blocks it can place come in as
 * `Placeable`s (ui/tools.ts); what a block does differently in a folio is
 * its `inFolio` member, applied by core/folio.ts.
 */
import type { Box } from '../core/block.ts';
import { COPY } from '../core/copy.ts';
import { FOLIO_COPY, FOLIO_UI } from '../core/folio-copy.ts';
import {
  ANCHORS,
  DEFAULT_MARGIN,
  FOLIO_STORAGE_KEY,
  folioLayout,
  folioWarnings,
  isRect,
  lookupIn,
  MARGIN_KINDS,
  marginsMm,
  MAX_BLOCKS,
  type Anchor,
  type Folio,
  type FolioBlock,
  type FolioLayout,
  type MarginKind,
  type Margins,
  type PlacedBlock,
  type Rect,
  folioFileTooBig,
  MAX_FOLIO_FILE_BYTES,
  readFolioFile,
  serializeFolio,
} from '../core/folio.ts';
import { ORIENTS, PAPER_NAMES, PAPERS, type OrientChoice, type Paper } from '../core/page.ts';
import { PAGE_STORAGE_KEY } from '../core/record.ts';
import { fmt, fmtU, fromUnit } from '../core/units.ts';
import { folioPdf, folioPreviewSvg, folioSvg } from '../render/folio-output.ts';
import type { FormContext, FormView, Placeable } from './block-form.ts';
import { downloadFile, downloadPdf } from './download.ts';
import type { Seeds, Tool } from './router.ts';
import { loadFolio, loadPagePrefs, saveFolio, savePagePrefs } from './storage.ts';

/** The folio's route and shell. */
export const FOLIO_TYPE = 'folio';

export const folioTool = (blocks: readonly Placeable[]): Tool => ({
  type: FOLIO_TYPE,
  tab: FOLIO_UI.tab,
  shell: FOLIO_TYPE,
  mount: (seeds) => mountFolioPage(blocks, seeds),
});

/** How long the status line stays empty before a message is set (see `say`). */
const ANNOUNCE_DELAY_MS = 150;
/** Generated ids for the Fill text block reason (the shell itself has none; one is set only while the reason shows). */
let noteIds = 0;
const RECT_FIELDS = ['x', 'y', 'w', 'h'] as const;
const CUSTOM_FIELDS = ['top', 'bottom', 'inner', 'outer'] as const;

/** Mount the Folio tab into its shell; returns an unmount function that removes the form and every listener this added. */
export function mountFolioPage(blocks: readonly Placeable[], seeds: Seeds): () => void {
  const off = new AbortController();
  const { signal } = off;
  const lookup = lookupIn(blocks.map((b) => b.block));
  const formOf = (type: string) => blocks.find((b) => b.block.type === type)?.form;

  const roots = [...document.querySelectorAll<HTMLElement>(`[data-shell="${FOLIO_TYPE}"]`)];
  const $ = <T extends HTMLElement = HTMLInputElement>(f: string): T => {
    for (const r of roots) {
      const el = r.querySelector<T>(`[data-fo="${f}"]`);
      if (el) return el;
    }
    throw new Error(`[data-fo="${f}"] missing`);
  };
  const on = (el: HTMLElement, type: string, fn: () => void) => el.addEventListener(type, fn, { signal });
  /** Show a value, but never rewrite the field the user is typing in. */
  const show = (f: string, v: string) => {
    const el = $(f);
    if (el !== document.activeElement && el.value !== v) el.value = v;
  };
  const pressed = (f: string, v: string) =>
    $(f)
      .querySelectorAll<HTMLButtonElement>('button')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  /**
   * The status line: the folio's one polite live region (role="status"), plain text only. Cleared at once,
   * then set after ANNOUNCE_DELAY_MS: a message the same as the last one is read again, and a focus move
   * made just before (a delete) is announced first rather than cutting the status off. A newer message,
   * or unmounting, cancels one still pending.
   */
  let pending: ReturnType<typeof setTimeout> | undefined;
  const say = (t: string) => {
    clearTimeout(pending);
    const el = $('status');
    el.textContent = '';
    if (t)
      pending = setTimeout(() => {
        if (!signal.aborted) el.textContent = t;
      }, ANNOUNCE_DELAY_MS);
  };
  const option = (value: string, text: string) => Object.assign(document.createElement('option'), { value, textContent: text });
  const button = (text: string, v?: string) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
    if (v !== undefined) b.dataset.v = v;
    return b;
  };

  // ---------- state ----------
  const page = loadPagePrefs(seeds);
  let folio: Folio;
  let seq = 0;
  let selected: string | null = null;
  /** Why the last rect edit was not applied (the field keeps what was typed), or ''. */
  let rectError = '';
  /**
   * The folio was replaced (a sync from another tab, or an opened file): the rect fields show
   * its rect on the next sync even if one has focus, so a bad value being typed can't outlive
   * the error it had. (Every valid edit is already applied as it is typed, so none is lost.)
   */
  let reshowRect = false;
  let L: FolioLayout;

  /** The top layer (first in the list on screen), or null. */
  const topId = (): string | null => folio.blocks.at(-1)?.id ?? null;

  const load = () => {
    const loaded = loadFolio(lookup);
    folio = loaded.folio;
    seq = folio.blocks.length; // loaded ids are b1…bn (core/folio.ts blockId)
    selected = topId();
    rectError = '';
    reshowRect = true;
    return loaded.notes;
  };
  const notes = load();

  const selectedBlock = (): FolioBlock | undefined => folio.blocks.find((b) => b.id === selected);
  /** The selected block's place in `folio.blocks` (draw order), or −1. */
  const selectedIndex = (): number => folio.blocks.findIndex((b) => b.id === selected);
  const placedOf = (id: string | null): PlacedBlock | undefined => L.blocks.find((pb) => pb.fb.id === id);
  const update = (id: string, patch: Partial<FolioBlock>) => {
    folio = { ...folio, blocks: folio.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) };
  };
  const setMargins = (margins: Margins) => {
    folio = { ...folio, margins };
  };

  // ---------- static parts of the shell (rebuilt on every mount) ----------
  const labels: Record<string, string> = FOLIO_UI.labels;
  // The folio's own labels only: never inside the mounted block form, which fills its own.
  roots.forEach((r) =>
    r.querySelectorAll<HTMLElement>('[data-l]').forEach((el) => {
      if (!el.closest('[data-fo="blockForm"]')) el.textContent = labels[el.dataset.l ?? ''] ?? '';
    }),
  );
  $<HTMLSelectElement>('paper').replaceChildren(...(Object.keys(PAPERS) as Paper[]).map((p) => option(p, PAPER_NAMES[p])));
  $<HTMLSelectElement>('orient').replaceChildren(...ORIENTS.map((o) => option(o, FOLIO_UI.orients[o])));
  $<HTMLSelectElement>('anchor').replaceChildren(...ANCHORS.map((a) => option(a, FOLIO_UI.anchors[a])));
  $('list').setAttribute('aria-label', FOLIO_UI.listName);
  $('marginKind').replaceChildren(...MARGIN_KINDS.map((k) => button(labels[k] ?? k, k)));
  const adds = blocks.map((b) => {
    const el = button(FOLIO_UI.add(b.block.tab));
    el.className = 'btn alt small';
    on(el, 'click', () => {
      const id = `b${++seq}`;
      const params = b.block.resolve(b.block.defaults());
      // A block that sizes itself to ruled lines starts with its own rect (its `defaultRect`, from the text block's
      // top-left, over lines that fill it), never the whole text block; any other block fills the text block.
      const own = b.block.inFolio?.defaultRect?.(params, { w: L.text.w, h: L.text.h });
      const rect: FolioBlock['rect'] = own && isRect(own) ? own : 'textblock';
      folio = {
        ...folio,
        blocks: [...folio.blocks, { id, type: b.block.type, anchor: 'text', rect, params }],
      };
      select(id, true);
      // The last block allowed disables every add button, this one included: focus the new block's entry rather than losing it.
      if (el.disabled) focusSelectedEntry();
      const pb = placedOf(id);
      if (pb) say(FOLIO_UI.added(FOLIO_COPY.name(pb.index, pb.block.tab)));
    });
    return el;
  });
  $('add').replaceChildren(...adds);

  // ---------- the selected block's form ----------
  const formBox = $('blockForm');
  let mounted: { id: string; view: FormView<unknown> } | null = null;

  const context = (id: string): FormContext => ({
    unit: page.unit,
    place: 'folio',
    // The block's rect is the space it has: its form's "fill" fills the rect.
    avail: (): Box => {
      const pb = placedOf(id);
      return pb ? { w: pb.rect.w, h: pb.rect.h } : { w: 0, h: 0 };
    },
  });

  /** Mount the selected block's form, if it is not the one mounted. */
  const mountForm = () => {
    const fb = selectedBlock();
    if (mounted && mounted.id === fb?.id) return;
    formBox.replaceChildren();
    mounted = null;
    const form = fb && formOf(fb.type);
    if (!fb || !form) return;
    const id = fb.id;
    const view = form.mount(formBox, {
      get: () => folio.blocks.find((b) => b.id === id)?.params,
      set: (next) => {
        const b = folio.blocks.find((x) => x.id === id);
        const block = b && lookup(b.type);
        if (!block) return;
        update(id, { params: block.resolve(next) });
        commitEdit(id);
      },
      context: () => context(id),
    });
    mounted = { id, view };
  };

  /**
   * What a block that sizes itself to ruled lines (`inFolio.place`) follows, as its place note says: the lines' block
   * name, '' for free; null for any other block (or none).
   */
  const placeOf = (id: string | null): string | null => {
    const pl = placedOf(id)?.place;
    if (!pl) return null;
    const f = pl.follows !== null ? L.blocks.find((b) => b.index === pl.follows) : undefined;
    return f ? FOLIO_COPY.name(f.index, f.block.tab) : '';
  };
  /**
   * Commit an edit of one block (its form, rect or anchor); if it changed what the block follows (Free toggled, or the
   * box moved on or off the lines), say so in the status line, since the place note itself is not a live region.
   */
  const commitEdit = (id: string) => {
    const was = placeOf(id);
    commit();
    const now = placeOf(id);
    const pb = placedOf(id);
    if (pb && was !== null && now !== null && was !== now) say(FOLIO_UI.placeNow(FOLIO_COPY.name(pb.index, pb.block.tab), now || null));
  };

  /** Select a block; `save` when the folio itself changed too (add, delete), not for a plain selection. */
  function select(id: string | null, save = false) {
    selected = id;
    rectError = '';
    commit(save);
  }

  // ---------- sync ----------
  const syncPage = () => {
    $<HTMLSelectElement>('paper').value = page.paper;
    $<HTMLSelectElement>('orient').value = page.orient;
    pressed('units', page.unit);
  };

  const syncMargins = () => {
    const m = folio.margins;
    pressed('marginKind', m.kind);
    $('marginNote').textContent = FOLIO_UI.marginNotes[m.kind];
    $('equalBox').hidden = m.kind !== 'equal';
    $('customBox').hidden = m.kind !== 'custom';
    if (m.kind === 'equal') show('m', Number.isFinite(m.m) ? fmt(m.m, page.unit) : '');
    if (m.kind === 'custom') for (const f of CUSTOM_FIELDS) show(f, Number.isFinite(m[f]) ? fmt(m[f], page.unit) : '');
  };

  /** The selected block's own stats parts (trusted HTML, see BlockType.statsLines): none when it has errors. */
  const blockStats = (pb: PlacedBlock): string[] =>
    pb.errors.length ? [] : (pb.block.inFolio?.statsLines ?? pb.block.statsLines)(pb.params, pb.box, page.unit);

  /** A placed block's rect relative to its anchor (what the fields show), mm. */
  const shownRect = (pb: PlacedBlock): Rect =>
    pb.fb.anchor === 'page' && pb.fb.rect !== 'textblock'
      ? { ...pb.stored }
      : { x: pb.stored.x - L.text.x, y: pb.stored.y - L.text.y, w: pb.stored.w, h: pb.stored.h };

  const syncList = () => {
    const list = $('list');
    // Rebuilding the entries drops the focused one: if focus was in the list, put it back on the selected entry.
    const hadFocus = list.contains(document.activeElement);
    const item = (child: HTMLElement) => {
      const li = document.createElement('li');
      li.append(child);
      return li;
    };
    if (!L.blocks.length) {
      const empty = Object.assign(document.createElement('div'), { className: 'note', textContent: FOLIO_UI.empty });
      list.replaceChildren(item(empty));
    } else
      // Top layer first: the reverse of the draw (and storage) order. Plain buttons in a list; the selected one
      // is the current item (aria-current), not a pressed toggle.
      list.replaceChildren(
        ...[...L.blocks].reverse().map((pb) => {
          const b = button(FOLIO_COPY.name(pb.index, pb.block.tab));
          if (pb.fb.id === selected) b.setAttribute('aria-current', 'true');
          b.addEventListener('click', () => select(pb.fb.id));
          return item(b);
        }),
      );
    if (hadFocus) focusSelectedEntry();
    for (const b of adds) b.disabled = folio.blocks.length >= MAX_BLOCKS;
  };

  /** Focus the selected block's list entry; with no blocks, the first add button. */
  const focusSelectedEntry = () => {
    const entry = $('list').querySelector<HTMLButtonElement>('button[aria-current="true"]');
    (entry ?? adds.find((b) => !b.disabled))?.focus();
  };

  const syncSelected = () => {
    const pb = placedOf(selected);
    $('selected').hidden = !pb;
    mountForm();
    if (!pb) return;
    $('selName').textContent = FOLIO_COPY.name(pb.index, pb.block.tab);
    const anchor = $<HTMLSelectElement>('anchor');
    anchor.value = pb.fb.anchor;
    anchor.disabled = pb.fb.rect === 'textblock';
    const r = shownRect(pb);
    // Not typing in a rect field: the fields show the folio's rect again, so an error about a rect that was never applied is stale.
    if (!RECT_FIELDS.some((f) => $(f) === document.activeElement)) rectError = '';
    for (const f of RECT_FIELDS) {
      const v = Number.isFinite(r[f]) ? fmt(r[f], page.unit) : '';
      if (reshowRect) $(f).value = v;
      else show(f, v);
    }
    reshowRect = false;
    // A block that sizes itself to ruled lines (`inFolio.place`): its rect is where it looks for them while it follows
    // some (the size is read-only, from the lines); free, the rect is its box as for any block. It never fills the text block.
    const pl = pb.place;
    const followed = pl && pl.follows !== null ? L.blocks.find((b) => b.index === pl.follows) : undefined;
    $('rectNote').textContent = pb.fb.rect === 'textblock' && !pl ? FOLIO_UI.fillsText : followed ? FOLIO_UI.looksIn : '';
    const placeNote = $('placeNote');
    placeNote.hidden = !pl;
    // Names and numbers only (trusted, as the stats line): "Follows …" or "Free", then the block's own stats (its
    // placed size), shown here beside the rect rather than in the stats line.
    placeNote.innerHTML = pl ? [followed ? FOLIO_UI.follows(FOLIO_COPY.name(followed.index, followed.block.tab)) : FOLIO_UI.free, ...blockStats(pb)].join(' ') : '';
    const fill = $<HTMLButtonElement>('fillText');
    fill.disabled = pb.fb.rect === 'textblock' || !!pb.block.inFolio?.place;
    // Off because the block sizes itself to ruled lines: say why, beside the button and as its description.
    const why = pb.block.inFolio?.place ? FOLIO_UI.noFillText : '';
    const note = $('fillTextNote');
    note.textContent = why;
    note.hidden = !why;
    // Linked with aria-describedby (aria-description is still a draft). The id is generated and set only while the
    // reason shows, so the shell keeps no ids otherwise.
    if (why) {
      note.id ||= `folio-fill-text-note-${++noteIds}`;
      fill.setAttribute('aria-describedby', note.id);
    } else {
      fill.removeAttribute('aria-describedby');
      note.removeAttribute('id');
    }
    // Up = a higher layer (drawn later); each is off at its end of the list.
    const at = selectedIndex();
    $<HTMLButtonElement>('moveUp').disabled = at === folio.blocks.length - 1;
    $<HTMLButtonElement>('moveDown').disabled = at === 0;
    if (mounted) mounted.view.sync(pb.params, { ...context(pb.fb.id), valid: pb.errors.length === 0 });
  };

  /** A preview has been drawn from a valid layout since this mount. */
  let drawn = false;

  /** Show the layout; `save` writes it (only after the user's own edits, never on load or a sync from another tab). */
  const render = (save: boolean) => {
    const errs = [
      ...L.errors,
      ...(rectError ? [rectError] : []),
      ...L.blocks.flatMap((pb) => pb.errors.map((e) => FOLIO_UI.blockError(FOLIO_COPY.name(pb.index, pb.block.tab), e))),
    ];
    const err = $('err');
    err.textContent = errs.join(' ');
    err.classList.toggle('show', errs.length > 0);
    $<HTMLButtonElement>('dlPdf').disabled = $<HTMLButtonElement>('dlSvg').disabled = errs.length > 0 || L.blocks.length === 0;
    // A folio file holds what storage would: nothing with errors.
    $<HTMLButtonElement>('saveFile').disabled = errs.length > 0;

    const warn = $('warn');
    const warnings = L.errors.length ? [] : folioWarnings(L, page.unit);
    warn.replaceChildren(...warnings.map((w) => Object.assign(document.createElement('div'), { textContent: w })));
    warn.classList.toggle('show', warnings.length > 0);

    // Stats: page parts (numbers and fixed wording), then the selected block's own (trusted HTML, see BlockType.statsLines).
    const u = (mm: number) => fmtU(mm, page.unit);
    const parts = L.errors.length ? [] : [FOLIO_UI.stats(u(L.pw), u(L.ph), u(L.text.w), u(L.text.h))];
    if (L.snap && L.snap.grew > 0) parts.push(FOLIO_UI.grew(u(L.snap.grew)));
    const pb = placedOf(selected);
    // A block that places itself shows its stats in its place note instead (once).
    if (pb && !pb.place) parts.push(...blockStats(pb));
    $('stats').innerHTML = parts.join(' · ');

    // Margin errors: the layout may hold NaN, so keep the last valid preview (or none) beside the error.
    if (!L.errors.length) {
      $('paperBox').style.aspectRatio = `${L.pw} / ${L.ph}`;
      $('preview').innerHTML = folioPreviewSvg(folio, L, page, pb ? pb.index : null);
      drawn = true;
    } else if (!drawn) $('preview').replaceChildren();

    if (!save) return;
    savePagePrefs(page);
    if (!errs.length) saveFolio(folio);
  };

  /**
   * Apply a change: lay the folio out, then refresh the controls, the form and
   * the preview, and (`save`, the default: a user edit) save it. Loading and
   * syncing from another tab pass false, so opening the tab never rewrites
   * storage (a newer version's blocks, or ones over the cap, stay there).
   */
  function commit(save = true) {
    if (!selectedBlock()) selected = topId();
    L = folioLayout(folio, page, lookup);
    syncPage();
    syncMargins();
    syncList();
    syncSelected();
    render(save);
  }

  // ---------- edits ----------
  $('units')
    .querySelectorAll<HTMLButtonElement>('button')
    .forEach((b) =>
      on(b, 'click', () => {
        page.unit = b.dataset.v === 'in' ? 'in' : 'mm';
        commit();
      }),
    );
  on($('paper'), 'change', () => {
    page.paper = $<HTMLSelectElement>('paper').value as Paper;
    commit();
  });
  on($('orient'), 'change', () => {
    page.orient = $<HTMLSelectElement>('orient').value as OrientChoice;
    commit();
  });

  $('marginKind')
    .querySelectorAll<HTMLButtonElement>('button')
    .forEach((b) =>
      on(b, 'click', () => {
        const kind = b.dataset.v as MarginKind;
        if (kind === folio.margins.kind) return;
        // Custom starts from the margins as they are now; equal from the default.
        const now = marginsMm(folio.margins, L.pw, L.ph);
        const usable = Object.values(now).every((v) => Number.isFinite(v) && v >= 0);
        setMargins(
          kind === 'canon'
            ? { kind }
            : kind === 'equal'
              ? { kind, m: DEFAULT_MARGIN }
              : usable
                ? { kind, ...now }
                : { kind, top: DEFAULT_MARGIN, bottom: DEFAULT_MARGIN, inner: DEFAULT_MARGIN, outer: DEFAULT_MARGIN },
        );
        commit();
      }),
    );
  const typed = (f: string) => fromUnit(parseFloat($(f).value), page.unit);
  on($('m'), 'input', () => {
    if (folio.margins.kind !== 'equal') return;
    setMargins({ kind: 'equal', m: typed('m') });
    commit();
  });
  for (const f of CUSTOM_FIELDS)
    on($(f), 'input', () => {
      const m = folio.margins;
      if (m.kind !== 'custom') return;
      setMargins({ ...m, [f]: typed(f) });
      commit();
    });

  for (const f of RECT_FIELDS)
    on($(f), 'input', () => {
      const pb = placedOf(selected);
      if (!pb) return;
      const next = { ...shownRect(pb), [f]: typed(f) };
      if (!isRect(next)) {
        rectError = FOLIO_UI.badRect;
        commit();
        return;
      }
      rectError = '';
      // A 'textblock' rect is shown measured from the text block, so it becomes a numeric rect anchored there.
      update(pb.fb.id, pb.fb.rect === 'textblock' ? { rect: next, anchor: 'text' } : { rect: next });
      commitEdit(pb.fb.id);
    });
  on($('anchor'), 'change', () => {
    const pb = placedOf(selected);
    if (!pb) return;
    const anchor = $<HTMLSelectElement>('anchor').value as Anchor;
    // (The select is disabled for a 'textblock' rect, whose anchor is always 'text'.)
    // Keep the block where it is on the page: re-measure its rect from the new origin.
    const r = anchor === 'page' ? { ...pb.stored } : { ...pb.stored, x: pb.stored.x - L.text.x, y: pb.stored.y - L.text.y };
    update(pb.fb.id, isRect(r) ? { anchor, rect: r } : { anchor });
    commitEdit(pb.fb.id);
  });
  on($('fillText'), 'click', () => {
    if (!selected) return;
    rectError = '';
    update(selected, { rect: 'textblock', anchor: 'text' }); // a 'textblock' rect is always anchored to the text block
    commit();
  });
  /** Move the selected block one layer up (+1: drawn later) or down (−1). The selection follows it; a user edit, so it saves. */
  const move = (by: 1 | -1) => {
    const i = selectedIndex();
    const j = i + by;
    if (i < 0 || j < 0 || j >= folio.blocks.length) return;
    const blocks = [...folio.blocks];
    [blocks[i], blocks[j]] = [blocks[j]!, blocks[i]!];
    const before = placedOf(selected);
    folio = { ...folio, blocks };
    commit(); // lays out again: which block snaps the text block (the first in draw order) may change
    const after = placedOf(selected);
    // The list entry changed name and place: say so (the focus stays on the move button, so nothing else would).
    if (before && after)
      say(
        FOLIO_UI.moved(
          FOLIO_COPY.name(before.index, before.block.tab),
          by === 1 ? 'up' : 'down',
          FOLIO_COPY.name(after.index, after.block.tab),
          folio.blocks.length - j,
          folio.blocks.length,
        ),
      );
    // At an end the pressed button disables itself: keep keyboard focus on the other one rather than losing it.
    const [pressedBtn, other] = by === 1 ? [$<HTMLButtonElement>('moveUp'), $<HTMLButtonElement>('moveDown')] : [$<HTMLButtonElement>('moveDown'), $<HTMLButtonElement>('moveUp')];
    if (pressedBtn.disabled && document.activeElement !== other) other.focus();
  };
  on($('moveUp'), 'click', () => move(1));
  on($('moveDown'), 'click', () => move(-1));
  on($('remove'), 'click', () => {
    const i = selectedIndex();
    const gone = placedOf(selected);
    if (i < 0 || !gone) return;
    folio = { ...folio, blocks: folio.blocks.filter((_, j) => j !== i) };
    // The next one down the list on screen (the layer below), else the one above (the list is top layer first).
    select((folio.blocks[i - 1] ?? folio.blocks[i])?.id ?? null, true);
    // The Delete button may be gone (no blocks left) and the entry is: focus the newly selected entry, else an add button.
    focusSelectedEntry();
    // Names count from the bottom, so the blocks below were renumbered: name the one now selected too.
    const now = placedOf(selected);
    say(FOLIO_UI.deleted(FOLIO_COPY.name(gone.index, gone.block.tab), now ? FOLIO_COPY.name(now.index, now.block.tab) : null, folio.blocks.length));
  });

  // Another browser tab changed the shared page settings or the folio.
  window.addEventListener(
    'storage',
    (e) => {
      if (e.key === null || e.key === PAGE_STORAGE_KEY) Object.assign(page, loadPagePrefs(seeds));
      if (e.key === null || e.key === FOLIO_STORAGE_KEY) {
        const at = selectedIndex();
        load();
        // Keep the same place in the list when it is still there; else (nothing selected, or past the end) the top layer.
        selected = at >= 0 ? (folio.blocks[at]?.id ?? topId()) : topId();
        mounted = null; // ids are new: remount the form
      }
      if (e.key === null || e.key === PAGE_STORAGE_KEY || e.key === FOLIO_STORAGE_KEY) commit(false);
    },
    { signal },
  );

  // ---------- downloads ----------
  const filename = (ext: string) => FOLIO_UI.filename(page.paper, folio.blocks.length, ext);
  on($('dlPdf'), 'click', () => {
    void downloadPdf(filename('pdf'), (JsPDF) => folioPdf(folio, L, page, (opts) => new JsPDF(opts)), signal, say);
  });
  on($('dlSvg'), 'click', () => {
    const name = filename('svg');
    downloadFile(name, folioSvg(folio, L, page, 'file'), 'image/svg+xml');
    say(COPY.saved(name));
  });

  // ---------- folio files ----------
  on($('saveFile'), 'click', () => {
    const name = filename('json');
    downloadFile(name, serializeFolio(folio), 'application/json');
    say(COPY.saved(name));
  });
  const input = $('fileInput');
  on($('openFile'), 'click', () => input.click());
  on(input, 'change', () => {
    const file = input.files?.[0];
    input.value = ''; // the same file can be opened again
    if (!file) return;
    void openFile(file);
  });
  /**
   * Replace the folio with a file's, through the same parse as storage. Too
   * big (checked before reading), unreadable, not JSON or not a folio: a
   * note, and nothing changes. Otherwise it is a user edit (saved). Notes go
   * out as text only.
   */
  async function openFile(file: File) {
    const problems = FOLIO_UI.fileProblems;
    if (folioFileTooBig(file.size)) return say(problems.tooBig(MAX_FOLIO_FILE_BYTES / 1024));
    let text: string;
    try {
      text = await file.text();
    } catch {
      if (!signal.aborted) say(problems.unreadable);
      return;
    }
    if (signal.aborted) return; // the user switched tabs while it was read
    const read = readFolioFile(text, lookup);
    if (!read.ok) return say(read.problem === 'tooBig' ? problems.tooBig(MAX_FOLIO_FILE_BYTES / 1024) : problems[read.problem]);
    // Owner decision: a folio with blocks is only replaced after asking (a refused file never asks; cancel changes nothing).
    if (folio.blocks.length && !window.confirm(FOLIO_UI.confirmReplace(folio.blocks.length, file.name))) return;
    folio = read.folio;
    seq = folio.blocks.length; // ids are b1…bn again
    selected = topId();
    rectError = '';
    reshowRect = true;
    mounted = null; // ids are new: remount the form
    commit();
    say([FOLIO_UI.opened(file.name), ...read.notes].join(' '));
  }

  commit(false); // loading only: nothing is written until the user edits
  say(notes.join(' '));
  return () => {
    off.abort();
    formBox.replaceChildren();
    say('');
  };
}
