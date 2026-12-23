import type { PDFDocument, PDFFont } from "@cantoo/pdf-lib";
import { newId } from "../model";

/**
 * Things you put on a page yourself, wherever you want them.
 *
 * A mark's position is kept as fractions of the page **as you see it** — 0 to 1 from the top-left
 * corner — rather than in points. That survives zooming, a different screen, and a page that is
 * not the same size as its neighbours, and it is the only frame of reference a person actually has
 * while dragging something around.
 */

export type MarkKind = "text" | "image" | "box" | "highlight";

export interface Mark {
  id: string;
  /** 1-based, as pages are counted everywhere a person can see them. */
  page: number;
  kind: MarkKind;
  /** All four are fractions of the displayed page, from its top-left corner. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** For text. */
  text?: string;
  /** For an image or a signature: a data URL. */
  src?: string;
  /** #rrggbb. Text and box colour; a highlight is this colour at a quarter strength. */
  colour?: string;
}

export const newMark = (m: Omit<Mark, "id">): Mark => ({ id: newId(), ...m });

/** Keeps a mark on its page. A mark dragged off the edge is lost, and looks like a bug. */
export function clamp(m: Mark): Mark {
  const w = Math.min(1, Math.max(0.004, m.w));
  const h = Math.min(1, Math.max(0.004, m.h));
  return { ...m, w, h, x: Math.min(1 - w, Math.max(0, m.x)), y: Math.min(1 - h, Math.max(0, m.y)) };
}

/**
 * Where a mark lands in the page's own coordinates, and how far to turn it so that it sits upright
 * once the page has been rotated for display.
 *
 * PDF measures from the bottom-left and knows nothing of the rotation a viewer applies; a person
 * places things on the page in front of them, which is the rotated one. This is the whole of the
 * difference between the two, and the only place it is dealt with.
 *
 * `x`/`y` are what pdf-lib wants: the corner it rotates the drawing about.
 */
export function placeOnPage(
  m: Pick<Mark, "x" | "y" | "w" | "h">,
  pageWidth: number,
  pageHeight: number,
  rotation = 0,
): { x: number; y: number; width: number; height: number; angle: number } {
  const W = pageWidth, H = pageHeight;
  const r = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  // The page as displayed: a quarter turn swaps its sides.
  const Wd = r === 90 || r === 270 ? H : W;
  const Hd = r === 90 || r === 270 ? W : H;
  const width = m.w * Wd;
  const height = m.h * Hd;

  switch (r) {
    case 90: return { x: (m.y + m.h) * W, y: m.x * H, width, height, angle: 90 };
    case 180: return { x: (1 - m.x) * W, y: (m.y + m.h) * H, width, height, angle: 180 };
    case 270: return { x: (1 - m.y - m.h) * W, y: (1 - m.x) * H, width, height, angle: 270 };
    default: return { x: m.x * W, y: (1 - m.y - m.h) * H, width, height, angle: 0 };
  }
}

/** #rrggbb to the 0–1 triple pdf-lib wants. Anything unreadable comes back black rather than throwing. */
export function readColour(hex = "#000000"): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** An image mark's bytes, embedded once per distinct picture rather than once per mark. */
async function embed(doc: PDFDocument, src: string, cache: Map<string, unknown>) {
  const had = cache.get(src);
  if (had) return had;
  const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
  const png = /^data:image\/png/i.test(src) || !/^data:image\/jpe?g/i.test(src);
  const image = png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes).catch(() => doc.embedPng(bytes));
  cache.set(src, image);
  return image;
}

/**
 * Draws the marks onto the document. Pages are 1-based and anything pointing past the end is
 * skipped rather than throwing: a mark can outlive the page it was put on if pages are removed
 * afterwards, and losing one mark is better than losing the work.
 */
export async function applyMarks(doc: PDFDocument, marks: Mark[]): Promise<number> {
  if (!marks.length) return 0;
  const { degrees, rgb, StandardFonts } = await import("@cantoo/pdf-lib");
  const pages = doc.getPages();
  const cache = new Map<string, unknown>();
  let font: PDFFont | null = null;
  let drawn = 0;

  for (const m of marks) {
    const page = pages[m.page - 1];
    if (!page) continue;
    const { width: pw, height: ph } = page.getSize();
    const rot = page.getRotation().angle;
    const at = placeOnPage(m, pw, ph, rot);
    const [r, g, b] = readColour(m.colour);

    if (m.kind === "image" && m.src) {
      page.drawImage(await embed(doc, m.src, cache) as never, {
        x: at.x, y: at.y, width: at.width, height: at.height, rotate: degrees(at.angle),
      });
    } else if (m.kind === "box") {
      page.drawRectangle({ x: at.x, y: at.y, width: at.width, height: at.height, rotate: degrees(at.angle), color: rgb(r, g, b) });
    } else if (m.kind === "highlight") {
      page.drawRectangle({
        x: at.x, y: at.y, width: at.width, height: at.height, rotate: degrees(at.angle),
        color: rgb(r, g, b), opacity: 0.35,
      });
    } else if (m.kind === "text" && m.text?.trim()) {
      font ??= await doc.embedFont(StandardFonts.Helvetica);
      // The box is what was drawn on screen; the text sits on a baseline a fifth up from its foot.
      const size = Math.max(4, at.height * 0.8);
      const lift = at.height * 0.2;
      const along = (dx: number, dy: number) => {
        const rad = (at.angle * Math.PI) / 180;
        return { x: at.x + dx * Math.cos(rad) - dy * Math.sin(rad), y: at.y + dx * Math.sin(rad) + dy * Math.cos(rad) };
      };
      const foot = along(0, lift);
      page.drawText(m.text, { x: foot.x, y: foot.y, size, font, color: rgb(r, g, b), rotate: degrees(at.angle) });
    } else {
      continue;
    }
    drawn++;
  }
  return drawn;
}

/** Marks come to and from a tool's options as text, because that is what an option is. */
export const readMarks = (value: string): Mark[] => {
  if (!value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(m => m && typeof m.page === "number") : [];
  } catch { return []; }
};
export const writeMarks = (marks: Mark[]) => (marks.length ? JSON.stringify(marks) : "");
