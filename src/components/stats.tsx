import { Flame } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { localDay } from "../lib/model";
import { dailyActivity, duration, readDays, readingStreak } from "../lib/reading";
import { setSettings, useColl, useSettings } from "../lib/store";
import { Card, SectionTitle, cn } from "./ui";
import { Cover } from "./cover";

const WEEKS = 18;

export function ReadingStats() {
  const log = useColl("readingLog");
  const books = useColl("books");
  const s = useSettings();
  const year = new Date().getFullYear();

  const activity = useMemo(() => dailyActivity(), [log]); // eslint-disable-line react-hooks/exhaustive-deps
  const byDay = useMemo(() => new Map([...activity].map(([d, a]) => [d, a.seconds] as const)), [activity]);
  const streak = useMemo(() => readingStreak(readDays()), [log]); // eslint-disable-line react-hooks/exhaustive-deps

  const sumDays = (days: number) => {
    let total = 0;
    for (let i = 0; i < days; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      total += byDay.get(localDay(d)) ?? 0;
    }
    return total;
  };

  const finished = books.filter(b => b.finishedAt && new Date(b.finishedAt).getFullYear() === year).length;
  const pagesThisYear = log.filter(r => r.day.startsWith(String(year))).reduce((n, r) => n + r.pages, 0);

  const perBook = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of log) m.set(r.bookId, (m.get(r.bookId) ?? 0) + r.seconds);
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [log]);

  // The grid starts on a Sunday so the weeks line up as columns.
  const start = new Date();
  start.setDate(start.getDate() - (WEEKS * 7 - 1) - start.getDay());
  const busiest = Math.max(1, ...byDay.values());

  const nothingYet = log.length === 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={`Finished in ${year}`} value={`${finished} / ${s.yearGoal}`}
          extra={
            <label className="mt-1 block">
              <span className="sr-only">Books to finish this year</span>
              <input type="number" min={1} max={999} defaultValue={s.yearGoal} aria-label="Books to finish this year"
                onBlur={e => setSettings({ yearGoal: Math.max(1, Math.min(999, Number(e.target.value) || 12)) })}
                className="h-6 w-16 rounded border border-border bg-surface px-1 text-[11px]" />
            </label>
          } />
        <Tile label="Reading streak"
          value={<span className="flex items-center gap-1">{streak} <Flame size={16} className="text-warning" /></span>}
          extra={<span className="text-[11px] text-faint">day{streak === 1 ? "" : "s"} in a row</span>} />
        <Tile label="This week" value={duration(sumDays(7))}
          extra={sumDays(30) > 0 ? <span className="text-[11px] text-faint">{duration(sumDays(30))} in 30 days</span> : undefined} />
        <Tile label={`Pages in ${year}`} value={pagesThisYear.toLocaleString()} />
      </div>

      <div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="img"
          aria-label={`${finished} of ${s.yearGoal} books finished this year`}>
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.min(100, (finished / s.yearGoal) * 100)}%` }} />
        </div>
      </div>

      <section>
        <SectionTitle>Reading days</SectionTitle>
        <Card className="p-4">
          {nothingYet ? (
            <p className="text-[13px] text-muted">Nothing yet. Read a few pages and this fills in.</p>
          ) : (
            <>
              <div className="flex gap-1 overflow-x-auto no-scrollbar" role="img" aria-label="Reading activity by day">
                {Array.from({ length: WEEKS }, (_, w) => (
                  <div key={w} className="flex flex-col gap-1">
                    {Array.from({ length: 7 }, (_, i) => {
                      const d = new Date(start);
                      d.setDate(start.getDate() + w * 7 + i);
                      const key = localDay(d);
                      const a = activity.get(key);
                      const secs = a?.seconds ?? 0, pages = a?.pages ?? 0;
                      const read = secs > 0 || pages > 0;
                      const future = d > new Date();
                      // A day with pages but almost no time still shows: it was a day you read.
                      const strength = secs > 0 ? 25 + (secs / busiest) * 75 : 25;
                      return (
                        <span key={i} title={`${key}: ${read ? (secs > 0 ? duration(secs) : `${pages} page${pages === 1 ? "" : "s"}`) : "no reading"}`}
                          className="size-3.5 rounded-[3px]"
                          style={{
                            background: future ? "transparent"
                              : read ? `color-mix(in oklab, var(--accent) ${strength}%, var(--surface-2))`
                              : "var(--surface-2)",
                          }} />
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="mt-2 flex items-center gap-1 text-[11px] text-faint">
                Less
                <span className="size-3 rounded-[3px] bg-surface-2" />
                <span className="size-3 rounded-[3px]" style={{ background: "color-mix(in oklab, var(--accent) 45%, var(--surface-2))" }} />
                <span className="size-3 rounded-[3px]" style={{ background: "var(--accent)" }} />
                More
              </p>
            </>
          )}
        </Card>
      </section>

      {perBook.length > 0 && (
        <section>
          <SectionTitle>Most time spent</SectionTitle>
          <Card className="p-4">
            <ul className="space-y-2">
              {perBook.map(([id, secs]) => {
                const b = books.find(x => x.id === id);
                if (!b) return null;
                return (
                  <li key={id} className="flex items-center gap-3 text-[13px]">
                    <div className="w-7 shrink-0"><Cover book={b} /></div>
                    <span className="min-w-0 flex-1 truncate">{b.title}</span>
                    <span className="tabular shrink-0 text-muted">{duration(secs)}</span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}

function Tile({ label, value, extra }: { label: string; value: ReactNode; extra?: ReactNode }) {
  return (
    <Card className={cn("p-4")}>
      <p className="text-[12px] text-muted">{label}</p>
      <p className="tabular mt-1 text-xl font-semibold">{value}</p>
      {extra}
    </Card>
  );
}
