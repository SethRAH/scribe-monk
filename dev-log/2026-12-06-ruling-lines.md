# 2026-12-06 — Ruling lines, tool tabs, shared page settings

Step 2 of the folio path (plan: plan-bot `scribe-monk-ruling-lines.md`, with its
adversarial review and the owner's round-2 decisions).

## Decisions

- **Fill blocks get their box from the page.** `BlockType` is now a union:
  `IntrinsicBlock` (has `size(p)` and `tooBig`) or `FillBlock` (neither).
  `shapes(p, box)` and `caption(p, unit, box)` take the block's box for both
  kinds; `blockLayout` uses the printable area for a fill block. The page, not
  the block, resolves orientation for it: `fillPage` makes auto = portrait and
  ignores scale to fit (a sheet measured in nib widths must print true size;
  the checkbox is disabled on that tab). The ruling never sees paper or orientation.
- **Line positions.** Every line is positioned from its ascender line
  (asc → waist → base → desc), whether or not asc/desc are drawn, so toggling
  them never moves a baseline. Interline = baseline to the next waistline, in nib
  widths (default one x-height, so baselines are two x-heights apart). A line is
  ruled when its descender line fits in the box; lines start at the top.
  `rulingLines(p, box)` returns the positions and pitch for the composer and the
  initial-letter box.
- **Ladder box** (owner: blank, for the scribe's own pen): 3 nib widths wide,
  from the first line's ascender to its descender line, at the left; all ruled
  lines start one nib width to its right. Turning it off lets the lines run the
  full width.
- **Line styles**: thin (0.12 mm, grey 150) and bold (0.35 mm, black). Ascender
  and descender lines are dashed to tell them from waist/base. No x-height tint
  yet (review said "default off"; not built).
- **Slant lines**: toggle + angle from vertical (0–60°, leaning right) + spacing
  in the page unit (default 0° / 10 mm), clipped to the ruled area.
- **Presets** Uncial 4 / 1.5 / 1.5 and Insular majuscule 3.5 / 1 / 1, both
  upright; picking one sets interline = x-height and slant off. The preset shown
  is derived (x/asc/desc match), not stored, so editing shows "Custom".
- **Shared page settings** in `scribe-monk:page:v1`, seeded from the plait save;
  it wins once it exists. Every tool keeps writing page fields into its own
  record on its own saves (the plait for rollback; uniform for the ruling, which
  uses the default record order); no tool writes another's key. Step 1's
  "re-save byte-identical" still holds whenever the shared key was seeded from
  that save; when the shared key differs, the plait re-save deliberately carries
  the shared values (tested).
- **Routes and tabs**: `#/plait` (default, and anything unknown) and `#/ruling`;
  the page re-mounts on `hashchange`, dropping all listeners via an AbortController.
- **Wording placeholders** live in `src/core/ruling-copy.ts` (labels included),
  for the Scribe bot to refine.
- **Plan bot's conditions (review of PR #8):** once `page:v1` exists it is the
  only source for unit/paper/orientation/fit (record copies are a rollback
  mirror, never read back); the ladder box has its own toggle (default on; off,
  lines start at the box edge); asc/desc dashes stay ≥ 1 mm so thin grey still
  prints; slant spacing is stored in mm, only displayed in the page unit; when
  nothing is drawn (no line fits) both downloads are disabled. Ladder and dash
  visuals are pending the owner.
- **Code review follow-ups:** slant angle and spacing are validated even with
  slant lines off (the fields stay visible until fixed), so a save never holds
  null; tab switches don't stack listeners (tested); a PDF that finishes loading
  after the tool was unmounted writes no status. The line-fit rule lives only in
  `rulingLines`.
