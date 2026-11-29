import { BookOpen, Check, Flame, MoreHorizontal, Shuffle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { alignReading, minutesFor, pageCount, pickReading, readingDone, resumePage, today, PAGE_CHOICES } from "../lib/daily";
import { localDay, type DailyPick } from "../lib/model";
import { logReading, readDays, readingStreak, saveProgress } from "../lib/reading";
import { create, get, put, setSettings, useColl, useSettings } from "../lib/store";
import { Button, Card, cn, toast } from "./ui";
import { Cover } from "./cover";

/**
 * Today's reading. The same few pages show on every device, because the day itself decides which
 * book it is. Picking is stored, so swapping to another book sticks rather than being re-rolled.
 */
export function useDailyReading() {
  const books = useColl("books");
  const log = useColl("readingLog");
  const picks = useColl("daily");
  const s = useSettings();
  const [day, setDay] = useState(today);

  // A tab left open overnight should roll over to the new day on its own.
  useEffect(() => {
    const t = setInterval(() => setDay(d => (localDay() === d ? d : localDay())), 60_000);
    const wake = () => setDay(localDay());
    document.addEventListener("visibilitychange", wake);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", wake); };
  }, []);

  const stored = picks.find(p => p.id === day);
  const book = stored ? books.find(b => b.id === stored.bookId) : undefined;

  // A new day, or the picked book is gone: choose today's pages.
  useEffect(() => {
    if (!s.dailyOn) return;
    if (stored && book) return;
    const next = pickReading(books, day, s.pagesPerDay);
    if (next && !get("daily", next.id)) create("daily", next);
    else if (next && stored && !book) put("daily", day, { bookId: next.bookId, from: next.from, to: next.to, kind: next.kind });
  }, [s.dailyOn, s.pagesPerDay, stored, book, books, day]);

  const pagesToday = useMemo(
    () => (stored ? log.filter(r => r.day === day && r.bookId === stored.bookId).reduce((n, r) => n + r.pages, 0) : 0),
    [log, day, stored],
  );
  const readToday = useMemo(
    () => log.some(r => r.day === day && (r.seconds > 0 || r.pages > 0)),
    [log, day],
  );

  // Keep today's pages in step with where you actually are, until you have read today.
  useEffect(() => {
    if (!stored || !book) return;
    const bookReadToday = log.some(r => r.day === day && r.bookId === stored.bookId && (r.seconds > 0 || r.pages > 0));
    const next = alignReading(stored, book, bookReadToday, s.pagesPerDay);
    if (next) put("daily", day, { from: next.from, to: next.to, kind: next.kind });
  }, [stored, book, log, day, s.pagesPerDay]);

  const streak = useMemo(() => readingStreak(readDays(), day), [log, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = !!stored && readingDone(stored, book, pagesToday);

  /** Another book for today. Only offered when there is another one to move to. */
  const another = () => {
    if (!stored) return;
    const next = pickReading(books, day, s.pagesPerDay, [stored.bookId]);
    if (next && next.bookId !== stored.bookId) put("daily", day, { bookId: next.bookId, from: next.from, to: next.to, kind: next.kind });
  };
  const canSwap = !!stored && pickReading(books, day, s.pagesPerDay, [stored.bookId])?.bookId !== stored.bookId;

  const setPages = (pages: number) => {
    setSettings({ pagesPerDay: pages });
    if (stored && book) put("daily", day, { to: Math.min(book.pages ?? stored.to, stored.from + Math.max(1, pages) - 1) });
  };

  return { pick: stored as DailyPick | undefined, book, done, streak, readToday, pagesToday, another, canSwap, setPages, on: s.dailyOn, day };
}

export function DailyReadingCard({ compact }: { compact?: boolean }) {
  const r = useDailyReading();
  if (!r.on) return compact ? null : <TurnedOff />;
  if (!r.pick || !r.book) return null;
  const { pick, book } = r;
  const range = pick.from === pick.to ? `Page ${pick.from}` : `Pages ${pick.from}–${pick.to}`;
  const href = `/read/${book.id}?page=${resumePage(pick, book)}`;
  const paper = book.format === "paper";

  /** A paper book has nothing to open, so today is marked by saying you read it. */
  const markPaperRead = () => {
    const to = Math.min(book.pages ?? pick.to, pick.to);
    saveProgress(book.id, Math.min((book.pages ?? to), to + 1));
    logReading(book.id, 0, pageCount(pick));
    toast.success("Marked as read. Well done.");
  };

  return (
    <Card className={cn("p-4", compact && "p-3")} aria-label="Today's reading">
      <div className="mb-3 flex items-center gap-2">
        <BookOpen size={15} className="text-accent" />
        <h2 className="text-[13px] font-semibold">Today&apos;s reading</h2>
        {r.streak > 0 && (
          <span className="flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[11.5px] font-medium text-warning"
            title="Days in a row you have read">
            <Flame size={12} /> {r.streak} day{r.streak === 1 ? "" : "s"}
          </span>
        )}
        <span className="flex-1" />
        {!compact && <Settings onSwap={r.canSwap ? r.another : undefined} onPages={r.setPages} />}
      </div>
      <div className="flex gap-3">
        <Link to={paper ? "/catalogue" : href} className={cn("shrink-0", compact ? "w-12" : "w-16 sm:w-20")}>
          <Cover book={book} />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight">{book.title}</p>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {pick.kind === "start" ? "Start a new book · " : ""}{range}{book.pages ? ` of ${book.pages}` : ""} · about {minutesFor(pick)} min
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {r.done ? (
              <>
                <span className="flex items-center gap-1.5 text-[13px] font-medium text-success"><Check size={15} /> Done for today.</span>
                {!paper && <Link to={`/read/${book.id}`} className="text-[12.5px] text-accent hover:underline">Keep reading</Link>}
              </>
            ) : paper ? (
              <Button variant="primary" size="sm" onClick={markPaperRead}><Check size={14} /> I read these</Button>
            ) : (
              <Link to={href}>
                <Button variant="primary" size="sm"><BookOpen size={14} /> {pick.kind === "continue" ? "Continue reading" : "Start reading"}</Button>
              </Link>
            )}
            {compact && r.canSwap && !r.done && (
              <button onClick={r.another} className="flex items-center gap-1 text-[12px] text-muted hover:text-fg"><Shuffle size={12} /> Another book</button>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

function TurnedOff() {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2 text-[12.5px] text-muted">
      <BookOpen size={14} /> Today&apos;s reading is off.
      <button onClick={() => setSettings({ dailyOn: true })} className="font-medium text-accent hover:underline">Turn it on</button>
    </div>
  );
}

function Settings({ onSwap, onPages }: { onSwap?: () => void; onPages: (n: number) => void }) {
  const s = useSettings();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest("[data-daily-settings]")) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="relative" data-daily-settings>
      <button onClick={() => setOpen(o => !o)} aria-label="Today's reading settings" aria-expanded={open}
        className="rounded p-1 text-faint hover:bg-surface-2 hover:text-fg"><MoreHorizontal size={16} /></button>
      {open && (
        <div className="fade-up absolute right-0 top-8 z-30 w-60 space-y-3 rounded-xl border border-border bg-surface p-3 shadow-float">
          {onSwap && <Button size="sm" className="w-full" onClick={() => { setOpen(false); onSwap(); }}><Shuffle size={13} /> Another book for today</Button>}
          <div>
            <p className="eyebrow mb-1.5">Pages a day</p>
            <div className="flex gap-1">
              {PAGE_CHOICES.map(n => (
                <button key={n} onClick={() => onPages(n)}
                  className={cn("h-7 flex-1 rounded-md border text-[12.5px]",
                    s.pagesPerDay === n ? "border-accent bg-accent-soft font-medium text-accent" : "border-border text-muted hover:text-fg")}>{n}</button>
              ))}
            </div>
          </div>
          <button onClick={() => { setOpen(false); setSettings({ dailyOn: false }); }} className="text-[12px] text-danger hover:underline">
            Turn off today&apos;s reading
          </button>
        </div>
      )}
    </div>
  );
}

