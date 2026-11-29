import { FolderTree } from "lucide-react";
import { Button, Card, Empty, PageTitle, SectionTitle, cn } from "../components/ui";
import { setSettings, useSettings } from "../lib/store";
import { PAGE_CHOICES } from "../lib/daily";
import { connect, useGoogle } from "../lib/google";

// The rooms that are not open yet. Each says what it will do and when, so the shape of the
// building is visible while it is built.

function Soon({ title, sub, what }: { title: string; sub: string; what: string }) {
  return (
    <>
      <PageTitle sub={sub}>{title}</PageTitle>
      <Empty title="Not open yet" hint={what} />
    </>
  );
}

export const LectureRoom = () => <Soon title="Lecture Room" sub="Lima teaches the day's reading" what="When you miss a day, or a book is heavy going, Lima takes you through the day's pages chapter by chapter, in turns, with questions both ways. Phase 6, once Today's Reading and Lima are in place." />;
export const PrintRoom = () => <Soon title="Print Room" sub="Pages, chapters and highlights" what="Choose a page range, a chapter, or your highlights from a book, and get a clean PDF to print or keep. Phase 7." />;
export const Scanning = () => <Soon title="Scanning" sub="Bring paper in" what="Photograph a page or drop in a file; it is straightened, read with OCR, and filed in the library as something you can read, highlight and search. Phase 7." />;
export const Workshop = () => <Soon title="Workshop" sub="32 tools for PDFs" what="Merge, split, organise, rotate, crop, number, watermark, compress, protect, unlock, repair, sign, redact, compare, OCR, convert to and from Word, Excel, PowerPoint, JPG, Markdown and PDF/A — on books already on your shelves or on files you drop in. Phase 9." />;
export const Study = () => <Soon title="Study" sub="Word, Excel and PowerPoint" what="Read and edit .docx, .xlsx and .pptx, with a real formula engine for spreadsheets. They become catalogued items like books, searchable by Lima. Phase 10." />;
export const Reserve = () => <Soon title="Reserve Storage" sub="Kept back, not lost" what="Books you are not reading now stay in your Drive but come off this device to free space. The shelf still shows them; opening one fetches it again. Phase 7." />;
export const Lima = () => <Soon title="Lima" sub="Your librarian" what="Summarise or explain what you are reading, answer questions across every book you own with book and page cited, work through a whole chapter, and suggest what to read next. Phase 5." />;

export function Office() {
  const s = useSettings();
  const g = useGoogle();
  return (
    <>
      <PageTitle sub="Admin and settings">Office</PageTitle>
      <SectionTitle>Google</SectionTitle>
      <Card className="mb-6 p-4">
        {g.account ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-medium">{g.account.name || g.account.email}</p>
              <p className="truncate text-[12.5px] text-muted">{g.account.email}</p>
            </div>
            <Button variant="ghost" onClick={() => void connect({ prompt: "select_account" })}>Switch account</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <FolderTree size={17} className="shrink-0 text-accent" />
            <p className="min-w-0 flex-1 text-[13px] text-muted">{g.error ?? "Not connected. Everything is kept on this device until you connect."}</p>
            <Button variant="primary" onClick={() => void connect()} disabled={g.busy}>Connect</Button>
          </div>
        )}
      </Card>
      <SectionTitle>Reading</SectionTitle>
      <Card className="mb-6 divide-y divide-border">
        <Toggle label="Today's reading" hint="A few pages chosen for you each day, the same on every device."
          on={s.dailyOn} onChange={v => setSettings({ dailyOn: v })} />
        <Choice label="Pages a day" value={s.pagesPerDay} options={PAGE_CHOICES}
          onChange={n => setSettings({ pagesPerDay: n })} />
        <Number label="Books to finish this year" value={s.yearGoal} min={1} max={999}
          onChange={n => setSettings({ yearGoal: n })} />
      </Card>
      <SectionTitle>Documents</SectionTitle>
      <Card className="mb-6 divide-y divide-border">
        <Row label="Office conversions" value={s.officeEngine === "exact" ? "Exact (LibreOffice)" : "Fast"} />
        <Row label="Keep on this device" value={`${s.deviceBudgetMb} MB`} />
      </Card>
      <p className="text-[12.5px] text-muted">
        The document settings come alive with the Workshop and the Study. Everything here is kept in
        your Drive, so it is the same on your other devices.
      </p>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center gap-3 px-4 py-2.5 text-[13.5px]"><span className="min-w-0 flex-1 text-muted">{label}</span><span className="tabular">{value}</span></div>;
}

function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-[13.5px]">
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </span>
      <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
        className={cn("relative h-6 w-10 shrink-0 rounded-full border transition",
          on ? "border-accent bg-accent" : "border-border bg-surface-2")}>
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
    <label className="flex items-center gap-3 px-4 py-3 text-[13.5px]">
      <span className="min-w-0 flex-1">{label}</span>
      <input type="number" min={min} max={max} defaultValue={value} aria-label={label}
        onBlur={e => onChange(Math.max(min, Math.min(max, globalThis.Number(e.target.value) || value)))}
        className="h-8 w-20 rounded-md border border-border bg-surface px-2 text-right" />
    </label>
  );
}
