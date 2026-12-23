import { ToolError } from "./types";

// Where a word sits on a page, so redaction can cover exactly the right part of it.
//
// Placing things by corner used to live here too. Nothing places by corner any more: a mark goes
// where you put it, and lib/workshop/marks.ts turns where you put it into where the page wants it.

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
