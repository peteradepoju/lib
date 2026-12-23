import {
  ChevronLeft, ChevronRight, Highlighter, Image as ImageIcon, PenLine, Square, Trash2, Type, ZoomIn, ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { openPdf } from "../../lib/books/pdf";
import { clamp, newMark, readMarks, writeMarks, type Mark, type MarkKind } from "../../lib/workshop/marks";
import { Button, cn } from "../ui";
import { SignaturePadInline } from "./signature-pad";

/**
 * The document, open, with whatever you want put on it wherever you want it.
 *
 * Choosing "bottom right, middling" from two dropdowns is a way of describing a placement to a
 * program. This is the other way round: the page is in front of you and you put the thing where it
 * goes. Positions are kept as fractions of the page, so what you see while dragging is what lands
 * in the file whatever the zoom.
 */

const COLOURS = ["#111111", "#c62828", "#1565c0", "#2e7d32", "#f9a825"];

interface Tool { kind: MarkKind; label: string; icon: typeof Type }
/** The marks you drop by tapping the page. A picture and a signature come from their own controls. */
const TOOLS: Tool[] = [
  { kind: "text", label: "Text", icon: Type },
  { kind: "box", label: "Block out", icon: Square },
  { kind: "highlight", label: "Highlight", icon: Highlighter },
];

export function PageEditor({
  file, value, onChange, only,
}: {
  file: Blob | null;
  value: string;
  onChange: (v: string) => void;
  /** A tool that only wants one kind of mark — signing wants a signature, not a paint set. */
  only?: MarkKind[];
}) {
  const marks = readMarks(value);
  const setMarks = (next: Mark[]) => onChange(writeMarks(next));

  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState<MarkKind | null>(null);
  const [signing, setSigning] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; mode: "move" | "size"; ox: number; oy: number; start: Mark } | null>(null);
  const kinds = TOOLS.filter(t => !only || only.includes(t.kind));

  // Draw the page. Re-run on every page or zoom change; pdf.js is opened fresh each time rather
  // than held, because a Workshop file is swapped out from under this more often than not.
  useEffect(() => {
    if (!file) { setPages(0); setSize(null); return; }
    let alive = true;
    let cancel: (() => void) | undefined;
    setBusy(true); setProblem(null);
    void (async () => {
      try {
        const { pdf, close } = await openPdf(await file.arrayBuffer());
        cancel = () => void close();
        if (!alive) return void close();
        setPages(pdf.numPages);
        const n = Math.min(Math.max(1, page), pdf.numPages);
        const p = await pdf.getPage(n);
        const base = p.getViewport({ scale: 1 });
        const want = Math.min(900, Math.max(360, (sheet.current?.parentElement?.clientWidth ?? 700) - 8));
        const viewport = p.getViewport({ scale: (want / base.width) * scale });
        const c = canvas.current;
        if (!c || !alive) return void close();
        c.width = Math.round(viewport.width);
        c.height = Math.round(viewport.height);
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        await p.render({ canvas: c, viewport }).promise;
        if (alive) setSize({ w: c.width, h: c.height });
      } catch (e) {
        if (alive) setProblem((e as Error).message || "This file could not be opened.");
      } finally {
        if (alive) setBusy(false);
        cancel?.();
      }
    })();
    return () => { alive = false; cancel?.(); };
  }, [file, page, scale]);

  useEffect(() => { if (page > pages && pages) setPage(pages); }, [pages, page]);

  const here = marks.filter(m => m.page === page);
  const chosen = marks.find(m => m.id === picked) ?? null;

  const where = (e: { clientX: number; clientY: number }) => {
    const box = sheet.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  };

  /** A tap on the page with a tool chosen drops a new mark there, centred on the tap. */
  const drop = (e: React.PointerEvent) => {
    if (!adding || !size) return;
    const at = where(e);
    const shape: Record<MarkKind, { w: number; h: number }> = {
      text: { w: 0.32, h: 0.035 }, image: { w: 0.3, h: 0.12 },
      box: { w: 0.3, h: 0.05 }, highlight: { w: 0.3, h: 0.03 },
    };
    const { w, h } = shape[adding];
    const m = clamp(newMark({
      page, kind: adding, x: at.x - w / 2, y: at.y - h / 2, w, h,
      colour: adding === "highlight" ? "#f9a825" : "#111111",
      ...(adding === "text" ? { text: "Type here" } : {}),
    }));
    setMarks([...marks, m]);
    setPicked(m.id);
    setAdding(null);
    if (m.kind === "image") setSigning(false);
  };

  const onDown = (e: React.PointerEvent, m: Mark, mode: "move" | "size") => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const at = where(e);
    drag.current = { id: m.id, mode, ox: at.x - m.x, oy: at.y - m.y, start: m };
    setPicked(m.id);
  };

  const onMove = useCallback((e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const at = where(e);
    setMarks(marks.map(m => {
      if (m.id !== d.id) return m;
      return clamp(d.mode === "move"
        ? { ...m, x: at.x - d.ox, y: at.y - d.oy }
        : { ...m, w: at.x - m.x, h: at.y - m.y });
    }));
  }, [marks]);

  const onUp = () => { drag.current = null; };

  const change = (id: string, patch: Partial<Mark>) =>
    setMarks(marks.map(m => (m.id === id ? clamp({ ...m, ...patch }) : m)));
  const drop1 = (id: string) => { setMarks(marks.filter(m => m.id !== id)); setPicked(null); };

  const addPicture = async (f: File | undefined, kind: MarkKind = "image") => {
    if (!f) return;
    const src = await new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); });
    const m = clamp(newMark({ page, kind, x: 0.35, y: 0.45, w: 0.3, h: 0.12, src }));
    setMarks([...marks, m]);
    setPicked(m.id);
  };

  if (!file) return <p className="text-[12.5px] text-muted">Choose a PDF above and it will open here.</p>;

  return (
    <div className="space-y-2" onKeyDown={e => { if (picked && (e.key === "Delete" || e.key === "Backspace") && !(e.target as HTMLElement).closest("input,textarea")) drop1(picked); }}>
      {/* What you can put on the page */}
      <div className="flex flex-wrap items-center gap-1.5">
        {kinds.map(t => (
          <button key={t.kind} type="button"
            onClick={() => setAdding(a => (a === t.kind ? null : t.kind))}
            className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px]",
              adding === t.kind ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-fg")}>
            <t.icon size={13} /> {t.label}
          </button>
        ))}
        {(!only || only.includes("image")) && (
          <>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[12.5px] text-muted hover:text-fg">
              <ImageIcon size={13} /> Picture
              <input type="file" accept="image/*" className="hidden" onChange={e => void addPicture(e.target.files?.[0])} />
            </label>
            <button type="button" onClick={() => setSigning(s => !s)}
              className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px]",
                signing ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-fg")}>
              <PenLine size={13} /> Signature
            </button>
          </>
        )}
        <span className="flex-1" />
        <button type="button" onClick={() => setScale(s => Math.max(0.5, s - 0.25))} aria-label="Smaller"
          className="rounded p-1 text-faint hover:text-fg"><ZoomOut size={15} /></button>
        <button type="button" onClick={() => setScale(s => Math.min(3, s + 0.25))} aria-label="Bigger"
          className="rounded p-1 text-faint hover:text-fg"><ZoomIn size={15} /></button>
      </div>

      {adding && <p className="text-[12px] text-accent">Tap the page where it should go.</p>}

      {signing && (
        <SignaturePadInline onDone={src => {
          const m = clamp(newMark({ page, kind: "image", x: 0.55, y: 0.78, w: 0.3, h: 0.1, src }));
          setMarks([...marks, m]);
          setPicked(m.id);
          setSigning(false);
        }} />
      )}

      {/* The page */}
      <div className="overflow-auto rounded-lg border border-border bg-surface-2 p-2">
        <div ref={sheet} className={cn("relative mx-auto w-fit", adding && "cursor-crosshair")}
          onPointerDown={drop} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <canvas ref={canvas} className="block max-w-full rounded shadow-float" />
          {size && here.map(m => (
            <div key={m.id}
              onPointerDown={e => onDown(e, m, "move")}
              onDoubleClick={() => setPicked(m.id)}
              style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%` }}
              className={cn("absolute touch-none select-none",
                picked === m.id ? "outline outline-2 outline-accent" : "outline outline-1 outline-dashed outline-border-strong")}>
              {m.kind === "image" && m.src && <img src={m.src} alt="" className="pointer-events-none size-full object-contain" draggable={false} />}
              {m.kind === "box" && <div className="size-full" style={{ background: m.colour }} />}
              {m.kind === "highlight" && <div className="size-full opacity-35" style={{ background: m.colour }} />}
              {m.kind === "text" && (
                <span className="pointer-events-none block size-full overflow-hidden whitespace-pre leading-none"
                  style={{ color: m.colour, fontSize: `${m.h * (size.h) * 0.8}px`, fontFamily: "Helvetica, Arial, sans-serif" }}>
                  {m.text}
                </span>
              )}
              {picked === m.id && (
                <span onPointerDown={e => onDown(e, m, "size")}
                  className="absolute -bottom-1.5 -right-1.5 size-3 cursor-nwse-resize rounded-full border border-surface bg-accent" />
              )}
            </div>
          ))}
          {busy && <div className="absolute inset-0 grid place-items-center bg-surface/50 text-[12.5px] text-muted">Opening…</div>}
        </div>
      </div>
      {problem && <p className="text-[12.5px] text-danger">{problem}</p>}

      {/* Which page */}
      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        <button type="button" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1}
          aria-label="Previous page" className="rounded p-1 hover:text-fg disabled:opacity-40"><ChevronLeft size={15} /></button>
        <span>Page {page}{pages ? ` of ${pages}` : ""}</span>
        <button type="button" onClick={() => setPage(p => Math.min(pages || 1, p + 1))} disabled={page >= pages}
          aria-label="Next page" className="rounded p-1 hover:text-fg disabled:opacity-40"><ChevronRight size={15} /></button>
        <span className="flex-1" />
        <span>{marks.length} mark{marks.length === 1 ? "" : "s"} on {new Set(marks.map(m => m.page)).size || 0} page{new Set(marks.map(m => m.page)).size === 1 ? "" : "s"}</span>
      </div>

      {/* The one you have hold of */}
      {chosen && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
          {chosen.kind === "text" && (
            <input value={chosen.text ?? ""} onChange={e => change(chosen.id, { text: e.target.value })}
              aria-label="What it says" placeholder="What it says" className="field min-w-32 flex-1" />
          )}
          {chosen.kind !== "image" && COLOURS.map(c => (
            <button key={c} type="button" onClick={() => change(chosen.id, { colour: c })} aria-label={`Colour ${c}`}
              style={{ background: c }}
              className={cn("size-5 rounded-full border", chosen.colour === c ? "border-accent ring-2 ring-accent/40" : "border-border")} />
          ))}
          <button type="button" onClick={() => change(chosen.id, { page: Math.max(1, chosen.page - 1) })}
            disabled={chosen.page <= 1} className="text-[12px] text-muted hover:text-fg disabled:opacity-40">← page</button>
          <button type="button" onClick={() => change(chosen.id, { page: Math.min(pages, chosen.page + 1) })}
            disabled={chosen.page >= pages} className="text-[12px] text-muted hover:text-fg disabled:opacity-40">page →</button>
          <Button type="button" size="sm" variant="ghost" className="text-danger" onClick={() => drop1(chosen.id)}>
            <Trash2 size={13} /> Remove
          </Button>
        </div>
      )}

      {marks.length > 0 && (
        <button type="button" onClick={() => { setMarks([]); setPicked(null); }}
          className="text-[12px] text-faint hover:text-danger">Clear everything</button>
      )}
    </div>
  );
}
