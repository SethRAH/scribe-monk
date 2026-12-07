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

The **Ruling lines** tab rules guide lines for lettering, measured in nib
widths of your own pen, so the letters come out in the right proportions
whatever pen you use.

1. Measure your nib: make a short stroke at the nib's full width and measure
   it. Enter it as **Nib width (mm)**; the nib is always in mm.
2. Choose a **Hand** to start from its proportions, or set your own.
3. Choose which guide lines to show, and the line style.
4. **Download PDF** and print it at 100% (see [Printing](#printing-use-100--actual-size)).

Lines fill the page from the top, as many whole lines as fit, and always
print at true size: "Scale down to fit" does not apply on this tab, and
**Auto** orientation means portrait.

### Hands

| Hand | x-height | Ascenders | Descenders | Pen angle |
| --- | --- | --- | --- | --- |
| **Uncial** | 4 | 1.5 | 1.5 | about 20° |
| **Insular majuscule** | 3.5 | 1 | 1 | nearly flat, about 0–5° |

Heights are in nib widths. Both hands are upright, and choosing one sets the
space between lines to one x-height. Some Insular majuscule hands run to an
x-height of 4 nib widths; change it if your exemplar does. The pen angle is a
note for you as you write; it is not drawn. Edit any value and the hand shows
**Custom**.

### Settings

- **x-height** — baseline to waistline: the body of the letters.
- **Ascender** / **Descender** — how far strokes rise above the waistline and
  fall below the baseline. Room is always left for them, so turning their
  lines on or off never moves a baseline.
- **Space between lines** — from one baseline to the next line's waistline.
  0 means the lines touch; the default, one x-height, puts baselines two
  x-heights apart.
- **Ascender line** / **Descender line** — dashed; off by default (baseline
  and waistline only).
- **Vertical lines at both ends** — upright lines marking the edges of the
  ruled area.
- **Slant lines** — lines across the ruled area at an angle from vertical,
  spaced in the page unit. Off by default; both hands are upright.
- **Line style** — **Thin grey** to write on the printed sheet, or **Bold
  black** to use as a guide sheet under vellum or layout paper.

### The nib ladder

With **Box for a nib ladder** on (the default), a blank box sits beside the
first line, from its ascender line to its descender line, three nib widths
wide. Before you write, fill it with a ladder of square nib-width marks,
alternating left and right, to check that the ruled heights match your pen.

### Shared page settings

Units, paper size, orientation and scale to fit are shared by both tools:
change them on one tab and the other follows. Each tool remembers its own
settings in this browser.

## Printing: use 100% / "Actual size"

Print the PDF at **100% / "Actual size"** — turn off "Fit to page", "Shrink
oversized pages" or similar in the print dialog, or every measurement on the
page will be off. Each page has a check bar (2 in, or 50 mm in mm mode) along
the bottom: measure it with a ruler after printing to confirm the scale. If
you ticked "Scale down to fit" for a plait grid, the grid is scaled but the check bar is not,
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
