import { BookOpen, Library, RefreshCw, Search, Sparkles, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { aiProblem, hasKey } from "../lib/gemini";
import { askCatalogue, indexBook, indexState, suggestNext, type Source } from "../lib/lima";
import { mapBook, partCountOf } from "../lib/parts";
import type { Book } from "../lib/model";
import { useColl } from "../lib/store";
import { Button, Card, Empty, PageTitle, Pill, Progress, SectionTitle, cn, toast } from "../components/ui";
import { Answer } from "../components/answer";
import { LimaKey } from "../components/lima-key";
import { Cover } from "../components/cover";

type Mode = "ask" | "next";

/** Lima's own room: where you ask her about everything you own at once. */
export function Lima() {
  const books = useColl("books");
  const [ready, setReady] = useState(hasKey());
  const [mode, setMode] = useState<Mode>("ask");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<Source[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nothingFound, setNothingFound] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setBusy(true); setError(null); setAnswer(""); setSources([]); setNothingFound(false);
    try {
      const out = await askCatalogue(books, q, {
        signal: ctrl.signal,
        onText: (_c, all) => setAnswer(all),
      });
      setSources(out.sources);
      if (!out.sources.length) setNothingFound(true);
      setAnswer(out.answer);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) setError(aiProblem(err));
    } finally { setBusy(false); }
  };

  const recommend = async () => {
    if (busy) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setBusy(true); setError(null); setAnswer(""); setSources([]); setNothingFound(false);
    try {
      await suggestNext(books, { signal: ctrl.signal, onText: (_c, all) => setAnswer(all) });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) setError(aiProblem(err));
    } finally { setBusy(false); }
  };

  if (!ready) {
    return (
      <>
        <PageTitle sub="Your librarian">Lima</PageTitle>
        <div className="mb-5"><LimaKey onDone={() => setReady(true)} /></div>
        <WhatSheDoes />
      </>
    );
  }

  return (
    <>
      <PageTitle sub="Your librarian. She has read everything on these shelves.">Lima</PageTitle>

      <div className="mb-4 flex flex-wrap gap-2">
        <Pill active={mode === "ask"} onClick={() => setMode("ask")}><Search size={13} /> Ask about your books</Pill>
        <Pill active={mode === "next"} onClick={() => { setMode("next"); void recommend(); }}><Wand2 size={13} /> What should I read next</Pill>
      </div>

      {mode === "ask" && (
        <form onSubmit={run} className="mb-4 flex flex-wrap gap-2">
          <input value={question} onChange={e => setQuestion(e.target.value)} aria-label="Ask Lima about your books"
            placeholder="Where did I read about…?" className="field min-w-48 flex-1" />
          <Button type="submit" variant="primary" disabled={busy || !question.trim()}>
            <Sparkles size={14} /> {busy ? "Looking…" : "Ask"}
          </Button>
        </form>
      )}

      <Shelves books={books} />

      {(answer || busy || error) && (
        <Card className="mt-5 p-4">
          <Answer text={answer} busy={busy} error={error} />
          {sources.length > 0 && (
            <div className="mt-4 border-t border-border pt-3">
              <p className="eyebrow mb-2">Read from</p>
              <ul className="space-y-1.5">
                {sources.map((s, i) => (
                  <li key={`${s.bookId}:${s.page}:${i}`} className="text-[12.5px]">
                    <Link to={`/read/${s.bookId}?page=${s.page}`} className="font-medium text-accent hover:underline">
                      {s.title}, page {s.page}
                    </Link>
                    {s.label && <span className="text-faint"> · {s.label}</span>}
                    <p className="serif mt-0.5 text-muted">{s.snippet}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {nothingFound && !busy && !error && (
        <Card className="mt-5 p-4">
          <p className="text-[13px] text-muted">
            Nothing in the books Lima has read mentions that. If a book is missing from the list above,
            have her read it and ask again.
          </p>
        </Card>
      )}
    </>
  );
}

/** Which books Lima has read, and a way to have her read the rest. */
function Shelves({ books }: { books: Book[] }) {
  const parts = useColl("parts");
  const readable = books.filter(b => b.format !== "paper");
  const [indexed, setIndexed] = useState<Set<string>>(new Set());
  const [working, setWorking] = useState<{ id: string; done: number; total: number } | null>(null);
  const [checked, setChecked] = useState(false);

  const refresh = async () => {
    const state = await indexState(readable);
    setIndexed(new Set(state.indexed));
    setChecked(true);
  };
  // Re-checked whenever the shelves change, not only when a book is added or removed.
  useEffect(() => { void refresh(); }, [books]);

  /**
   * Reading a book and mapping where it divides are one action, because a book Lima has read but
   * not mapped still gives you days measured in pages, which is the thing the map is here to fix.
   * A failed map is not a failed read: she has still read it, so that is said rather than hidden.
   */
  const readIt = async (b: Book) => {
    setWorking({ id: b.id, done: 0, total: 1 });
    try {
      const n = await indexBook(b, (done, total) => setWorking({ id: b.id, done, total }));
      let mapped = 0;
      try { mapped = (await mapBook(b)).length; } catch { mapped = 0; }
      toast.success(
        `Lima has read ${b.title}`,
        mapped
          ? `${n} passage${n === 1 ? "" : "s"} remembered and ${mapped} parts mapped, on this device.`
          : `${n} passage${n === 1 ? "" : "s"} remembered. She could not work out how it divides, so its days will be counted in pages.`,
      );
      await refresh();
    } catch (e) {
      toast.error(`Couldn't read ${b.title}`, (e as Error).message);
    } finally { setWorking(null); }
  };

  const readAll = async () => {
    for (const b of readable) if (!indexed.has(b.id)) await readIt(b);
  };

  if (!readable.length) {
    return <Empty title="Nothing to read yet" hint="Add a book in the Catalogue and Lima can read it.">
      <Link to="/catalogue"><Button variant="primary">Go to the Catalogue</Button></Link>
    </Empty>;
  }
  if (!checked) return null;

  const missing = readable.filter(b => !indexed.has(b.id));

  return (
    <section>
      <SectionTitle right={missing.length > 1 && !working
        ? <button onClick={() => void readAll()} className="text-[12px] text-accent hover:underline">Read them all</button>
        : undefined}>
        {indexed.size} of {readable.length} read
      </SectionTitle>
      <div className="grid gap-2 sm:grid-cols-2">
        {readable.map(b => {
          const done = indexed.has(b.id);
          const busy = working?.id === b.id;
          return (
            <Card key={b.id} className={cn("flex items-center gap-3 p-3", done && "opacity-70")}>
              <div className="w-8 shrink-0"><Cover book={b} /></div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{b.title}</p>
                {busy ? (
                  <>
                    <p className="text-[11.5px] text-muted">Reading… page {working.done} of {working.total}</p>
                    <Progress value={working.total ? working.done / working.total : 0} className="mt-1" />
                  </>
                ) : (
                  <p className="text-[11.5px] text-muted">
                    {done
                      ? partCountOf(parts, b.id)
                        ? `Read · ${partCountOf(parts, b.id)} parts, so its days end where its content does`
                        : "Read · not mapped, so its days are counted in pages"
                      : "Not read yet"}
                  </p>
                )}
              </div>
              {!done && !busy && (
                <Button size="sm" onClick={() => void readIt(b)}><BookOpen size={13} /> Read it</Button>
              )}
              {done && !busy && (
                <button onClick={() => void readIt(b)} aria-label={`Have Lima read ${b.title} again`} title="Read it again"
                  className="grid size-7 shrink-0 place-items-center rounded-md text-faint hover:bg-surface-2 hover:text-fg">
                  <RefreshCw size={13} />
                </button>
              )}
            </Card>
          );
        })}
      </div>
      <p className="mt-2 text-[11.5px] text-faint">
        Reading a book happens here on your device, and what Lima remembers stays here. Only the few
        passages that bear on a question are sent to Google when you ask one.
      </p>
    </section>
  );
}

function WhatSheDoes() {
  const things = [
    [Library, "Across everything you own", "“Where did I read about covenant?” — answered from every book on these shelves, with the book and page cited."],
    [BookOpen, "While you are reading", "Sum up the page, ask about it, or have a passage you selected explained."],
    [Sparkles, "A whole book", "What it is about and how it is arranged — and a contents list for a book that has none."],
    [Wand2, "What next", "What to read next from your own shelves, and what to get that would sit well beside them."],
  ] as const;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {things.map(([Icon, title, body]) => (
        <Card key={title} className="p-4">
          <div className="mb-1.5 flex items-center gap-2">
            <Icon size={15} className="text-accent" />
            <p className="text-[13.5px] font-medium">{title}</p>
          </div>
          <p className="text-[12.5px] text-muted">{body}</p>
        </Card>
      ))}
    </div>
  );
}
