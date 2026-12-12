# 2026-12-12 — Letter box: model and output (PR 1 of 2)

A new block, `initial` ("Letter box"): a box for an initial letter, sized to
a number of ruled lines (plan: plan-bot `scribe-monk-letter-box.md`, with its
adversarial review and the owner's two rounds of decisions). This PR is the
model, output and tests. The tab form, the folio form and Playwright come in PR 2,
which also adds the block to `tools.ts`, so it has a tab and the folio can
place it. Until then nothing in the UI reaches it.

## Decisions

- **Generic hooks, no stored link.** The lower block gives its lines
  (`inFolio.guides` → `{ lines, x0, x1, nib, lineStyle }`, box mm; the ruling
  implements it with its text-block fit and span). The upper block places
  itself (`inFolio.place(p, stored, guides | null)` → `{ rect, params, warnings? }`,
  page mm). Which lines it follows: the nearest block below it in the list
  that has `guides`, no errors and at least one line, and whose rect overlaps
  its stored rect. Nothing is stored, so reordering, deleting or reloading
  can't leave a dangling link. `core/folio.ts` still names no block.
- **folioLayout split** into rects, then placing (bottom to top, so each
  block sees the final rect under it), then box, x/y, shapes and ink, then
  layers (unchanged). `PlacedBlock.rect` is the placed rect, and the new
  `PlacedBlock.stored` is the user's. The folio page shows and re-anchors the
  stored rect. The preview outline and `avail` use the placed rect.
- **Defaults (owner):** 2 lines from line 1; top on the waistline, bottom on
  the baseline (ascender and descender options kept); square; no hang; a gap
  of 1 nib width of the followed ruling on the right; outlined. A free box
  uses its own nib for the gap and its own line style.
- **No ruled line on the box's edges (owner).** `cutShapes` keeps a line lying
  exactly on a cover's edge, so the rect the box takes is its outline grown by
  `EDGE_PAD` (10·EPS) on every side, plus the gap on the right. The outline
  is drawn inset by the pad. No change to hiding, so folios without a letter
  box stay byte-identical (the existing fixtures still pass).
- **Its own page (owner, round 2).** A fill block. It rules `start + k + 1`
  lines with its own nib and heights, using the ruling page's extenders fit
  so every line is inside the box (the text-block fit would put line 1's
  ascender above the box: Plan bot agreed). The lines start `hang` from the
  left, the box sits at the left, and the lines under the box and the gap are
  cut. Lines that don't fit draw nothing, and the stats say why (as the
  ruling's "No line fits" does). `validate` has no box to check against.
- **Warnings:** under a block with lines instead of over it ("move it above",
  in place of the overlap warning); not over any block with lines; the one
  there has errors or no lines; a rect too large to use (free at the stored
  rect); start or end line past the last line (clamped, in the block's own
  words); a block between it and its lines that covers them there.
- **Bounds against hostile files:** width at most `RECT_LIMIT`, hang at most
  100 mm, lines 1–20, start line 1–500, gap 0–10 nib widths. A placed rect
  that still fails `isRect` falls back to the stored rect.
- **Format stays v1.** An older open tab drops the unknown type with its usual
  note and re-saves without it (accepted in the plan).
- Not modelled: diminuendo; initials taller than the lines beside them past
  the ascender line.
