import { BookOpen, Check, Flame, MoreHorizontal, Shuffle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import {
  alignReading, dayBooks, dayDone, dayMinutes, dayPages, nextStint, pagesForMinutes,
  pickFromStints, pickReading, planDay, readingDone, resumePage, stintsOf, today, MINUTE_CHOICES,
} from "../lib/daily";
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

  const parts = useColl("parts");
  const stored = picks.find(p => p.id === day);
  const book = stored ? books.find(b => b.id === stored.bookId) : undefined;
  const pages = pagesForMinutes(s.minutesPerDay);

  /**
   * Today's reading. Parts first — a day that ends where the content ends — and a plain run of
   * pages only when no book on the shelf has been mapped yet.
   */
  const choose = (skip: string[] = []) =>
    pickFromStints(day, planDay(books, parts, day, s.minutesPerDay, skip), books)
    ?? pickReading(books, day, pages, skip);

  // A new day, or the picked book is gone: choose today's reading.
  useEffect(() => {
    if (!s.dailyOn) return;
    if (stored && book) return;
    const next = choose();
    if (next && !get("daily", next.id)) create("daily", next);
    else if (next && stored && !book) put("daily", day, { bookId: next.bookId, from: next.from, to: next.to, stints: next.stints, kind: next.kind });
  }, [s.dailyOn, s.minutesPerDay, stored, book, books, parts, day]);

  /**
   * A day chosen by page count before its book was mapped should become a day of parts once it
   * has been — otherwise mapping a book does nothing until tomorrow, which looks broken.
   */
  useEffect(() => {
    if (!s.dailyOn || !stored || stored.stints?.length) return;
    if (log.some(r => r.day === day && (r.seconds > 0 || r.pages > 0))) return;
    const planned = pickFromStints(day, planDay(books, parts, day, s.minutesPerDay), books);
    if (planned && planned.stints?.length) {
      put("daily", day, { bookId: planned.bookId, from: planned.from, to: planned.to, stints: planned.stints, kind: planned.kind });
    }
  }, [s.dailyOn, stored, books, parts, log, day, s.minutesPerDay]);

  const pagesToday = useMemo(
    () => (stored ? log.filter(r => r.day === day && r.bookId === stored.bookId).reduce((n, r) => n + r.pages, 0) : 0),
    [log, day, stored],
  );
  const readToday = useMemo(
    () => log.some(r => r.day === day && (r.seconds > 0 || r.pages > 0)),
    [log, day],
  );

  // Keep today's pages in step with where you actually are, until you have read today. Only for a
  // day counted in pages: a day of parts is already fixed to where the content begins and ends.
  useEffect(() => {
    if (!stored || !book || stored.stints?.length) return;
    const bookReadToday = log.some(r => r.day === day && r.bookId === stored.bookId && (r.seconds > 0 || r.pages > 0));
    const next = alignReading(stored, book, bookReadToday, pages);
    if (next) put("daily", day, { from: next.from, to: next.to, kind: next.kind });
  }, [stored, book, log, day, pages]);

  const streak = useMemo(() => readingStreak(readDays(), day), [log, day]);
  const done = !!stored && (stored.stints?.length ? dayDone(stored, books) : readingDone(stored, book, pagesToday));

  /** Another book for today. Only offered when there is another one to move to. */
  const another = () => {
    if (!stored) return;
    const next = choose([stored.bookId]);
    if (next && next.bookId !== stored.bookId) {
      put("daily", day, { bookId: next.bookId, from: next.from, to: next.to, stints: next.stints, kind: next.kind });
    }
  };
  const canSwap = !!stored && choose([stored.bookId])?.bookId !== stored.bookId;

  /** A different length of day. It re-plans, because the length is what decides how much fits. */
  const setMinutes = (minutes: number) => {
    setSettings({ minutesPerDay: minutes });
    if (!stored) return;
    const next = pickFromStints(day, planDay(books, parts, day, minutes), books)
      ?? (book ? { ...stored, to: Math.min(book.pages ?? stored.to, stored.from + pagesForMinutes(minutes) - 1), stints: undefined } : null);
    if (next) put("daily", day, { bookId: next.bookId, from: next.from, to: next.to, stints: next.stints ?? [], kind: next.kind });
  };

  return {
    pick: stored as DailyPick | undefined, book, done, streak, readToday, pagesToday,
    another, canSwap, setMinutes, on: s.dailyOn, day, books,
  };
}

export function DailyReadingCard({ compact }: { compact?: boolean }) {
  const r = useDailyReading();
  if (!r.on) return compact ? null : <TurnedOff />;
  if (!r.pick || !r.book) return null;
  const { pick, books } = r;
  const stints = stintsOf(pick);
  // The stretch to carry on with, which is where the cover and the button point.
  const go = nextStint(pick, books) ?? stints[0];
  const book = books.find(b => b.id === go.bookId) ?? r.book;
  const paper = book.format === "paper";
  const href = `/read/${book.id}?page=${resumePage(go, book)}`;
  const named = stints.some(st => st.title);

  /** A paper book has nothing to open, so today is marked by saying you read it. */
  const markPaperRead = () => {
    const to = Math.min(book.pages ?? go.to, go.to);
    saveProgress(book.id, Math.min((book.pages ?? to), to + 1));
    logReading(book.id, 0, go.to - go.from + 1);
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
        {!compact && <Settings onSwap={r.canSwap ? r.another : undefined} onMinutes={r.setMinutes} />}
      </div>
      <div className="flex gap-3">
        <Link to={paper ? "/catalogue" : href} className={cn("shrink-0", compact ? "w-12" : "w-16 sm:w-20")}>
          <Cover book={book} />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight">{book.title}</p>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {pick.kind === "start" ? "Start a new book · " : ""}
            {dayPages(pick)} page{dayPages(pick) === 1 ? "" : "s"}
            {dayBooks(pick).length > 1 ? ` from ${dayBooks(pick).length} books` : ""} · about {dayMinutes(pick)} min
          </p>
          {/* What the day covers, not where it stops. The point of parts is that this can be said. */}
          {named && !compact && (
            <ul className="mt-2 space-y-1">
              {stints.map((st, i) => {
                const b = books.find(x => x.id === st.bookId);
                const read = !!b && (b.page || 1) > st.to;
                return (
                  <li key={`${st.bookId}:${st.from}:${i}`} className="flex items-baseline gap-1.5 text-[12.5px]">
                    {read
                      ? <Check size={12} className="shrink-0 translate-y-0.5 text-success" />
                      : <span className="shrink-0 translate-y-[-1px] text-faint">·</span>}
                    <span className={cn("min-w-0", read ? "text-faint line-through" : "text-fg")}>
                      {st.title ?? `Pages ${st.from}–${st.to}`}
                    </span>
                    <span className="shrink-0 text-faint">
                      {dayBooks(pick).length > 1 && b ? `${b.title.slice(0, 18)} ` : ""}{st.from}–{st.to}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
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

function Settings({ onSwap, onMinutes }: { onSwap?: () => void; onMinutes: (n: number) => void }) {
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
            <p className="eyebrow mb-1.5">Minutes a day</p>
            <div className="flex gap-1">
              {MINUTE_CHOICES.map(n => (
                <button key={n} onClick={() => onMinutes(n)}
                  className={cn("h-7 flex-1 rounded-md border text-[12.5px]",
                    s.minutesPerDay === n ? "border-accent bg-accent-soft font-medium text-accent" : "border-border text-muted hover:text-fg")}>{n}</button>
              ))}
            </div>
            <p className="mt-1.5 text-[11.5px] text-faint">
              A guide, not a limit. The day ends where the reading ends.
            </p>
          </div>
          <button onClick={() => { setOpen(false); setSettings({ dailyOn: false }); }} className="text-[12px] text-danger hover:underline">
            Turn off today&apos;s reading
          </button>
        </div>
      )}
    </div>
  );
}

