import { Link } from "react-router";
import { MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Book } from "../lib/model";
import { progressOf } from "../lib/actions";
import { Cover } from "./cover";

/**
 * Real shelves: the covers stand on a plank that runs the width of each row, with the title and
 * how far through you are written underneath, the way a spine label sits below a book.
 */
export function Shelf({ books, onDetails }: { books: Book[]; onDetails: (b: Book) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(4);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCols(Math.max(2, Math.floor((el.clientWidth - 24) / 150))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rows: Book[][] = [];
  for (let i = 0; i < books.length; i += cols) rows.push(books.slice(i, i + cols));

  return (
    <div ref={box} className="rounded-2xl px-3 pb-2 pt-6"
      style={{ background: "linear-gradient(to bottom, var(--shelf-bg-1), var(--shelf-bg-2))" }}>
      {rows.map((row, r) => (
        <div key={r} className="mb-7">
          <div className="grid items-end gap-x-5 px-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {row.map(b => (
              <div key={b.id} className="group relative flex flex-col justify-end">
                <Link to={`/read/${b.id}`} title={b.title}
                  aria-label={b.author ? `Read ${b.title} by ${b.author}` : `Read ${b.title}`}
                  onClick={e => { if (b.format === "paper") { e.preventDefault(); onDetails(b); } }}
                  className="block transition-transform duration-200 group-hover:-translate-y-1.5">
                  <Cover book={b} />
                </Link>
                <button onClick={() => onDetails(b)} aria-label={`Details for ${b.title}`}
                  className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur transition group-hover:opacity-100 max-sm:opacity-100">
                  <MoreHorizontal size={14} />
                </button>
              </div>
            ))}
          </div>
          {/* the plank */}
          <div className="h-4 rounded-sm"
            style={{ background: "linear-gradient(to bottom, var(--plank-1), var(--plank-2))", boxShadow: "0 8px 12px -6px rgb(0 0 0 / 0.5)" }} />
          <div className="mt-2 grid gap-x-5 px-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {row.map(b => {
              const pct = Math.round(progressOf(b) * 100);
              return (
                <div key={b.id} className="min-w-0">
                  <p className="truncate text-[12px] font-semibold" style={{ color: "var(--shelf-ink)" }}>{b.title}</p>
                  <div className="mt-1 flex items-center gap-1.5">
                    <div className="h-1 flex-1 rounded-full bg-black/10 dark:bg-white/15">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "var(--plank-1)" }} />
                    </div>
                    <span className="tabular text-[10px]" style={{ color: "var(--shelf-ink-soft)" }}>{pct}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Finished and Reserve are grids: no progress to show, so the covers can sit closer together. */
export function Grid({ books, onDetails, showRating }: { books: Book[]; onDetails: (b: Book) => void; showRating?: boolean }) {
  return (
    <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7">
      {books.map(b => (
        <button key={b.id} onClick={() => onDetails(b)} className="group text-left"
          aria-label={b.author ? `${b.title} by ${b.author}` : b.title}>
          <Cover book={b} className="transition group-hover:-translate-y-1" />
          <p className="mt-1.5 line-clamp-2 text-[12px] font-medium leading-tight">{b.title}</p>
          {b.author && <p className="truncate text-[11px] text-muted">{b.author}</p>}
          {showRating && b.rating ? (
            <p className="text-[11px] text-warning">{"★".repeat(b.rating)}<span className="text-faint">{"★".repeat(5 - b.rating)}</span></p>
          ) : null}
        </button>
      ))}
    </div>
  );
}
