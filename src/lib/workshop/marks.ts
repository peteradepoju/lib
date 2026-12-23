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
  /** For text. The three families every PDF reader already has, so nothing is embedded. */
  font?: FontName;
  bold?: boolean;
  italic?: boolean;
  /** For text: where the words sit in the box, which only shows when the box is wider than them. */
  align?: "left" | "centre" | "right";
}

/**
 * The typefaces on offer.
 *
 * These are three of the fourteen a PDF reader is required to have, so choosing one adds nothing to
 * the file and it looks the same wherever it is opened. Embedding a font of your own would mean
 * carrying it in the document — a better-looking option and a much heavier one, and not something
 * to do behind someone's back.
 */
export type FontName = "sans" | "serif" | "mono";

export const FONTS: { id: FontName; label: string; css: string }[] = [
  { id: "sans", label: "Helvetica", css: "Helvetica, Arial, sans-serif" },
  { id: "serif", label: "Times", css: '"Times New Roman", Times, serif' },
  { id: "mono", label: "Courier", css: '"Courier New", Courier, monospace' },
];

/**
 * The base-14 name for a family and a weight, spelled as the PDF specification spells it.
 *
 * These are the names that go into the file, hyphens and all — not pdf-lib's enum keys, which look
 * similar enough to pass a reading and are not the same strings. Times is the odd one out twice
 * over: upright it is "Times-Roman", and its slanted face is Italic where the others are Oblique.
 */
export function standardFont(font: FontName = "sans", bold = false, italic = false): string {
  const stem = { sans: "Helvetica", serif: "Times", mono: "Courier" }[font];
  const slant = font === "serif" ? "Italic" : "Oblique";
  const weight = `${bold ? "Bold" : ""}${italic ? slant : ""}`;
  if (!weight) return font === "serif" ? "Times-Roman" : stem;
  return `${stem}-${weight}`;
}

export const cssFont = (font: FontName = "sans") => FONTS.find(f => f.id === font)!.css;

/**
 * How wide a line of text will be, in points, so a box can be grown to hold it.
 *
 * Measured with the browser's own text metrics against the same family and weight. The browser
 * substitutes its nearest match for a base-14 face — Arial for Helvetica, most often — so this is
 * close rather than exact. It is used to size the outline you drag, never to place anything in the
 * file, where pdf-lib measures with the font's real metrics.
 */
let ruler: CanvasRenderingContext2D | null = null;
export function textWidth(text: string, size: number, font: FontName = "sans", bold = false, italic = false): number {
  if (!text) return 0;
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return 0;
  ruler.font = `${italic ? "italic " : ""}${bold ? "700 " : ""}${size}px ${cssFont(font)}`;
  return ruler.measureText(text).width;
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

/**
 * A point inside a placed drawing, in page coordinates: `dx` along its width and `dy` down from its
 * top, measured in the drawing's own frame so that it follows the drawing when the page is turned.
 */
function along(
  at: { x: number; y: number; angle: number },
  dx: number,
  dy: number,
): { x: number; y: number } {
  const rad = (at.angle * Math.PI) / 180;
  return { x: at.x + dx * Math.cos(rad) - dy * Math.sin(rad), y: at.y + dx * Math.sin(rad) + dy * Math.cos(rad) };
}

/**
 * The picture, fitted inside the box it was placed in and centred, keeping its own proportions.
 *
 * This is what the editor's `object-contain` does on screen, and so what the person saw while they
 * were dragging the thing about. Filling the box instead stretches a signature into a shape nobody
 * ever drew — which is exactly the difference people notice between the app and the saved file.
 */
export function fitInside(
  at: { x: number; y: number; width: number; height: number; angle: number },
  image: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  // A picture with no size divides to infinity rather than to zero, so rule it out before dividing.
  const fit = image.width > 0 && image.height > 0
    ? Math.min(at.width / image.width, at.height / image.height)
    : 0;
  const width = image.width * fit, height = image.height * fit;
  return { ...along(at, (at.width - width) / 2, (at.height - height) / 2), width, height };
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
  const { degrees, rgb } = await import("@cantoo/pdf-lib");
  const pages = doc.getPages();
  const cache = new Map<string, unknown>();
  // One embedded font per family-and-weight actually used, not one per mark.
  const fonts = new Map<string, PDFFont>();
  let drawn = 0;

  for (const m of marks) {
    const page = pages[m.page - 1];
    if (!page) continue;
    const { width: pw, height: ph } = page.getSize();
    const rot = page.getRotation().angle;
    const at = placeOnPage(m, pw, ph, rot);
    const [r, g, b] = readColour(m.colour);

    if (m.kind === "image" && m.src) {
      const image = await embed(doc, m.src, cache) as { width: number; height: number };
      const box = fitInside(at, image);
      page.drawImage(image as never, { ...box, rotate: degrees(at.angle) });
    } else if (m.kind === "box") {
      page.drawRectangle({ x: at.x, y: at.y, width: at.width, height: at.height, rotate: degrees(at.angle), color: rgb(r, g, b) });
    } else if (m.kind === "highlight") {
      page.drawRectangle({
        x: at.x, y: at.y, width: at.width, height: at.height, rotate: degrees(at.angle),
        color: rgb(r, g, b), opacity: 0.35,
      });
    } else if (m.kind === "text" && m.text?.trim()) {
      const name = standardFont(m.font, m.bold, m.italic);
      let font = fonts.get(name);
      if (!font) { font = await doc.embedFont(name as never); fonts.set(name, font); }
      // The box is what was drawn on screen; the text sits on a baseline a fifth up from its foot.
      const size = Math.max(4, at.height * 0.8);
      // Alignment only shows when the box is wider than the words, which is the point of it.
      const slack = Math.max(0, at.width - font.widthOfTextAtSize(m.text, size));
      const indent = m.align === "right" ? slack : m.align === "centre" ? slack / 2 : 0;
      const foot = along(at, indent, at.height * 0.2);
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

/**
 * The part of a page to keep: one rectangle, in the same fractions-of-the-displayed-page terms as
 * a mark. Cropping has no rotation of its own — a crop box is always square to the page — so it
 * needs the axis-aligned box the frame covers rather than a corner and an angle.
 */
export interface Frame { x: number; y: number; w: number; h: number }

export const WHOLE_PAGE: Frame = { x: 0, y: 0, w: 1, h: 1 };

/** Keeps a frame on its page, and wide enough to leave something behind. */
export function clampFrame(f: Frame): Frame {
  const w = Math.min(1, Math.max(0.02, f.w));
  const h = Math.min(1, Math.max(0.02, f.h));
  return { w, h, x: Math.min(1 - w, Math.max(0, f.x)), y: Math.min(1 - h, Math.max(0, f.y)) };
}

/**
 * The frame in the page's own coordinates: where to put the crop box.
 *
 * `view` is the page as a reader sees it before any rotation — for a PDF that is its crop box,
 * which is what a viewer renders and so what the frame was drawn over, and which is not always the
 * whole media box. Offsets matter: a page already cropped once starts somewhere other than zero.
 */
export function frameOnPage(
  f: Frame,
  view: { x: number; y: number; width: number; height: number },
  rotation = 0,
): { x: number; y: number; width: number; height: number } {
  const { width: W, height: H } = view;
  const r = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  // Each case is the inverse of the display mapping `placeOnPage` uses, with the corners sorted so
  // the result reads low-to-high whichever way round the turn put them.
  const span = (a: number, b: number) => ({ from: Math.min(a, b), to: Math.max(a, b) });
  let ux: { from: number; to: number }, uy: { from: number; to: number };
  switch (r) {
    case 90:
      ux = span(f.y * W, (f.y + f.h) * W);
      uy = span(f.x * H, (f.x + f.w) * H);
      break;
    case 180:
      ux = span(W - f.x * W, W - (f.x + f.w) * W);
      uy = span(f.y * H, (f.y + f.h) * H);
      break;
    case 270:
      ux = span(W - f.y * W, W - (f.y + f.h) * W);
      uy = span(H - f.x * H, H - (f.x + f.w) * H);
      break;
    default:
      ux = span(f.x * W, (f.x + f.w) * W);
      uy = span(H - f.y * H, H - (f.y + f.h) * H);
  }
  return { x: view.x + ux.from, y: view.y + uy.from, width: ux.to - ux.from, height: uy.to - uy.from };
}

/** A frame travels as a tool's option the same way marks do. */
export const readFrame = (value: string): Frame | null => {
  if (!value.trim()) return null;
  try {
    const f = JSON.parse(value);
    return f && ["x", "y", "w", "h"].every(k => typeof f[k] === "number") ? clampFrame(f) : null;
  } catch { return null; }
};
export const writeFrame = (f: Frame) => JSON.stringify(clampFrame(f));
