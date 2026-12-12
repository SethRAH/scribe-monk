# 2026-12-12 — Letter box: UI and Playwright (letter box PR 2 of 2)

The letter box (model in PR 1, #16) gets its tab and its place in the folio
(plan: plan-bot `scribe-monk-letter-box.md`; design points confirmed by Plan bot).

## Decisions

- **Its own tab** (`#/initial`, "Letter box", saved under
  `scribe-monk:initial:v1`): lines, start line, top (waistline / ascender
  line), bottom (baseline / descender line), width (square or set), hang, gap
  in nib widths, outline; its own nib and Hand (Uncial / Insular / custom, as
  on the Ruling lines tab). The tool page validates before it calls shapes, caption or
  stats; the geometry also refuses a start line or line count that isn't a
  whole number of at least 1, so unvalidated params never throw.
- **Free is a param** (`free`, default off; parsed field by field, so older
  saves read it as off; the folio format stays v1). When free, `place` returns the
  stored rect with `free: true`, and the folio treats the box as free without
  any placing warning (`Placing.chosen`). The checkbox is in the letter box's
  form and shows only in a folio.
- **The folio page stays generic.** For any block with `place`: a new one
  starts at its `inFolio.defaultRect` (text-anchored at (0, 0); the letter box:
  its own default 2 lines, square, plus the gap; 39 × 36 mm at the defaults),
  never 'textblock'; Fill text block is off; a note says "Follows <name>"
  (its place in the list now, so it changes with reorders and deletes) or
  "Free", then the block's own folio stats (the outline's size plus the gap),
  read-only. While it follows, the note under the box fields says they are where
  it looks for ruled lines (and where Free will keep it); the fields keep their
  labels. Free, they are the plain box. The rect fields and the
  anchor change use the stored rect; `avail` and the preview outline the placed one.
- **Older open tabs:** a tab still open on the previous version drops the
  unknown `initial` blocks with its usual note and, after an edit there, saves
  the folio without them (accepted in the plan; README notes it).
- Two older e2e tests used `initial` as their stand-in unknown type; they now
  use one no block will have.

## Tests

`e2e/letter-box.spec.ts`: the tab (form, stats, reload, its key), no-fit
wording with both downloads off, a 0 line count as an error, two-tab sync; in
the folio, the default rect and Fill text block off, the owner's example
(page-filling plait, offset ruling, letter box at its top-left: no plait under
the ruling or box, no ruling line under the box or gap, byte-identical to the
pure code's SVG), a hanging box hiding whole plait tiles, the Follows note
after a reorder and a delete, Free, and an anchor change keeping the stored
rect. The axe WCAG 2.2 AA checks cover the tab (first load, no fit) and a
folio with a letter box selected, in light and dark.
