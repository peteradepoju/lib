import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Book, Highlight } from "../../lib/model";
import { addPdfHighlight } from "../../lib/reading";
import { useColl } from "../../lib/store";
import { Button, Spinner, cn, toast } from "../ui";
import { HighlightEditor, HighlightList, SelectionBar } from "./marks";
import { PdfPage, clearFound, type PageTheme } from "./pdf-page";
import { ReaderChrome, type Panel } from "./chrome";
import { LimaPanel, type LimaAsk } from "./lima-panel";
import { hasKey } from "../../lib/gemini";

const GAP = 14, PAD = 16;

interface Sel { rects: Map<number, [number, number, number, number][]>; texts: Map<number, string>; x: number; y: number; text: string }

/**
 * A PDF, as a continuous scroll of real pages. Page positions are worked out once from every
 * page's size, so the scrollbar is honest from the start and jumping to a page is exact.
 */
export function PdfReader({ book, pdf, theme, setTheme, onPage, panel, setPanel, quiet, openAt }: {
  book: Book; pdf: PDFDocumentProxy; theme: PageTheme; setTheme: (t: PageTheme) => void;
  /** The page you are on, and whether that is the end of the book. */
  onPage: (n: number, atEnd: boolean) => void;
  panel: Panel | null; setPanel: (p: Panel | null) => void; quiet: boolean;
  /** Where to open: a page asked for in the address, else where you stopped. */
  openAt: number;
}) {
  const N = pdf.numPages;
  const scroller = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ w: number; h: number }[] | null>(null);
  const [zoom, setZoom] = useState<{ fit: true } | { fit: false; scale: number }>(() => {
    try { const z = Number(localStorage.getItem(`lib:zoom:${book.id}`)); if (z > 0) return { fit: false, scale: z }; } catch { /* no storage */ }
    return { fit: true };
  });
  const [boxW, setBoxW] = useState(800);
  const [page, setPage] = useState(openAt);
  const [near, setNear] = useState<Set<number>>(new Set([1, 2]));
  const [sel, setSel] = useState<Sel | null>(null);
  const [openHl, setOpenHl] = useState<{ id: string; x: number; y: number } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [find, setFind] = useState({ text: "", page: null as number | null, idx: 0 });
  const [limaAsk, setLimaAsk] = useState<LimaAsk | null>(null);
  const limaReady = hasKey();

  const highlights = useHighlights(book.id);
  const byPage = useMemo(() => {
    const m = new Map<number, Highlight[]>();
    for (const h of highlights) m.set(h.page, [...(m.get(h.page) ?? []), h]);
    return m;
  }, [highlights]);

  // Every page's size at 100%, read in batches so a long book opens before they are all known.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
      const out = Array.from({ length: N }, () => ({ w: first.width, h: first.height }));
      if (alive) setSizes([...out]);
      for (let i = 2; i <= N && alive; i++) {
        const v = (await pdf.getPage(i)).getViewport({ scale: 1 });
        out[i - 1] = { w: v.width, h: v.height };
        if (i % 40 === 0 || i === N) if (alive) setSizes([...out]);
      }
    })();
    return () => { alive = false; };
  }, [pdf, N]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => clearFound(), []);

  const maxW = sizes ? Math.max(...sizes.map(s => s.w)) : 600;
  const fitScale = Math.max(0.3, Math.min(3, (boxW - PAD * 2) / maxW));
  const scale = zoom.fit ? Math.min(fitScale, 2) : zoom.scale;

  const tops = useMemo(() => {
    if (!sizes) return [];
    const t: number[] = [];
    let y = PAD;
    for (const s of sizes) { t.push(y); y += Math.floor(s.h * scale) + GAP; }
    t.push(y);
    return t;
  }, [sizes, scale]);

  // Where a smooth scroll is heading, so quick repeated presses keep counting from there.
  const target = useRef<{ page: number; at: number } | null>(null);
  const goTo = useCallback((n: number, smooth = false) => {
    const el = scroller.current;
    if (!el || !tops.length) return;
    const p = Math.max(1, Math.min(N, n));
    target.current = smooth ? { page: p, at: Date.now() } : null;
    el.scrollTo({ top: tops[p - 1] - 8, behavior: smooth ? "smooth" : "auto" });
  }, [tops, N]);
  const from = () => (target.current && Date.now() - target.current.at < 700 ? target.current.page : page);

  // First open: pick up where you stopped.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !tops.length) return;
    opened.current = true;
    requestAnimationFrame(() => goTo(openAt));
  }, [tops, goTo, openAt]);

  // Keep your place when the zoom changes.
  const anchorRef = useRef<{ page: number; frac: number } | null>(null);
  const prevScale = useRef(scale);
  useEffect(() => {
    if (prevScale.current === scale || !anchorRef.current || !tops.length) { prevScale.current = scale; return; }
    prevScale.current = scale;
    const { page: p, frac } = anchorRef.current;
    const el = scroller.current;
    if (el) el.scrollTop = tops[p - 1] + frac * (tops[p] - tops[p - 1]) - 8;
  }, [scale, tops]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el || !tops.length) return;
    const y = el.scrollTop + el.clientHeight * 0.3;
    let lo = 0, hi = N - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tops[mid] <= y) lo = mid; else hi = mid - 1; }
    const p = lo + 1;
    setPage(p);
    onPage(p, p >= N);
    anchorRef.current = { page: p, frac: (el.scrollTop + 8 - tops[p - 1]) / Math.max(1, tops[p] - tops[p - 1]) };
    const top = el.scrollTop - el.clientHeight, bottom = el.scrollTop + el.clientHeight * 2;
    const next = new Set<number>();
    for (let i = 0; i < N; i++) if (tops[i + 1] > top && tops[i] < bottom) next.add(i + 1);
    setNear(cur => (cur.size === next.size && [...next].every(x => cur.has(x)) ? cur : next));
  }, [tops, N, onPage]);
  useEffect(() => { onScroll(); }, [onScroll]);

  const setZoomScale = (s: number) => {
    const v = Math.round(Math.max(0.4, Math.min(4, s)) * 100) / 100;
    setZoom({ fit: false, scale: v });
    try { localStorage.setItem(`lib:zoom:${book.id}`, String(v)); } catch { /* no storage */ }
  };
  const fit = () => { setZoom({ fit: true }); try { localStorage.removeItem(`lib:zoom:${book.id}`); } catch { /* no storage */ } };

  // Selecting words anywhere across the pages on screen.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      const s = document.getSelection();
      const el = scroller.current;
      if (!s || s.isCollapsed || !el || !s.rangeCount) { setSel(null); return; }
      const range = s.getRangeAt(0);
      if (!el.contains(range.commonAncestorContainer)) { setSel(null); return; }
      const rects = new Map<number, [number, number, number, number][]>(), texts = new Map<number, string>();
      let last: DOMRect | null = null;
      for (const pageEl of el.querySelectorAll<HTMLElement>("[data-page]")) {
        const layer = pageEl.querySelector<HTMLElement>(".textLayer");
        if (!layer || !range.intersectsNode(layer)) continue;
        const r = range.cloneRange();
        if (!layer.contains(r.startContainer)) r.setStart(layer, 0);
        if (!layer.contains(r.endContainer)) r.setEnd(layer, layer.childNodes.length);
        const box = pageEl.getBoundingClientRect();
        const list = mergeRects([...r.getClientRects()].filter(x => x.width > 1 && x.height > 1 && x.height < box.height * 0.2))
          .map(x => [(x.left - box.left) / box.width, (x.top - box.top) / box.height, x.width / box.width, x.height / box.height] as [number, number, number, number]);
        const text = r.toString().replace(/\s+/g, " ").trim();
        if (!list.length || !text) continue;
        const n = Number(pageEl.dataset.page);
        rects.set(n, list); texts.set(n, text);
        const rs = r.getClientRects();
        last = rs[rs.length - 1] ?? last;
      }
      if (!rects.size || !last) { setSel(null); return; }
      setSel({ rects, texts, x: last.right, y: last.bottom, text: [...texts.values()].join(" ") });
    };
    const on = () => { if (t) clearTimeout(t); t = setTimeout(check, 250); };
    document.addEventListener("selectionchange", on);
    return () => { document.removeEventListener("selectionchange", on); if (t) clearTimeout(t); };
  }, []);

  const makeHighlights = (color: string, note?: string) => {
    if (!sel) return;
    for (const [n, rects] of sel.rects) addPdfHighlight(book.id, n, rects, sel.texts.get(n) ?? "", color, note);
    document.getSelection()?.removeAllRanges();
    setSel(null);
    toast.success(note ? "Highlighted, with your note" : "Highlighted");
  };

  // Tapping a highlight opens it.
  const onClick = (e: React.MouseEvent) => {
    if (document.getSelection()?.toString()) return;
    const pageEl = (e.target as HTMLElement).closest<HTMLElement>("[data-page]");
    if (!pageEl) { setOpenHl(null); return; }
    const box = pageEl.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width, y = (e.clientY - box.top) / box.height;
    const n = Number(pageEl.dataset.page);
    const hit = (byPage.get(n) ?? []).find(h => (h.rects ?? []).some(([rx, ry, rw, rh]) => x >= rx && x <= rx + rw && y >= ry - 0.004 && y <= ry + rh + 0.004));
    setOpenHl(hit ? { id: hit.id, x: e.clientX, y: e.clientY } : null);
  };

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash]);

  const pageText = useTextCache(pdf);

  // Keyboard, the way a reader expects it.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true]")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") { e.preventDefault(); setPanel("find"); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " " || e.key === "j") { e.preventDefault(); goTo(from() + 1, true); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp" || e.key === "k") { e.preventDefault(); goTo(from() - 1, true); }
      else if (e.key === "+" || e.key === "=") setZoomScale(scale * 1.15);
      else if (e.key === "-") setZoomScale(scale / 1.15);
      else if (e.key === "0") fit();
      else if (e.key === "Escape") { setPanel(null); setOpenHl(null); setSel(null); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const reference = `${book.title}, p. ${page}`;
  const openHighlight = openHl ? highlights.find(h => h.id === openHl.id) : undefined;

  return (
    <>
      <ReaderChrome
        book={book} page={page} total={N} onGo={n => goTo(n, true)}
        theme={theme} setTheme={setTheme} panel={panel} setPanel={setPanel} quiet={quiet}
        zoom={{ scale, fitted: zoom.fit, setScale: setZoomScale, fit }}
        panels={{
          contents: <Outline pdf={pdf} goTo={n => goTo(n)} />,
          pages: <Thumbs pdf={pdf} page={page} goTo={n => goTo(n)} />,
          highlights: <HighlightList book={book} highlights={highlights} onGo={h => { goTo(h.page); setFlash(h.id); setPanel(null); }} />,
          find: <FindPanel total={N} pageText={pageText} goTo={n => goTo(n)} find={find} setFind={setFind} />,
          lima: <LimaPanel book={book} page={page} pageText={pageText} ask={limaAsk} setAsk={setLimaAsk} />,
        }}>
        <div ref={scroller} onScroll={onScroll} onClick={onClick} className="min-h-0 min-w-0 flex-1 overflow-auto"
        style={{ background: theme === "night" ? "#0d0d0f" : theme === "sepia" ? "#e9e0c9" : "var(--surface-3)" }}>
        {!sizes ? <div className="grid h-full place-items-center"><Spinner /></div> : (
          <div className="relative" style={{ height: tops[N], minWidth: Math.floor(maxW * scale) + PAD * 2 }}>
            {sizes.map((s, i) => (
              <div key={i} className="absolute inset-x-0" style={{ top: tops[i] }}>
                <PdfPage pdf={pdf} n={i + 1} width={s.w} height={s.h} scale={scale} render={near.has(i + 1)} theme={theme}
                  highlights={byPage.get(i + 1) ?? []} find={find.text} currentMatch={find.page === i + 1 ? find.idx : null} flashId={flash} />
              </div>
              ))}
            </div>
          )}
        </div>
      </ReaderChrome>

      {sel && <SelectionBar x={sel.x} y={sel.y} text={sel.text} reference={reference}
        onPick={makeHighlights} onDismiss={() => { document.getSelection()?.removeAllRanges(); setSel(null); }}
        onExplain={limaReady ? () => {
          setLimaAsk({ id: Date.now(), task: "explain", page: [...sel.texts.keys()][0] ?? page, selection: sel.text });
          setPanel("lima");
          document.getSelection()?.removeAllRanges();
          setSel(null);
        } : undefined} />}
      {openHl && openHighlight && <HighlightEditor hl={openHighlight} x={openHl.x} y={openHl.y} reference={reference} onClose={() => setOpenHl(null)} />}
    </>
  );
}

/** Joins the per-span rectangles of a selection into one box per line. */
function mergeRects(rs: DOMRect[]) {
  const sorted = [...rs].sort((a, b) => a.top - b.top || a.left - b.left);
  const out: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(r.top - last.top) < r.height * 0.5 && r.left <= last.right + 6) {
      last.right = Math.max(last.right, r.right);
      last.bottom = Math.max(last.bottom, r.bottom);
      last.top = Math.min(last.top, r.top);
    } else out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  return out.map(r => ({ left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top }));
}

/** This book's highlights, kept in step as they are made and removed. */
function useHighlights(bookId: string) {
  const rows = useColl("highlights");
  return useMemo(() => rows.filter(h => h.bookId === bookId).sort((a, b) => a.page - b.page || a.at - b.at), [rows, bookId]);
}

/** A page's words, read once and kept, for find-in-book and reading aloud. */
function useTextCache(pdf: PDFDocumentProxy) {
  const cache = useRef(new Map<number, string>());
  return useCallback(async (n: number) => {
    const hit = cache.current.get(n);
    if (hit !== undefined) return hit;
    const tc = await (await pdf.getPage(n)).getTextContent();
    const s = tc.items.map(i => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("").replace(/[ \t]+/g, " ");
    cache.current.set(n, s);
    return s;
  }, [pdf]);
}

interface OutlineItem { title: string; dest: string | unknown[] | null; items: OutlineItem[] }

function Outline({ pdf, goTo }: { pdf: PDFDocumentProxy; goTo: (n: number) => void }) {
  const [items, setItems] = useState<OutlineItem[] | null>(null);
  useEffect(() => { void pdf.getOutline().then(o => setItems((o ?? []) as OutlineItem[])).catch(() => setItems([])); }, [pdf]);
  const open = async (dest: OutlineItem["dest"]) => {
    try {
      const d = typeof dest === "string" ? await pdf.getDestination(dest) : dest;
      if (!d?.length) return;
      const ref = d[0];
      const idx = typeof ref === "number" ? ref : await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0]);
      goTo(idx + 1);
    } catch { toast.error("That link couldn't be followed"); }
  };
  if (!items) return <div className="grid place-items-center py-8"><Spinner /></div>;
  if (!items.length) return <p className="p-4 text-[12px] text-muted">This book has no contents of its own. The Pages tab shows every page instead.</p>;
  const render = (list: OutlineItem[], depth: number): React.ReactNode =>
    list.map((it, i) => (
      <div key={`${depth}:${i}`}>
        <button onClick={() => void open(it.dest)} title={it.title}
          className="block w-full truncate rounded px-2 py-1 text-left text-[12.5px] hover:bg-surface-2" style={{ paddingLeft: 8 + depth * 12 }}>
          {it.title}
        </button>
        {it.items?.length ? render(it.items, depth + 1) : null}
      </div>
    ));
  return <div className="p-1.5">{render(items, 0)}</div>;
}

function Thumbs({ pdf, page, goTo }: { pdf: PDFDocumentProxy; page: number; goTo: (n: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector(`[data-thumb="${page}"]`)?.scrollIntoView({ block: "nearest" }); }, [page]);
  return (
    <div ref={box} className="grid grid-cols-2 gap-3 p-3">
      {Array.from({ length: pdf.numPages }, (_, i) => <Thumb key={i} pdf={pdf} n={i + 1} active={page === i + 1} onClick={() => goTo(i + 1)} />)}
    </div>
  );
}

function Thumb({ pdf, n, active, onClick }: { pdf: PDFDocumentProxy; n: number; active: boolean; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let done = false;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting || done) return;
      done = true;
      io.disconnect();
      const pg = await pdf.getPage(n);
      const v = pg.getViewport({ scale: 220 / pg.getViewport({ scale: 1 }).width });
      c.width = v.width; c.height = v.height;
      await pg.render({ canvas: c, viewport: v }).promise.catch(() => {});
    }, { rootMargin: "200px" });
    io.observe(c);
    return () => io.disconnect();
  }, [pdf, n]);
  return (
    <button data-thumb={n} onClick={onClick} className="text-center">
      <canvas ref={ref} className={cn("aspect-[3/4] w-full bg-white object-contain shadow-sm", active && "ring-2 ring-accent")} />
      <span className={cn("text-[11px]", active ? "font-semibold text-accent" : "text-muted")}>{n}</span>
    </button>
  );
}

function FindPanel({ total, pageText, goTo, find, setFind }: {
  total: number; pageText: (n: number) => Promise<string>; goTo: (n: number) => void;
  find: { text: string; page: number | null; idx: number }; setFind: (f: { text: string; page: number | null; idx: number }) => void;
}) {
  const [q, setQ] = useState(find.text);
  const [results, setResults] = useState<{ page: number; idx: number; snippet: string }[] | null>(null);
  const [busy, setBusy] = useState(0);
  const run = async (term: string) => {
    const t = term.trim();
    if (t.length < 2) { setResults(null); setFind({ text: "", page: null, idx: 0 }); clearFound(); return; }
    setResults([]); setFind({ text: t, page: null, idx: 0 });
    const out: { page: number; idx: number; snippet: string }[] = [];
    const needle = t.toLowerCase();
    for (let n = 1; n <= total; n++) {
      const text = await pageText(n), hay = text.toLowerCase();
      let k = 0;
      for (let i = hay.indexOf(needle); i !== -1 && out.length < 500; i = hay.indexOf(needle, i + needle.length), k++) {
        out.push({ page: n, idx: k, snippet: text.slice(Math.max(0, i - 40), i + t.length + 50).replace(/\s+/g, " ") });
      }
      if (n % 20 === 0 || n === total) { setResults([...out]); setBusy(n / total); }
    }
    setBusy(0);
  };
  return (
    <div className="p-2">
      <form onSubmit={e => { e.preventDefault(); void run(q); }} className="mb-2 flex gap-1">
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Find in this book" aria-label="Words to find"
          className="field h-8 min-w-0 flex-1 py-0 text-[13px]" />
        <Button size="sm" type="submit">Search</Button>
      </form>
      {busy > 0 && busy < 1 && <p className="px-1 pb-1 text-[11px] text-faint">Looking… {Math.round(busy * 100)}%</p>}
      {results && <p className="px-1 pb-1 text-[11px] text-muted">{results.length}{results.length >= 500 ? "+" : ""} match{results.length === 1 ? "" : "es"}</p>}
      {results?.map((r, i) => {
        const at = r.snippet.toLowerCase().indexOf(find.text.toLowerCase());
        return (
          <button key={i} onClick={() => { setFind({ text: find.text, page: r.page, idx: r.idx }); goTo(r.page); }}
            className={cn("mb-0.5 block w-full rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-surface-2",
              find.page === r.page && find.idx === r.idx && "bg-accent-soft")}>
            <span className="mr-1 text-[10px] font-semibold text-faint">p. {r.page}</span>
            {at >= 0 ? <>{r.snippet.slice(0, at)}<mark className="rounded bg-warning/40 text-fg">{r.snippet.slice(at, at + find.text.length)}</mark>{r.snippet.slice(at + find.text.length)}</> : r.snippet}
          </button>
        );
      })}
    </div>
  );
}
