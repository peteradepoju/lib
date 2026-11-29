import type { Book } from "../lib/model";
import { cn } from "./ui";

/**
 * A book's cover: the picture from the book itself, or a cloth binding whose colour comes from
 * the title, so a shelf of coverless books still looks like a shelf rather than a list.
 */
export function Cover({ book, className }: { book: Pick<Book, "title" | "author" | "cover">; className?: string }) {
  let h = 0;
  for (const ch of book.title) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <div className={cn("spine relative aspect-[2/3] overflow-hidden rounded-l-sm rounded-r-md bg-surface-3", className)}>
      {book.cover ? (
        <img src={book.cover} alt="" className="size-full object-cover" draggable={false} loading="lazy" />
      ) : (
        <div className="flex size-full flex-col justify-between p-2.5 text-white"
          style={{ background: `linear-gradient(135deg, hsl(${h} 42% 36%), hsl(${(h + 28) % 360} 46% 24%))` }}>
          <p className="serif line-clamp-5 text-[13px] font-semibold leading-tight">{book.title}</p>
          {book.author && <p className="line-clamp-2 text-[10px] opacity-80">{book.author}</p>}
        </div>
      )}
      {/* the spine, catching the light */}
      <span className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/30 via-white/10 to-transparent" />
    </div>
  );
}
