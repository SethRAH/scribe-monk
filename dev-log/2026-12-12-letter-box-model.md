# 2026-12-12 — Letter box: model and output (letter box PR 1 of 2)

A new block, `initial` ("Letter box"): a box for an initial letter, as tall
as the ruled lines it spans (plan: plan-bot `scribe-monk-letter-box.md`, with
its adversarial review and the owner's two rounds of decisions). This PR is
the model, output and tests. PR 2 adds the tab form, the folio form,
Playwright, and the block in `tools.ts` (its tab, and the folio's Add menu);
until then nothing in the UI reaches it.

## Decisions

- **Generic hooks, no stored link.** The lower block gives its lines
  (`inFolio.guides` → `{ lines, x0, x1, nib, lineStyle }`, box mm; the ruling
  gives them with its text-block fit and span). The upper block places itself
  (`inFolio.place(p, stored, guides | null)` → `{ rect, params, warnings? }`,
  page mm). It follows the nearest block below it in the list that has
  `guides`, no errors and at least one line, and whose rect overlaps its
  stored rect. Nothing is stored, so reordering, deleting or reloading can't
  leave a dangling link. `core/folio.ts` still names no block.
- **`folioLayout` in steps:** rects; placing (bottom to top, so each block
  sees the final rect under it); box, position, shapes and ink; layers
  (unchanged). `PlacedBlock.rect` is the placed rect; the new
  `PlacedBlock.stored` is the user's. The folio page shows and re-anchors the
  stored rect; the preview outline and `avail` use the placed one.
- **Defaults (owner):** 2 lines from line 1; top on the waistline, bottom on
  the baseline (ascender and descender options kept); square; no hang; a gap
  of 1 nib width of the followed ruling on the right; outlined. A free box
  uses its own nib for the gap and its own line style.
- **No ruled line on the box's edges (owner).** `cutShapes` keeps a line lying
  exactly on a cover's edge, so the rect the box takes is its outline grown by
  `EDGE_PAD` (10·EPS) on every side, plus the gap on the right, and the
  outline is drawn inset by the pad. Hiding is unchanged, so folios without a
  letter box stay byte-identical (the existing fixtures pass).
- **Its own page (owner, round 2).** A fill block. It rules start line + k + 1
  lines with its own nib and heights, in the ruling page's extenders fit, so
  every line is inside the box (the text-block fit would put line 1's
  ascender above it; Plan bot agreed). The lines start `hang` from the left,
  the box sits at the left, and the lines under the box and its gap are cut.
  When they don't fit, nothing is drawn and the stats say so, as the ruling's
  "No line fits" does (`validate` gets no box to check against).
- **Warnings** (each names the block as the list does, "Letter box 2"): below
  a block with lines in the layers instead of above it (move it up a layer;
  said in place of the overlap warning); not over any ruled lines; the block
  there has errors or no lines; too large to size to the lines (a free box at
  its stored rect); start or end line past the last line (pulled back to it,
  in the block's own words); a block between it and its lines that covers
  them where it sits.
- **Bounds against hostile files:** width at most `RECT_LIMIT`, hang at most
  100 mm, 1–20 lines, start line 1–2000, gap 0–10 nib widths. A placed rect
  that still fails `isRect` falls back to the stored rect.
- **A free letter box has no edge pad:** its rect is the stored rect as typed,
  so a ruling line lying exactly on one of its typed edges is not cut (only a
  box that follows lines is grown by `EDGE_PAD`).
- **Format stays v1.** An older open tab drops the unknown type with its usual
  note and re-saves without it (accepted in the plan).
- Not modelled: diminuendo; initials taller than the lines beside them past
  the ascender line.
