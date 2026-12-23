import { BookPlus, Cloud, Search, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { addPaperBook, ImportError, importBook, sectionTree } from "../lib/actions";
import { connect, loadGis, useGoogle } from "../lib/google";
import { SHELVES, type Book, type Shelf } from "../lib/model";
import { useColl } from "../lib/store";
import { Button, Card, Empty, Modal, ModalHeader, PageTitle, Pill, Progress, toast } from "../components/ui";
import { BookDetails } from "../components/book-details";
import { Grid, Shelf as Bookshelf } from "../components/shelf";
import { Sections } from "../components/sections";
import { DailyReadingCard } from "../components/daily-reading";

interface Job { name: string; label: string; progress: number; error?: string }

export function Catalogue() {
  const books = useColl("books");
  const g = useGoogle();
  // Google's script, fetched while the banner is on screen rather than inside the tap, which is
  // what makes a browser treat its window as a pop-up and block it.
  useEffect(() => { if (!g.account) void loadGis().catch(() => {}); }, [g.account]);
  const [shelf, setShelf] = useState<Shelf>("active");
  const [section, setSection] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [details, setDetails] = useState<Book | null>(null);
  const [paperOpen, setPaperOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const add = async (files: File[]) => {
    for (const f of files) {
      const setJob = (p: Partial<Job>) => setJobs(j => j.map(x => (x.name === f.name ? { ...x, ...p } : x)));
      setJobs(j => [...j.filter(x => x.name !== f.name), { name: f.name, label: "Reading the book…", progress: 0 }]);
      try {
        const book = await importBook(f, section && section !== "none" ? section : undefined,
          (label, progress) => setJob({ label, ...(progress === undefined ? {} : { progress }) }));
        setJobs(j => j.filter(x => x.name !== f.name));
        toast.success(`Added "${book.title}"`, book.driveId ? undefined : "Kept on this device until Drive is connected.");
        setShelf("active");
      } catch (e) {
        setJob({ error: e instanceof ImportError ? e.message : "lib couldn't add this file." });
      }
    }
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const inSection = section === null ? null : section === "none" ? null : sectionTree(section);
    return books
      .filter(b => b.shelf === shelf)
      .filter(b => (section === null ? true : section === "none" ? !b.sectionId : !!b.sectionId && inSection!.has(b.sectionId)))
      .filter(b => !needle || `${b.title} ${b.author} ${b.tags.join(" ")}`.toLowerCase().includes(needle))
      .sort((a, b) => (shelf === "active"
        ? (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt)
        : (b.finishedAt ?? b.addedAt) - (a.finishedAt ?? a.addedAt)));
  }, [books, shelf, section, q]);

  const counts = (s: Shelf) => books.filter(b => b.shelf === s).length;

  return (
    <div
      onDragOver={e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={e => {
        setDragging(false);
        const fs = [...e.dataTransfer.files].filter(f => /\.(pdf|epub)$/i.test(f.name));
        if (fs.length) { e.preventDefault(); void add(fs); }
      }}>
      <PageTitle
        sub={books.length ? `${books.length} book${books.length === 1 ? "" : "s"}` : "Your shelves"}
        actions={
          <>
            <Button onClick={() => setPaperOpen(true)}><BookPlus size={14} /> Paper book</Button>
            <Button variant="primary" onClick={() => fileInput.current?.click()}><Upload size={14} /> Add a book</Button>
            <input ref={fileInput} type="file" accept="application/pdf,.pdf,application/epub+zip,.epub" multiple hidden
              aria-label="Choose a PDF or EPUB"
              onChange={e => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; void add(fs); }} />
          </>
        }>
        Catalogue
      </PageTitle>

      {!g.account && (
        <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
          <Cloud size={18} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium">Your library lives in your own Drive</p>
            {/* A tap that cannot work has to say so here. Sending the reason to the Office, where it was
                the only place it showed, left this button looking simply broken. */}
            {g.error ? (
              <p className="mt-0.5 text-[12.5px] text-danger">
                {g.error} <Link to="/office" className="text-accent hover:underline">Open the Office</Link>.
              </p>
            ) : (
              <p className="mt-0.5 text-[12.5px] text-muted">Books go into a <span className="font-mono text-[11.5px]">Library</span> folder you can open yourself. Until you connect, they stay on this device only.</p>
            )}
          </div>
          <Button variant="primary" onClick={() => void connect()} disabled={g.busy}>{g.busy ? "Connecting…" : "Connect Drive"}</Button>
        </Card>
      )}

      {/* Today's pages sit above the shelves, where you see them on the way in. */}
      {!q && <div className="mb-5"><DailyReadingCard /></div>}

      {jobs.length > 0 && (
        <Card className="mb-5 space-y-2.5 p-4">
          {jobs.map(j => (
            <div key={j.name} className="text-[12.5px]">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{j.name}</span>
                {j.error
                  ? <button onClick={() => setJobs(x => x.filter(y => y.name !== j.name))} className="shrink-0 text-danger">Dismiss</button>
                  : <span className="tabular shrink-0 text-muted">{j.label}</span>}
              </div>
              {j.error ? <p className="mt-1 text-danger">{j.error}</p> : <Progress value={j.progress} className="mt-1.5" />}
            </div>
          ))}
        </Card>
      )}

      <div className="flex gap-6">
        <aside className="hidden w-52 shrink-0 md:block">
          <p className="eyebrow mb-2">Sections</p>
          <Sections books={books} selected={section} onSelect={setSection} />
        </aside>

        <div className="min-w-0 flex-1">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {SHELVES.map(([k, label]) => (
              <Pill key={k} active={shelf === k} onClick={() => setShelf(k)}>
                {label} <span className="tabular text-faint">{counts(k)}</span>
              </Pill>
            ))}
            <span className="flex-1" />
            <div className="relative min-w-44 flex-1 sm:max-w-56">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search your library" aria-label="Search your library"
                className="field h-9 py-0 pl-8" />
            </div>
          </div>

          <div className="md:hidden">
            <details className="mb-4">
              <summary className="cursor-pointer text-[13px] text-muted">Sections</summary>
              <div className="mt-2"><Sections books={books} selected={section} onSelect={setSection} /></div>
            </details>
          </div>

          {shown.length === 0 ? (
            <Empty
              title={q ? "Nothing matches" : books.length === 0 ? "Your shelves are empty" : `Nothing on this shelf`}
              hint={q ? "Try a different word, or search a different shelf."
                : books.length === 0 ? "Add a PDF or an EPUB, or drop one anywhere on this page. It is kept in your Drive and opens here, with your highlights and your place in it."
                : shelf === "reserve" ? "Move books here that you mean to read later."
                : shelf === "finished" ? "Books you finish land here, with your rating and what you thought."
                : "Move a book out of Reserve to start reading it."}>
              {books.length === 0 && <Button variant="primary" onClick={() => fileInput.current?.click()}><Upload size={14} /> Add your first book</Button>}
            </Empty>
          ) : shelf === "active" ? (
            <Bookshelf books={shown} onDetails={setDetails} />
          ) : (
            <Grid books={shown} onDetails={setDetails} showRating={shelf === "finished"} />
          )}
        </div>
      </div>

      <BookDetails book={details} onClose={() => setDetails(null)} />
      <PaperBook open={paperOpen} onClose={() => setPaperOpen(false)} sectionId={section && section !== "none" ? section : undefined} />

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-bg/80 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-accent px-10 py-8 text-center">
            <Upload size={26} className="mx-auto mb-2 text-accent" />
            <p className="serif text-[19px]">Drop it on the shelf</p>
            <p className="mt-1 text-[13px] text-muted">PDF or EPUB</p>
          </div>
        </div>
      )}
    </div>
  );
}

function PaperBook({ open, onClose, sectionId }: { open: boolean; onClose: () => void; sectionId?: string }) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [pages, setPages] = useState("");
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { toast.error("A book needs a title"); return; }
    addPaperBook({ title, author, pages: Number(pages) || undefined, sectionId });
    setTitle(""); setAuthor(""); setPages("");
    toast.success("Added to your shelves");
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} className="max-w-sm" labelledBy="paper-book-title">
      <form onSubmit={submit}>
        <ModalHeader title="Add a paper book" onClose={onClose} id="paper-book-title" />
        <div className="space-y-3 p-5">
          <p className="text-[12.5px] text-muted">A book you own on paper. There is no file to read here, but your place in it, your rating and what you thought are kept with the rest.</p>
          <input autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" aria-label="Title" className="field" />
          <input value={author} onChange={e => setAuthor(e.target.value)} placeholder="Author" aria-label="Author" className="field" />
          <input inputMode="numeric" value={pages} onChange={e => setPages(e.target.value)} placeholder="Pages (optional)" aria-label="Pages" className="field" />
        </div>
        <div className="flex justify-end gap-2 border-t border-border p-3">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Add</Button>
        </div>
      </form>
    </Modal>
  );
}
