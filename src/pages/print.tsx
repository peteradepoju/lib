import { Download, FileText, Highlighter, Printer, Scissors } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import {
  describeRange, download, extractPages, highlightsToPrint, parseRange, passagesToPrint,
  PrintError, printableAsText, type Printable,
} from "../lib/print";
import { highlightsFor } from "../lib/reading";
import { safeName } from "../lib/sync";
import type { Book } from "../lib/model";
import { useColl } from "../lib/store";
import { Button, Card, Empty, PageTitle, Pill, SectionTitle, cn, toast } from "../components/ui";
import { Cover } from "../components/cover";

type What = "pages" | "words" | "highlights";

/**
 * The Print Room. A few pages out of a book, the words off them, or everything you marked —
 * on paper, or kept as a file.
 */
export function PrintRoom() {
  const books = useColl("books");
  const highlights = useColl("highlights");
  const usable = books.filter(b => b.format !== "paper");
  const [bookId, setBookId] = useState("");
  const book = usable.find(b => b.id === bookId);

  useEffect(() => { if (!bookId && usable.length === 1) setBookId(usable[0].id); }, [bookId, usable]);

  if (!usable.length) {
    return (
      <>
        <PageTitle sub="Pages, words and what you marked">Print Room</PageTitle>
        <Empty title="Nothing to print yet" hint="A book with a file of its own can have pages taken out of it.">
          <Link to="/catalogue"><Button variant="primary">Go to the Catalogue</Button></Link>
        </Empty>
      </>
    );
  }

  return (
    <>
      <PageTitle sub="Pages, words and what you marked">Print Room</PageTitle>
      <SectionTitle>Which book</SectionTitle>
      <div className="mb-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {usable.map(b => (
          <button key={b.id} onClick={() => setBookId(b.id)} className="text-left"
            aria-pressed={b.id === bookId} aria-label={b.title}>
            <Card className={cn("flex items-center gap-3 p-3 transition", b.id === bookId ? "border-accent" : "hover:border-border-strong")}>
              <div className="w-8 shrink-0"><Cover book={b} /></div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{b.title}</p>
                <p className="text-[11.5px] text-muted">
                  {b.pages ? `${b.pages} pages` : b.format.toUpperCase()}
                  {highlights.filter(h => h.bookId === b.id).length ? ` · ${highlights.filter(h => h.bookId === b.id).length} highlights` : ""}
                </p>
              </div>
            </Card>
          </button>
        ))}
      </div>
      {book && <Job key={book.id} book={book} />}
    </>
  );
}

function Job({ book }: { book: Book }) {
  const all = useColl("highlights");
  const mine = useMemo(() => highlightsFor(book.id), [all, book.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const canExtract = book.format === "pdf" || book.format === "scan";
  const [what, setWhat] = useState<What>(canExtract ? "pages" : "words");
  const [range, setRange] = useState("1-5");
  const [sheet, setSheet] = useState<Printable | null>(null);
  const [busy, setBusy] = useState(false);

  const pages = useMemo(() => parseRange(range, book.pages ?? 9999), [range, book.pages]);

  useEffect(() => {
    if (!sheet) return;
    document.body.dataset.print = "sheet";
    return () => { delete document.body.dataset.print; };
  }, [sheet]);

  const run = async () => {
    setBusy(true);
    try {
      if (what === "pages") {
        const pdf = await extractPages(book, pages);
        download(pdf, `${safeName(book.title)} ${describeRange(pages)}.pdf`);
        toast.success("Saved", `${pages.length} page${pages.length === 1 ? "" : "s"}, as a PDF of their own.`);
      } else if (what === "words") {
        setSheet(await passagesToPrint(book, pages));
      } else {
        setSheet(highlightsToPrint(book, mine));
      }
    } catch (e) {
      toast.error(e instanceof PrintError ? e.message : "Couldn't do that", e instanceof PrintError ? undefined : (e as Error).message);
    } finally { setBusy(false); }
  };

  if (sheet) return <Sheet sheet={sheet} book={book} onBack={() => setSheet(null)} />;

  return (
    <>
      <SectionTitle>What to print</SectionTitle>
      <div className="mb-4 flex flex-wrap gap-2">
        {canExtract && <Pill active={what === "pages"} onClick={() => setWhat("pages")}><Scissors size={13} /> The pages themselves</Pill>}
        <Pill active={what === "words"} onClick={() => setWhat("words")}><FileText size={13} /> The words off them</Pill>
        <Pill active={what === "highlights"} onClick={() => setWhat("highlights")}>
          <Highlighter size={13} /> What I marked {mine.length ? `(${mine.length})` : ""}
        </Pill>
      </div>

      <Card className="p-4">
        {what !== "highlights" ? (
          <>
            <label className="block">
              <span className="eyebrow">Pages</span>
              <input value={range} onChange={e => setRange(e.target.value)} aria-label="Pages to print"
                placeholder="12, 18, 24-30" className="field mt-1 max-w-sm" />
            </label>
            <p className="mt-2 text-[12.5px] text-muted">
              {pages.length
                ? `${pages.length} page${pages.length === 1 ? "" : "s"}: ${describeRange(pages)}`
                : "Type a page, a range like 24–30, or several separated by commas."}
            </p>
            <p className="mt-1 text-[11.5px] text-faint">
              {what === "pages"
                ? "The real pages, kept whole — the text in them is still text."
                : "The words alone, set for reading. Good for a passage you want to mark up."}
            </p>
          </>
        ) : (
          <p className="text-[12.5px] text-muted">
            {mine.length
              ? `Every one of your ${mine.length} highlight${mine.length === 1 ? "" : "s"} in this book, in page order, with your notes.`
              : "Nothing is marked in this book yet."}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void run()}
            disabled={busy || (what === "highlights" ? !mine.length : !pages.length)}>
            {what === "pages" ? <><Download size={14} /> Save the pages</> : <><Printer size={14} /> Set it out</>}
          </Button>
        </div>
      </Card>
    </>
  );
}

/** The sheet itself: what will go on paper, and nothing else when it does. */
function Sheet({ sheet, book, onBack }: { sheet: Printable; book: Book; onBack: () => void }) {
  return (
    <div className="printing">
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack}>Back</Button>
        <span className="flex-1" />
        <Button onClick={() => download(new Blob([printableAsText(sheet)], { type: "text/plain" }), `${safeName(sheet.title)}.txt`)}>
          <Download size={14} /> Keep as text
        </Button>
        <Button variant="primary" onClick={() => window.print()}><Printer size={14} /> Print</Button>
      </div>
      <p className="no-print mb-4 text-[12px] text-faint">
        Your browser's print window can save this as a PDF instead of printing it.
      </p>
      <article className="sheet">
        <header className="mb-6 border-b border-border pb-3">
          <h1 className="serif">{sheet.title}</h1>
          <p className="mt-0.5 text-[13px] text-muted">{sheet.subtitle}</p>
        </header>
        {sheet.blocks.map((b, i) => (
          <section key={i} className="passage mb-4">
            {b.heading && <h2 className="serif mb-1.5 mt-5 text-[1.15rem]">{b.heading}</h2>}
            <p className={cn(b.colour && "mark border-l-2 border-border-strong pl-3")}>{b.text}</p>
            {b.note && <p className="mt-1 text-[0.9rem] text-muted">Note: {b.note}</p>}
            {b.colour && <p className="mt-0.5 text-[0.8rem] text-faint">page {b.page} · {b.colour.toLowerCase()}</p>}
          </section>
        ))}
        <footer className="mt-8 border-t border-border pt-2 text-[0.75rem] text-faint">
          From {book.title}{book.author ? ` by ${book.author}` : ""} · printed from your own library
        </footer>
      </article>
    </div>
  );
}
