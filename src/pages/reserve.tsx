import { Archive, Check, Cloud, CloudOff, HardDrive, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { useGoogle } from "../lib/google";
import { idb } from "../lib/idb";
import type { Book } from "../lib/model";
import { setSettings, useColl, useSettings } from "../lib/store";
import { evictBook, onDeviceBooks, restoreBook } from "../lib/sync";
import { Button, Card, Empty, PageTitle, Progress, SectionTitle, cn, toast, useConfirm } from "../components/ui";
import { Cover } from "../components/cover";

/** Bytes a person would read, rather than a number with six digits in it. */
export function size(bytes: number): string {
  if (bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

/**
 * Reserve Storage. A book you are not reading now stays in your Drive but comes off this device,
 * which is the difference between a library and a hard disk with books on it. The shelf still
 * shows it; opening it fetches it back.
 */
export function Reserve() {
  const books = useColl("books");
  const settings = useSettings();
  const g = useGoogle();
  const confirm = useConfirm();
  const [onDevice, setOnDevice] = useState<Map<string, number> | null>(null);
  const [quota, setQuota] = useState<{ used: number; quota: number }>({ used: 0, quota: 0 });
  const [working, setWorking] = useState<{ id: string; what: "putting away" | "fetching"; progress: number } | null>(null);

  const refresh = useCallback(async () => {
    setOnDevice(await onDeviceBooks());
    setQuota(await idb.usage());
  }, []);
  useEffect(() => { void refresh(); }, [refresh, books]);

  const filed = useMemo(() => books.filter(b => b.format !== "paper"), [books]);
  const here = useMemo(
    () => filed.filter(b => onDevice?.has(b.id)).sort((a, b) => (onDevice!.get(b.id) ?? 0) - (onDevice!.get(a.id) ?? 0)),
    [filed, onDevice],
  );
  const away = useMemo(() => filed.filter(b => !onDevice?.has(b.id)), [filed, onDevice]);
  const usedByBooks = useMemo(() => here.reduce((n, b) => n + (onDevice?.get(b.id) ?? 0), 0), [here, onDevice]);
  const budget = settings.deviceBudgetMb * 1048576;

  const putAway = async (b: Book) => {
    if (!b.driveId) {
      await confirm({
        title: `${b.title} is only here`,
        body: "This book has not reached your Drive yet, so putting it away would be the last of it. Connect Drive, let it sync, and it can be put away safely.",
        confirm: "I see",
      });
      return;
    }
    setWorking({ id: b.id, what: "putting away", progress: 0 });
    const ok = await evictBook(b.id);
    setWorking(null);
    if (ok) { toast(`${b.title} is in reserve`, "It stays in your Drive. Opening it brings it back."); await refresh(); }
  };

  const bringBack = async (b: Book) => {
    setWorking({ id: b.id, what: "fetching", progress: 0 });
    try {
      const ok = await restoreBook(b.id, p => setWorking({ id: b.id, what: "fetching", progress: p }));
      if (ok) { toast.success(`${b.title} is back on this device`); await refresh(); }
      else toast.error("Couldn't fetch it", "Check your connection, or connect Drive.");
    } catch (e) {
      toast.error("Couldn't fetch it", (e as Error).message);
    } finally { setWorking(null); }
  };

  /** Puts away the least recently read until the shelf fits what you asked it to. */
  const tidy = async () => {
    const over = usedByBooks - budget;
    if (over <= 0) return;
    const order = [...here].sort((a, b) => (a.lastReadAt ?? a.addedAt) - (b.lastReadAt ?? b.addedAt));
    const chosen: Book[] = [];
    let freed = 0;
    for (const b of order) {
      if (freed >= over) break;
      if (!b.driveId) continue;
      chosen.push(b);
      freed += onDevice?.get(b.id) ?? 0;
    }
    if (!chosen.length) {
      toast("Nothing can be put away", "Everything here is either in use or not yet in your Drive.");
      return;
    }
    const ok = await confirm({
      title: `Put ${chosen.length} book${chosen.length === 1 ? "" : "s"} into reserve?`,
      body: `${chosen.map(b => b.title).join(", ")}. They stay in your Drive and come back when you open them. This frees about ${size(freed)}.`,
      confirm: "Put them away",
    });
    if (!ok) return;
    for (const b of chosen) await evictBook(b.id);
    await refresh();
    toast.success(`${chosen.length} book${chosen.length === 1 ? "" : "s"} put away`, `About ${size(freed)} freed.`);
  };

  if (!onDevice) return <><PageTitle sub="Kept back, not lost">Reserve Storage</PageTitle><p className="text-[13px] text-muted">Looking through the shelves…</p></>;

  const overBudget = usedByBooks > budget;

  return (
    <>
      <PageTitle sub="Kept back, not lost">Reserve Storage</PageTitle>

      <Card className="mb-5 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <HardDrive size={18} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium">
              {size(usedByBooks)} of books on this device
              <span className="font-normal text-muted"> · {here.length} here, {away.length} in reserve</span>
            </p>
            <p className="mt-0.5 text-[12px] text-muted">
              {quota.quota > 0
                ? `Your browser is giving lib about ${size(quota.quota)} in all, and ${size(quota.used)} is in use.`
                : "Your browser has not said how much room it will give."}
            </p>
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            Keep under
            <input type="number" min={100} max={200_000} defaultValue={settings.deviceBudgetMb} aria-label="Megabytes to keep on this device"
              onBlur={e => setSettings({ deviceBudgetMb: Math.max(100, Math.min(200_000, Number(e.target.value) || 2048)) })}
              className="h-8 w-24 rounded-md border border-border bg-surface px-2 text-right" />
            MB
          </label>
        </div>
        <Progress value={budget ? usedByBooks / budget : 0} className={cn("mt-3", overBudget && "bg-warning/20")} />
        {overBudget && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 text-[12.5px] text-muted">
              That is {size(usedByBooks - budget)} over what you asked to keep here.
            </p>
            <Button onClick={() => void tidy()}><Archive size={14} /> Put the oldest away</Button>
          </div>
        )}
      </Card>

      {!g.account && (
        <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
          <CloudOff size={17} className="shrink-0 text-muted" />
          <p className="min-w-0 flex-1 text-[13px] text-muted">
            Nothing can be put into reserve until your Drive is connected — there would be nowhere to put it.
          </p>
          <Link to="/office"><Button variant="primary">Connect Drive</Button></Link>
        </Card>
      )}

      {!filed.length ? (
        <Empty title="No books yet" hint="Books with a file of their own show up here, with what they take up.">
          <Link to="/catalogue"><Button variant="primary">Go to the Catalogue</Button></Link>
        </Empty>
      ) : (
        <>
          <SectionTitle>On this device</SectionTitle>
          {here.length === 0 ? (
            <p className="mb-6 text-[13px] text-muted">Nothing is on this device. Opening a book brings it back.</p>
          ) : (
            <div className="mb-6 grid gap-2 sm:grid-cols-2">
              {here.map(b => (
                <Row key={b.id} book={b} bytes={onDevice.get(b.id) ?? 0} working={working}
                  action={<Button size="sm" variant="ghost" onClick={() => void putAway(b)}><Archive size={13} /> Put away</Button>} />
              ))}
            </div>
          )}

          <SectionTitle>In reserve</SectionTitle>
          {away.length === 0 ? (
            <p className="text-[13px] text-muted">Nothing is in reserve.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {away.map(b => (
                <Row key={b.id} book={b} bytes={b.size ?? 0} working={working} muted
                  action={<Button size="sm" onClick={() => void bringBack(b)}><Cloud size={13} /> Bring back</Button>} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

function Row({ book, bytes, action, working, muted }: {
  book: Book; bytes: number; action: React.ReactNode;
  working: { id: string; what: string; progress: number } | null; muted?: boolean;
}) {
  const busy = working?.id === book.id;
  return (
    <Card className={cn("flex items-center gap-3 p-3", muted && "opacity-80")}>
      <div className="w-8 shrink-0"><Cover book={book} /></div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium">{book.title}</p>
        {busy ? (
          <>
            <p className="flex items-center gap-1 text-[11.5px] text-muted"><Loader2 size={11} className="animate-spin" /> {working!.what}…</p>
            {working!.what === "fetching" && <Progress value={working!.progress} className="mt-1" />}
          </>
        ) : (
          <p className="text-[11.5px] text-muted">
            {size(bytes)}
            {muted && book.driveId ? " · in your Drive" : ""}
            {!muted && !book.driveId ? " · not in your Drive yet" : ""}
          </p>
        )}
      </div>
      {!busy && <span className="shrink-0">{action}</span>}
      {busy && working!.what === "putting away" && <Check size={15} className="shrink-0 text-faint" />}
    </Card>
  );
}
