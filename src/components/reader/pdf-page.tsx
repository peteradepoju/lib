import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { memo, useEffect, useRef } from "react";
import { colorHex, type Highlight, type PageTheme } from "../../lib/model";

export type { PageTheme };

/** The page is drawn once and tinted with a filter, so switching look costs nothing. */
export const PAGE_FILTER: Record<PageTheme, string> = {
  paper: "none",
  sepia: "sepia(0.42) saturate(1.12) brightness(0.97)",
  night: "invert(0.9) hue-rotate(180deg) brightness(0.92) contrast(0.95)",
};

// Find-in-book marks across every page on screen, drawn by the browser's own highlight API so
// nothing has to be inserted into pdf.js's text layer.
const found = new Map<number, Range[]>();
let current: Range | null = null;

function paint() {
  const reg = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  const H = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!reg || !H) return;
  const all = [...found.values()].flat();
  if (all.length) reg.set("find", new H(...all)); else reg.delete("find");
  if (current) reg.set("find-current", new H(current)); else reg.delete("find-current");
}
export function clearFound() { found.clear(); current = null; paint(); }

/** Ranges for every occurrence of `term` inside one rendered text layer. */
function rangesIn(layer: HTMLElement, term: string): Range[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  let text = "";
  const starts: number[] = [];
  for (const n of nodes) { starts.push(text.length); text += n.data; }
  const hay = text.toLowerCase(), needle = term.toLowerCase();
  const out: Range[] = [];
  const at = (i: number) => { let k = starts.length - 1; while (k > 0 && starts[k] > i) k--; return { node: nodes[k], off: i - starts[k] }; };
  for (let i = hay.indexOf(needle); i !== -1 && out.length < 200; i = hay.indexOf(needle, i + needle.length)) {
    const a = at(i), b = at(i + needle.length - 1);
    const r = document.createRange();
    try { r.setStart(a.node, a.off); r.setEnd(b.node, b.off + 1); out.push(r); } catch { /* the layer changed under us */ }
  }
  return out;
}

interface Props {
  pdf: PDFDocumentProxy; n: number; width: number; height: number; scale: number;
  render: boolean; theme: PageTheme; highlights: Highlight[];
  find: string; currentMatch: number | null; flashId: string | null;
}

/**
 * One page: the drawn page, the real words over it, and your highlights under them.
 * Only pages near the screen are drawn; the rest keep their place and stay blank.
 */
export const PdfPage = memo(function PdfPage({ pdf, n, width, height, scale, render, theme, highlights, find, currentMatch, flashId }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  const w = Math.floor(width * scale), h = Math.floor(height * scale);

  useEffect(() => {
    if (!render) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    let layerTask: { cancel: () => void } | null = null;
    const canvasEl = canvasRef.current, textEl = textRef.current;
    ready.current = false;

    void (async () => {
      const page = await pdf.getPage(n);
      if (cancelled || !canvasRef.current) return;
      const viewport = page.getViewport({ scale });
      // Draw at the screen's real pixel density, but never more than 2x: beyond that a large
      // book eats memory for a sharpness nobody can see.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = canvasRef.current;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      task = page.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      try { await task.promise; } catch { return; }
      if (cancelled || !textRef.current) return;

      const { TextLayer } = await import("pdfjs-dist");
      const layer = textRef.current;
      layer.replaceChildren();
      const t = new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport });
      layerTask = t;
      try { await t.render(); } catch { return; }
      if (cancelled) return;
      const end = document.createElement("div");
      end.className = "endOfContent";
      layer.append(end);
      ready.current = true;
      layer.dispatchEvent(new Event("textready"));
    })();

    return () => {
      cancelled = true;
      task?.cancel();
      layerTask?.cancel();
      found.delete(n);
      paint();
      // Give the bitmap back when the page scrolls away, or a long book fills memory.
      if (canvasEl) { canvasEl.width = 0; canvasEl.height = 0; }
      textEl?.replaceChildren();
    };
  }, [pdf, n, scale, render]);

  // Find-in-book marks for this page, re-applied whenever its words finish rendering.
  useEffect(() => {
    const layer = textRef.current;
    if (!layer || !render) return;
    const apply = () => {
      const term = find.trim();
      if (!term) { found.delete(n); paint(); return; }
      const ranges = rangesIn(layer, term);
      found.set(n, ranges);
      if (currentMatch !== null && ranges[currentMatch]) current = ranges[currentMatch];
      paint();
    };
    if (ready.current) apply();
    layer.addEventListener("textready", apply);
    return () => layer.removeEventListener("textready", apply);
  }, [find, currentMatch, n, render]);

  // pdf.js's trick for letting a selection run past the last line of a page.
  useEffect(() => {
    const layer = textRef.current;
    if (!layer) return;
    const down = () => layer.classList.add("selecting");
    const up = () => layer.classList.remove("selecting");
    layer.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    return () => { layer.removeEventListener("pointerdown", down); document.removeEventListener("pointerup", up); };
  }, []);

  return (
    <div data-page={n} className="pdf-page relative mx-auto bg-white"
      style={{ width: w, height: h, boxShadow: "0 1px 3px rgb(0 0 0 / .18), 0 6px 18px rgb(0 0 0 / .08)",
        ["--total-scale-factor" as string]: scale, ["--scale-factor" as string]: scale }}>
      <canvas ref={canvasRef} className="absolute inset-0" style={{ width: w, height: h, filter: PAGE_FILTER[theme] }} />
      {!render && <span className="absolute inset-0 grid place-items-center text-[12px] text-black/25">{n}</span>}
      <div className="pointer-events-none absolute inset-0 z-[1]">
        {highlights.flatMap(hl => (hl.rects ?? []).map(([x, y, rw, rh], i) => (
          <span key={`${hl.id}:${i}`} className={flashId === hl.id ? "mark-flash" : undefined}
            style={{
              position: "absolute", left: `${x * 100}%`, top: `${y * 100}%`, width: `${rw * 100}%`, height: `${rh * 100}%`,
              background: colorHex(hl.color), borderRadius: 2,
              opacity: theme === "night" ? 0.38 : 0.42,
              mixBlendMode: theme === "night" ? "normal" : "multiply",
            }} />
        )))}
        {highlights.filter(hl => hl.note).map(hl => {
          const [x, y] = hl.rects?.[0] ?? [0, 0];
          return <span key={`${hl.id}:note`} title={hl.note} aria-label={`Note: ${hl.note}`}
            style={{ position: "absolute", left: `calc(${x * 100}% - 15px)`, top: `${y * 100}%`, fontSize: 11 }}>✎</span>;
        })}
      </div>
      <div ref={textRef} className="textLayer" />
    </div>
  );
});
