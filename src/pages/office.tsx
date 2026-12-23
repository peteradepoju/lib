import {
  BookOpen, Cloud, Download, FileUp, FolderTree, HardDrive, Info, LogOut, Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  BackupError, exportBackup, exportCatalogue, exportHighlights, forgetThisDevice,
  readBackup, restoreBackup, whatIsHere,
} from "../lib/backup";
import { MINUTE_CHOICES } from "../lib/daily";
import { connect, loadGis, signOut, useGoogle } from "../lib/google";
import { folderUrl } from "../lib/drive";
import { setSettings, useColl, useSettings } from "../lib/store";
import { forgetSyncMeta, syncNow, useSync } from "../lib/sync";
import { size } from "../lib/format";
import { Install } from "../components/install";
import { GoogleClient } from "../components/google-client";
import { LimaKey } from "../components/lima-key";
import { LifeOsCard } from "../components/lifeos-card";
import { Button, Card, PageTitle, SectionTitle, cn, toast, useConfirm } from "../components/ui";

/** The Office: everything that is settings rather than reading. */
export function Office() {
  const s = useSettings();
  const g = useGoogle();
  const sync = useSync();
  const confirm = useConfirm();
  const books = useColl("books");
  const highlights = useColl("highlights");
  const [here, setHere] = useState<{ books: number; files: number; indexes: number; bytes: number } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const backupInput = useRef<HTMLInputElement>(null);

  useEffect(() => { void whatIsHere().then(setHere); }, [books.length]);
  // Fetch Google's script now, so the Connect tap opens its window straight away. Waiting for a
  // network fetch inside the tap is how a browser decides the window is a pop-up and blocks it.
  useEffect(() => { void loadGis().catch(() => {}); }, []);

  const bringIn = async (file: File) => {
    setRestoring(true);
    try {
      const backup = readBackup(await file.text());
      const ok = await confirm({
        title: "Bring this backup in?",
        body: `Written ${backup.at ? new Date(backup.at).toLocaleString() : "at an unknown time"}. It holds ${backup.counts.books ?? 0} books and ${backup.counts.highlights ?? 0} highlights. It is merged with what you have, so nothing already here is lost.`,
        confirm: "Bring it in",
      });
      if (!ok) return;
      const changed = await restoreBackup(backup);
      toast.success(changed ? `${changed} thing${changed === 1 ? "" : "s"} restored` : "Nothing to restore",
        changed ? "Your books' files come down from Drive as you open them." : "Everything in that backup was already here.");
      void syncNow();
    } catch (e) {
      toast.error(e instanceof BackupError ? e.message : "Couldn't read that file", e instanceof BackupError ? undefined : (e as Error).message);
    } finally { setRestoring(false); }
  };

  const clearDevice = async () => {
    const ok = await confirm({
      title: "Clear lib from this device?",
      body: g.account
        ? "Everything in your Drive stays there, so signing in again brings the library back. This device's copy, the books on it and what Lima remembers all go."
        : "Nothing is in your Drive, so this would be the last of it: your books, your place in them, and everything you have marked.",
      confirm: "Clear this device",
      danger: true,
    });
    if (!ok) return;
    await forgetThisDevice();
    forgetSyncMeta();
    location.reload();
  };

  return (
    <>
      <PageTitle sub="Admin and settings">Office</PageTitle>

      <SectionTitle>Google</SectionTitle>
      {/* Without a client ID, Connect can only ever fail — so the field comes before the button. */}
      <div className="mb-3"><GoogleClient /></div>
      <Card className="mb-6 divide-y divide-border">
        <div className="p-4">
          {g.account ? (
            <div className="flex flex-wrap items-center gap-3">
              <Cloud size={17} className="shrink-0 text-accent" />
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium">{g.account.name || g.account.email}</p>
                <p className="truncate text-[12.5px] text-muted">
                  {g.account.email} · {sync.status === "synced" && sync.at ? `saved ${new Date(sync.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                    : sync.status === "syncing" ? "saving…"
                    : sync.status === "paused" ? "Google's hour has run out; it resumes on your next tap"
                    : sync.status === "offline" ? "offline, saved on this device"
                    : sync.status === "error" ? (sync.error ?? "sync had trouble") : "in your Drive"}
                </p>
              </div>
              <Button variant="ghost" onClick={() => void connect({ prompt: "select_account" })}>Switch account</Button>
              <Button variant="ghost" className="text-danger" onClick={() => { signOut(true); forgetSyncMeta(); toast("Signed out", "What is on this device stays here."); }}>
                <LogOut size={14} /> Sign out
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <FolderTree size={17} className="shrink-0 text-accent" />
              <p className="min-w-0 flex-1 text-[13px] text-muted">
                {g.error ?? "Not connected. Everything is kept on this device, and nothing follows you to another one."}
              </p>
              <Button variant="primary" onClick={() => void connect()} disabled={g.busy}>{g.busy ? "Connecting…" : "Connect"}</Button>
            </div>
          )}
        </div>
        {g.account && sync.folder && (
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <p className="min-w-0 flex-1 text-[12.5px] text-muted">
              Your books are in a <span className="font-mono text-[11.5px]">Library</span> folder you can open and read yourself.
              lib can only see files it made there, never the rest of your Drive.
            </p>
            <a href={folderUrl(sync.folder)} target="_blank" rel="noreferrer">
              <Button variant="ghost" size="sm">Open it in Drive</Button>
            </a>
          </div>
        )}
      </Card>

      <SectionTitle>Lima</SectionTitle>
      <div className="mb-6"><LimaKey /></div>

      <SectionTitle>Life OS</SectionTitle>
      <div className="mb-6"><LifeOsCard /></div>

      <SectionTitle>Reading</SectionTitle>
      <Card className="mb-6 divide-y divide-border">
        <Toggle label="Today's reading" hint="Chosen for you each day, the same on every device, and ending where the reading ends."
          on={s.dailyOn} onChange={v => setSettings({ dailyOn: v })} />
        <Choice label="Minutes a day" value={s.minutesPerDay} options={MINUTE_CHOICES} onChange={n => setSettings({ minutesPerDay: n })} />
        <Number label="Books to finish this year" value={s.yearGoal} min={1} max={999} onChange={n => setSettings({ yearGoal: n })} />
      </Card>

      <SectionTitle>This device</SectionTitle>
      <Card className="mb-6 divide-y divide-border">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <HardDrive size={17} className="shrink-0 text-accent" />
          <p className="min-w-0 flex-1 text-[13px] text-muted">
            {here
              ? `${here.books} book${here.books === 1 ? "" : "s"} catalogued, ${here.files} file${here.files === 1 ? "" : "s"} here taking ${size(here.bytes)}, and ${here.indexes} read by Lima.`
              : "Counting what is here…"}
          </p>
          <Link to="/reserve"><Button variant="ghost" size="sm">Reserve Storage</Button></Link>
        </div>
        <Number label="Keep under this many MB on this device" value={s.deviceBudgetMb} min={100} max={200_000}
          onChange={n => setSettings({ deviceBudgetMb: n })} />
        <div className="p-4"><Install /></div>
      </Card>

      <SectionTitle>Taking it out, and bringing it back</SectionTitle>
      <Card className="mb-6 divide-y divide-border">
        <div className="p-4">
          <p className="mb-3 text-[13px] text-muted">
            A backup is the catalogue — what you have, where you are in each, everything you marked, and
            what you have set here. The books themselves are in your Drive, which is their backup.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { const b = exportBackup(); toast.success("Backup saved", `${b.counts.books ?? 0} books and ${b.counts.highlights ?? 0} highlights.`); }}>
              <Download size={14} /> Save a backup
            </Button>
            <Button onClick={() => backupInput.current?.click()} disabled={restoring}>
              <FileUp size={14} /> {restoring ? "Bringing it in…" : "Bring a backup in"}
            </Button>
            <input ref={backupInput} type="file" accept="application/json,.json" hidden aria-label="Choose a backup file"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void bringIn(f); }} />
          </div>
        </div>
        <div className="p-4">
          <p className="mb-3 text-[13px] text-muted">And in forms other things can read:</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => {
              if (!highlights.length) { toast("Nothing marked yet"); return; }
              exportHighlights(books, highlights);
            }}><Download size={14} /> Highlights as Markdown</Button>
            <Button variant="ghost" onClick={() => {
              if (!books.length) { toast("No books yet"); return; }
              exportCatalogue(books);
            }}><Download size={14} /> Catalogue as a spreadsheet</Button>
          </div>
        </div>
      </Card>

      <SectionTitle>Bringing books in from elsewhere</SectionTitle>
      <Card className="mb-6 p-4">
        <div className="flex gap-3">
          <Info size={17} className="mt-0.5 shrink-0 text-muted" />
          <div className="min-w-0 text-[13px] text-muted">
            <p>
              Books come in as files: drop PDFs and EPUBs onto the Catalogue, as many at once as you like.
              That is how books from Selah, from Lumen, or from anywhere else get here.
            </p>
            <p className="mt-2">
              lib cannot go and fetch them out of your Drive by itself, and that is on purpose. It asks
              Google for the narrowest permission there is — to see only the files it made — so it has no
              way to read another app's folder, or anything else of yours. Download them from the other
              app and bring them over.
            </p>
            <Link to="/catalogue" className="mt-2 inline-block text-accent hover:underline">Go to the Catalogue</Link>
          </div>
        </div>
      </Card>

      <SectionTitle>Documents</SectionTitle>
      {/* This was a setting with two choices until the Study was built. Only one of them was ever
          real, and a switch that does nothing is worse than no switch, so it says what happens. */}
      <Card className="mb-6 p-4">
        <p className="text-[13px] text-muted">
          The Workshop and the Study convert documents here in your browser, in JavaScript. Nothing is
          uploaded, which is the point, and it costs some fidelity: layout survives, but fonts fall back
          to standard ones, and charts, pivot tables, animations and SmartArt are not carried across.
          Each tool says what it cannot carry before you start it.
        </p>
      </Card>

      <SectionTitle>Clearing out</SectionTitle>
      <Card className="mb-6 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Trash2 size={17} className="shrink-0 text-danger" />
          <p className="min-w-0 flex-1 text-[13px] text-muted">
            {g.account
              ? "Clears this device only. What is in your Drive stays there, so signing in again brings the library back."
              : "Nothing is in your Drive, so this would be the last of it."}
          </p>
          <Button variant="danger" className="border border-danger/40" onClick={() => void clearDevice()}>Clear this device</Button>
        </div>
      </Card>

      <SectionTitle>About</SectionTitle>
      <Card className="p-4 text-[12.5px] text-muted">
        <p className="mb-1 flex items-center gap-2 text-[13.5px] font-medium text-fg"><BookOpen size={15} /> lib</p>
        <p>A library of your own, kept in your Google Drive. No server, nothing collected, nothing watched.</p>
        <p className="mt-2">
          <a href={`${import.meta.env.BASE_URL}privacy.html`} className="text-accent hover:underline">Privacy</a>
          {" · "}
          <a href="https://github.com/peteradepoju/lib" target="_blank" rel="noreferrer" className="text-accent hover:underline">Source</a>
          {" · built "}{__APP_VERSION__}
        </p>
      </Card>
    </>
  );
}

function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-[13.5px]">
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </span>
      <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
        className={cn("relative h-6 w-10 shrink-0 rounded-full border transition", on ? "border-accent bg-accent" : "border-border bg-surface-2")}>
        <span className={cn("absolute top-0.5 size-4 rounded-full bg-surface transition-all", on ? "left-[1.1rem]" : "left-0.5")} />
      </button>
    </div>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: number; options: number[]; onChange: (n: number) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13.5px]">
      <span className="min-w-0 flex-1">{label}</span>
      <div className="flex gap-1">
        {options.map(n => (
          <button key={n} onClick={() => onChange(n)} aria-pressed={value === n}
            className={cn("h-7 w-10 rounded-md border text-[12.5px]",
              value === n ? "border-accent bg-accent-soft font-medium text-accent" : "border-border text-muted hover:text-fg")}>{n}</button>
        ))}
      </div>
    </div>
  );
}

function Number({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13.5px]">
      <span className="min-w-0 flex-1">{label}</span>
      <input type="number" min={min} max={max} defaultValue={value} aria-label={label}
        onBlur={e => onChange(Math.max(min, Math.min(max, globalThis.Number(e.target.value) || value)))}
        className="h-8 w-24 rounded-md border border-border bg-surface px-2 text-right" />
    </label>
  );
}
