/** Save a Blob or string as a file via a temporary `<a download>`; build and save a PDF with the lazily loaded jsPDF. */
import type { jsPDF } from 'jspdf';
import { COPY } from '../core/copy.ts';

export function downloadFile(filename: string, data: Blob | string, type = 'application/octet-stream'): void {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Load jsPDF (only now: it stays out of the initial bundle), build the
 * document with `build` and save it as `name`, reporting through `status`.
 * Nothing happens once `signal` is aborted (the user switched tabs while
 * the library loaded).
 */
export async function downloadPdf(
  name: string,
  build: (JsPDF: typeof jsPDF) => jsPDF,
  signal: AbortSignal,
  status: (text: string) => void,
): Promise<void> {
  let JsPDF: typeof jsPDF;
  try {
    ({ jsPDF: JsPDF } = await import('jspdf'));
  } catch {
    if (!signal.aborted) status(COPY.pdfLibFailed);
    return;
  }
  if (signal.aborted) return;
  try {
    downloadFile(name, build(JsPDF).output('blob'));
    status(COPY.saved(name));
  } catch {
    status(COPY.saveFailed);
  }
}
