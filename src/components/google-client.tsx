import { Check, ExternalLink, FolderTree } from "lucide-react";
import { useState } from "react";
import { clientId, setClientId } from "../lib/google";
import { Button, Card, toast } from "./ui";

const CONSOLE_URL = "https://console.cloud.google.com/apis/credentials";
const SUFFIX = ".apps.googleusercontent.com";

/**
 * The Google client ID — the thing that lets Connect Drive open Google's window at all.
 *
 * It is public by design: it names this copy of lib to Google and authorises nothing on its own,
 * which is why it can sit in a build, or in this field. It is here because a copy of lib put on
 * Pages without the build variable set has no way to be told its own name, and Connect Drive can
 * then never work — with a field, it takes a paste rather than a rebuild.
 */
export function GoogleClient({ onDone }: { onDone?: () => void }) {
  const [saved, setSaved] = useState(clientId());
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const origin = typeof location === "undefined" ? "" : location.origin;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!v.endsWith(SUFFIX)) {
      setProblem(`That does not look like a client ID. Google's end in ${SUFFIX}.`);
      return;
    }
    setClientId(v);
    setSaved(v);
    setValue("");
    setEditing(false);
    setProblem(null);
    toast.success("Google client ID saved", "Now tap Connect.");
    onDone?.();
  };

  if (saved && !editing) {
    return (
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <Check size={17} className="shrink-0 text-success" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium">This copy of lib is known to Google</p>
          <p className="truncate font-mono text-[11.5px] text-muted">{saved.slice(0, 12)}…{saved.slice(-28)}</p>
        </div>
        <Button variant="ghost" onClick={() => { setEditing(true); setValue(saved); }}>Change</Button>
        <Button variant="ghost" className="text-danger"
          onClick={() => { setClientId(""); setSaved(""); toast("Client ID removed from this device"); }}>
          Remove
        </Button>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <FolderTree size={16} className="text-accent" />
        <p className="text-[13.5px] font-medium">Drive needs a Google client ID</p>
      </div>
      <p className="mb-3 text-[12.5px] text-muted">
        Google will not open its window for an app it has never heard of. Make an OAuth client of your
        own — <span className="font-medium">Web application</span>, free — and paste its ID here. It is
        public by design and authorises nothing on its own; your books and your Drive stay yours.
      </p>
      <ol className="mb-3 space-y-1 pl-4 text-[12.5px] text-muted [list-style:decimal]">
        <li>Open Google Cloud Console → Credentials → Create credentials → OAuth client ID.</li>
        <li>Application type: <span className="font-medium">Web application</span>.</li>
        <li>
          Under <span className="font-medium">Authorised JavaScript origins</span>, add{" "}
          {origin && <span className="font-mono text-[11.5px] text-fg">{origin}</span>}. Leave redirect URIs empty.
        </li>
        <li>Copy the client ID and paste it below.</li>
      </ol>
      <form onSubmit={save} className="flex flex-wrap gap-2">
        <input value={value} onChange={e => setValue(e.target.value)} autoComplete="off" spellCheck={false}
          placeholder={`000000000000-xxxxxxxx${SUFFIX}`} aria-label="Google client ID" className="field min-w-48 flex-1" />
        <Button type="submit" variant="primary" disabled={!value.trim()}>Save</Button>
        {editing && <Button variant="ghost" onClick={() => { setEditing(false); setValue(""); setProblem(null); }}>Cancel</Button>}
      </form>
      {problem && <p className="mt-2 text-[12.5px] text-danger">{problem}</p>}
      <a href={CONSOLE_URL} target="_blank" rel="noreferrer"
        className="mt-3 inline-flex items-center gap-1 text-[12.5px] text-accent hover:underline">
        Open Google Cloud Console <ExternalLink size={12} />
      </a>
    </Card>
  );
}
