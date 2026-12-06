/**
 * On-screen wording the page builds, whatever block it holds: the page part
 * of the stats line, the scale-to-fit warning and download status. Each
 * block's own wording is with the block (its *-copy.ts). Static labels
 * (fieldset legends, button and checkbox text) are in index.html.
 */
export const COPY = {
  // ---- stats (after the block's own parts) ----
  pageOrient: (orient: string) => `page ${orient}`,

  // ---- warnings ----
  scaledToFit: (scale: number) =>
    `Too big for one page — the PDF is scaled to ${(scale * 100).toFixed(1)}%. The check bar stays true size so you can tell.`,

  // ---- downloads ----
  saved: (name: string) => `Saved ${name}`,
  pdfLibFailed: 'The PDF library didn’t load. Try the SVG instead.',
  saveFailed: 'Couldn’t save the file here.',
} as const;
