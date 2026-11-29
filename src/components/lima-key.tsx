import { Check, ExternalLink, KeyRound } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { AI_STUDIO_URL, checkKey, getKey, hasKey, KEY_PROBLEM, setKey } from "../lib/gemini";
import { Button, Card, toast } from "./ui";

/**
 * Lima's key. It is kept on this device and sent only to Google, never through anything of ours —
 * there is nothing of ours for it to go through.
 */
export function LimaKey({ onDone }: { onDone?: () => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [connected, setConnected] = useState(hasKey());

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setProblem(null);
    const result = await checkKey(value);
    setBusy(false);
    if (!result.ok) { setProblem(KEY_PROBLEM[result.reason]); return; }
    setKey(value);
    setConnected(true);
    setValue("");
    toast.success("Lima is ready");
    onDone?.();
  };

  if (connected) {
    const k = getKey();
    return (
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <Check size={17} className="shrink-0 text-success" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium">Lima is connected to your Gemini key</p>
          <p className="truncate font-mono text-[11.5px] text-muted">
            {k.slice(0, 6)}{"…"}{k.slice(-4)} · kept on this device only
          </p>
        </div>
        <Button variant="ghost" onClick={() => { setKey(""); setConnected(false); toast("Key removed from this device"); }}>
          Remove
        </Button>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <KeyRound size={16} className="text-accent" />
        <p className="text-[13.5px] font-medium">Lima needs a Gemini key</p>
      </div>
      <p className="mb-3 text-[12.5px] text-muted">
        Your own key, free from Google. It is kept on this device and sent only to Google, straight from
        your browser — lib has no server for it to pass through, and your books are never uploaded anywhere.
      </p>
      <form onSubmit={save} className="flex flex-wrap gap-2">
        <input value={value} onChange={e => setValue(e.target.value)} type="password" autoComplete="off"
          placeholder="Paste your key" aria-label="Gemini key" className="field min-w-48 flex-1" />
        <Button type="submit" variant="primary" disabled={busy || !value.trim()}>{busy ? "Checking…" : "Connect"}</Button>
      </form>
      {problem && <p className="mt-2 text-[12.5px] text-danger">{problem}</p>}
      <a href={AI_STUDIO_URL} target="_blank" rel="noreferrer"
        className="mt-3 inline-flex items-center gap-1 text-[12.5px] text-accent hover:underline">
        Get a free key from Google AI Studio <ExternalLink size={12} />
      </a>
    </Card>
  );
}

/** A short line of prose, used where a key is needed but the full form would be too much. */
export function NeedsKey({ what }: { what: string }) {
  return (
    <p className="text-[13px] text-muted">
      {what} needs Lima, and Lima needs your own Gemini key.{" "}
      <Link to="/office" className="text-accent hover:underline">Set one up in the Office</Link>.
    </p>
  );
}
