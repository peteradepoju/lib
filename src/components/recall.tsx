import { Check, MessageCircleQuestion, Send, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDailyReading } from "./daily-reading";
import { aiProblem, hasKey } from "../lib/gemini";
import { addTurn, turnsFor } from "../lib/lecture";
import {
  finishRecall, questionsAsked, recallAsk, recallDone, recallId, recallPrompt, sourceForDay, QUESTIONS,
} from "../lib/recall";
import { stintsOf } from "../lib/daily";
import { useColl } from "../lib/store";
import { Answer } from "./answer";
import { Button, Card, cn, toast } from "./ui";
import { LimaKey } from "./lima-key";

/**
 * Lima asking about the day's reading.
 *
 * It only appears once the day is read, because asking someone about a passage they have not got
 * to is not a conversation, it is a trap. It is skippable and it keeps no score: what it is for is
 * the ten minutes after reading, when what you have just read is still loose in your head.
 */
export function RecallCard() {
  const r = useDailyReading();
  const lectures = useColl("lectures");
  const books = useColl("books");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const foot = useRef<HTMLDivElement>(null);

  const pick = r.pick;
  const id = pick ? recallId(pick.id) : "";
  const turns = id ? turnsFor(id).filter(t => lectures.some(l => l.id === t.id)) : [];
  const asked = questionsAsked(turns);
  const finished = recallDone(turns);

  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { if (open) foot.current?.scrollIntoView({ block: "nearest" }); }, [turns.length, streaming, open]);
  // Once she has run out of questions and you have read her last word, the day is marked asked.
  useEffect(() => { if (pick && finished && !pick.askedAt) finishRecall(pick); }, [pick, finished]);

  if (!pick || !r.done) return null;
  // Nothing in a paper book for her to have read, so nothing to ask about.
  if (!stintsOf(pick).some(s => books.find(b => b.id === s.bookId && b.format !== "paper"))) return null;
  if (!hasKey()) {
    return !open ? (
      <button onClick={() => setOpen(true)} className="flex items-center gap-2 text-[12.5px] text-accent hover:underline">
        <MessageCircleQuestion size={14} /> Have Lima ask you about today&apos;s reading
      </button>
    ) : <LimaKey onDone={() => setOpen(true)} />;
  }

  const say = async (mine?: string) => {
    setBusy(true); setError(null); setStreaming("");
    const ctl = new AbortController();
    stop.current = ctl;
    try {
      const source = await sourceForDay(pick, books);
      if (mine) addTurn(id, pick.bookId, "me", mine);
      const before = turnsFor(id);
      const text = await recallAsk(recallPrompt(source, before), {
        signal: ctl.signal,
        onText: (_c, all) => setStreaming(all),
      });
      addTurn(id, pick.bookId, "lima", text.trim());
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setError(aiProblem(e, "Lima couldn't think of a question."));
    } finally { setBusy(false); setStreaming(""); stop.current = null; }
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const mine = draft.trim();
    if (!mine || busy) return;
    setDraft("");
    void say(mine);
  };

  if (!open && !turns.length) {
    return (
      <button onClick={() => { setOpen(true); void say(); }}
        className="flex items-center gap-2 text-[12.5px] text-accent hover:underline">
        <MessageCircleQuestion size={14} /> Have Lima ask you about today&apos;s reading
      </button>
    );
  }

  return (
    <Card className="p-4" aria-label="Lima's questions about today's reading">
      <div className="mb-3 flex items-center gap-2">
        <MessageCircleQuestion size={15} className="text-accent" />
        <h2 className="text-[13px] font-semibold">What you read today</h2>
        <span className="flex-1" />
        {finished
          ? <span className="flex items-center gap-1 text-[12px] text-success"><Check size={13} /> Done</span>
          : <span className="text-[11.5px] text-faint">{Math.min(asked, QUESTIONS)} of {QUESTIONS}</span>}
      </div>

      <div className="space-y-3">
        {turns.map(t => (
          <div key={t.id} className={cn("text-[13.5px]", t.role === "me" && "rounded-lg bg-surface-2 px-3 py-2")}>
            {t.role === "lima" ? <Answer text={t.text} /> : <p className="whitespace-pre-wrap">{t.text}</p>}
          </div>
        ))}
        {(busy || streaming) && <Answer text={streaming} busy={busy} />}
        {error && <Answer text="" error={error} />}
        <div ref={foot} />
      </div>

      {!finished && (
        <form onSubmit={send} className="mt-3 flex gap-2">
          <input value={draft} onChange={e => setDraft(e.target.value)} className="field min-w-0 flex-1"
            placeholder={asked ? "Your answer" : "Waiting for Lima…"} aria-label="Your answer" disabled={!asked && busy} />
          {busy
            ? <Button type="button" onClick={() => stop.current?.abort()} aria-label="Stop"><Square size={13} /></Button>
            : <Button type="submit" variant="primary" disabled={!draft.trim()}><Send size={13} /></Button>}
        </form>
      )}
      {!finished && !busy && (
        <button onClick={() => { finishRecall(pick); toast("Left for another time."); setOpen(false); }}
          className="mt-2 text-[12px] text-faint hover:text-fg">Leave it for now</button>
      )}
    </Card>
  );
}
