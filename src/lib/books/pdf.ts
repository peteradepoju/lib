import type { PDFDocumentProxy } from "pdfjs-dist";

// Opening a PDF. The reader draws the real pages straight from the file, so nothing is extracted
// up front: adding a book only reads its title, its length, and a picture of page one.

let configured = false;
async function pdfjs() {
  const lib = await import("pdfjs-dist");
  if (!configured) {
    // Vite gives the worker a hashed URL under the app's base path, so this works on GitHub Pages.
    const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    lib.GlobalWorkerOptions.workerSrc = worker;
    configured = true;
  }
  return lib;
}

// Character maps, the standard fonts, and the WASM decoders for JPEG 2000 and JBIG2 images.
// scripts/copy-pdfjs.mjs puts them in public/pdfjs, so scanned and non-Latin books render properly.
//
// Resolved against the app's base path, NOT document.baseURI: there is no <base> tag, so baseURI is
// whatever page you are on, and on a route like /lib/read/abc it would look for /lib/read/pdfjs/.
const assets = (p: string) => new URL(`pdfjs/${p}`, new URL(import.meta.env.BASE_URL, location.origin)).href;

export interface OpenPdf { pdf: PDFDocumentProxy; close: () => Promise<void> }

/**
 * Opens a PDF for reading. The caller must close it, or the worker holds the whole file in memory.
 * Closing is done through the loading task, which is what owns the worker.
 */
export async function openPdf(data: ArrayBuffer | Uint8Array): Promise<OpenPdf> {
  const lib = await pdfjs();
  const task = lib.getDocument({
    data: data instanceof Uint8Array ? data : new Uint8Array(data),
    cMapUrl: assets("cmaps/"), cMapPacked: true,
    standardFontDataUrl: assets("standard_fonts/"),
    wasmUrl: assets("wasm/"),
  });
  const pdf = await task.promise;
  return { pdf, close: () => task.destroy().catch(() => {}) };
}

export class PdfError extends Error {}

/** Title, author and length. PDFs often lie or say nothing, so the file name is the fallback. */
export async function readMeta(pdf: PDFDocumentProxy, fileName: string): Promise<{ title: string; author: string; pages: number }> {
  const info = ((await pdf.getMetadata().catch(() => null))?.info ?? {}) as { Title?: string; Author?: string };
  const fromName = fileName.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim();
  const title = (info.Title ?? "").trim();
  return {
    // Some writers put a file path or a generic word in Title; prefer the file name then.
    title: title && !/^(untitled|microsoft word|document\d*|print|pdf)/i.test(title) && !/\.(docx?|indd|tex)$/i.test(title) ? title : fromName || "Untitled",
    author: (info.Author ?? "").trim(),
    pages: pdf.numPages,
  };
}

/** A small JPEG of page one, kept in the catalogue as the book's cover. */
export async function renderCover(pdf: PDFDocumentProxy, height = 320): Promise<string | undefined> {
  try {
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: height / base.height });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    // `canvas` only. Passing canvasContext as well is the backwards-compatible path and leaves
    // the page undrawn here, which is how a cover ends up the right size but blank.
    await page.render({ canvas, viewport }).promise;
    return canvas.toDataURL("image/jpeg", 0.78);
  } catch { return undefined; }
}

/** The words on one page, used later for search, read aloud and Lima's index. */
export async function pageText(pdf: PDFDocumentProxy, n: number): Promise<string> {
  const tc = await (await pdf.getPage(n)).getTextContent();
  return tc.items.map(i => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("").replace(/[ \t]+/g, " ");
}
