# 2026-12-06 — Folio model and output (composer PR 1 of 3)

Step 3 of the folio path (plan: plan-bot `scribe-monk-folio-composer.md`, with
its adversarial review and the owner's decisions). This PR is the pure model
and its output only; the UI (PR 2) and save/open file (PR 3) follow.

## Decisions

- **One generic module.** `core/folio.ts` and `render/folio-output.ts` name no
  block. What a block does differently on a folio is an optional contract
  member, `inFolio` (`shapes`, `statsLines`, `snapHeight`), so the folio never
  special-cases the ruling. The single-block pages never read it.
- **Contract tweak:** `statsLines(p, box, unit)` and `tooBig(p, avail, unit)`
  take a `Box` instead of a page `Layout` / two numbers, so the folio can pass
  a rect. Single-block pages pass the same values as before; output unchanged.
- **Ruling text-block fit.** `rulingLines(p, box, fit)`: `'extenders'` (default,
  the ruling page, unchanged) or `'textblock'` (line 1's waistline at the box
  top, last baseline inside; extenders hang outside, so line 1's ascender line
  has a negative y). Slant and bound lines span first ascender to last
  descender in both fits (identical to before for 'extenders'). In a folio the
  nib ladder is off, so lines start at the text block's edge.
- **Snapping (owner).** When a ruling fills the text block, the text block's
  bottom moves up to its last baseline and the bottom margin grows by the rest.
  With two such rulings, the first in draw order wins and a warning names it
  (Plan bot).
- **Rects (Plan bot, replacing the plan's "x, y only" for intrinsic blocks).**
  Every block has `rect: 'textblock' | {x, y, w, h}` and `anchor: 'text' | 'page'`.
  A plait is never resized by the folio: drawn at its own size, centred across
  its rect and top-aligned; its form's `avail()` (PR 2) returns the rect so
  "Fill area" fills it.
- **Warnings, not errors**, measured on rect ∪ ink: larger than its rect, off
  the page, within 5 mm of the edge, into the footer, overlap, more than one
  snapping block. Margins that end below the footer (bottom < 24 mm), negative
  margins or no room left are errors.
- **Oversize plait wording.** The folio uses its own generic "larger than its
  box" warning rather than the plait's `tooBig`, whose text points at the
  printable area and "Scale down to fit", neither of which exists in a folio.
- **No clipping, no `fitTo`** (adversarial review). Footer: one check bar and
  the caption "Folio · <paper> · <margins> · <n> blocks".
- **Saved form.** `{ v: 1, margins, blocks: [{ type, anchor, rect, params }] }`;
  ids are not saved and are regenerated on load. `parseFolio` parses field by
  field, drops unknown types with a note, caps at 30 blocks. Storage key and
  file import (with the 256 KB cap) come with PRs 2 and 3.
