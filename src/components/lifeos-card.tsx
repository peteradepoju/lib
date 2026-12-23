import { Check, KeyRound, Loader2 } from "lucide-react";
import { useState } from "react";
import { talkToLifeOs } from "../lib/lifeos";
import { setSettings, useSettings } from "../lib/store";
import { Button, Card, toast } from "./ui";

/**
 * The token that lets lib and Life OS hear each other.
 *
 * Life OS keeps a Library section of its own — the books you mean to read.
 * With this, it learns what you are actually reading, and can pass on a
 * book to add or one to mark finished. lib does the work itself; Life OS
 * has no way in, because there is no server here to get into.
 */
export function LifeOsCard() {
  const s = useSettings();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const connected = Boolean(s.lifeosToken);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = value.trim();
    if (!token) return;
    setBusy(true);
    setSettings({ lifeosToken: token });
    const out = await talkToLifeOs().catch(() => null);
    setBusy(false);
    setValue("");
    if (out?.said) toast.success("Life OS has heard from lib");
    else toast.success("Token saved", "Life OS did not answer just now; lib will try again.");
  };

  if (connected) {
    return (
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <Check size={17} className="shrink-0 text-success" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium">Life OS knows what you are reading</p>
          <p className="text-[12.5px] text-muted">
            It sees what is open and how far in you are, and can ask lib to add a book, mark one
            finished or keep a note. Nothing else.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => { setSettings({ lifeosToken: "" }); toast.success("Life OS disconnected"); }}>
          Disconnect
        </Button>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <form onSubmit={save} className="flex flex-wrap items-center gap-3">
        <KeyRound size={17} className="shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <p className="mb-2 text-[13px] text-muted">
            Paste the token from Life OS → Your apps. lib will tell it what you are reading, and
            pick up anything you ask for there.
          </p>
          <input value={value} onChange={e => setValue(e.target.value)} type="password"
            aria-label="Life OS token" placeholder="los_…"
            className="field h-10 w-full font-mono text-[12px]" />
        </div>
        <Button type="submit" variant="primary" disabled={busy || !value.trim()}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : null} Connect
        </Button>
      </form>
    </Card>
  );
}
