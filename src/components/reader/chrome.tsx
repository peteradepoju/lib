import {
  ArrowLeft, Bookmark, BookmarkCheck, ChevronDown, ChevronUp, Download, Highlighter, List, Maximize,
  Minus, Moon, PanelLeft, Plus, Search, Sparkles, Square, Sun, Volume2, X,
} from "lucide-react";
import { Link } from "react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Book } from "../../lib/model";
import { toggleBookmark } from "../../lib/reading";
import { bookFile } from "../../lib/sync";
import { cn, toast } from "../ui";
import type { PageTheme } from "./pdf-page";

export type Panel = "contents" | "pages" | "highlights" | "bookmarks" | "find" | "lima";

const NEXT_THEME: Record<PageTheme, PageTheme> = { paper: "sepia", sepia: "night", night: "paper" };
const THEME_LABEL: Record<PageTheme, string> = { paper: "Sepia pages", sepia: "Night pages", night: "Normal pages" };

/**
 * Everything around the page: the bar along the top, the panel down the side, and the page itself
 * as `children`. Shared by both readers, so a PDF and an EPUB feel like the same room.
 *
 * The panel and the page sit in a row INSIDE this layout on purpose. When the panel was a sibling
 * of the page in the reader's own column, a long list of search results grew downwards and squeezed
 * the page area to nothing — which showed up as the page number quietly going wrong.
 */
export function ReaderChrome({ book, page, total, onGo, theme, setTheme, panel, setPanel, quiet, zoom, panels, speak, children }: {
  book: Book; page: number; total: number; onGo: (n: number) => void;
  theme: PageTheme; setTheme: (t: PageTheme) => void;
  panel: Panel | null; setPanel: (p: Panel | null) => void; quiet: boolean;
  zoom?: { scale: number; fitted: boolean; setScale: (s: number) => void; fit: () => void };
  panels: Partial<Record<Panel, ReactNode>>;
  speak?: () => Promise<string>;
  children: ReactNode;
}) {
  const [pageInput, setPageInput] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const shown = useQuietReveal(quiet);
  const bookmarked = book.bookmarks.includes(page);
  const toggle = (p: Panel) => setPanel(panel === p ? null : p);

  const readAloud = async () => {
    if (speaking) { speechSynthesis.cancel(); setSpeaking(false); return; }
    if (!("speechSynthesis" in window)) { toast.error("This browser can't read aloud"); return; }
    if (!speak) return;
    const text = (await speak()).replace(/\n/g, " ").trim();
    if (!text) { toast("There are no words on this page to read. It may be a picture of one."); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    setSpeaking(true);
  };
  useEffect(() => () => { if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); }, []);

  // Bookmarks are drawn here rather than passed in, so they are always offered; the rest appear
  // only when the reader in use has something to put in them.
  const tabs: [Panel, string][] = ([["contents", "Contents"], ["pages", "Pages"], ["highlights", "Highlights"], ["bookmarks", "Bookmarks"], ["find", "Find"], ["lima", "Lima"]] as [Panel, string][])
    .filter(([k]) => k === "bookmarks" || panels[k] !== undefined);

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col">
      <header className={cn("flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-surface px-2 py-1.5 no-scrollbar",
        quiet && "transition-opacity duration-300 hover:opacity-100 focus-within:opacity-100",
        quiet && !shown && "opacity-0")}>
        <Link to="/catalogue" aria-label="Back to the Catalogue" className="grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2">
          <ArrowLeft size={16} />
        </Link>
        {panels.contents !== undefined && (
          <Icon label="Contents and pages" on={() => toggle(panel === "contents" ? "pages" : "contents")} active={panel === "contents" || panel === "pages"}>
            <PanelLeft size={15} />
          </Icon>
        )}
        <p className="mx-1 hidden min-w-0 max-w-64 truncate text-[13px] font-medium lg:block" title={book.title}>{book.title}</p>
        <span className="flex-1" />

        <div className="flex shrink-0 items-center gap-1 text-[12px]">
          <Icon label="Previous page" on={() => onGo(page - 1)}><ChevronUp size={15} /></Icon>
          <input aria-label="Page number" value={pageInput ?? String(page)}
            onFocus={e => { setPageInput(String(page)); e.currentTarget.select(); }}
            onChange={e => setPageInput(e.target.value)} onBlur={() => setPageInput(null)}
            onKeyDown={e => { if (e.key === "Enter") { onGo(Number(pageInput) || page); e.currentTarget.blur(); } }}
            className="tabular h-7 w-11 rounded border border-border bg-surface text-center" />
          <span className="text-muted">/ {total}</span>
          <Icon label="Next page" on={() => onGo(page + 1)}><ChevronDown size={15} /></Icon>
        </div>

        {zoom && (
          <>
            <span className="mx-1 h-5 w-px shrink-0 bg-border" />
            <Icon label="Zoom out" on={() => zoom.setScale(zoom.scale / 1.15)}><Minus size={14} /></Icon>
            <button onClick={zoom.fit} title="Fit to the width (0)"
              className={cn("tabular h-7 shrink-0 rounded px-1.5 text-[12px] text-muted hover:bg-surface-2", zoom.fitted && "text-accent")}>
              {Math.round(zoom.scale * 100)}%
            </button>
            <Icon label="Zoom in" on={() => zoom.setScale(zoom.scale * 1.15)}><Plus size={14} /></Icon>
          </>
        )}

        <span className="mx-1 h-5 w-px shrink-0 bg-border" />
        {panels.find !== undefined && <Icon label="Find in this book" on={() => toggle("find")} active={panel === "find"}><Search size={15} /></Icon>}
        <Icon label="Highlights" on={() => toggle("highlights")} active={panel === "highlights"}><Highlighter size={15} /></Icon>
        <Icon label={bookmarked ? "Remove this bookmark" : "Bookmark this page"}
          on={() => toast(toggleBookmark(book.id, page) ? `Bookmarked page ${page}` : `Bookmark removed from page ${page}`)} active={bookmarked}>
          {bookmarked ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
        </Icon>
        <Icon label="Bookmarks" on={() => toggle("bookmarks")} active={panel === "bookmarks"}><List size={15} /></Icon>
        {panels.lima !== undefined && <Icon label="Ask Lima about this page" on={() => toggle("lima")} active={panel === "lima"}><Sparkles size={15} /></Icon>}
        <Icon label={THEME_LABEL[theme]} on={() => setTheme(NEXT_THEME[theme])}>
          {theme === "night" ? <Moon size={15} /> : theme === "sepia" ? <span className="size-3.5 rounded-full border border-[#8a6d3b] bg-[#f1e4c6]" /> : <Sun size={15} />}
        </Icon>
        {speak && (
          <Icon label={speaking ? "Stop reading aloud" : "Read this page aloud"} on={() => void readAloud()} active={speaking}>
            {speaking ? <Square size={13} /> : <Volume2 size={15} />}
          </Icon>
        )}
        <Icon label="Full screen" className="hidden sm:grid"
          on={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.(); }}>
          <Maximize size={14} />
        </Icon>
        {book.format !== "paper" && (
          <Icon label="Download the file" className="hidden sm:grid" on={() => void download(book)}><Download size={14} /></Icon>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1">
        {panel && (
          <aside className="absolute inset-y-0 left-0 z-20 flex w-72 max-w-[85vw] flex-col border-r border-border bg-surface shadow-float md:static md:shadow-none">
            <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-border px-2 py-1.5">
              {tabs.map(([k, label]) => (
                <button key={k} onClick={() => setPanel(k)}
                  className={cn("shrink-0 rounded px-2 py-1 text-[12px]", panel === k ? "bg-surface-2 font-medium" : "text-muted hover:text-fg")}>{label}</button>
              ))}
              <span className="flex-1" />
              <button onClick={() => setPanel(null)} aria-label="Close the panel" className="text-faint hover:text-fg"><X size={14} /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {panel === "bookmarks" ? <Bookmarks book={book} onGo={n => { onGo(n); setPanel(null); }} /> : panels[panel]}
            </div>
          </aside>
        )}
        {children}
      </div>
    </div>
  );
}

/**
 * In the Reading Room the bar is out of the way, but it must still be findable on a screen with
 * no hover: it shows itself whenever you touch or move, and fades again once you settle into
 * reading. A panel being open keeps it up.
 */
function useQuietReveal(quiet: boolean) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (!quiet) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wake = () => {
      setShown(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setShown(false), 2600);
    };
    wake();
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, wake, { passive: true });
    return () => {
      if (timer) clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, wake);
    };
  }, [quiet]);
  return shown;
}

function Icon({ label, on, active, className, children }: { label: string; on: () => void; active?: boolean; className?: string; children: ReactNode }) {
  return (
    <button onClick={on} title={label} aria-label={label} aria-pressed={active}
      className={cn("grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg", active && "bg-accent-soft text-accent", className)}>
      {children}
    </button>
  );
}

function Bookmarks({ book, onGo }: { book: Book; onGo: (n: number) => void }) {
  if (!book.bookmarks.length) {
    return <p className="p-4 text-[12px] text-muted">No bookmarks yet. Use the bookmark button to mark a page you want to come back to.</p>;
  }
  return (
    <div className="p-2">
      {book.bookmarks.map(n => (
        <div key={n} className="group flex items-center gap-2 rounded-md p-2 hover:bg-surface-2">
          <button onClick={() => onGo(n)} className="min-w-0 flex-1 text-left text-[12.5px] font-medium">Page {n}</button>
          <button aria-label={`Remove the bookmark on page ${n}`} onClick={() => toggleBookmark(book.id, n)}
            className="text-faint opacity-0 hover:text-danger group-hover:opacity-100 max-sm:opacity-100"><X size={13} /></button>
        </div>
      ))}
    </div>
  );
}

async function download(book: Book) {
  try {
    const blob = await bookFile(book.id);
    if (!blob) { toast.error("That file isn't on this device, and Drive isn't reachable."); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${book.title}.${book.format === "scan" ? "pdf" : book.format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  } catch { toast.error("Couldn't fetch that file"); }
}
