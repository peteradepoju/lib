import { Copy, Sparkles, StickyNote, Trash2, X } from "lucide-react";
import { useState } from "react";
import { HL_COLORS, colorHex, type Book, type Highlight } from "../../lib/model";
import { removeHighlight, setHighlightColor, setHighlightNote } from "../../lib/reading";
import { Button, cn, toast } from "../ui";

/** Where a toolbar should sit so it stays on screen next to what you selected. */
export function anchor(x: number, y: number, w: number, h: number) {
  return {
    top: Math.max(8, Math.min(window.innerHeight - h - 8, y + 10)),
    left: Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)),
  };
}

/** The bar that appears over a selection: pick a colour, add a note, or copy it with its reference. */
export function SelectionBar({ x, y, text, reference, onPick, onDismiss, onExplain }: {
  x: number; y: number; text: string; reference: string;
  onPick: (color: string, note?: string) => void; onDismiss: () => void;
  /** Offered only when Lima has a key; selecting words is also how you ask her about them. */
  onExplain?: () => void;
}) {
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const pos = anchor(x, y, 320, noting ? 150 : 56);
  return (
    <div role="toolbar" aria-label="Highlight" style={{ ...pos, position: "fixed", width: 320 }}
      className="z-50 rounded-xl border border-border bg-surface p-1.5 shadow-float"
      onPointerDown={e => { if (!(e.target as HTMLElement).closest("textarea")) e.preventDefault(); }}>
      <div className="flex items-center gap-1">
        {HL_COLORS.map(([k, label, hex]) => (
          <button key={k} title={`Highlight ${label}`} aria-label={`Highlight ${label}`} onClick={() => onPick(k)}
            className="size-7 rounded-full border-2 border-white shadow-sm transition hover:scale-110 dark:border-surface"
            style={{ background: hex }} />
        ))}
        <span className="mx-0.5 h-5 w-px bg-border" />
        <button title="Add a note" aria-label="Add a note" onClick={() => setNoting(true)}
          className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"><StickyNote size={14} /></button>
        <button title="Copy with the reference" aria-label="Copy with the reference"
          onClick={() => { void navigator.clipboard.writeText(`“${text}” — ${reference}`); toast.success("Copied"); onDismiss(); }}
          className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"><Copy size={14} /></button>
        {onExplain && (
          <button title="Have Lima explain this" aria-label="Have Lima explain this" onClick={onExplain}
            className="grid size-7 place-items-center rounded-md text-accent hover:bg-accent-soft"><Sparkles size={14} /></button>
        )}
      </div>
      {noting && (
        <form className="mt-1.5" onSubmit={e => { e.preventDefault(); onPick("yellow", note.trim() || undefined); }}>
          <textarea autoFocus value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Your note…" aria-label="Note"
            className="field resize-none text-[13px]" />
          <div className="mt-1 flex justify-end"><Button size="sm" variant="primary" type="submit">Save</Button></div>
        </form>
      )}
    </div>
  );
}

/** Tapping a highlight you already made: change its colour, write a note, or take it off. */
export function HighlightEditor({ hl, x, y, reference, onClose }: {
  hl: Highlight; x: number; y: number; reference: string; onClose: () => void;
}) {
  const [note, setNote] = useState(hl.note ?? "");
  const pos = anchor(x, y, 290, 230);
  return (
    <div style={{ ...pos, position: "fixed", width: 290 }} onClick={e => e.stopPropagation()}
      className="z-50 rounded-xl border border-border bg-surface p-3 shadow-float">
      <div className="mb-2 flex items-center gap-1">
        {HL_COLORS.map(([k, label, hex]) => (
          <button key={k} aria-label={`Change to ${label}`} title={label} onClick={() => setHighlightColor(hl.id, k)}
            className={cn("size-6 rounded-full border-2", hl.color === k ? "border-fg" : "border-transparent")} style={{ background: hex }} />
        ))}
        <span className="flex-1" />
        <button onClick={onClose} aria-label="Close" className="text-faint hover:text-fg"><X size={14} /></button>
      </div>
      <p className="serif mb-2 line-clamp-3 border-l-2 pl-2 text-[13px]" style={{ borderColor: colorHex(hl.color) }}>{hl.text}</p>
      <textarea value={note} onChange={e => setNote(e.target.value)} onBlur={() => note !== (hl.note ?? "") && setHighlightNote(hl.id, note)}
        rows={2} placeholder="Add a note…" aria-label="Note on this highlight" className="field resize-none text-[13px]" />
      <div className="mt-2 flex items-center gap-1 text-[12px]">
        <button onClick={() => { void navigator.clipboard.writeText(`“${hl.text}” — ${reference}`); toast.success("Copied"); }}
          className="flex items-center gap-1 rounded px-1.5 py-1 text-muted hover:bg-surface-2"><Copy size={12} /> Copy</button>
        <span className="flex-1" />
        <button onClick={() => { removeHighlight(hl.id); onClose(); }}
          className="flex items-center gap-1 rounded px-1.5 py-1 text-danger hover:bg-danger/10"><Trash2 size={12} /> Delete</button>
      </div>
    </div>
  );
}

/** The list of everything you marked in this book, in the side panel. */
export function HighlightList({ book, highlights, onGo }: { book: Book; highlights: Highlight[]; onGo: (h: Highlight) => void }) {
  const [color, setColor] = useState<string | null>(null);
  const list = highlights.filter(h => !color || h.color === color);
  return (
    <div className="p-2">
      <div className="mb-2 flex flex-wrap gap-1 px-1">
        <button onClick={() => setColor(null)}
          className={cn("h-6 rounded-full border px-2 text-[11px]", !color ? "border-accent text-accent" : "border-border text-muted")}>All</button>
        {HL_COLORS.map(([k, label, hex]) => (
          <button key={k} aria-label={`Only ${label}`} title={label} onClick={() => setColor(color === k ? null : k)}
            className={cn("size-6 rounded-full border-2", color === k ? "border-fg" : "border-transparent")} style={{ background: hex }} />
        ))}
      </div>
      {!list.length ? (
        <p className="p-2 text-[12px] text-muted">
          {highlights.length ? "Nothing in that colour." : `Select words in ${book.title} and pick a colour.`}
        </p>
      ) : list.map(h => (
        <button key={h.id} onClick={() => onGo(h)} className="mb-1 flex w-full gap-2 rounded-md p-2 text-left hover:bg-surface-2">
          <span className="w-1 shrink-0 rounded-full" style={{ background: colorHex(h.color) }} />
          <span className="min-w-0 flex-1">
            <span className="serif line-clamp-3 text-[12.5px] leading-snug">{h.text}</span>
            {h.note && <span className="mt-0.5 block truncate text-[11px] text-muted">✎ {h.note}</span>}
            <span className="text-[10px] text-faint">p. {h.page}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
