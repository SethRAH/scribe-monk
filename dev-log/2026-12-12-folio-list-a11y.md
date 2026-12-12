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
  a layer: now Ruling lines 2, 2 of 3 in the list.", `FOLIO_UI.moved`) and a
  delete (`FOLIO_UI.deleted`). Names count from the bottom, so a move says both
  the old and the new name.
- Output, storage and the single-block tabs are unchanged.
