# Scribe Monk

A static site of printable guides for scribes (calligraphy / illumination).
The first and only tool so far is the **Celtic plait grid**, ported from a
single-file Claude-artifact prototype (`prototype/Celtic Plait Grid.html`).
Live at https://sethrah.github.io/scribe-monk/. Next goal: a "folio page"
that places several blocks (plaits, then ruling lines for lettering) on one
page — see `dev-log/`.

## Stack

- **Vite + TypeScript**, vanilla DOM, no framework.
- **Vitest** for tests (Node environment).
- **jsPDF** from npm, **lazily imported** (`await import('jspdf')` in
  `src/ui/tool-page.ts`) only when the user clicks Download PDF. Keep it out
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
  - `geom.ts` — points/polygons, `clipRect` (Sutherland–Hodgman), area.
  - `block.ts` — the `BlockType` contract every block implements.
  - `page.ts` — paper presets, margins, `PageSettings` (unit, paper, orient, fit), `layout()` (orientation, too-big, scale-to-fit).
  - `record.ts` — the saved record: `{ v: 1, ...page settings, ...block params }`, key `scribe-monk:<type>:v1`.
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
  - `draw.ts` — the drawing IR (below) and transforms.
- **`src/blocks/`** — block implementations (`plait.ts`), pure like `core/`.
- **`src/render/`** — backends that consume the IR: `svg.ts`, `pdf.ts` (written
  against a `PdfSink` subset of jsPDF, so tests can pass a recorder), and
  `block-output.ts`, which composes any block + decorations into SVG / PDF output.
- **`src/ui/`** — the only layer that touches the DOM: `tool-page.ts` (generic page),
  `block-form.ts` (form contract), `plait-form.ts` (plait fields, from `template#form-plait`),
  `storage.ts` (localStorage), `download.ts` (Blob + `<a download>`). Entry: `src/main.ts`.
  Generic modules must not name a block (`tests/block.test.ts` checks).

### Blocks

A **block** is one kind of drawing a page can place (the plait now; ruling lines
and an initial-letter box next). The page around it — unit, paper, orientation,
scale to fit, preview, stats/errors/warnings, caption + check bar, downloads,
saving — is generic and knows no block by name.

**The contract** — `BlockType<P>` in `src/core/block.ts`; the plait's is
`src/blocks/plait.ts`. All lengths mm. Pure: no DOM, no storage, no page. Every
method except `parse`/`resolve` takes *resolved* params.

- `type` — id, and the storage key part (`scribe-monk:<type>:v1`). `title`,
  `blurb`, `hint` — page heading, the line under it, the sentence added to the
  printing hint (`#toolTitle`, `#toolBlurb`, `#toolHint`).
- `sizing: 'intrinsic' | 'fill'` — size from own params, or takes the box it is
  given. Declared only; the tool page handles intrinsic blocks only.
- `recordOrder?` — key order of the saved record, page keys included. Only for
  byte-identical re-saves of an existing format (the plait's pre-block order);
  a new block leaves it out (default: page keys, then params' own order).
- `defaults()`; `parse(raw)` — field by field with migration, **never throws**,
  falls back to defaults; `resolve(p)` — fill in derived values (plait:
  `resolveSettings`); `validate(p, unit)` — error strings, `[]` when drawable.
- `size(p)` → `Box`; `shapes(p)` → `Shape[]` in local mm, origin top-left,
  inside `[0, size]`, no page knowledge.
- `caption(p, unit)` — short; the page appends any `SCALED TO …` note
  (`footerCaption` in `decorations.ts`). `filename(p, unit, ext)`.
- `statsLines(p, layout, unit)` — the block's stats parts (may contain `<b>`);
  the page appends its own. `tooBig(p, availW, availH, unit)` — the warning when
  too big and not scaled to fit.

**Page settings vs block params.** `PageSettings` (`core/page.ts`: `unit`,
`paper`, `orient`, `fit`; `PAGE_KEYS`, `PAGE_DEFAULTS`) belong to the page; all
else (plait: sizing, cord, shade/outline/tiles — `PlaitBlockParams`) is the
block's `P`. On disk it is still **one flat object** under the same key — for the
plait `scribe-monk:plait:v1`, same JSON shape as before blocks. `parseRecord`
(`core/record.ts`) splits on load: page fields checked there, the rest through
`block.parse` then `block.resolve`; anything not a v1 object gives defaults.
`serializeRecord` / `joinRecord` join `{ v: 1, ...page, ...params }` in
`recordOrder`. `ui/storage.ts` (`loadRecord` / `saveRecord`) is the only
localStorage access.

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
`{ unit, avail(content: Box): Box }`; `sync` also gets `valid`. The plait's form
(`ui/plait-form.ts`) clones `<template id="form-plait">` from `index.html` into
its container and finds fields by `container.querySelector('[data-f="…"]')` —
**no ids inside a block form**, so several can share a page (the folio). `avail`
is supplied by the page (`printableBox(page, content)`, which applies the auto
orientation rule); block code never reads paper or orientation —
`tests/block.test.ts`, "plait block code … never reads paper or orientation (the
page supplies avail)" (no `.paper`, `.orient`, `printableArea`, `printableBox`).

**Registry.** None yet: `src/main.ts` calls `startToolPage(plait, plaitForm)`.
A registry, hash route per `type` and tool switcher arrive with the second block
(ruling lines); `fitTo` (fill a box) with the folio composer.

#### How to add a block

1. `src/blocks/<type>.ts` — export a `BlockType<P>`. Keep params/parse/validate
   in `src/core/<type>-params.ts` and pure geometry in `src/core/`.
2. Wording: the block's strings in `src/core/<type>-copy.ts` (as `plait-copy.ts`);
   `core/copy.ts` is page wording only.
3. Form: `src/ui/<type>-form.ts` implementing `BlockForm<P>`, plus
   `<template id="form-<type>">` in `index.html` with `data-f` fields, no ids.
   Use `host.context().avail` for anything that depends on the page.
4. Wire it up: until the registry exists, that means `main.ts` (and adding the
   registry/switcher — a generic change, keep it block-free).
5. `fill` sizing needs tool-page/`block-output` support first; don't
   special-case the block there.
6. Tests: a contract suite like "plait block contract" in `tests/block.test.ts`
   (defaults validate clean and resolve to themselves, `parse` of garbage gives
   defaults, parse round-trip, shapes inside `[0, size]`, caption/filename);
   add the block's files to the "never reads paper or orientation" list. Golden
   parity fixtures are the plait's only — don't touch them.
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
- `tests/block.test.ts` — saved-record re-save vs main (`fixtures/storage-resave.json`), plait contract, generic modules plait-free.
- `tests/plait-settings.ts` — helper: the pre-block whole-record API (`Settings`, `parseSettings`, `plaitSvg`, …) as thin joins over the new modules.
- `e2e/smoke.spec.ts` — Playwright: load, preview draws, an edit, Download SVG.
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

localStorage key **`scribe-monk:plait:v1`** (schema v1). Namespaced because the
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
- `prototype/` — kept as the parity reference for now; to be removed in a
  follow-up once parity is signed off. Don't edit it.
