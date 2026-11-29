import { Link } from "react-router";
import { BookOpen, Cloud, FolderTree } from "lucide-react";
import { Button, Card, Empty, PageTitle, SectionTitle } from "../components/ui";
import { ROOMS } from "../components/shell";
import { useColl, useSettings } from "../lib/store";
import { connect, useGoogle } from "../lib/google";

// The rooms, as they stand at the end of phase 1: the building is up, the shelves are not yet
// stocked. Each page says what it will do, so the shape of the app is visible while it is built.

export function Catalogue() {
  const books = useColl("books");
  const sections = useColl("sections");
  const g = useGoogle();
  return (
    <>
      <PageTitle sub={books.length ? `${books.length} book${books.length === 1 ? "" : "s"} · ${sections.length} section${sections.length === 1 ? "" : "s"}` : "Your shelves"}>
        Catalogue
      </PageTitle>
      {!g.account && (
        <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
          <Cloud size={18} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium">Your library lives in your own Drive</p>
            <p className="mt-0.5 text-[12.5px] text-muted">Books go into a <span className="font-mono text-[11.5px]">Library</span> folder you can open yourself. Until you connect, everything is kept on this device.</p>
          </div>
          <Button variant="primary" onClick={() => void connect()} disabled={g.busy}>{g.busy ? "Connecting…" : "Connect Drive"}</Button>
        </Card>
      )}
      <Empty title="The shelves are being built" hint="Phase 2 brings the bookshelf, your own sections, and adding PDFs and EPUBs. The foundation underneath — your Drive, this device's copy, and sync between them — is already working.">
        <Link to="/office"><Button>Open the Office</Button></Link>
      </Empty>
      <div className="mt-8">
        <SectionTitle>The building</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          {ROOMS.filter(r => r.to !== "/catalogue").map(r => (
            <Link key={r.to} to={r.to}>
              <Card className="flex items-center gap-3 p-4 transition hover:border-border-strong">
                <r.icon size={17} className="shrink-0 text-accent" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium">{r.label}</p>
                  <p className="truncate text-[12.5px] text-muted">{r.hint}</p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}

function Soon({ title, sub, what }: { title: string; sub: string; what: string }) {
  return (
    <>
      <PageTitle sub={sub}>{title}</PageTitle>
      <Empty title="Not open yet" hint={what} />
    </>
  );
}

export const ReadingRoom = () => (
  <div className="mx-auto max-w-6xl px-4 py-10 md:px-8">
    <Soon title="Reading Room" sub="Very quiet" what="Full screen, no chrome, notifications held back, a session timer and optional ambient sound. Phase 3, with the reader itself." />
    <div className="mt-4 flex justify-center"><Link to="/catalogue"><Button variant="ghost"><BookOpen size={14} /> Back to the Catalogue</Button></Link></div>
  </div>
);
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
        <Row label="Pages a day" value={String(s.pagesPerDay)} />
        <Row label="Today's reading" value={s.dailyOn ? "On" : "Off"} />
        <Row label="Books this year" value={String(s.yearGoal)} />
      </Card>
      <SectionTitle>Documents</SectionTitle>
      <Card className="mb-6 divide-y divide-border">
        <Row label="Office conversions" value={s.officeEngine === "exact" ? "Exact (LibreOffice)" : "Fast"} />
        <Row label="Keep on this device" value={`${s.deviceBudgetMb} MB`} />
      </Card>
      <p className="text-[12.5px] text-muted">These become editable in phase 8, when the Office is fitted out. They already sync between your devices.</p>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center gap-3 px-4 py-2.5 text-[13.5px]"><span className="min-w-0 flex-1 text-muted">{label}</span><span className="tabular">{value}</span></div>;
}
