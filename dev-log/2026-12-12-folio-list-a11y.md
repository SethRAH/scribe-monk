# 2026-12-12 — Folio block list: selection for screen readers

Test Automation Bot (PR #13): the selected entry in the Folio tab's block list
only had `aria-pressed`, so screen readers heard a pressed toggle, not the
current item.

## Decisions

- **Plain buttons in a named list, `aria-current="true"` on the selected one.**
  The list is a `<ul>` named "Blocks, top layer first" (`FOLIO_UI.listName`);
  each entry is a `<li><button>`. `aria-pressed` is gone from the entries (the
  segmented controls keep it: they are toggles). Not a full ARIA listbox: the
  entries act like links to a block's settings, Tab order stays simple, and a
  listbox would need roving focus and arrow keys for no gain here.
- **Focus.** Rebuilding the list after a selection puts focus back on the
  selected entry (it used to drop to the body). Move up / Move down keep focus
  on the button (or hand it to the other one at an end, as before). Delete
  moves focus to the newly selected entry, else to the first add button.
- **Announcements** through the existing status line (`role="status"`, polite,
  `textContent` only), no second live region: a move ("Ruling lines 1 moved up
  a layer. It’s now Ruling lines 2, 2 of 3 from the top.", or "…, the top
  layer." / "…, the bottom layer." at the ends; `FOLIO_UI.moved`) and a delete
  ("Ruling lines 2 deleted. 1 block left.", "… No blocks left.";
  `FOLIO_UI.deleted`). Names count from the bottom, so a move says both the old
  and the new name. Worded to be heard: no symbols or abbreviations, "a layer"
  as on the buttons, and nothing the screen reader already says ("list",
  "current").
- Output, storage and the single-block tabs are unchanged.

## Follow-up (Scribe bot's review of the spoken wording)

- **A delete names the new selection** ("… is now selected."): names count from
  the bottom, so after a delete the block below can carry the deleted one's name.
- **Clear, then set after 150 ms** (`ANNOUNCE_DELAY_MS` in `ui/folio-page.ts`):
  the status line is emptied at once and the message set a moment later, so a
  message the same as the last one is read again, and the focus move a delete
  makes is announced before the status rather than cutting it off. A newer
  message or unmounting cancels a pending one. Still one live region.
- **Adds are announced** too (`FOLIO_UI.added`: "Plait grid 2 added as the top
  layer and selected."), since focus stays on the Add button.
- A sync from another browser tab while focus is in the list re-focuses the
  selected entry (the list is rebuilt) without an announcement: the change
  came from elsewhere, and the status line is kept for this tab's own actions.
