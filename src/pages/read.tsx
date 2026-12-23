import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { bookDoc, type BookDoc } from "../lib/actions";
import { parseEpub } from "../lib/books/epub";
import { openPdf } from "../lib/books/pdf";
import { idb } from "../lib/idb";
import { connect, useGoogle } from "../lib/google";
import type { Book, PageTheme } from "../lib/model";
import { logReading, markFinished, saveProgress } from "../lib/reading";
import { useColl } from "../lib/store";
import { bookFile } from "../lib/sync";
import { Button, Progress, Spinner, toast } from "../components/ui";
import { PdfReader } from "../components/reader/pdf-reader";
import { TextReader } from "../components/reader/text-reader";
import type { Panel } from "../components/reader/chrome";

/** The look of the page is kept per device, because screens and rooms differ. */
function usePageTheme(): [PageTheme, (t: PageTheme) => void] {
  const [theme, set] = useState<PageTheme>(() => {
    try { return (localStorage.getItem("lib:reader:theme") as PageTheme) || "paper"; } catch { return "paper"; }
  });
  return [theme, (t: PageTheme) => { set(t); try { localStorage.setItem("lib:reader:theme", t); } catch { /* no storage */ } }];
}

export function Read() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const books = useColl("books");
  const book = books.find(b => b.id === id);
  const quiet = params.get("quiet") === "1";

  // The Reading Room asks for nothing else on screen.
  useEffect(() => {
    if (!quiet) return;
    document.body.dataset.room = "reading";
    return () => { delete document.body.dataset.room; };
  }, [quiet]);

  if (!book) {
    return (
      <div className="grid h-dvh place-items-center px-6 text-center">
        <div>
          <p className="serif text-[19px]">That book isn't on your shelves</p>
          <Link to="/catalogue"><Button className="mt-4">Back to the Catalogue</Button></Link>
        </div>
      </div>
    );
  }
  if (book.format === "paper") {
    return (
      <div className="grid h-dvh place-items-center px-6 text-center">
        <div>
          <p className="serif text-[19px]">{book.title} is a paper book</p>
          <p className="mt-1.5 text-[13.5px] text-muted">There is no file to open here. Your page number and what you thought of it are kept in its details.</p>
          <Link to="/catalogue"><Button className="mt-4">Back to the Catalogue</Button></Link>
        </div>
      </div>
    );
  }
  return <Loader key={book.id} book={book} quiet={quiet} startPage={Number(params.get("page")) || 0} />;
}

type Loaded =
  | { kind: "pdf"; pdf: PDFDocumentProxy; close: () => Promise<void> }
  | { kind: "text"; doc: BookDoc };

function Loader({ book, quiet, startPage }: { book: Book; quiet: boolean; startPage: number }) {
  const g = useGoogle();
  const [state, setState] = useState<{ loaded?: Loaded; progress: number; error?: string; needsDrive?: boolean }>({ progress: 0 });

  useEffect(() => {
    let alive = true;
    let opened: { close: () => Promise<void> } | null = null;
    void (async () => {
      try {
        if (book.format === "epub") {
          const doc = await bookDoc(book.id);
          if (doc) { if (alive) setState({ loaded: { kind: "text", doc }, progress: 1 }); return; }
          // The book was added on another device, so its text has to be rebuilt from the file.
          const blob = await bookFile(book.id, p => alive && setState(s => ({ ...s, progress: p })));
          if (!blob) throw new NeedsDrive();
          const parsed = parseEpub(await blob.arrayBuffer());
          const built: BookDoc = { id: book.id, chapters: parsed.chapters, look: parsed.look };
          await idb.set(`doc:${book.id}`, built);
          if (alive) setState({ loaded: { kind: "text", doc: built }, progress: 1 });
          return;
        }
        const blob = await bookFile(book.id, p => alive && setState(s => ({ ...s, progress: p })));
        if (!blob) throw new NeedsDrive();
        const o = await openPdf(await blob.arrayBuffer());
        opened = o;
        if (alive) setState({ loaded: { kind: "pdf", pdf: o.pdf, close: o.close }, progress: 1 });
        else void o.close();
      } catch (e) {
        if (!alive) return;
        if (e instanceof NeedsDrive) {
          setState({ progress: 0, needsDrive: true, error: "This book's file isn't on this device yet." });
        } else {
          setState({ progress: 0, error: (e as Error).message || "lib couldn't open this book." });
        }
      }
    })();
    return () => { alive = false; void opened?.close(); };
  }, [book.id, book.format]);

  if (state.error) {
    return (
      <div className="grid h-dvh place-items-center px-6 text-center">
        <div>
          <p className="serif text-[19px]">Couldn't open {book.title}</p>
          <p className="mx-auto mt-1.5 max-w-sm text-[13.5px] text-muted">
            {state.error}{state.needsDrive && !g.account ? " Connect your Drive and it will come down." : state.needsDrive ? " Check your connection and try again." : ""}
          </p>
          {g.error && <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] text-danger">{g.error}</p>}
          <div className="mt-4 flex justify-center gap-2">
            {state.needsDrive && !g.account && <Button variant="primary" onClick={() => void connect()}>Connect Drive</Button>}
            <Link to="/catalogue"><Button>Back to the Catalogue</Button></Link>
          </div>
        </div>
      </div>
    );
  }

  if (!state.loaded) {
    return (
      <div className="grid h-dvh place-items-center">
        <div className="w-56 text-center">
          <Spinner className="mx-auto" />
          <p className="mt-3 text-[13px] text-muted">Opening {book.title}…</p>
          {state.progress > 0 && state.progress < 1 && <Progress value={state.progress} className="mt-2" />}
        </div>
      </div>
    );
  }

  return <Session book={book} loaded={state.loaded} quiet={quiet} startPage={startPage} />;
}

class NeedsDrive extends Error {}

/**
 * One sitting with a book: keeps your place, counts the time, and offers to finish the book
 * when you reach the end.
 */
function Session({ book, loaded, quiet, startPage }: { book: Book; loaded: Loaded; quiet: boolean; startPage: number }) {
  const [theme, setTheme] = usePageTheme();
  const [panel, setPanel] = useState<Panel | null>(null);
  const openAt = startPage || book.page || 1;
  const [page, setPage] = useState(openAt);
  const [atEnd, setAtEnd] = useState(false);
  const visited = useRef(new Set<number>());
  const latest = useRef(page);
  const total = loaded.kind === "pdf" ? loaded.pdf.numPages : (book.pages ?? 1);

  const onPage = useCallback((n: number, reachedEnd: boolean) => {
    setPage(n);
    latest.current = n;
    visited.current.add(n);
    setAtEnd(reachedEnd && total > 1);
  }, [total]);

  // Your place is saved a moment after you settle, and again when you leave.
  useEffect(() => {
    const t = setTimeout(() => saveProgress(book.id, latest.current), 1500);
    return () => clearTimeout(t);
  }, [page, book.id]);
  useEffect(() => {
    const save = () => saveProgress(book.id, latest.current);
    window.addEventListener("pagehide", save);
    return () => { window.removeEventListener("pagehide", save); save(); };
  }, [book.id]);

  // Time counts only while the book is actually on screen and you have done something recently,
  // so leaving a tab open overnight does not turn into eleven hours of reading.
  useEffect(() => {
    let seconds = 0, lastActive = Date.now(), sentPages = 0;
    const active = () => { lastActive = Date.now(); };
    const tick = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastActive < 120_000) seconds += 15;
    }, 15_000);
    const flush = () => {
      const pages = visited.current.size - sentPages;
      if (seconds >= 15 || pages > 0) { logReading(book.id, seconds, pages); seconds = 0; sentPages = visited.current.size; }
    };
    const every = setInterval(flush, 60_000);
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    for (const e of events) window.addEventListener(e, active, { passive: true, capture: true });
    window.addEventListener("pagehide", flush);
    return () => {
      clearInterval(tick); clearInterval(every); flush();
      for (const e of events) window.removeEventListener(e, active, { capture: true });
      window.removeEventListener("pagehide", flush);
    };
  }, [book.id]);

  // The first page a book was ever opened on counts as having been read.
  useEffect(() => { visited.current.add(page); }, [page]);

  return (
    <div className="relative flex h-dvh flex-col">
      {loaded.kind === "pdf"
        ? <PdfReader book={book} pdf={loaded.pdf} theme={theme} setTheme={setTheme} onPage={onPage} panel={panel} setPanel={setPanel} quiet={quiet} openAt={openAt} />
        : <TextReader book={book} doc={loaded.doc} theme={theme} setTheme={setTheme} onPage={onPage} panel={panel} setPanel={setPanel} quiet={quiet} openAt={openAt} />}

      {atEnd && book.shelf !== "finished" && (
        <div className="fade-up absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border border-border bg-surface px-4 py-2 text-[13px] shadow-float">
          You reached the end.
          <Button size="sm" variant="primary" onClick={() => { markFinished(book.id); toast.success("Moved to Finished. Well done."); setAtEnd(false); }}>
            Mark as finished
          </Button>
          <button onClick={() => setAtEnd(false)} aria-label="Not yet" className="text-faint hover:text-fg">Not yet</button>
        </div>
      )}
    </div>
  );
}
