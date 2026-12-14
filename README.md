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

Units, paper size, orientation and scale to fit are shared by all the tools
(and units, paper size and orientation by the Folio tab): change them on one
tab and the others follow. Each tool remembers its own settings in this
browser.

## Letter box

The **Letter box** tab marks the space for an initial letter: a box as tall
as a number of ruled lines, with the lines beside it, so you can see how the
initial sits against the text before you write.

1. Set **Lines it spans** (2 by default) and the **Start line** its top sits on.
2. Choose where the top sits (**The waistline** by default, or the ascender
   line) and where the bottom sits (**The baseline**, or the descender line).
3. Keep it **Square**, or give it **A set width**. **Hangs into the margin**
   moves it left, out of the lines; the **Gap to its right** (in nib widths)
   keeps the text clear of it.
4. Set the nib and **Hand** as on the Ruling lines tab: the lines beside the
   box are ruled with them. Turn the outline off for a blank space.
5. **Download PDF** and print it at 100%.

The page rules every line down to the box's last, and two more, cut away
under the box and its gap. If they don't fit, the stats line says so and the
downloads are off.

In a folio, put a letter box above a ruling block (a higher layer), with its
box over the lines it should sit on: it takes its size and place from that
ruling's lines, nib and line style, and hides the lines under it and its gap.
Its box fields are then where it looks for ruled lines, and the note under
them says which block it follows ("Follows Ruling lines 1", by its place in
the list) and the size it takes. **Fill text block** is off for a letter box.
Turn on **Free**, in its own settings, to keep it where you put its box
instead. Over a plait, it hides whole tiles, so the hole can be up to a tile
larger than the box.

## Folio

The **Folio** tab puts several blocks on one page: for example a plait grid
as a border above a few ruling lines. You set the margins, add blocks, give
each block a box on the page, and download the whole page as one PDF or SVG.

The folio uses the shared units, paper size and orientation (see
[Shared page settings](#shared-page-settings)). It always prints at true
size: there is no "Scale down to fit", and **Auto** orientation means
portrait.

### Margins

The margins set the **text block**, the part of the page inside them.

- **Canon** (the default) — Van de Graaf's canon: the top margin is 1/9 of
  the page height and the inner margin 1/9 of its width; the bottom and outer
  margins are twice those. A single sheet is treated as a right-hand page, so
  the inner margin is on the left.
- **Equal** — the same margin on all four sides.
- **Custom** — set the top, bottom, inner (left) and outer (right) margins
  yourself.

The bottom margin must leave room for the caption and check bar; the page
tells you if it doesn't.

### Adding and placing blocks

1. Under **Blocks**, press **Add plait grid** or **Add ruling lines**. The
   new block fills the text block, with that tool's default settings.
2. Pick a block in the list to edit it. Its box is set by **From left**,
   **From top**, **Width** and **Height**, in the page unit, measured from
   the top-left of the text block (it moves with the margins) or of the page
   (for something in the margins). Changing **Measured from** keeps the block
   where it is.
3. Below the box are the block's own settings, the same as on its own tab.
   A ruling block fills its box. A plait grid keeps its own size, centred
   across the top of its box; to make it fit, choose **Size by: Area** and
   press **Fill this block’s box** (on the plait's own tab the same button
   reads **Fill printable area**), which fills the block's box.
4. **Delete block** removes the selected block.

The preview outlines the text block (dashed) and each block's box, with its
name; the outlines are not printed. Warnings tell you when a block is larger
than its box, runs off the page or into the caption, sits very close to the
paper's edge, or is completely hidden by the blocks above it.

### Layers

Blocks are layers. Where two blocks overlap, the upper one hides what is
under it: plait tiles it covers by more than 0.5 mm each way are left out
whole, and ruling lines are cut at its edge. A block covers its box and anything it draws outside the box
(such as a ruling's ascender lines above it). Where blocks don't overlap,
nothing changes. For example, a plait grid filling the page with a ruling
block on top, toward the top right, leaves the plait showing along the left
and the bottom, and the lines read clearly.

The block list shows the top layer first: it is drawn last, over the
blocks below it. **Move up a layer** and **Move down a layer** move the
selected block one place in that order; each is off at its end of the list.
A block's name is its place counting from the bottom (**Ruling lines 1** is
the bottom layer), so names change when blocks move. Moving a block can also
change which ruling block sets where the text block ends: it is the lowest
one that fills it. Saved folios and folio files keep the order.

With a screen reader, the list is called “Blocks, top layer first” and the
selected block is read as the current one. After a move or a delete the page
says what changed, for example “Ruling lines 1 moved up a layer. It’s now
Ruling lines 2, 2 of 3 from the top.” or “Ruling lines 2 deleted. 1 block
left.”

### Filling the text block

**Fill text block** makes the selected block's box the text block, so it
follows any change to the margins. When a ruling block fills the text block,
the text block ends on its last baseline, so the page holds whole lines; the
bottom margin grows by what is left over, and the stats line shows by how
much.

### Downloads and saving

**Download PDF** to print (at 100%: see
[Printing](#printing-use-100--actual-size)) or **Download SVG** to edit in a
vector app. Both have one caption and check bar at the foot of the page.

The folio is saved in this browser whenever it has no errors, separately
from the Plait grid, Ruling lines and Letter box tabs: editing a block in the folio never
changes that tool's own settings, and the other way round.

**Save folio file** downloads the folio as a small `.json` file. It is a
plain file, kept wherever you save it: back it up, or open it in another
browser or on another computer. It holds the margins and blocks, not the
paper size, orientation or units (those are shared by all the tabs). So a
folio opened on different paper is laid out on that paper: canon margins,
and any block that fills the text block, change size with the page.

**Open folio file** replaces the folio on the page with the one in the file,
and (unless it has errors) the folio saved in this browser too, so save a
file of the current folio first if you want to keep it. If the page already
has blocks, it asks before replacing them. Blocks this version
doesn't know are skipped (a browser tab still open on an older version of the
site skips a letter box the same way, and saves the folio without it after
an edit there), at most 30 blocks are opened, and any margin or box
that can't be used is set back to its default; a note says so. A file that is
too big (over 256 KB), isn't a folio file, or was saved by a newer version
isn't opened, and nothing changes.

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

See [`dev-log/`](dev-log/) for decisions so far, and [`docs/`](docs/) for
design notes on ideas not built yet.

## Licence

[MIT](LICENSE)
