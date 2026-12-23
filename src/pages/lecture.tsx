import { Check, GraduationCap, RotateCcw, Send, Shuffle, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useDailyReading } from "../components/daily-reading";
import { aiProblem, hasKey } from "../lib/gemini";
import {
  addTurn, describeDay, finishLecture, lectureAsk, lecturePrompt, partsFor, partsGiven, textForDay, turnsFor,
} from "../lib/lecture";
import { pageCount } from "../lib/daily";
import type { Book, DailyPick } from "../lib/model";
import { remove, useColl } from "../lib/store";
import { Answer } from "../components/answer";
import { Cover } from "../components/cover";
import { LimaKey } from "../components/lima-key";
import { Button, Card, Empty, PageTitle, Progress, cn, toast, useConfirm } from "../components/ui";

/**
 * The Lecture Room. Today's reading, taught rather than read — for the day you did not manage it,
 * or the book that will not open for you.
 */
export function LectureRoom() {
  const r = useDailyReading();
  const [ready, setReady] = useState(hasKey());

  if (!ready) {
    return (
      <>
        <PageTitle sub="Be taught the day's reading">Lecture Room</PageTitle>
        <p className="mb-4 max-w-prose text-[13.5px] text-muted">
          When you could not read the day's pages — the book is heavy going, or the day got away from
          you — Lima will take you through them instead, a part at a time, and you can stop her to ask
          anything. She needs your Gemini key first.
        </p>
        <LimaKey onDone={() => setReady(true)} />
      </>
    );
  }

  if (!r.on) {
    return (
      <>
        <PageTitle sub="Be taught the day's reading">Lecture Room</PageTitle>
        <Empty title="Today's reading is off" hint="The Lecture Room teaches the day's pages, so it needs the day's pages to be chosen.">
          <Link to="/office"><Button variant="primary">Turn it on in the Office</Button></Link>
        </Empty>
      </>
    );
  }

  if (!r.pick || !r.book) {
    return (
      <>
        <PageTitle sub="Be taught the day's reading">Lecture Room</PageTitle>
        <Empty title="Nothing set for today" hint="Add a book to the Catalogue, and the day's pages will be waiting here.">
          <Link to="/catalogue"><Button variant="primary">Go to the Catalogue</Button></Link>
        </Empty>
      </>
    );
  }

  if (r.book.format === "paper") {
    return (
      <>
        <PageTitle sub="Be taught the day's reading">Lecture Room</PageTitle>
        <Card className="flex gap-3 p-4">
          <div className="w-14 shrink-0"><Cover book={r.book} /></div>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold leading-tight">{r.book.title}</p>
            <p className="mt-1 text-[13px] text-muted">
              Today's reading is from a paper book, so there is nothing here for Lima to read from —
              the words are on your shelf, not on your device. Read it yourself and mark it done, or
              have her teach a different book today.
            </p>
            {r.canSwap && (
              <Button className="mt-3" onClick={r.another}><Shuffle size={14} /> Another book for today</Button>
            )}
          </div>
        </Card>
      </>
    );
  }

  return <Lecture key={r.pick.id + r.pick.bookId} pick={r.pick} book={r.book} alreadyRead={r.done} />;
}

function Lecture({ pick, book, alreadyRead }: { pick: DailyPick; book: Book; alreadyRead: boolean }) {
  const confirm = useConfirm();
  const books = useColl("books");
  const allTurns = useColl("lectures");
  // allTurns is what makes this recompute; turnsFor reads the same store.
  const turns = useMemo(() => turnsFor(pick.id), [allTurns, pick.id]);
  const [source, setSource] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [streaming, setStreaming] = useState("");
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("");
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => () => abort.current?.abort(), []);

  useEffect(() => {
    let alive = true;
    setLoading(true); setProblem(null);
    // The whole day, every stint of it — not only the stretch the card happens to lead with.
    void textForDay(pick, books)
      .then(t => { if (alive) { setSource(t); setLoading(false); if (!t.trim()) setProblem("There are no words on these pages. They may be pictures, which Scanning will handle."); } })
      .catch(e => { if (alive) { setProblem((e as Error).message); setLoading(false); } });
    return () => { alive = false; };
  }, [pick, books]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns.length, streaming]);

  const total = source ? partsFor(source) : 0;
  const given = partsGiven(turns);
  const done = !!pick.lecturedAt;

  const speak = async (askedQuestion?: string) => {
    if (!source || busy) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setBusy(true); setProblem(null); setStreaming("");
    if (askedQuestion) addTurn(pick.id, book.id, "me", askedQuestion);
    try {
      const prompt = lecturePrompt(book, pick, source, askedQuestion ? turnsFor(pick.id) : turns, askedQuestion);
      const text = await lectureAsk(prompt, { signal: ctrl.signal, onText: (_c, all) => setStreaming(all) });
      if (text.trim()) addTurn(pick.id, book.id, "lima", text.trim(), !!askedQuestion);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setProblem(aiProblem(e, (e as Error).message));
    } finally { setBusy(false); setStreaming(""); }
  };

  const finish = () => {
    finishLecture(pick, books);
    toast.success("Today's reading is done.", "Lima taught it, so it counts.");
  };

  const startAgain = async () => {
    const ok = await confirm({
      title: "Start the lecture again?",
      body: "What Lima has said so far will be cleared, and she will begin from the top.",
      confirm: "Start again",
      danger: true,
    });
    if (!ok) return;
    for (const t of turnsFor(pick.id)) remove("lectures", t.id);
    setStreaming("");
  };

  const range = describeDay(pick).replace(/^page/, "Page").replace(/^pages/, "Pages");

  return (
    <>
      <PageTitle sub="Be taught the day's reading">Lecture Room</PageTitle>

      <Card className="mb-5 flex gap-3 p-4">
        <div className="w-14 shrink-0"><Cover book={book} /></div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight">{book.title}</p>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {range}{book.pages ? ` of ${book.pages}` : ""} · {pageCount(pick)} page{pageCount(pick) === 1 ? "" : "s"}
            {alreadyRead && !done ? " · you have already read these today" : ""}
            {done ? " · taught" : ""}
          </p>
          {total > 0 && !done && (
            <div className="mt-2 max-w-56">
              <Progress value={total ? Math.min(1, given / total) : 0} />
              <p className="mt-1 text-[11px] text-faint">{given === 0 ? `About ${total} parts` : `Part ${Math.min(given, total)} of about ${total}`}</p>
            </div>
          )}
        </div>
        {book.format !== "paper" && (
          <Link to={`/read/${book.id}?page=${pick.from}`} className="shrink-0 self-start">
            <Button variant="ghost" size="sm">Read it myself</Button>
          </Link>
        )}
      </Card>

      {loading && <p className="text-[13px] text-muted">Fetching the pages…</p>}
      {problem && !loading && (
        <Card className="mb-4 p-4"><p className="text-[13px] text-danger">{problem}</p></Card>
      )}

      {!loading && source && (
        <>
          <div className="space-y-4">
            {turns.map(t => (
              <div key={t.id} className={cn("flex gap-3", t.role === "me" && "justify-end")}>
                {t.role === "lima" && (
                  <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
                    <GraduationCap size={15} />
                  </div>
                )}
                <div className={cn(t.role === "me"
                  ? "max-w-[80%] rounded-2xl rounded-br-sm bg-surface-2 px-3.5 py-2 text-[13.5px]"
                  : "min-w-0 flex-1")}>
                  {t.role === "lima" ? <Answer text={t.text} /> : t.text}
                </div>
              </div>
            ))}
            {streaming && (
              <div className="flex gap-3">
                <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
                  <GraduationCap size={15} />
                </div>
                <div className="min-w-0 flex-1"><Answer text={streaming} busy /></div>
              </div>
            )}
            {busy && !streaming && (
              <div className="flex gap-3">
                <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
                  <GraduationCap size={15} />
                </div>
                <div className="min-w-0 flex-1"><Answer text="" busy /></div>
              </div>
            )}
            <div ref={bottom} />
          </div>

          {done ? (
            <Card className="mt-5 flex flex-wrap items-center gap-3 p-4">
              <Check size={17} className="shrink-0 text-success" />
              <p className="min-w-0 flex-1 text-[13.5px]">Today's reading is done. Lima taught it, so it counts towards your streak.</p>
              <Button variant="ghost" onClick={() => void startAgain()}><RotateCcw size={14} /> Go through it again</Button>
            </Card>
          ) : (
            <div className="mt-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {busy ? (
                  <Button onClick={() => abort.current?.abort()}><Square size={13} /> Stop</Button>
                ) : given === 0 ? (
                  <Button variant="primary" onClick={() => void speak()}><GraduationCap size={14} /> Begin the lecture</Button>
                ) : given >= total ? (
                  <Button variant="primary" onClick={finish}><Check size={14} /> That is today's reading done</Button>
                ) : (
                  <>
                    <Button variant="primary" onClick={() => void speak()}>Go on</Button>
                    <Button variant="ghost" onClick={finish}>Finish here</Button>
                  </>
                )}
                {given > 0 && !busy && (
                  <button onClick={() => void startAgain()} className="text-[12.5px] text-muted hover:text-fg">Start again</button>
                )}
              </div>

              {given > 0 && (
                <form onSubmit={e => { e.preventDefault(); const q = question.trim(); if (q) { setQuestion(""); void speak(q); } }}
                  className="flex flex-wrap gap-2">
                  <input value={question} onChange={e => setQuestion(e.target.value)} disabled={busy}
                    placeholder="Stop her and ask something…" aria-label="Ask Lima about the reading"
                    className="field min-w-48 flex-1" />
                  <Button type="submit" disabled={busy || !question.trim()}><Send size={14} /> Ask</Button>
                </form>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
