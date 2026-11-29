import { BookOpen, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { removeBook, renameBook, sectionsInOrder, updateBook } from "../lib/actions";
import { SHELVES, type Book, type Shelf } from "../lib/model";
import { Button, Modal, ModalHeader, cn, toast, useConfirm } from "./ui";
import { Cover } from "./cover";

/** A size a person reads, rather than "0.0 MB" for everything small. */
function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** Everything about one book: what it is, where it sits, what you thought of it. */
export function BookDetails({ book, onClose }: { book: Book | null; onClose: () => void }) {
  return (
    <Modal open={!!book} onClose={onClose} className="max-w-lg" labelledBy="book-details-title">
      {book && <Form key={book.id} book={book} onClose={onClose} />}
    </Modal>
  );
}

function Form({ book, onClose }: { book: Book; onClose: () => void }) {
  const nav = useNavigate();
  const confirm = useConfirm();
  const sections = sectionsInOrder();
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [shelf, setShelf] = useState<Shelf>(book.shelf);
  const [sectionId, setSectionId] = useState(book.sectionId ?? "");
  const [rating, setRating] = useState(book.rating ?? 0);
  const [tags, setTags] = useState(book.tags.join(", "));
  const [review, setReview] = useState(book.review ?? "");
  const [pages, setPages] = useState(book.pages ? String(book.pages) : "");
  const [page, setPage] = useState(String(book.page));
  const paper = book.format === "paper";

  const save = async () => {
    if (!title.trim()) { toast.error("A book needs a title"); return; }
    await renameBook(book.id, title);
    // Empty values rather than undefined, so emptying a field actually clears it: see put().
    updateBook(book.id, {
      author: author.trim(),
      shelf,
      sectionId: sectionId || "",
      rating: rating || 0,
      review: review.trim(),
      tags: tags.split(",").map(t => t.trim().toLowerCase()).filter(Boolean).slice(0, 20),
      ...(paper ? { pages: Number(pages) || 0, page: Math.max(1, Number(page) || 1) } : {}),
    });
    if (shelf === "finished" && book.shelf !== "finished") toast.success("Finished. Well done.");
    onClose();
  };

  const remove = async () => {
    const hasFile = !!book.driveId;
    const ok = await confirm({
      title: `Remove "${book.title}"?`,
      body: hasFile
        ? "It leaves your library and this device. Its file in your Drive is moved to the Drive trash, where you can still get it back."
        : "It leaves your library. Nothing else is affected.",
      confirm: "Remove",
      danger: true,
    });
    if (!ok) return;
    await removeBook(book.id, hasFile);
    toast("Removed from your library");
    onClose();
  };

  return (
    <form onSubmit={e => { e.preventDefault(); void save(); }} className="flex max-h-[88vh] flex-col">
      <ModalHeader title="Book details" onClose={onClose} id="book-details-title" />
      <div className="flex gap-4 overflow-y-auto p-5">
        <div className="hidden w-28 shrink-0 sm:block"><Cover book={book} /></div>
        <div className="min-w-0 flex-1 space-y-3">
          <label className="block">
            <span className="eyebrow">Title</span>
            <input value={title} onChange={e => setTitle(e.target.value)} className="field mt-1" aria-label="Title" />
          </label>
          <label className="block">
            <span className="eyebrow">Author</span>
            <input value={author} onChange={e => setAuthor(e.target.value)} className="field mt-1" aria-label="Author" />
          </label>
          <div>
            <span className="eyebrow">Shelf</span>
            <div className="mt-1 flex rounded-full border border-border p-0.5 text-[12.5px]">
              {SHELVES.map(([k, l]) => (
                <button type="button" key={k} onClick={() => setShelf(k)}
                  className={cn("flex-1 rounded-full px-2 py-1 transition", shelf === k ? "bg-primary text-on-primary" : "text-muted hover:text-fg")}>{l}</button>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="eyebrow">Section</span>
            <select value={sectionId} onChange={e => setSectionId(e.target.value)} className="field mt-1" aria-label="Section">
              <option value="">Unshelved</option>
              {sections.map(({ section, depth }) => (
                <option key={section.id} value={section.id}>{"  ".repeat(depth) + section.name}</option>
              ))}
            </select>
          </label>
          {paper && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="eyebrow">Pages</span>
                <input inputMode="numeric" value={pages} onChange={e => setPages(e.target.value)} className="field mt-1" /></label>
              <label className="block"><span className="eyebrow">I'm on page</span>
                <input inputMode="numeric" value={page} onChange={e => setPage(e.target.value)} className="field mt-1" /></label>
            </div>
          )}
          <div>
            <span className="eyebrow">Rating</span>
            <div className="mt-1 flex items-center gap-1">
              {[1, 2, 3, 4, 5].map(n => (
                <button type="button" key={n} onClick={() => setRating(rating === n ? 0 : n)} aria-label={`${n} star${n > 1 ? "s" : ""}`}>
                  <Star size={19} className={n <= rating ? "fill-warning text-warning" : "text-faint"} />
                </button>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="eyebrow">Tags</span>
            <input value={tags} onChange={e => setTags(e.target.value)} placeholder="history, prayer, law" className="field mt-1" aria-label="Tags" />
          </label>
          <label className="block">
            <span className="eyebrow">What you thought</span>
            <textarea value={review} onChange={e => setReview(e.target.value)} rows={3} className="field mt-1 resize-y" aria-label="Review" />
          </label>
          <p className="text-[11.5px] text-faint">
            {book.format !== "paper" ? `${book.format.toUpperCase()} · ` : "Paper · "}
            {book.pages ? `${book.pages} page${book.pages === 1 ? "" : "s"} · ` : ""}
            {book.size ? `${fileSize(book.size)} · ` : ""}
            added {new Date(book.addedAt).toLocaleDateString()}
            {book.finishedAt ? ` · finished ${new Date(book.finishedAt).toLocaleDateString()}` : ""}
            {book.evicted ? " · in Reserve Storage, not on this device" : ""}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border p-3">
        <Button type="button" variant="danger" onClick={() => void remove()}><Trash2 size={14} /> Remove</Button>
        <span className="flex-1" />
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit">Save</Button>
        {book.format !== "paper" && (
          <Button type="button" variant="primary" onClick={() => { void save(); nav(`/read/${book.id}`); }}>
            <BookOpen size={14} /> Read
          </Button>
        )}
      </div>
    </form>
  );
}
