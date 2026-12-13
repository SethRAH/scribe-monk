# Scribe Monk

A static site of printable guides for scribes (calligraphy / illumination).
Three tools so far, on tabs: the **Celtic plait grid**, ported from a
single-file Claude-artifact prototype (`prototype/Celtic Plait Grid.html`),
**ruling lines** for lettering, and the **letter box** (an initial's space); plus the **Folio** tab.
Live at https://sethrah.github.io/scribe-monk/. Next goal: a "folio page"
that places several blocks (plaits, then ruling lines for lettering) on one
page — see `dev-log/`.

## Stack

- **Vite + TypeScript**, vanilla DOM, no framework.
- **Vitest** for tests (Node environment).
- **jsPDF** from npm, **lazily imported** (`await import('jspdf')` in
  `downloadPdf`, `src/ui/download.ts`, used by the tool page and the folio) only when the user clicks Download PDF. Keep it out
  of the initial bundle.
- Node 24 (`.nvmrc`, which CI reads; `engines` allows `^22.12 || ^24 || >=26`,
  Vitest's range; keep `engines.node` in step with Vitest's when upgrading it).
  Package manager: npm.
- Strict TypeScript, including `noUncheckedIndexedAccess`.

## Commands

- `npm run dev` — dev server. `npm run dev:host` — expose on the LAN.
- `npm test` / `npm run test:watch` — tests.
- `npm run test:e2e` — Playwright smoke test (`e2e/`) against a production build.
- `npm run typecheck` — `tsc --noEmit`.
- `npm run build` — typecheck + production build to `dist/`.
- `npm run preview` — serve `dist/`.
- `npm run fixtures` — regenerate parity fixtures from the prototype (rarely; see Tests).

## Architecture

All geometry is in **millimetres**; inches are a display unit only (`src/core/units.ts`).

- **`src/core/`** — pure logic. **No DOM, no storage, no jsPDF.** Runs in plain Node.
  - `plait.ts` — `PlaitParams` → `maxCord`, `gridSize`, `buildGaps`, `plaitShapes`.
  - `geom.ts` — points/polygons, `clipRect` (Sutherland–Hodgman), `clipSegmentT` (Liang–Barsky, the one
    segment clipper), area, and the shared tolerance `EPS` (1e-9 mm).
  - `block.ts` — the `BlockType` contract every block implements.
  - `page.ts` — paper presets, margins, `PageSettings` (unit, paper, orient, fit), `layout()` (orientation, too-big, scale-to-fit),
    `fillPage` / `fillBox` (a fill block's page: auto = portrait, never scaled).
  - `record.ts` — the saved record: `{ v: 1, ...page settings, ...block params }`, key `scribe-monk:<type>:v1`;
    the shared page settings `scribe-monk:page:v1` (`resolvePagePrefs`, `serializePagePrefs`).
  - `route.ts` — hash routes `#/<type>` (`routeFor`: anything else → the first tool).
  - `checks.ts` — small type guards (`isBool`, `isOneOf`) shared by the parsers.
  - `decorations.ts` — caption + true-size check bar, drawn in page mm, never scaled.
  - `plait-params.ts` — `PlaitBlockParams`, defaults, parse (with old-save migration), validation.
  - `sizing.ts` — `resolveSettings`: the one place that turns what the user edits
    (tile size *or* area, counts, cord thickness *or* cord ratio) into the resolved
    `tw`/`th`/`cols`/`rows`/`cord`. Also `setSizeBy`, `setCordMode`, `fillPrintable`.
    The UI resolves after every edit and everything downstream reads resolved
    values; don't duplicate sizing math elsewhere.
  - `copy.ts` — page wording the code builds; `plait-copy.ts` — the plait's (errors, warnings, stats, notes).
    Static labels are in `index.html`; plait caption/filename in `src/blocks/plait.ts`.
  - `ruling.ts` — ruling geometry: `rulingLines(p, box, fit)` → `{ lines: {asc, waist, base, desc}[], pitch }`
    (also for the composer and initial box), ladder box, slant lines (clipped, at most `MAX_SLANT_LINES`), `rulingShapes(p, box, fit)`.
    `fit`: `'extenders'` (default; the ruling page: whole lines inside the box) or `'textblock'` (the folio:
    line 1's waistline at the top, last baseline inside, ascenders/descenders hang outside).
  - `ruling-params.ts` — `RulingParams`, defaults, presets, parse, validate.
  - `initial.ts` — the letter box's geometry: `letterBox(p, lines, x0, nib)` (outline, the rect it takes = outline
    grown by `EDGE_PAD` (10·EPS) plus the gap, lines spanned, clamping), `ownPage` / `initialShapes` (its tab:
    start + k + 1 lines, extenders fit, lines starting at `hang`, cut under the box and gap). `initial-params.ts`
    (params, parse, validate; its own nib and heights use the ruling's ranges), `initial-copy.ts` (all its wording).
  - `ruling-copy.ts` — **all** the ruling's wording, form labels included (the form fills
    `data-l` slots in `template#form-ruling` from it).
  - `draw.ts` — the drawing IR (below), transforms, `shapesBounds` (ink extent).
  - `hide.ts` — folio layers as pure geometry: `CoverRect`, `Hidden`, `cutShapes` (cuts straight
    path segments at covers' edges, keeps dash phase along each subpath, drops text inside a cover;
    curves kept whole; null when nothing is cut).
  - `folio.ts` — the folio (one page, several blocks; generic, names no block): `Folio`/`FolioBlock`
    types, margins (`canon` default, `equal`, `custom`) and the text block, `folioLayout` (places
    blocks, snaps the text block), `folioWarnings`, `folioCaption`, `parseFolio`/`serializeFolio`, `readFolioFile` (folio files).
    `folio-copy.ts` — its wording. See Blocks, "Folio".
- **`src/blocks/`** — block implementations (`plait.ts`, `ruling.ts`, `initial.ts`: the letter box), pure like `core/`.
- **`src/render/`** — backends that consume the IR: `svg.ts`, `pdf.ts` (written
  against a `PdfSink` subset of jsPDF, so tests can pass a recorder), and
  `block-output.ts`, which composes any block + decorations into SVG / PDF output;
  `folio-output.ts` — `folioSvg` / `folioPdf`: a folio as one page (blocks, then one footer);
  `folioPreviewSvg` adds the preview-only outlines (`folioOutlines`).
- **`src/ui/`** — the only layer that touches the DOM: `tool-page.ts` (generic page, `mountToolPage`
  → unmount), `folio-page.ts` (the Folio tab, `mountFolioPage`), `router.ts` (tabs + hashchange,
  shells, `tool(block, form)`), `tools.ts` (the block list — the one place that names every
  block; `TOOLS`, `TABS`), `block-form.ts` (form contract, `Placeable`), `plait-form.ts` /
  `ruling-form.ts` / `initial-form.ts` (from `template#form-<type>`), `storage.ts` (localStorage), `download.ts`
  (Blob + `<a download>`, `downloadPdf`). Entry: `src/main.ts`.
  Generic modules must not name a block (`tests/block.test.ts` checks).

### Blocks

A **block** is one kind of drawing a page can place (the plait, ruling lines and
the letter box). The page around it — unit, paper, orientation,
scale to fit, preview, stats/errors/warnings, caption + check bar, downloads,
saving — is generic and knows no block by name.

**The contract** — `BlockType<P>` in `src/core/block.ts`, a union of
`IntrinsicBlock<P>` (the plait, `src/blocks/plait.ts`) and `FillBlock<P>` (the
ruling, `src/blocks/ruling.ts`). All lengths mm. Pure: no DOM, no storage, no
page. Every method except `parse`/`resolve` takes *resolved* params.

- `type` — id, the storage key part (`scribe-monk:<type>:v1`) and the route
  (`#/<type>`). `tab` — the tab label. `title`, `blurb`, `hint` — page heading,
  the line under it, the sentence added to the printing hint (`#toolTitle`,
  `#toolBlurb`, `#toolHint`).
- `sizing` — `'intrinsic'`: sizes itself (`size(p)`), and has `tooBig`.
  `'fill'`: takes the box it is given. On its own page that is the printable
  area under `fillPage` (auto orientation = portrait, scale to fit ignored —
  the page disables the checkbox), top-aligned; the folio composer will pass
  its own box. A fill block never sees paper or orientation, only the box.
- `recordOrder?` — key order of the saved record, page keys included. Only for
  byte-identical re-saves of an existing format (the plait's pre-block order);
  a new block leaves it out (default: page keys, then params' own order).
- `defaults()`; `parse(raw)` — field by field with migration, **never throws**,
  falls back to defaults; `resolve(p)` — fill in derived values (plait:
  `resolveSettings`); `validate(p, unit)` — error strings, `[]` when drawable.
- `shapes(p, box)` → `Shape[]` in local mm, origin top-left, inside `[0, box]`,
  no page knowledge. `box` is the block's box: `size(p)` for intrinsic, the
  given box for fill (`blockLayout` → `layoutBox(L)`).
- `caption(p, unit, box)` — short; the page appends any `SCALED TO …` note
  (`footerCaption` in `decorations.ts`). `filename(p, unit, ext)`.
- `statsLines(p, box, unit)` — the block's stats parts (`box` as for `shapes`);
  set as innerHTML, so **trusted HTML from numbers and fixed wording only,
  never user text**. The page appends its own part. Intrinsic only:
  `tooBig(p, avail, unit)` — the warning when too big for `avail` (the printable
  area) and not scaled to fit.
- `inFolio?` — what the block does differently when placed in a folio, each
  member optional: `shapes(p, box)` (may reach outside the box, e.g. the
  ruling's extenders), `statsLines`, and for fill blocks `snapHeight(p, box)`
  (the height it really uses; a block filling the text block snaps it), and
  `hide(p, box, covers, shapes)` → `{ shapes, all }` or null (layers: the drawing with
  what lies under the upper blocks' covers removed, box mm, no clip paths; null when
  nothing is hidden, so the folio keeps its shapes without rebuilding or comparing;
  `all` = nothing left visible); `guides(p, box)` → `Guides` `{ lines: {asc, waist, base, desc}[], x0, x1, nib,
  lineStyle }` | null (lower side: lines another block can be sized to; the ruling's text-block lines); `place(p,
  stored, guides | null)` → `{ rect, params, warnings? }` (upper side, page mm: the letter box sizes itself to the
  lines; null guides → `stored`; warnings in its own words, the folio adds its name; `free: true` = free by its
own choice, no placing warnings), `defaultRect(p, text)` (blocks with `place`: a new block's rect, text-anchored,
never 'textblock'). The
  ruling's: text-block fit, no nib ladder, snap to the last baseline, lines cut at
  the covers (`cutShapes`). The plait's `hide`: whole tiles (`plaitHide`,
  `HIDE_MIN_OVERLAP` 0.5 mm in both directions, in `core/plait.ts`). Only the
  folio calls it, never by block name; single-block pages never do (tested).

**Page settings vs block params.** `PageSettings` (`core/page.ts`: `unit`,
`paper`, `orient`, `fit`; `PAGE_KEYS`, `PAGE_DEFAULTS`) belong to the page; all
else (plait: sizing, cord, shade/outline/tiles — `PlaitBlockParams`) is the
block's `P`. On disk it is still **one flat object** under the same key — for the
plait `scribe-monk:plait:v1`, same JSON shape as before blocks. `parseRecord`
(`core/record.ts`) splits on load: page fields checked there, the rest through
`block.parse` then `block.resolve`; anything not a v1 object gives defaults.
`serializeRecord` / `joinRecord` join `{ v: 1, ...page, ...params }` in
`recordOrder`. `ui/storage.ts` (`loadRecord` / `saveRecord`, `loadPagePrefs` /
`savePagePrefs`) is the only localStorage access.

**Shared page settings.** Unit, paper, orientation and fit are shared by all
tools under `scribe-monk:page:v1` (`{ v, unit, paper, orient, fit }`). Once that
key exists it wins; until then it is seeded from the first tool record (tool
order, so the plait's) that is a v1 object, else the defaults. Each tool still
writes the page fields into its own record when *it* saves (so older code reading
`scribe-monk:plait:v1` still finds them); a tool never writes another tool's key.
Once `page:v1` exists it is the **only** source read: the page fields in a record
are a rollback mirror and are never read back. When a *fill* block's `shapes` come
out empty (ruling: no line fits), the page disables both downloads (intrinsic blocks: unchanged). The page listens for the
`storage` event, so other browser tabs follow (both the shared key and the
tool's own record).

**Generic page and output.** `src/ui/tool-page.ts` — `startToolPage(block, form)`:
loads the record, owns the shell ids (units, `paper`, `orient`, `fit`, `stats`,
`err`, `warn`, `dlPdf`/`dlSvg`, `preview`), mounts the block's form into
`#blockForm`, and on every change resolves → validates → syncs the form →
renders preview/stats/warnings → saves. `src/render/block-output.ts` —
`blockLayout`, `blockSvg`, `blockPdf` for any block (keeps `SVG_PAD` 0.25, the
white backing rect, and PDF order: shapes, then caption + check bar). These two,
plus `block.ts`, `record.ts`, `page.ts`, `copy.ts`, `decorations.ts`,
`block-form.ts`, `storage.ts`, must not mention the plait, cords or tiles:
`tests/block.test.ts`, "generic page modules … never names the plait". Put
block-specific behaviour behind a `BlockType` member instead.

**Forms.** `src/ui/block-form.ts`: `BlockForm<P>.mount(container, host)` →
`FormView<P>` with `sync(p, ctx)`. The host gives `get()`, `set(next)` (the page
resolves and re-renders, which calls `sync`) and `context()` → `FormContext`
`{ unit, avail(content: Box): Box, place: 'page' | 'folio' }` (`place` is for wording only:
the plait's fill button reads `PLAIT_COPY.fillArea[place]`); `sync` also gets `valid`. The plait's form
(`ui/plait-form.ts`) clones `<template id="form-plait">` from `index.html` into
its container and finds fields by `container.querySelector('[data-f="…"]')` —
**no ids inside a block form**, so several can share a page (the folio). `avail`
is supplied by the page (`printableBox(page, content)`, which applies the auto
orientation rule); block code never reads paper or orientation —
`tests/block.test.ts`, "plait block code … never reads paper or orientation (the
page supplies avail)" (no `.paper`, `.orient`, `printableArea`, `printableBox`).

**Folio** (`core/folio.ts`, `render/folio-output.ts`; plan-bot
`scribe-monk-folio-composer.md`; UI: `ui/folio-page.ts`, below). A `Folio` is
`{ margins, blocks: FolioBlock[] }`; each block is `{ id, type, anchor, rect, params }`
with `rect: 'textblock' | {x, y, w, h}` (mm; 'textblock' follows margin changes) and
`anchor: 'text' | 'page'` (what a numeric rect is relative to; a 'textblock' rect is always
'text', which `parseFolio` enforces). The sheet is the page
settings' paper and orientation (auto = portrait, never scaled). Margins: canon (Van
de Graaf: top/inner = h/9, w/9; bottom/outer = 2h/9, 2w/9; a single sheet is a recto,
inner = left), equal or custom; the bottom margin must be at least `MARGIN + FOOTER`
(errors). The first fill block with `inFolio.snapHeight` whose rect is 'textblock',
is valid and has a usable height moves the text block's bottom up to its last
baseline (bottom margin grows). **Placing** (plan-bot `scribe-monk-letter-box.md`): `folioLayout` runs rects →
placing (bottom to top; a block with `place` gets the `guides` of the nearest block below with no errors and at
least one line whose rect overlaps its stored rect; no link is stored) → box, x/y, shapes, ink → layers.
`PlacedBlock.rect` is the placed rect, `PlacedBlock.stored` the user's (the folio page's fields and anchor change
use `stored`; the preview outline and `avail` use `rect`); `PlacedBlock.place` says what it follows (`follows`,
`unusable`, `unfit`, `warnings`); a placed rect failing `isRect` makes it free at `stored`. Rects are bounded (`isRect`: position within
±`RECT_LIMIT`, size in (0, `RECT_LIMIT`], the largest paper side), and
`slantLines` caps at `MAX_SLANT_LINES`, so a loaded file can't hang the tab. A fill
block draws into its rect; an intrinsic block keeps its own size, centred across its
rect, at its top (its form's `avail` will be the rect). **Layers** (plan-bot
`scribe-monk-folio-layers.md`): list order is draw order, the last on top. Each block
without errors has a **cover**, `union(rect, ink after its own hiding)`; `folioLayout`
goes from the top down, hands each lower block the covers above it that reach its
rect ∪ ink (moved into its box mm, not cut to it) through `inFolio.hide`, then adds
its cover (`PlacedBlock.cover`, `hidden`). A block without `hide` is drawn
whole. Storage and draw order are unchanged; with nothing hidden the output is
byte-identical (`tests/fixtures/folio-output-main.json`, from main's code). Placement
problems are **warnings**, measured on rect ∪ ink (after hiding): larger than its rect,
off the page, within `NEAR_EDGE` (5 mm) of the edge, into the footer, completely hidden
by the blocks above, overlapping (only when the lower block has no `hide`), more than
one block snapping; placing: under a block with lines ("move it above", instead of overlap), not over one, the one
there unusable, unfit, its own warnings, a block between it and its lines covering them. Output: blocks in list order, then one caption ("Folio · paper · margins ·
n blocks") + check bar; no clip paths (hiding is geometry). `parseFolio(raw, lookup)` never throws, drops
unknown types (with a note), caps at `MAX_BLOCKS` (30), regenerates ids, parses each
block's params with its own `parse`.

**Folio tab** (`ui/folio-page.ts`, `#/folio`). Its own shell:
`index.html` elements marked `data-shell="folio"`, fields found by `data-fo` inside them
(no ids; never the tool page's ids, never the block forms' `data-f`), labels (`data-l`)
from `FOLIO_UI` in `core/folio-copy.ts`. Shared page settings (unit, paper,
orientation; no scale to fit). Margins (canon / equal / custom), the block list (shown **top layer first**, a reversed view
of storage and draw order; a `<ul>` named `FOLIO_UI.listName`, the selected entry `aria-current="true"` (not `aria-pressed`); moves and deletes announced in the status line, the one live region; add any `Placeable`, select, delete, **Move up a layer / Move down a layer** (`moveUp` /
`moveDown`, up = a higher layer, drawn later; each disabled at its end; the selection follows; a move
is a user edit, saved, and the layout re-evaluates the snap); loading or opening a file selects the
top layer; deleting selects the next one down the list, else the one above; new blocks fill the text
block with the block's defaults, except a block with `place`: its `defaultRect`, and Fill text block is off
(the reason, `FOLIO_UI.noFillText`, in `fillTextNote`, linked by `aria-describedby` to an id generated only while it shows);
the `placeNote` says "Follows <name>" / "Free" plus its folio stats, read-only; an edit of the block (form, Free, rect,
anchor) that changes it is announced in the status line, `FOLIO_UI.placeNow`),
the selected block's anchor and rect (`x, y, w, h` in the page unit, relative to the
anchor; checked with `isRect`, a bad rect is an error and not applied, cleared once the fields show the folio's rect again; "Fill text block"
sets `'textblock'`; changing the anchor keeps the block in place), then that block's own
form, mounted with `avail` = its rect (so the plait's fill button fills the rect). One
form mounted at a time. Preview: `folioPreviewSvg` (outlines + labels); downloads:
`folioSvg` / `folioPdf`, disabled on any error or with no blocks. Saved to
`scribe-monk:folio:v1` (`serializeFolio`, loaded through `parseFolio`) after a user edit
when there are no errors, never on load, selection or a sync from another tab (so
opening the tab never drops a newer version's blocks from storage); follows other
browser tabs (`storage` event). With margin errors the last valid preview stays.
**Folio files:** "Save folio file" downloads `serializeFolio` JSON (the same bytes as
storage; disabled on errors). "Open folio file" (a hidden `input[type=file]`) refuses a
file over `MAX_FOLIO_FILE_BYTES` (256 KB) *before reading* (`folioFileTooBig(file.size)`),
then `readFolioFile(text, lookup)`: not JSON / not a v1 object → a problem and **nothing
changes**; otherwise `parseFolio` (same path as storage: field by field, `MAX_BLOCKS`,
ids regenerated). If the current folio has blocks, `window.confirm(FOLIO_UI.confirmReplace(n, name))`
asks first (after validation, so a refused file never asks; cancel changes nothing; an empty
folio never asks). An opened file is a user edit (replaces the folio, saved). Notes
(unknown or over-cap blocks, settings reset — `parseFolio` counts present-but-unusable
margins/rects/anchors as one note — and file problems) go to the status line as
`textContent` only. The file carries no page settings. Generic: names no block.

**Tools and routes.** `src/ui/tools.ts` lists each block with its form
(`placeable(block, form)`) in tab order; `TOOLS` are their single-block tabs (and the
seeds of the shared page settings), `TABS` adds the folio. The first is the default
route. Each tab names a shell (`data-shell` in `index.html`: `tool` for every
single-block page, `folio`); the router shows the current tab's and hides the others.
`ui/router.ts` builds the tabs (`<a href="#/type">`,
`aria-current="page"` on the active one) into `nav#tools` and, on `hashchange`,
unmounts the current page (an `AbortController` drops every listener, the form is
removed) and mounts the new one, which re-reads storage. No other in-page `#`
anchors: the hash is the route.

#### How to add a block

1. `src/blocks/<type>.ts` — export a `BlockType<P>`. Keep params/parse/validate
   in `src/core/<type>-params.ts` and pure geometry in `src/core/`.
2. Wording: the block's strings in `src/core/<type>-copy.ts` (as `plait-copy.ts`);
   `core/copy.ts` is page wording only.
3. Form: `src/ui/<type>-form.ts` implementing `BlockForm<P>`, plus
   `<template id="form-<type>">` in `index.html` with `data-f` fields, no ids.
   Use `host.context().avail` for anything that depends on the page.
4. Wire it up: add `tool(block, form)` to `src/ui/tools.ts` (tab order).
5. Pick `sizing`: `intrinsic` (implement `size`, `tooBig`) or `fill` (draw into
   the box you are given). Don't special-case a block in the generic page.
6. Tests: a contract suite like "plait block contract" in `tests/block.test.ts`
   (defaults validate clean and resolve to themselves, `parse` of garbage gives
   defaults, parse round-trip, shapes inside `[0, size]`, caption/filename);
   add the block's files to the "never reads paper or orientation" list and its
   names to the generic-modules check. Golden parity fixtures are the plait's
   only — don't touch them.
7. Storage: key comes from `type` (`scribe-monk:<type>:v1`); no `recordOrder`
   needed. A breaking change later needs a new version, as below.
8. `README.md` (what it's for, how to print) and a `dev-log/` entry; update
   this file's module list.

### Drawing IR (`src/core/draw.ts`)

Generators return `Shape[]` in their own local mm space:

- `PathShape` — segments `M` / `L` / `C` / `Z` plus a style (fill, stroke, width, dash, join).
- `TextShape` — baseline point, text, size in pt, colour.

Renderers take `Shape[]` plus an affine `Transform` and apply it to the **points**
in JS, so stroke widths, dashes and font sizes stay in page mm at any scale (and
under rotation, with no jsPDF matrix). This is the seam for the folio: a page is
"for each block: generator → transform → backend". Add new block types as new
generators; don't add shape kinds without a reason.

## Tests

- `tests/parity.test.ts` — compares our output with
  `tests/fixtures/prototype-golden.json`: gap vertices within 1e-9 in the same
  order, page layout, byte-identical SVG gap paths, and the same PDF primitives,
  styles and text (`tests/normalize.ts` puts both into a neutral form).
- `tests/properties.test.ts` — seeded property tests (gaps inside the grid, clear
  of cords, none when cord ≥ max, mm↔in round trip).
- `tests/sizing.test.ts` — resolver, mode switches, proportional cord, old-save migration.
- `tests/block.test.ts` — saved-record re-save vs main (`fixtures/storage-resave.json`), plait contract, generic modules block-free.
- `tests/ruling.test.ts` — ruling geometry (exact positions, floor fit, inside the box, toggles never move baselines,
  slant clipping, ladder), params/presets, ruling contract, fill layout (auto = portrait, fit ignored, top-aligned).
- `tests/folio.test.ts` — folio margins/text block, ruling text-block fit and snapping, placing, warnings,
  `parseFolio`, output cross-checked against the single-block PDF; folio modules name no block.
- `tests/folio-layers.test.ts` — layers: byte-identity with main where nothing is hidden, `cutShapes`
  (cut ends, edges kept, dash phase, curves, text), plait tiles (0.49 / 0.51 mm, no ink in a hidden tile,
  gaps of visible tiles unchanged, corner pieces, border rings), ruling cuts, covers incl. ink, order swap, warnings.
- `tests/initial.test.ts` — the letter box: contract, hostile params, its own page (exact cut shapes), following a
  ruling (waist/asc, base/desc, within 10·EPS; width, hang, gap in the ruling's nibs), no lines on its edges, dash
  phase, free fallback and every placing warning, margin change / snap keep it still, re-save byte-identical.
- `tests/page-prefs.test.ts` — shared page settings: seeding from old plait saves (whole re-save corpus), shared key wins,
  plait mirrors it on its saves only, routes.
- `tests/plait-settings.ts` — helper: the pre-block whole-record API (`Settings`, `parseSettings`, `plaitSvg`, …) as thin joins over the new modules.
- `e2e/smoke.spec.ts` — Playwright: the plait page (load, edits, reload, old saves, downloads).
  `e2e/ruling.spec.ts` — tabs, the ruling page, presets, per-tool settings, shared unit/paper, two-tab sync.
  `e2e/folio.spec.ts` — the Folio tab: shells, add/select/delete, rect and anchor, margins, a form filling its rect, downloads, reload.
  `e2e/folio-file.spec.ts` — save a folio file, open it in a fresh browser (same preview and storage); oversize / not-JSON files change nothing.
  `e2e/letter-box.spec.ts` — the Letter box tab (no fit, sync) and in the folio (owner's example, hanging box,
  Follows note after reorder/delete, Free, anchor change keeps the stored rect).
  `e2e/folio-layers.spec.ts` — layers in the UI: the owner's example (page-filling plait under an offset ruling, then
  reordered) checked in the SVG download, list order, Move up a layer / Move down a layer at the ends, selection following, snap, reload.
- `tests/layout.test.ts`, `tests/settings.test.ts`, `tests/draw.test.ts` — layout
  math, settings validation, the IR/transform seam.

**Golden fixtures** were generated once by `scripts/gen-fixtures.mjs`, which lifts
the prototype's own script out of the HTML and runs it. The prototype is the
reference: **never regenerate fixtures from the new code, and never regenerate them
to make a failing parity test pass.** Rerun `npm run fixtures` only when the list
of configs in that script changes; existing cases should come out identical, so
check the diff. An intended behaviour change is a deliberate, reviewed change to
the test, not a fixture refresh.

## Saved settings

Keys: **`scribe-monk:plait:v1`**, **`scribe-monk:ruling:v1`**, **`scribe-monk:initial:v1`**, **`scribe-monk:folio:v1`**
(the Folio tab, `serializeFolio` JSON), and the shared **`scribe-monk:page:v1`** (see Blocks, "Shared page settings"). Namespaced because the
`sethrah.github.io` origin is shared with other projects. `parseRecord` / `parsePlaitParams` validate
field by field and fall back to defaults for anything invalid (split/join: see Blocks). The sizing fields
(`sizeBy`, `areaW`, `areaH`, `squareLock`, `cordMode`, `cordRatio`) were added to v1
later: when missing they are derived from the saved drawing (area = tile × count,
ratio = cord ÷ maxCord, proportional unless that ratio is > 98%), so old saves draw
exactly as before; `tests/parity.test.ts` loads the goldens this way. A breaking schema
change needs a new key/version, not a silent reinterpretation of v1.

## CI and deploy

- `.github/workflows/ci.yml` — every pull request and push to `main`: `npm ci`,
  `npm audit --audit-level=high`, `npm test`, `npm run build`, Playwright smoke (`npm run test:e2e`).
- `.github/workflows/deploy.yml` — push to `main` (or a manual run): test, build,
  publish `dist/` to GitHub Pages via `actions/deploy-pages`. Least-privilege
  permissions; only the deploy job can write to Pages.
- `.github/dependabot.yml` — weekly npm and GitHub Actions updates; minor +
  patch grouped into one PR per ecosystem, majors as separate PRs.
- Vite `base` is `/scribe-monk/` (override with `BASE_PATH`).

## Docs

- `README.md` — what it is, how to print (100% / Actual size), dev commands.
- `dev-log/` — dated decision log, one file per entry (see `dev-log/README.md`).
- `docs/` — design notes and reference, not implemented (index: `docs/README.md`).
  `knotwork-thread-count.md`: thread counting for breaks / missing tiles; before
  implementing, check its break mapping (along ↔ contract, across ↔ delete) against
  the rendering.
- `prototype/` — kept as the parity reference for now; to be removed in a
  follow-up once parity is signed off. Don't edit it.
