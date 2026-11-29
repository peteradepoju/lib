import { Empty, PageTitle } from "../components/ui";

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

export const Workshop = () => <Soon title="Workshop" sub="32 tools for PDFs" what="Merge, split, organise, rotate, crop, number, watermark, compress, protect, unlock, repair, sign, redact, compare, OCR, convert to and from Word, Excel, PowerPoint, JPG, Markdown and PDF/A — on books already on your shelves or on files you drop in. Phase 9." />;
export const Study = () => <Soon title="Study" sub="Word, Excel and PowerPoint" what="Read and edit .docx, .xlsx and .pptx, with a real formula engine for spreadsheets. They become catalogued items like books, searchable by Lima. Phase 10." />;
