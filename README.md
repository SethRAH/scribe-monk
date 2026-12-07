# Scribe Monk

Printable guides for scribes: tools for calligraphy and illumination that run
in the browser and print at true size.

**Live site: https://sethrah.github.io/scribe-monk/**

## The plait grid

The first tool lays out the construction grid for a Celtic plait (the
interlaced knotwork band you then break and decorate by hand). Pick a tile
size, how many tiles across and down, and the cord thickness; the tool draws
the shaded gaps between the cords, optional dashed tile lines, and a caption
with the settings.

1. Choose **mm** or **inches** (defaults: inches, Letter paper).
2. Size the grid (see below) and set the cord thickness.
3. Choose the gap shading, outline and tile-line options.
4. Pick paper size and orientation; optionally scale down to fit if the grid
   is too big for the page.
5. **Download PDF** (to print) or **Download SVG** (to edit in a vector app).

Your settings are remembered in this browser.

### Sizing the grid

- **Size by: Tile size** — enter the tile width and height and the tiles
  across and down; the grid size follows.
- **Size by: Area** — enter the area to fill (width and height) and the tiles
  across; the tile size follows. With **Keep tiles square** on (the default),
  tiles down is set to as many square tiles as fit in the area height, and a
  note shows if the grid is shorter or taller than the area. Turn it off to
  set tiles down yourself; the tiles then stretch to fill the area exactly.
- **Fill printable area** sets the area to everything inside the page
  margins for the chosen paper.

### Cord thickness

- **Scale with tiles** (the default) — set the cord as a percentage of
  cord + gap: 50% means the cord and the gap between cords are the same
  width. The cord keeps its look when you resize the tiles.
- **Fixed thickness** — set the cord in mm or inches; it stays that thick
  whatever the tile size.

## Ruling lines

The second tool (the **Ruling lines** tab) rules guide lines for lettering,
measured in nib widths of your own pen. Set the nib width in mm (the width of
the stroke your nib makes), then the x-height, ascender and descender in nib
widths, and the space between lines (baseline to the next waistline; by
default one x-height). Pick **Uncial** or **Insular majuscule** to start from
their proportions, then edit anything. Ascender and descender lines, slant
lines and vertical end lines are optional; a blank box beside the first line
is there for your own nib ladder. Lines fill the page from the top, always at
true size, in thin grey (to write on) or bold black (to show through vellum).

Units and paper are shared between the tools; each tool remembers its own
settings.

### Printing: use 100% / "Actual size"

Print the PDF at **100% / "Actual size"** — turn off "Fit to page", "Shrink
oversized pages" or similar in the print dialog, or every measurement on the
page will be off. Each page has a check bar (2 in, or 50 mm in mm mode) along
the bottom: measure it with a ruler after printing to confirm the scale. If
you ticked "Scale down to fit", the grid is scaled but the check bar is not,
and the caption says so.

## Local development

Needs Node 24 (see `.nvmrc`; `package.json` accepts `^22.12 || ^24 || >=26`).

```sh
npm install        # or `npm ci` for a clean install from the lockfile
npm run dev        # dev server (npm run dev:host to open it from another device)
npm test           # unit + parity tests (npm run test:watch to watch)
npm run test:e2e   # Playwright smoke tests against a production build
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build to dist/
npm run preview    # serve the built dist/ locally
```

## Deploys

Every pull request runs `.github/workflows/ci.yml` (test, build). Every push
to `main` runs `.github/workflows/deploy.yml`, which tests, builds and
publishes `dist/` to GitHub Pages via GitHub Actions. The site is served from
`/scribe-monk/` (set in `vite.config.ts`; override with `BASE_PATH` for a host
that serves from the root).

## Roadmap

Next is a **folio page**: place several blocks (plaits, ruling lines, then an
initial-letter box) on one page. See
[`dev-log/`](dev-log/) for decisions so far.

## Licence

[MIT](LICENSE)
