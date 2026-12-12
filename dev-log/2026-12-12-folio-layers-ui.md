# 2026-12-12 — Folio layers: the UI (layers PR 2 of 2)

The Folio tab's side of layers (plan: plan-bot `scribe-monk-folio-layers.md`;
the model and output were PR 1, see `2026-12-11-folio-layers-model.md`).

## Decisions

- **Top layer first** (owner): the block list is a reversed view. Storage and
  draw order are unchanged, so saved folios and files load as before.
- **Move up a layer / Move down a layer** for the selected block: up = a higher layer (drawn
  later). Each is disabled at its end of the list. The selection follows the
  moved block across the renamed entries (names count from the bottom). A
  move is a user edit: it is saved, and the layout runs again, so the snap
  (the first valid ruling filling the text block, in draw order) follows.
- **Selection in screen order.** Loading, a sync from another tab past the
  end, and opening a file select the top layer (the first entry), not the
  bottom one. Deleting selects the next entry down the list (the layer
  below), else the one above.
- **Labels in FOLIO_UI** (`layersNote`, `moveUp`, `moveDown`, the hint) so
  the wording can be edited in one place.
- Existing e2e tests that read the list by position now pick entries by name.
