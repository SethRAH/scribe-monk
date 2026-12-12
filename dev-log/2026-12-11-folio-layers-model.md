# 2026-12-11 — Folio layers: model and output (layers PR 1 of 2)

Blocks in a folio are layers (plan: plan-bot `scribe-monk-folio-layers.md`,
with its adversarial review and the owner's final decisions). Where blocks
overlap, the upper one hides what is beneath it; elsewhere nothing changes.
The UI (move up / down, layer labels) is PR 2.

## Decisions

- **Order.** List order is draw order; the last block is on top. No schema
  change: saved folios load as they are, and where their blocks overlap the
  lower ones are now hidden there (intended).
- **Cover = rect plus ink outside it** (owner): `union(rect, ink after its own
  hiding)`, for every block that drew without errors. A block with errors
  covers nothing (it draws nothing). Covers are passed to a lower block when
  they reach its rect ∪ ink, so a ruling's ascenders outside its rect are cut
  too. They are not cut to that extent: a cut would add an edge, and ink on a
  cover's edge is kept.
- **Contract.** `inFolio.hide(p, box, covers, shapes) → { shapes, all } | null`.
  Null means nothing is hidden: the folio keeps the shapes it has, with no
  rebuild and no comparison. (After review: rebuilding and JSON-comparing a
  200 × 200 plait under a small block made every layout ~4× slower; a test
  now pins one drawing and the same array, with a loose timing budget.) `all`
  (nothing left visible) drives the new "completely hidden" warning; an empty
  result alone can't (a plait with cord ≥ max and tile lines off draws nothing
  from visible tiles). Confirmed with Plan bot.
- **Plait: whole tiles** (`plaitHide`). A tile is hidden when a cover overlaps
  it by more than `HIDE_MIN_OVERLAP` (0.5 mm, owner) in both directions, or
  reaches right across it (so tiles under 0.5 mm can still hide). Centre gaps
  of hidden tiles go; corner gaps next to one are rebuilt from their visible
  quadrants (never a bow-tie); tile lines run in maximal runs between visible
  tiles; the border traces the visible outline, holes included.
- **Ruling: lines cut completely** (owner) by the generic `cutShapes`
  (`core/hide.ts`): straight segments only, cut ends on the cover's edge, a
  line on an edge kept, dash phase kept (the partial dash drawn solid, then
  dashes from the next period boundary; the phase is measured along the
  subpath, across corners). Curves are never cut (kept whole);
  text inside a cover is dropped.
- **Warnings.** Overlap only when the lower block has no `hide`; "completely
  hidden" when `all`; off page / near edge use the ink after hiding.
- **Byte-identical** with nothing hidden: a seeded corpus of folios is checked
  against main's SVG (`tests/fixtures/folio-output-main.json`, generated from
  main by `gen-folio-output.mjs`; never from the branch). Renderers, `PdfSink`
  and single-tab output are unchanged.

## Known

- Two identical blocks stacked: the lower one's lines that lie exactly on the
  upper cover's edge are kept (same place as the upper's own), so it is not
  "completely hidden".
