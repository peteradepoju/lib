import { Spinner, cn } from "./ui";

/**
 * Lima's answer. Gemini writes Markdown, and only a little of it: headings, bold, italic, lists,
 * block quotes and code. Rendering just that, rather than pulling in a Markdown library, keeps the
 * page small and means nothing arbitrary is ever put into the document.
 */
export function Answer({ text, busy, error, className }: { text: string; busy?: boolean; error?: string | null; className?: string }) {
  if (error) return <p className="text-[13px] text-danger">{error}</p>;
  if (!text && busy) return <div className="flex items-center gap-2 py-2 text-[13px] text-muted"><Spinner className="size-4" /> Lima is reading…</div>;
  if (!text) return null;
  return (
    <div className={cn("answer space-y-2 text-[13.5px] leading-relaxed", className)}>
      {blocks(text)}
      {busy && <span className="inline-block h-4 w-2 animate-pulse rounded-sm bg-accent align-text-bottom" aria-label="still writing" />}
    </div>
  );
}

function blocks(text: string) {
  const out: React.ReactNode[] = [];
  const lines = text.split("\n");
  let list: string[] = [], ordered = false;

  const flushList = () => {
    if (!list.length) return;
    const items = list.map((t, i) => <li key={i} className="ml-5 list-outside">{inline(t)}</li>);
    out.push(ordered
      ? <ol key={out.length} className="list-decimal space-y-1">{items}</ol>
      : <ul key={out.length} className="list-disc space-y-1">{items}</ul>);
    list = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const number = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    const quote = line.match(/^>\s?(.*)$/);

    if (bullet) { if (ordered) flushList(); ordered = false; list.push(bullet[1]); continue; }
    if (number) { if (!ordered) flushList(); ordered = true; list.push(number[1]); continue; }
    flushList();
    if (!line.trim()) continue;
    if (heading) { out.push(<p key={out.length} className="pt-1 text-[14px] font-semibold">{inline(heading[2])}</p>); continue; }
    if (quote) { out.push(<blockquote key={out.length} className="serif border-l-2 border-accent pl-3 text-muted">{inline(quote[1])}</blockquote>); continue; }
    out.push(<p key={out.length}>{inline(line)}</p>);
  }
  flushList();
  return out;
}

/** Bold, italic and code inside a line. Everything else is left as the words it is. */
function inline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|`[^`]+`)/g;
  let at = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={out.length}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={out.length} className="rounded bg-surface-2 px-1 text-[0.92em]">{t.slice(1, -1)}</code>);
    else out.push(<em key={out.length}>{t.slice(1, -1)}</em>);
    at = m.index + t.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
