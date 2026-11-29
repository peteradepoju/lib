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

export const Study = () => <Soon title="Study" sub="Word, Excel and PowerPoint" what="Read and edit .docx, .xlsx and .pptx, with a real formula engine for spreadsheets. They become catalogued items like books, searchable by Lima. Phase 10." />;
