import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Answer } from "../answer";
import { NeedsKey } from "../lima-key";
import { aiProblem, hasKey } from "../../lib/gemini";
import { askPage, explain, summarisePage } from "../../lib/lima";
import type { Book } from "../../lib/model";
import { Button } from "../ui";

export interface LimaAsk {
  id: number;
  task: "summarise" | "ask" | "explain";
  page: number;
  question?: string;
  selection?: string;
}

/**
 * Lima beside the page you are reading. Only the page in front of you is sent — not the book.
 */
export function LimaPanel({ book, page, pageText, ask, setAsk }: {
  book: Book; page: number;
  pageText: (n: number) => Promise<string>;
  ask: LimaAsk | null; setAsk: (a: LimaAsk | null) => void;
}) {
  const [question, setQuestion] = useState("");
  const [state, setState] = useState<{ id: number; text: string; busy: boolean; error?: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  useEffect(() => {
    if (!ask) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    void (async () => {
      setState({ id: ask.id, text: "", busy: true });
      try {
        const onText = (_c: string, all: string) => setState({ id: ask.id, text: all, busy: true });
        const opts = { signal: ctrl.signal, onText };
        if (ask.task === "explain") {
          await explain(book, ask.page, ask.selection ?? "", opts);
        } else {
          const text = await pageText(ask.page);
          if (!text.trim()) throw new Error("There are no words on this page to read. It may be a picture of one.");
          if (ask.task === "summarise") await summarisePage(book, ask.page, text, opts);
          else await askPage(book, ask.page, text, ask.question ?? "", opts);
        }
        setState(s => (s && s.id === ask.id ? { ...s, busy: false } : s));
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setState({ id: ask.id, text: "", busy: false, error: aiProblem(e, (e as Error).message) });
      }
    })();
    return () => ctrl.abort();
  }, [ask, book, pageText]);

  if (!hasKey()) return <div className="p-4"><NeedsKey what="Asking about a page" /></div>;

  return (
    <div className="space-y-3 p-3">
      <Button className="w-full" onClick={() => setAsk({ id: Date.now(), task: "summarise", page })}>
        <Sparkles size={14} /> Sum up page {page}
      </Button>
      <form onSubmit={e => {
        e.preventDefault();
        if (question.trim()) { setAsk({ id: Date.now(), task: "ask", page, question: question.trim() }); setQuestion(""); }
      }} className="flex gap-1">
        <input value={question} onChange={e => setQuestion(e.target.value)} placeholder={`Ask about page ${page}…`}
          aria-label="Ask about this page" className="field h-8 min-w-0 flex-1 py-0 text-[13px]" />
        <Button size="sm" type="submit">Ask</Button>
      </form>
      <p className="text-[11px] text-faint">Select words on the page and choose Explain to have them put plainly.</p>
      {ask?.task === "explain" && ask.selection && (
        <p className="serif line-clamp-3 border-l-2 border-accent pl-2 text-[12.5px] text-muted">{ask.selection}</p>
      )}
      {ask?.task === "ask" && ask.question && <p className="text-[12.5px] font-medium">{ask.question}</p>}
      {state && <Answer text={state.text} busy={state.busy} error={state.error} />}
    </div>
  );
}
