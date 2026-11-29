import { ask } from "./gemini";
import { buildIndex, saveIndex } from "./search-index";
import type { Passage } from "./search-index";

// Scanning. A photograph of a page, or a picture of one you already have, read into words and
// filed on the shelves like anything else.

export class ScanError extends Error {}

/** What the camera gave us, and what Lima made of it. */
export interface Sheet {
  id: string;
  /** The picture itself, as it will go into the PDF. */
  blob: Blob;
  /** A small version for showing in the room. */
  preview: string;
  text?: string;
  reading?: boolean;
  problem?: string;
}

const MAX_EDGE = 2000;
const JPEG_QUALITY = 0.82;

/**
 * Straightens out what the camera gave us: turned the right way up, brought down to a size worth
 * keeping, and saved as a JPEG. A photograph off a phone is often 4000 pixels wide and several
 * megabytes, which is more page than anyone needs.
 */
export async function tidyPicture(file: Blob): Promise<{ blob: Blob; preview: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new ScanError("That file isn't a picture lib can read."); });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/jpeg", JPEG_QUALITY));
  if (!blob) throw new ScanError("Couldn't make a page out of that picture.");

  const thumb = document.createElement("canvas");
  const ts = Math.min(1, 320 / Math.max(w, h));
  thumb.width = Math.max(1, Math.round(w * ts));
  thumb.height = Math.max(1, Math.round(h * ts));
  thumb.getContext("2d")!.drawImage(canvas, 0, 0, thumb.width, thumb.height);

  return { blob, preview: thumb.toDataURL("image/jpeg", 0.7), width: w, height: h };
}

const toBase64 = (blob: Blob): Promise<string> => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] ?? "");
  r.onerror = () => rej(new ScanError("Couldn't read that picture."));
  r.readAsDataURL(blob);
});

const READER = `You are reading a photograph of a printed or written page for a library.
Give back the words on the page and nothing else: no description, no commentary, no markdown
fences, no apology. Keep the line and paragraph breaks the page has. Where a word is genuinely
illegible put [?] in its place rather than guessing. If the picture has no readable words on it at
all, reply with exactly: NO TEXT`;

/** The words on one scanned page, read by Lima. */
export async function readPage(blob: Blob, signal?: AbortSignal): Promise<string> {
  const data = await toBase64(blob);
  const text = await ask("Read this page.", {
    system: READER,
    images: [{ mime: "image/jpeg", data }],
    maxTokens: 3000,
    signal,
  });
  const clean = text.trim();
  if (!clean || clean === "NO TEXT") return "";
  return clean.replace(/^```[a-z]*\n?|\n?```$/g, "").trim();
}

/** The scanned pages, bound into one PDF, each picture a page of its own. */
export async function bindToPdf(sheets: Sheet[], title: string): Promise<Blob> {
  if (!sheets.length) throw new ScanError("There are no pages to bind.");
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create();
  for (const sheet of sheets) {
    const bytes = new Uint8Array(await sheet.blob.arrayBuffer());
    const image = await doc.embedJpg(bytes);
    const page = doc.addPage([image.width, image.height]);
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
  }
  doc.setTitle(title);
  doc.setCreator("lib");
  const out = await doc.save();
  return new Blob([out.slice().buffer as ArrayBuffer], { type: "application/pdf" });
}

/**
 * What Lima read, kept so the scan can be searched and asked about. A scanned page has no text of
 * its own inside the PDF, so without this it would be a picture and nothing more.
 */
export async function rememberScan(bookId: string, sheets: Sheet[]): Promise<number> {
  const passages: Passage[] = sheets
    .map((s, i) => ({ page: i + 1, text: (s.text ?? "").trim() }))
    .filter(p => p.text.length > 20);
  if (!passages.length) return 0;
  await saveIndex(buildIndex(bookId, passages));
  return passages.length;
}
