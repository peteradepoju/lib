import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { BookDoc } from "../../lib/actions";
import { colorHex, type Book, type Highlight, type PageTheme } from "../../lib/model";
import { addTextHighlight } from "../../lib/reading";
import { useColl } from "../../lib/store";
import { Spinner, cn, toast } from "../ui";
import { HighlightEditor, HighlightList, SelectionBar } from "./marks";
import { ReaderChrome, type Panel } from "./chrome";
import { LimaPanel, type LimaAsk } from "./lima-panel";
import { hasKey } from "../../lib/gemini";

// A reflowable book, set in real columns: a page turn moves by a page, not by a scroll. On a wide
// screen it opens into a two-page spread, the way a book does.
//
// Highlights are stored as a range of characters inside one paragraph, never as boxes: the text
// reflows at every width and font size, and a box would end up over the wrong words.

const GAP = 56;
/**
 * The measure: how wide a column of text is allowed to get, in multiples of the font size.
 * Around 34em lands near 70 characters a line, which is what a typesetter would aim for. Without
 * it a wide screen gives one column of 150 characters, which is miserable to read.
 */
const MEASURE = 34;

interface Sel { ch: number; p: number; from: number; to: number; text: string; x: number; y: number }

export function TextReader({ book, doc, theme, setTheme, onPage, panel, setPanel, quiet, openAt }: {
  book: Book; doc: BookDoc; theme: PageTheme; setTheme: (t: PageTheme) => void;
  /** The page you are on, and whether that is the end of the book. */
  onPage: (n: number, atEnd: boolean) => void;
  panel: Panel | null; setPanel: (p: Panel | null) => void; quiet: boolean;
  /** Where to open: a page asked for in the address, else where you stopped. */
  openAt: number;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const leaf = useRef<HTMLDivElement>(null);
  const [ch, setCh] = useState(0);
  const [leafPage, setLeafPage] = useState(0);
  const [leafCount, setLeafCount] = useState(1);
  // The width text actually gets, inside the padding. Measured rather than assumed: using the
  // padded width made the columns too wide to fit, and turned pages by the wrong distance.
  const [avail, setAvail] = useState(0);
  const [fontSize, setFontSize] = useState(() => {
    try { return Number(localStorage.getItem("lib:reader:size")) || 18; } catch { return 18; }
  });
  // How far into the chapter we are aiming for, when the chapter is not measured yet. A chapter's
  // page count is only known after it has been laid out, so a jump lands in two steps.
  const pendingFrac = useRef<number | null>(null);
  // Bumped by every jump, so the chapter is always re-measured before landing — even a jump
  // inside the chapter you are already in, where the page count may not be known yet.
  const [jump, setJump] = useState(0);
  const [sel, setSel] = useState<Sel | null>(null);
  const [openHl, setOpenHl] = useState<{ id: string; x: number; y: number } | null>(null);
  const [limaAsk, setLimaAsk] = useState<LimaAsk | null>(null);
  const limaReady = hasKey();

  const rows = useColl("highlights");
  const highlights = useMemo(() => rows.filter(h => h.bookId === book.id).sort((a, b) => a.page - b.page || a.at - b.at), [rows, book.id]);
  const inChapter = useMemo(() => highlights.filter(h => h.ch === ch), [highlights, ch]);

  const chapters = doc.chapters;
  const total = book.pages ?? chapters.length;

  // How many words come before each chapter, so a page number can be worked out from where you are.
  const wordsBefore = useMemo(() => {
    const out: number[] = [];
    let n = 0;
    for (const c of chapters) { out.push(n); n += c.paras.reduce((m, p) => m + (p.match(/\S+/g)?.length ?? 0), 0); }
    out.push(n);
    return out;
  }, [chapters]);
  const totalWords = wordsBefore[wordsBefore.length - 1] || 1;

  /**
   * The page you are on, counted across the whole book rather than the chapter. A reflowable book
   * has no pages of its own, so this is worked out from how many words are behind you. Jumping to
   * a page can therefore land a page either side of the one asked for; the chapter is always right.
   */
  const pageNow = useMemo(() => {
    const within = leafCount > 1 ? leafPage / leafCount : 0;
    const words = wordsBefore[ch] + within * (wordsBefore[ch + 1] - wordsBefore[ch]);
    return Math.max(1, Math.min(total, Math.round((words / totalWords) * total) + 1));
  }, [ch, leafPage, leafCount, wordsBefore, totalWords, total]);
  /**
   * The last page of the last chapter, said plainly. The page number is worked out from how many
   * words are behind you and rounded, so it can stop a page short of the total — a short final
   * chapter would then never offer to finish the book.
   */
  const atEnd = ch >= chapters.length - 1 && leafPage >= leafCount - 1;
  useEffect(() => { onPage(pageNow, atEnd); }, [pageNow, atEnd, onPage]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      setAvail(Math.max(0, el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  // Two columns only when each can still be a comfortable measure; otherwise one, centred.
  const measurePx = MEASURE * fontSize;
  const columns = Math.max(1, Math.min(2, Math.floor((avail + GAP) / (measurePx + GAP))));
  const leafWidth = Math.min(avail, columns * measurePx + (columns - 1) * GAP);
  const stride = leafWidth + GAP;

  // Re-measure after every layout change. scrollWidth tells us how many pages the chapter became.
  useLayoutEffect(() => {
    const el = leaf.current;
    if (!el || !leafWidth) return;
    const count = Math.max(1, Math.round((el.scrollWidth + GAP) / stride));
    setLeafCount(count);
    if (pendingFrac.current !== null) {
      const frac = pendingFrac.current;
      pendingFrac.current = null;
      setLeafPage(Math.max(0, Math.min(count - 1, Math.round(frac * count))));
      return;
    }
    setLeafPage(p => Math.min(p, count - 1));
  }, [ch, leafWidth, stride, fontSize, columns, chapters, jump]);

  const turn = useCallback((delta: number) => {
    setLeafPage(p => {
      const next = p + delta;
      if (next < 0) {
        if (ch === 0) return 0;
        setCh(ch - 1);
        return Number.MAX_SAFE_INTEGER; // clamped to the last page once the new chapter is measured
      }
      if (next >= leafCount) {
        if (ch >= chapters.length - 1) return p;
        setCh(ch + 1);
        return 0;
      }
      return next;
    });
  }, [ch, leafCount, chapters.length]);

  // Going back a chapter lands on its last page, which is only known after it is measured.
  useLayoutEffect(() => {
    if (leafPage === Number.MAX_SAFE_INTEGER) setLeafPage(Math.max(0, leafCount - 1));
  }, [leafPage, leafCount]);

  const goToPage = useCallback((want: number) => {
    const target = Math.max(1, Math.min(total, want));
    const words = ((target - 1) / total) * totalWords;
    let c = 0;
    while (c < chapters.length - 1 && wordsBefore[c + 1] <= words) c++;
    const span = wordsBefore[c + 1] - wordsBefore[c];
    const frac = span > 0 ? (words - wordsBefore[c]) / span : 0;
    // The target chapter has not been laid out yet, so how many pages it has is not known here.
    // Remember how far in to go, and land once it has been measured.
    pendingFrac.current = frac;
    setCh(c);
    setJump(j => j + 1);
  }, [total, totalWords, chapters.length, wordsBefore]);

  // Open where the address asked, once there is a measured chapter to aim at.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !leafWidth) return;
    opened.current = true;
    if (openAt > 1) goToPage(openAt);
  }, [leafWidth, openAt, goToPage]);

  const goToHighlight = useCallback((h: Highlight) => {
    if (h.ch === undefined) return;
    setCh(h.ch);
    setLeafPage(0);
    setPanel(null);
    // Once the paragraph is on screen, bring its page into view.
    setTimeout(() => {
      const el = leaf.current?.querySelector<HTMLElement>(`[data-p="${h.p}"]`);
      const box = leaf.current;
      if (!el || !box) return;
      const x = el.getBoundingClientRect().left - box.getBoundingClientRect().left;
      setLeafPage(Math.max(0, Math.round(x / stride)));
    }, 60);
  }, [setPanel, stride]);

  // Selecting words: which paragraph, and where inside it.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      const s = document.getSelection();
      const box = leaf.current;
      if (!s || s.isCollapsed || !box || !s.rangeCount) { setSel(null); return; }
      const range = s.getRangeAt(0);
      if (!box.contains(range.commonAncestorContainer)) { setSel(null); return; }
      const para = (range.startContainer.nodeType === 1 ? range.startContainer as HTMLElement : range.startContainer.parentElement)?.closest<HTMLElement>("[data-p]");
      if (!para) { setSel(null); return; }
      const p = Number(para.dataset.p);
      const full = chapters[ch]?.paras[p] ?? "";
      const text = range.toString().replace(/\s+/g, " ").trim();
      if (!text) { setSel(null); return; }
      // Offsets measured against the paragraph's own text, so they survive reflow.
      const before = document.createRange();
      before.selectNodeContents(para);
      before.setEnd(range.startContainer, range.startOffset);
      const from = before.toString().length;
      const rects = range.getClientRects();
      const last = rects[rects.length - 1];
      if (!last) { setSel(null); return; }
      setSel({ ch, p, from, to: Math.min(full.length, from + text.length), text, x: last.right, y: last.bottom });
    };
    const on = () => { if (t) clearTimeout(t); t = setTimeout(check, 250); };
    document.addEventListener("selectionchange", on);
    return () => { document.removeEventListener("selectionchange", on); if (t) clearTimeout(t); };
  }, [ch, chapters]);

  const makeHighlight = (color: string, note?: string) => {
    if (!sel) return;
    addTextHighlight(book.id, pageNow, sel.ch, sel.p, sel.from, sel.to, sel.text, color, note);
    document.getSelection()?.removeAllRanges();
    setSel(null);
    toast.success(note ? "Highlighted, with your note" : "Highlighted");
  };

  // Keyboard and taps.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " " || e.key === "j") { e.preventDefault(); turn(1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp" || e.key === "k") { e.preventDefault(); turn(-1); }
      else if (e.key === "+" || e.key === "=") setSize_(1);
      else if (e.key === "-") setSize_(-1);
      else if (e.key === "Escape") { setPanel(null); setOpenHl(null); setSel(null); }
    };
    const setSize_ = (d: number) => setFontSize(f => {
      const v = Math.max(13, Math.min(30, f + d));
      try { localStorage.setItem("lib:reader:size", String(v)); } catch { /* no storage */ }
      return v;
    });
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [turn, setPanel]);

  const look = doc.look ?? {};
  const bg = theme === "night" ? "#0d0d0f" : theme === "sepia" ? "#e9e0c9" : (look.bg || "var(--surface)");
  const fg = theme === "night" ? "#c9c5bd" : theme === "sepia" ? "#3b3326" : (look.fg || "var(--fg)");
  const chapter = chapters[ch];
  const reference = `${book.title}, p. ${pageNow}`;
  const openHighlight = openHl ? highlights.find(h => h.id === openHl.id) : undefined;

  return (
    <>
      <ReaderChrome
        book={book} page={pageNow} total={total} onGo={goToPage}
        theme={theme} setTheme={setTheme} panel={panel} setPanel={setPanel} quiet={quiet}
        speak={async () => chapters[ch]?.paras.join(" ") ?? ""}
        panels={{
          contents: (
            <div className="p-1.5">
              {chapters.map((c, i) => (
                <button key={i} onClick={() => { setCh(i); setLeafPage(0); setPanel(null); }}
                  className={cn("block w-full truncate rounded px-2 py-1.5 text-left text-[12.5px] hover:bg-surface-2", i === ch && "bg-surface-2 font-medium")}
                  title={c.title}>{c.title}</button>
              ))}
            </div>
          ),
          highlights: <HighlightList book={book} highlights={highlights} onGo={goToHighlight} />,
          lima: <LimaPanel book={book} page={pageNow} ask={limaAsk} setAsk={setLimaAsk}
            pageText={async () => chapters[ch]?.paras.join("\n\n") ?? ""} />,
        }}>
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden" style={{ background: bg, color: fg }}>
        {!chapter ? <div className="grid h-full place-items-center"><Spinner /></div> : (
          <>
            <div ref={viewport} className="absolute inset-0 flex justify-center overflow-hidden px-5 py-8 sm:px-14">
              {/* Clipped to exactly one page's width, or the next page bleeds into the margin. */}
              <div className="relative h-full overflow-hidden" style={{ width: leafWidth || undefined }}>
              <div ref={leaf} className="leaf serif"
                onClick={e => {
                  if (document.getSelection()?.toString()) return;
                  const mark = (e.target as HTMLElement).closest<HTMLElement>("[data-hl]");
                  setOpenHl(mark ? { id: mark.dataset.hl!, x: e.clientX, y: e.clientY } : null);
                }}
                style={{
                  width: leafWidth || undefined, columnCount: columns, ["--leaf-gap" as string]: `${GAP}px`,
                  fontSize, lineHeight: 1.62, transform: `translateX(-${leafPage * stride}px)`,
                  transition: "transform .22s cubic-bezier(.2,.8,.2,1)",
                }}>
                <h2 className="serif text-[1.4em]">{chapter.title}</h2>
                {chapter.paras.map((text, p) => (
                  <p key={p} data-p={p}>{renderParagraph(text, inChapter.filter(h => h.p === p), theme)}</p>
                ))}
              </div>
              </div>
            </div>

            {/* A tap on either edge turns the page, the way a thumb does. */}
            <button aria-label="Previous page" onClick={() => turn(-1)}
              className="absolute inset-y-0 left-0 w-10 cursor-w-resize opacity-0 focus-visible:opacity-100 sm:w-14" />
            <button aria-label="Next page" onClick={() => turn(1)}
              className="absolute inset-y-0 right-0 w-10 cursor-e-resize opacity-0 focus-visible:opacity-100 sm:w-14" />

            <div className={cn("pointer-events-none absolute inset-x-0 bottom-2 flex justify-center text-[11px] opacity-60 transition-opacity", quiet && "opacity-0")}>
              <span className="tabular">{chapter.title} · {leafPage + 1} / {leafCount}</span>
              </div>
            </>
          )}
        </div>
      </ReaderChrome>

      {sel && <SelectionBar x={sel.x} y={sel.y} text={sel.text} reference={reference}
        onPick={makeHighlight} onDismiss={() => { document.getSelection()?.removeAllRanges(); setSel(null); }}
        onExplain={limaReady ? () => {
          setLimaAsk({ id: Date.now(), task: "explain", page: pageNow, selection: sel.text });
          setPanel("lima");
          document.getSelection()?.removeAllRanges();
          setSel(null);
        } : undefined} />}
      {openHl && openHighlight && <HighlightEditor hl={openHighlight} x={openHl.x} y={openHl.y} reference={reference} onClose={() => setOpenHl(null)} />}
    </>
  );
}

/**
 * One paragraph with its highlights drawn in. The ranges are cut into pieces rather than
 * overlaid, so they follow the words wherever the text happens to reflow.
 */
function renderParagraph(text: string, marks: Highlight[], theme: string) {
  if (!marks.length) return text;
  const cuts = [...marks]
    .filter(h => h.from !== undefined && h.to !== undefined && h.to > h.from)
    .sort((a, b) => a.from! - b.from!);
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const h of cuts) {
    const from = Math.max(at, Math.min(text.length, h.from!));
    const to = Math.max(from, Math.min(text.length, h.to!));
    if (from > at) out.push(text.slice(at, from));
    if (to > from) {
      out.push(
        <mark key={h.id} data-hl={h.id} title={h.note}
          style={{
            background: colorHex(h.color),
            opacity: theme === "night" ? 0.42 : 0.46,
            mixBlendMode: theme === "night" ? "screen" : "multiply",
            cursor: "pointer",
          }}>
          {text.slice(from, to)}
        </mark>,
      );
    }
    at = to;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
