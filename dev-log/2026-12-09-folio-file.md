# 2026-12-09 — Folio files: save and open (composer PR 3 of 3)

The last folio composer PR (plan: plan-bot `scribe-monk-folio-composer.md`).

## Decisions

- **One parse path.** A file goes through `readFolioFile`, which is
  `parseFolio`, the same path as storage: field by field, at most 30 blocks,
  ids regenerated, each block's params through its own `parse`. The file is
  never trusted.
- **Size cap before reading.** Files over 256 KB are refused on `file.size`
  before the browser reads them. The text length is checked again as a
  safety net.
- **A failed open changes nothing.** Unlike storage, where anything unusable
  gives an empty folio, a file that is not JSON or not a v1 folio is refused
  with a note, and the folio on the page stays.
- **An open is an edit.** It replaces the folio and is saved to
  `scribe-monk:folio:v1`, like any edit.
- **Notes as text.** Dropped unknown blocks, blocks over the cap, settings
  reset to defaults (a new `parseFolio` note: a margin, rect or anchor present
  but unusable) and file problems go to the status line through
  `textContent`. A file name is user text too.
- **Format unchanged.** `serializeFolio` JSON, the same bytes as storage. It
  has no page settings: the folio uses the shared unit, paper and orientation.
- **Save is off with errors**, as for storage and downloads.
