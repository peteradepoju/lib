import {
  AlignCenter, AlignLeft, AlignRight, Bold, ChevronLeft, ChevronRight, Highlighter,
  Image as ImageIcon, Italic, PenLine, Square, Trash2, Type, ZoomIn, ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePageCanvas } from "./page-canvas";
import {
  clamp, cssFont, FONTS, newMark, readMarks, textWidth, writeMarks, type Mark, type MarkKind,
} from "../../lib/workshop/marks";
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

/**
 * Black first, because a redaction is black unless you want it otherwise, and white last, because
 * covering something on a white page with white is occasionally exactly what is wanted.
 */
const COLOURS = [
  ["#000000", "black"], ["#4a4a4a", "grey"], ["#c62828", "red"], ["#ef6c00", "orange"],
  ["#f9a825", "yellow"], ["#2e7d32", "green"], ["#0f766e", "teal"], ["#1565c0", "blue"],
  ["#6a1b9a", "purple"], ["#8d6e63", "brown"], ["#ffffff", "white"],
] as const;

interface Tool { kind: MarkKind; label: string; icon: typeof Type }
/** The marks you drop by tapping the page. A picture and a signature come from their own controls. */
const TOOLS: Tool[] = [
  { kind: "text", label: "Text", icon: Type },
  { kind: "box", label: "Block out", icon: Square },
  { kind: "highlight", label: "Highlight", icon: Highlighter },
];

/** A little on/off button: bold, italic, an alignment. */
function Toggle({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={on}
      className={cn("rounded border px-1.5 py-1",
        on ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-fg")}>
      {children}
    </button>
  );
}

const ALIGNMENTS = [
  ["left", AlignLeft, "Align left"],
  ["centre", AlignCenter, "Align centre"],
  ["right", AlignRight, "Align right"],
] as const;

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

  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState<MarkKind | null>(null);
  const [signing, setSigning] = useState(false);
  /** The text mark being typed into, right where it sits on the page. */
  const [editing, setEditing] = useState<string | null>(null);

  const { canvas, sheet, pages, size, points, busy, problem, where } = usePageCanvas(file, page, scale);
  const drag = useRef<{ id: string; mode: "move" | "size"; ox: number; oy: number; start: Mark } | null>(null);
  const typing = useRef<HTMLInputElement>(null);
  const kinds = TOOLS.filter(t => !only || only.includes(t.kind));

  useEffect(() => { if (page > pages && pages) setPage(pages); }, [pages, page]);

  // Focus after the browser has finished with the click that opened the box. A click moves focus
  // by itself, and that happens after our handler runs, so focusing inside the handler loses.
  useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => { typing.current?.focus(); typing.current?.select(); });
    return () => cancelAnimationFrame(frame);
  }, [editing]);

  const here = marks.filter(m => m.page === page);
  const chosen = marks.find(m => m.id === picked) ?? null;

  /** A tap on the page with a tool chosen drops a new mark there, centred on the tap. */
  const drop = (e: React.PointerEvent) => {
    stopTyping();
    if (!adding || !size) return;
    e.preventDefault();
    const at = where(e);
    const shape: Record<MarkKind, { w: number; h: number }> = {
      text: { w: 0.32, h: 0.035 }, image: { w: 0.3, h: 0.12 },
      box: { w: 0.3, h: 0.05 }, highlight: { w: 0.3, h: 0.03 },
    };
    const { w, h } = shape[adding];
    const m = clamp(newMark({
      page, kind: adding, x: at.x - w / 2, y: at.y - h / 2, w, h,
      colour: adding === "highlight" ? "#f9a825" : "#000000",
      ...(adding === "text" ? { text: "", font: "sans" as const, align: "left" as const } : {}),
    }));
    setMarks([...marks, m]);
    setPicked(m.id);
    setAdding(null);
    // Dropping words on the page and then hunting for a box to type them in is a step too many.
    if (m.kind === "text") setEditing(m.id);
  };

  /** Grows a text mark's box to hold its words. Never shrinks one you deliberately made wider. */
  const fitBox = (id: string) => {
    const m = marks.find(x => x.id === id);
    if (!m || m.kind !== "text" || !points?.w || !m.text) return;
    const needed = textWidth(m.text, pointSize(m), m.font, m.bold, m.italic) / points.w;
    if (needed > m.w) change(id, { w: Math.min(1 - m.x, needed * 1.02) });
  };

  const stopTyping = () => { if (editing) { fitBox(editing); setEditing(null); } };

  const onDown = (e: React.PointerEvent, m: Mark, mode: "move" | "size") => {
    e.stopPropagation();
    e.preventDefault();
    if (editing && editing !== m.id) stopTyping();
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

  /**
   * A type size in points, from and to the only thing a mark actually stores — the height of its
   * box as a fraction of the page. Keeping the box as the truth is what lets the same mark sit on
   * a page of any size, and lets dragging the corner be the size control it looks like.
   */
  const pointSize = (m: Mark) => Math.round(((m.h * (points?.h ?? 842)) * 0.8) * 10) / 10;
  const setPointSize = (m: Mark, pt: number) => {
    if (!points?.h || !(pt > 0)) return;
    change(m.id, { h: Math.max(0.004, pt / 0.8 / points.h) });
  };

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

      {/* The one you have hold of */}
      {chosen && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
          {chosen.kind === "text" && (
            <>
              <input value={chosen.text ?? ""} onChange={e => change(chosen.id, { text: e.target.value })}
                aria-label="What it says" placeholder="What it says" className="field h-8 min-w-32 flex-1 py-0 text-[13px]" />
              <select value={chosen.font ?? "sans"} aria-label="Typeface" title="Typeface"
                onChange={e => change(chosen.id, { font: e.target.value as Mark["font"] })}
                className="field h-8 w-auto py-0 text-[12.5px]"
                style={{ fontFamily: cssFont(chosen.font) }}>
                {FONTS.map(f => <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>{f.label}</option>)}
              </select>
              <div className="flex items-center gap-1">
                <Toggle on={!!chosen.bold} label="Bold" onClick={() => change(chosen.id, { bold: !chosen.bold })}>
                  <Bold size={13} />
                </Toggle>
                <Toggle on={!!chosen.italic} label="Italic" onClick={() => change(chosen.id, { italic: !chosen.italic })}>
                  <Italic size={13} />
                </Toggle>
              </div>
              <div className="flex items-center gap-1">
                {ALIGNMENTS.map(([id, Icon, label]) => (
                  <Toggle key={id} on={(chosen.align ?? "left") === id} label={label}
                    onClick={() => change(chosen.id, { align: id })}><Icon size={13} /></Toggle>
                ))}
              </div>
              <label className="flex items-center gap-1 text-[12px] text-muted">
                <input type="number" min={4} max={200} aria-label="Size in points"
                  value={pointSize(chosen)} onChange={e => setPointSize(chosen, Number(e.target.value))}
                  className="field h-8 w-16 py-0 text-[12.5px]" />
                pt
              </label>
            </>
          )}
          {chosen.kind !== "image" && COLOURS.map(([c, name]) => (
            <button key={c} type="button" onClick={() => change(chosen.id, { colour: c })} aria-label={name} title={name}
              style={{ background: c }}
              className={cn("size-5 rounded-full border", chosen.colour === c ? "border-accent ring-2 ring-accent/40" : "border-border-strong")} />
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

      {/* The page */}
      <div className="overflow-auto rounded-lg border border-border bg-surface-2 p-2">
        <div ref={sheet} className={cn("relative mx-auto w-fit", adding && "cursor-crosshair")}
          onPointerDown={drop} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <canvas ref={canvas} className="block max-w-full rounded shadow-float" />
          {size && here.map(m => {
            // The words are drawn at the same size and face the PDF will use, so what is on screen
            // is the thing itself rather than a stand-in for it.
            const type = m.kind === "text" ? {
              color: m.colour,
              fontSize: `${m.h * size.h * 0.8}px`,
              fontFamily: cssFont(m.font),
              fontWeight: m.bold ? 700 : 400,
              fontStyle: m.italic ? "italic" as const : "normal" as const,
              textAlign: (m.align === "centre" ? "center" : m.align ?? "left") as "left" | "center" | "right",
            } : undefined;
            return (
            <div key={m.id}
              onPointerDown={e => { if (editing !== m.id) onDown(e, m, "move"); }}
              onDoubleClick={() => { if (m.kind === "text") setEditing(m.id); }}
              style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%` }}
              className={cn("absolute touch-none",
                editing === m.id ? "outline outline-2 outline-accent" : "select-none",
                picked === m.id && editing !== m.id ? "outline outline-2 outline-accent"
                  : editing !== m.id && "outline outline-1 outline-dashed outline-border-strong")}>
              {m.kind === "image" && m.src && <img src={m.src} alt="" className="pointer-events-none size-full object-contain" draggable={false} />}
              {m.kind === "box" && <div className="size-full" style={{ background: m.colour }} />}
              {m.kind === "highlight" && <div className="size-full opacity-35" style={{ background: m.colour }} />}
              {m.kind === "text" && (editing === m.id ? (
                <input autoFocus value={m.text ?? ""} aria-label="The words on the page"
                  onChange={e => change(m.id, { text: e.target.value })}
                  ref={typing}
                  onPointerDown={e => e.stopPropagation()}
                  onKeyDown={e => {
                    e.stopPropagation();
                    if (e.key === "Enter" || e.key === "Escape") stopTyping();
                  }}
                  style={type}
                  className="size-full border-0 bg-transparent p-0 leading-none outline-none" />
              ) : (
                <span className="pointer-events-none block size-full whitespace-pre leading-none" style={type}>
                  {m.text || <span className="opacity-40">Double-tap to type</span>}
                </span>
              ))}
              {picked === m.id && editing !== m.id && (
                <span onPointerDown={e => onDown(e, m, "size")}
                  className="absolute -bottom-1.5 -right-1.5 size-3 cursor-nwse-resize rounded-full border border-surface bg-accent" />
              )}
            </div>
            );
          })}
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

      {marks.length > 0 && (
        <button type="button" onClick={() => { setMarks([]); setPicked(null); }}
          className="text-[12px] text-faint hover:text-danger">Clear everything</button>
      )}
    </div>
  );
}
