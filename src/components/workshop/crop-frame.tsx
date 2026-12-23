import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { clampFrame, readFrame, WHOLE_PAGE, writeFrame, type Frame } from "../../lib/workshop/marks";
import { Button, cn } from "../ui";
import { usePageCanvas } from "./page-canvas";

/**
 * The part of the page to keep, drawn around rather than typed in.
 *
 * "Trim 10mm from each edge" asks you to measure a page you cannot see and trust the arithmetic.
 * Here the page is in front of you: drag a frame around what should stay, and everything that goes
 * is dimmed, so there is nothing left to imagine.
 */

/** The eight places you can take hold of a frame, and which edges each one moves. */
const GRIPS = [
  { at: "-top-1 -left-1 cursor-nwse-resize", e: ["l", "t"] },
  { at: "-top-1 left-1/2 -translate-x-1/2 cursor-ns-resize", e: ["t"] },
  { at: "-top-1 -right-1 cursor-nesw-resize", e: ["r", "t"] },
  { at: "top-1/2 -right-1 -translate-y-1/2 cursor-ew-resize", e: ["r"] },
  { at: "-bottom-1 -right-1 cursor-nwse-resize", e: ["r", "b"] },
  { at: "-bottom-1 left-1/2 -translate-x-1/2 cursor-ns-resize", e: ["b"] },
  { at: "-bottom-1 -left-1 cursor-nesw-resize", e: ["l", "b"] },
  { at: "top-1/2 -left-1 -translate-y-1/2 cursor-ew-resize", e: ["l"] },
] as const;

export function CropFrame({ file, value, onChange }: { file: Blob | null; value: string; onChange: (v: string) => void }) {
  const frame = readFrame(value) ?? WHOLE_PAGE;
  const set = (f: Frame) => onChange(writeFrame(f));

  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1);
  const { canvas, sheet, pages, size, busy, problem, where } = usePageCanvas(file, page, scale);
  const drag = useRef<{ edges: readonly string[] | null; from: Frame; at: { x: number; y: number } } | null>(null);

  useEffect(() => { if (page > pages && pages) setPage(pages); }, [pages, page]);

  const down = (e: React.PointerEvent, edges: readonly string[] | null) => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { edges, from: frame, at: where(e) };
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const now = where(e);
    const dx = now.x - d.at.x, dy = now.y - d.at.y;
    const f = { ...d.from };
    if (!d.edges) {
      // The whole frame, moved.
      f.x += dx; f.y += dy;
    } else {
      // An edge, moved: the opposite edge stays put, so both the start and the span change.
      if (d.edges.includes("l")) { f.x = d.from.x + dx; f.w = d.from.w - dx; }
      if (d.edges.includes("r")) { f.w = d.from.w + dx; }
      if (d.edges.includes("t")) { f.y = d.from.y + dy; f.h = d.from.h - dy; }
      if (d.edges.includes("b")) { f.h = d.from.h + dy; }
      // Dragging an edge past its opposite flips the frame rather than inverting it.
      if (f.w < 0) { f.x += f.w; f.w = -f.w; }
      if (f.h < 0) { f.y += f.h; f.h = -f.h; }
    }
    set(clampFrame(f));
  };

  const up = () => { drag.current = null; };

  if (!file) return <p className="text-[12.5px] text-muted">Choose a PDF above and it will open here.</p>;

  const pct = (n: number) => `${n * 100}%`;
  const kept = Math.round(frame.w * frame.h * 100);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
        <span>Drag the frame around what should stay.</span>
        <Button type="button" size="sm" variant="ghost" onClick={() => set(WHOLE_PAGE)}>The whole page</Button>
        <span className="flex-1" />
        <button type="button" onClick={() => setScale(s => Math.max(0.5, s - 0.25))} aria-label="Smaller"
          className="rounded p-1 text-faint hover:text-fg"><ZoomOut size={15} /></button>
        <button type="button" onClick={() => setScale(s => Math.min(3, s + 0.25))} aria-label="Bigger"
          className="rounded p-1 text-faint hover:text-fg"><ZoomIn size={15} /></button>
      </div>

      <div className="overflow-auto rounded-lg border border-border bg-surface-2 p-2">
        <div ref={sheet} className="relative mx-auto w-fit touch-none" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <canvas ref={canvas} className="block max-w-full rounded shadow-float" />
          {size && (
            <>
              {/* What goes, dimmed: four bands around the frame rather than a hole in an overlay,
                  so the kept part takes no paint at all and stays true to what you will get. */}
              <div className="pointer-events-none absolute inset-x-0 top-0 bg-black/55" style={{ height: pct(frame.y) }} />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55" style={{ height: pct(1 - frame.y - frame.h) }} />
              <div className="pointer-events-none absolute left-0 bg-black/55"
                style={{ top: pct(frame.y), height: pct(frame.h), width: pct(frame.x) }} />
              <div className="pointer-events-none absolute right-0 bg-black/55"
                style={{ top: pct(frame.y), height: pct(frame.h), width: pct(1 - frame.x - frame.w) }} />

              <div aria-label="What to keep" onPointerDown={e => down(e, null)}
                style={{ left: pct(frame.x), top: pct(frame.y), width: pct(frame.w), height: pct(frame.h) }}
                className="absolute cursor-move outline outline-2 outline-accent">
                {GRIPS.map(g => (
                  <span key={g.e.join("")} onPointerDown={e => down(e, g.e)}
                    className={cn("absolute size-2.5 rounded-full border border-surface bg-accent", g.at)} />
                ))}
              </div>
            </>
          )}
          {busy && <div className="absolute inset-0 grid place-items-center bg-surface/50 text-[12.5px] text-muted">Opening…</div>}
        </div>
      </div>
      {problem && <p className="text-[12.5px] text-danger">{problem}</p>}

      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        <button type="button" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1}
          aria-label="Previous page" className="rounded p-1 hover:text-fg disabled:opacity-40"><ChevronLeft size={15} /></button>
        <span>Page {page}{pages ? ` of ${pages}` : ""}</span>
        <button type="button" onClick={() => setPage(p => Math.min(pages || 1, p + 1))} disabled={page >= pages}
          aria-label="Next page" className="rounded p-1 hover:text-fg disabled:opacity-40"><ChevronRight size={15} /></button>
        <span className="flex-1" />
        <span>{kept >= 100 ? "the whole page kept" : `${kept}% of the page kept`}</span>
      </div>
    </div>
  );
}
