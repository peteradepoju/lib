import { BookOpen, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { progressOf } from "../lib/actions";
import { readingStreak, secondsByDay } from "../lib/reading";
import { useColl } from "../lib/store";
import { Button, Card, Empty, PageTitle, Pill, cn } from "../components/ui";
import { Cover } from "../components/cover";

/**
 * The Reading Room: pick a book and go in. Inside, nothing is on screen but the page — the
 * reader opens with ?quiet=1, which hides its own bar until you reach for it.
 */
export function ReadingRoom() {
  const nav = useNavigate();
  const books = useColl("books");
  const reading = books
    .filter(b => b.shelf === "active" && b.format !== "paper")
    .sort((a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt));
  const streak = readingStreak(secondsByDay());

  return (
    <>
      <PageTitle sub="Very quiet. Nothing on screen but the page.">Reading Room</PageTitle>
      {streak > 0 && (
        <p className="mb-5 text-[13px] text-muted">
          You have read on <span className="font-medium text-fg">{streak} day{streak === 1 ? "" : "s"}</span> in a row.
        </p>
      )}
      {!reading.length ? (
        <Empty title="Nothing on the shelf to read" hint="Add a PDF or an EPUB in the Catalogue, and it will be waiting here.">
          <Link to="/catalogue"><Button variant="primary">Go to the Catalogue</Button></Link>
        </Empty>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {reading.map(b => {
              const pct = Math.round(progressOf(b) * 100);
              return (
                <button key={b.id} onClick={() => nav(`/read/${b.id}?quiet=1`)} className="text-left">
                  <Card className="flex gap-3 p-3 transition hover:border-border-strong">
                    <div className="w-14 shrink-0"><Cover book={b} /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium">{b.title}</p>
                      {b.author && <p className="truncate text-[12px] text-muted">{b.author}</p>}
                      <p className="mt-2 text-[11.5px] text-faint">
                        {b.page > 1 ? `Page ${b.page}${b.pages ? ` of ${b.pages}` : ""} · ${pct}%` : "Not started"}
                      </p>
                      <div className="mt-1 h-1 rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>
                    </div>
                  </Card>
                </button>
              );
            })}
          </div>
          <div className="mt-6"><Ambience /></div>
        </>
      )}
    </>
  );
}

const SOUNDS: [string, string][] = [["off", "Silence"], ["rain", "Rain"], ["room", "Room tone"]];

/**
 * Something quiet to read to. Made here rather than fetched, so it costs nothing to download
 * and works with no connection: filtered noise, shaped to sit under reading rather than over it.
 */
function Ambience() {
  const [sound, setSound] = useState("off");
  const ctxRef = useRef<AudioContext | null>(null);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => () => { stopRef.current?.(); void ctxRef.current?.close(); }, []);

  const play = (kind: string) => {
    stopRef.current?.();
    stopRef.current = null;
    setSound(kind);
    if (kind === "off") return;

    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = ctxRef.current ?? new Ctx();
    ctxRef.current = ctx;
    void ctx.resume();

    // Two seconds of noise, looped. Rain keeps the high end; room tone is almost all low.
    const frames = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < frames; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02; // brown noise: the low rumble under both
      data[i] = kind === "rain" ? last * 2.6 + white * 0.08 : last * 3.4;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = kind === "rain" ? 2600 : 520;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
    // Fade in, so it arrives rather than starts.
    gain.gain.linearRampToValueAtTime(kind === "rain" ? 0.14 : 0.2, ctx.currentTime + 1.2);

    stopRef.current = () => {
      try {
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4);
        setTimeout(() => { try { src.stop(); } catch { /* already stopped */ } }, 500);
      } catch { /* the context went away */ }
    };
  };

  return (
    <Card className="flex flex-wrap items-center gap-2 p-3">
      {sound === "off" ? <VolumeX size={16} className="shrink-0 text-faint" /> : <Volume2 size={16} className="shrink-0 text-accent" />}
      <span className="mr-1 text-[13px] text-muted">Something to read to</span>
      {SOUNDS.map(([k, label]) => <Pill key={k} active={sound === k} onClick={() => play(k)}>{label}</Pill>)}
      <span className="flex-1" />
      <span className={cn("text-[11.5px] text-faint", sound === "off" && "invisible")}>It keeps playing while you read.</span>
    </Card>
  );
}

/** Shown on the Catalogue: the quickest way back into whatever you were reading. */
export function ContinueReading() {
  const books = useColl("books");
  const last = books
    .filter(b => b.lastReadAt && b.shelf === "active" && b.format !== "paper")
    .sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0))[0];
  if (!last) return null;
  const pct = Math.round(progressOf(last) * 100);
  return (
    <Card className="mb-5 flex items-center gap-3 p-3">
      <div className="w-10 shrink-0"><Cover book={last} /></div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-medium">{last.title}</p>
        <p className="text-[12px] text-muted">Page {last.page}{last.pages ? ` of ${last.pages}` : ""} · {pct}%</p>
      </div>
      <Link to={`/read/${last.id}`}>
        <Button variant="primary"><BookOpen size={14} /> Continue</Button>
      </Link>
    </Card>
  );
}
