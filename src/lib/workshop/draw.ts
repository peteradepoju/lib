import type { PDFDocument, PDFPage } from "@cantoo/pdf-lib";
import { ToolError } from "./types";

// Putting something on a page: a word, a signature, a black box over what should not be read.

export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right" | "centre";

/** Where a thing of this size sits on this page, given a corner and a margin. */
export function place(page: PDFPage, corner: Corner, w: number, h: number, margin = 36) {
  const { width, height } = page.getSize();
  switch (corner) {
    case "top-left": return { x: margin, y: height - margin - h };
    case "top-right": return { x: width - margin - w, y: height - margin - h };
    case "bottom-left": return { x: margin, y: margin };
    case "bottom-right": return { x: width - margin - w, y: margin };
    default: return { x: (width - w) / 2, y: (height - h) / 2 };
  }
}

/** A picture put onto chosen pages, at a chosen corner, a chosen fraction of the page wide. */
export async function stampImage(doc: PDFDocument, blob: Blob, pages: number[], corner: Corner, widthFraction: number) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const image = /png/i.test(blob.type)
    ? await doc.embedPng(bytes)
    : await doc.embedJpg(bytes).catch(() => doc.embedPng(bytes));
  const all = doc.getPages();
  for (const index of pages) {
    const page = all[index];
    if (!page) continue;
    const w = page.getSize().width * widthFraction;
    const h = (image.height / image.width) * w;
    const { x, y } = place(page, corner, w, h);
    page.drawImage(image, { x, y, width: w, height: h });
  }
}

/**
 * Where a word sits on a page, as boxes. Used by redaction: pdf.js says where each piece of text
 * was drawn, which is what makes it possible to cover exactly the right part of the page.
 */
export interface Box { page: number; x: number; y: number; width: number; height: number }

interface TextItem { str: string; transform: number[]; width?: number; height?: number }

export function boxesForTerm(items: TextItem[], pageHeight: number, term: string, page: number): Box[] {
  const needle = term.toLowerCase();
  if (!needle) return [];
  const out: Box[] = [];
  for (const item of items) {
    const text = item.str;
    if (!text) continue;
    const hay = text.toLowerCase();
    const size = Math.abs(item.height || item.transform[3] || 10);
    const widthOfAll = item.width ?? text.length * size * 0.5;
    const perChar = text.length ? widthOfAll / text.length : size * 0.5;
    for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) {
      out.push({
        page,
        x: item.transform[4] + at * perChar,
        // pdf.js measures from the bottom, as PDF itself does.
        y: item.transform[5] - size * 0.2,
        width: perChar * needle.length,
        height: size * 1.2,
      });
    }
  }
  void pageHeight;
  return out;
}

export function requireFile(files: { blob: Blob }[], what: string) {
  if (!files.length) throw new ToolError(`Choose ${what}.`);
  return files[0];
}
