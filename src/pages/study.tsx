import {
  AlertTriangle, Bold, Download, FileSpreadsheet, FileText, FileUp, Italic, Loader2,
  Plus, Presentation, Save, Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { download } from "../lib/download";
import { size } from "../lib/format";
import { newId, type Book } from "../lib/model";
import { readDocx, textFromBlocks, writeDocx, type DocBlock } from "../lib/office/docx";
import { readPptx, writePptx, type Deck } from "../lib/office/pptx";
import { readXlsx, sheetToCsv, widthOf, writeXlsx, columnName, type Cell, type Workbook } from "../lib/office/xlsx";
import { create, useColl } from "../lib/store";
import { addBookFile } from "../lib/sync";
import { Button, Card, Empty, PageTitle, SectionTitle, cn, toast } from "../components/ui";

type Kind = "docx" | "xlsx" | "pptx";
type Open =
  | { kind: "docx"; name: string; blocks: DocBlock[]; warnings: string[] }
  | { kind: "xlsx"; name: string; book: Workbook; sheet: number }
  | { kind: "pptx"; name: string; deck: Deck; slide: number };

const kindOf = (name: string): Kind | null => {
  const ext = name.toLowerCase().split(".").pop();
  return ext === "docx" ? "docx" : ext === "xlsx" ? "xlsx" : ext === "pptx" ? "pptx" : null;
};

/** The Study: where the Office formats are read, changed and written back. */
export function Study() {
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = async (file: File) => {
    const kind = kindOf(file.name);
    if (!kind) { toast.error("lib reads .docx, .xlsx and .pptx", "The older .doc, .xls and .ppt are a different format altogether."); return; }
    setBusy("Opening…");
    try {
      if (kind === "docx") {
        const doc = await readDocx(file);
        setOpen({ kind, name: file.name, blocks: doc.blocks, warnings: doc.warnings });
      } else if (kind === "xlsx") {
        setOpen({ kind, name: file.name, book: readXlsx(await file.arrayBuffer()), sheet: 0 });
      } else {
        setOpen({ kind, name: file.name, deck: readPptx(await file.arrayBuffer()), slide: 0 });
      }
    } catch (e) {
      toast.error("Couldn't open that", (e as Error).message);
    } finally { setBusy(null); }
  };

  const blank = (kind: Kind) => {
    if (kind === "docx") setOpen({ kind, name: "Untitled.docx", blocks: [{ kind: "h1", text: "Untitled" }, { kind: "p", text: "" }], warnings: [] });
    else if (kind === "xlsx") setOpen({ kind, name: "Untitled.xlsx", book: { sheets: [{ name: "Sheet1", rows: [[{ value: "" }, { value: "" }, { value: "" }]] }] }, sheet: 0 });
    else setOpen({ kind, name: "Untitled.pptx", deck: { slides: [{ title: "Untitled", body: [""] }] }, slide: 0 });
  };

  if (!open) {
    return (
      <div
        onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
        onDrop={e => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); void load(f); } }}>
        <PageTitle sub="Word, Excel and PowerPoint">Study</PageTitle>
        <p className="mb-5 max-w-prose text-[13.5px] text-muted">
          Open a document, a spreadsheet or a deck, change it, and save it back in the same format.
          It all happens on this device. What a round trip cannot carry is said before you start,
          not discovered afterwards.
        </p>
        <div className="mb-6 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => input.current?.click()} disabled={!!busy}>
            {busy ? <><Loader2 size={14} className="animate-spin" /> {busy}</> : <><FileUp size={14} /> Open a file</>}
          </Button>
          <Button onClick={() => blank("docx")}><FileText size={14} /> New document</Button>
          <Button onClick={() => blank("xlsx")}><FileSpreadsheet size={14} /> New spreadsheet</Button>
          <Button onClick={() => blank("pptx")}><Presentation size={14} /> New deck</Button>
          <input ref={input} type="file" hidden accept=".docx,.xlsx,.pptx" aria-label="Open a file"
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void load(f); }} />
        </div>
        <Empty title="Nothing open" hint="Choose a file, or start something new. You can also drop a file anywhere on this page." />
        <Card className="mt-5 p-4">
          <p className="mb-1 text-[13px] font-medium">What comes through, and what does not</p>
          <ul className="space-y-1 text-[12.5px] text-muted">
            <li><strong className="font-medium text-fg">Spreadsheets</strong> keep their sheets, values and formulas. Charts and pivot tables are not read, and are not written back.</li>
            <li><strong className="font-medium text-fg">Documents</strong> keep headings, lists, quotes, bold and italic. Tracked changes, comments, footnotes, headers and footers do not survive, and lib says so when it finds them.</li>
            <li><strong className="font-medium text-fg">Decks</strong> keep each slide's title and its words. Pictures, animations and layouts do not.</li>
          </ul>
        </Card>
      </div>
    );
  }

  return <Editor open={open} setOpen={setOpen} onClose={() => setOpen(null)} />;
}

function Editor({ open, setOpen, onClose }: { open: Open; setOpen: (o: Open) => void; onClose: () => void }) {
  const books = useColl("books");
  const [saving, setSaving] = useState(false);

  const make = async (): Promise<{ blob: Blob; name: string }> => {
    if (open.kind === "docx") return { blob: await writeDocx(open.blocks, open.name.replace(/\.docx$/i, "")), name: open.name };
    if (open.kind === "xlsx") return { blob: writeXlsx(open.book), name: open.name };
    return { blob: writePptx(open.deck), name: open.name };
  };

  const save = async () => {
    setSaving(true);
    try { const { blob, name } = await make(); download(blob, name); toast.success("Saved", `${size(blob.size)}.`); }
    catch (e) { toast.error("Couldn't save that", (e as Error).message); }
    finally { setSaving(false); }
  };

  const shelve = async () => {
    setSaving(true);
    try {
      const { blob, name } = await make();
      const id = newId();
      const title = name.replace(/\.(docx|xlsx|pptx)$/i, "");
      const driveId = await addBookFile(id, blob, title, open.kind);
      create("books", {
        id, title, author: "", format: open.kind, ...(driveId ? { driveId } : {}),
        size: blob.size, shelf: "active", position: Math.min(0, ...books.map(b => b.position)) - 1,
        page: 1, bookmarks: [], tags: ["study"], addedAt: Date.now(),
      } as Book);
      toast.success(`"${title}" is on the shelves`);
    } catch (e) { toast.error("Couldn't keep that", (e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <>
      <button onClick={onClose} className="mb-3 text-[13px] text-muted hover:text-fg">← All files</button>
      <PageTitle
        sub={open.kind === "docx" ? "Document" : open.kind === "xlsx" ? "Spreadsheet" : "Deck"}
        actions={
          <>
            <Button onClick={() => void shelve()} disabled={saving}>Put on the shelves</Button>
            <Button variant="primary" onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
            </Button>
          </>
        }>
        <input value={open.name} onChange={e => setOpen({ ...open, name: e.target.value })} aria-label="File name"
          className="w-full max-w-md border-0 bg-transparent p-0 text-[27px] leading-tight outline-none focus:border-0" />
      </PageTitle>

      {open.kind === "docx" && open.warnings.length > 0 && (
        <Card className="mb-5 flex gap-3 p-4">
          <AlertTriangle size={17} className="mt-0.5 shrink-0 text-warning" />
          <div className="min-w-0 text-[12.5px] text-muted">
            <p className="font-medium text-fg">Before you change this one</p>
            <ul className="mt-1 space-y-0.5">{open.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </div>
        </Card>
      )}

      {open.kind === "docx" ? <WordEditor open={open} setOpen={setOpen} />
        : open.kind === "xlsx" ? <SheetEditor open={open} setOpen={setOpen} />
        : <DeckEditor open={open} setOpen={setOpen} />}
    </>
  );
}

// ── Word ───────────────────────────────────────────────────────────────────

const BLOCK_KINDS: [DocBlock["kind"], string][] = [
  ["h1", "Title"], ["h2", "Heading"], ["h3", "Sub-heading"], ["p", "Text"], ["li", "Bullet"], ["quote", "Quote"],
];

function WordEditor({ open, setOpen }: { open: Extract<Open, { kind: "docx" }>; setOpen: (o: Open) => void }) {
  const set = (blocks: DocBlock[]) => setOpen({ ...open, blocks });
  // A block is one of two shapes now, and spreading a patch across a union loses that; the cast is
  // safe because every patch here comes from a control that is only shown for the matching shape.
  const change = (i: number, patch: Partial<DocBlock>) =>
    set(open.blocks.map((b, k) => (k === i ? { ...b, ...patch } as DocBlock : b)));

  return (
    <div className="space-y-2">
      {open.blocks.map((block, i) => (block.kind === "table" ? (
        // A table is shown as it will be written. Editing a cell is the spreadsheet's job, not
        // this one's, so it is left whole rather than flattened into lines that lose its shape.
        <Card key={i} className="group p-2">
          <div className="flex items-start gap-2">
            <span className="eyebrow shrink-0 pt-1">Table</span>
            <div className="min-w-0 flex-1 overflow-auto">
              <table className="w-full text-[12.5px]">
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r} className={cn(r === 0 && "font-medium")}>
                      {row.map((cell, c) => <td key={c} className="border border-border px-1.5 py-0.5">{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Icon label={`Remove table ${i + 1}`} on={() => set(open.blocks.filter((_, k) => k !== i))}><Trash2 size={13} /></Icon>
          </div>
        </Card>
      ) : (
        <Card key={i} className="group flex gap-2 p-2">
          <select value={block.kind} aria-label={`What line ${i + 1} is`}
            onChange={e => change(i, { kind: e.target.value as DocBlock["kind"] })}
            className="h-8 shrink-0 rounded-md border border-border bg-surface px-1.5 text-[12px]">
            {BLOCK_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <textarea value={block.text} aria-label={`Line ${i + 1}`}
            onChange={e => change(i, { text: e.target.value })}
            rows={Math.max(1, Math.ceil(block.text.length / 90))}
            className={cn("min-w-0 flex-1 resize-y rounded-md border border-transparent bg-transparent px-2 py-1 outline-none focus:border-border",
              block.kind === "h1" && "serif text-[21px]", block.kind === "h2" && "serif text-[17px]",
              block.kind === "h3" && "font-medium", block.kind === "quote" && "serif border-l-2 border-accent pl-3 text-muted",
              block.bold && "font-semibold", block.italic && "italic")} />
          <div className="flex shrink-0 items-start gap-0.5">
            <Icon label="Bold" on={() => change(i, { bold: !block.bold })} active={block.bold}><Bold size={13} /></Icon>
            <Icon label="Italic" on={() => change(i, { italic: !block.italic })} active={block.italic}><Italic size={13} /></Icon>
            <Icon label={`Add a line after line ${i + 1}`} on={() => set([...open.blocks.slice(0, i + 1), { kind: "p", text: "" }, ...open.blocks.slice(i + 1)])}><Plus size={13} /></Icon>
            <Icon label={`Remove line ${i + 1}`} on={() => set(open.blocks.filter((_, k) => k !== i))}><Trash2 size={13} /></Icon>
          </div>
        </Card>
      )))}
      <Button onClick={() => set([...open.blocks, { kind: "p", text: "" }])}><Plus size={14} /> Add a line</Button>
      <p className="pt-2 text-[12px] text-faint">{open.blocks.length} lines · {textFromBlocks(open.blocks).split(/\s+/).filter(Boolean).length} words</p>
    </div>
  );
}

// ── Excel ──────────────────────────────────────────────────────────────────

function SheetEditor({ open, setOpen }: { open: Extract<Open, { kind: "xlsx" }>; setOpen: (o: Open) => void }) {
  const sheet = open.book.sheets[open.sheet];
  const [computed, setComputed] = useState<Map<string, string>>(new Map());
  const width = Math.max(widthOf(sheet), 6);
  const height = Math.max(sheet.rows.length, 12);

  // Formulas are worked out by HyperFormula, which is a real engine rather than a few functions.
  useEffect(() => {
    let alive = true;
    const hasFormula = sheet.rows.some(r => (r ?? []).some(c => c?.formula));
    if (!hasFormula) { setComputed(new Map()); return; }
    void (async () => {
      try {
        const { HyperFormula } = await import("hyperformula");
        const grid = sheet.rows.map(row => Array.from({ length: width }, (_, c) => {
          const cell = (row ?? [])[c];
          if (!cell) return null;
          if (cell.formula) return `=${cell.formula}`;
          return cell.value === "" ? null : (Number.isNaN(Number(cell.value)) ? cell.value : Number(cell.value));
        }));
        const engine = HyperFormula.buildFromArray(grid, { licenseKey: "gpl-v3" });
        const out = new Map<string, string>();
        sheet.rows.forEach((row, r) => (row ?? []).forEach((cell, c) => {
          if (!cell?.formula) return;
          const v = engine.getCellValue({ sheet: 0, row: r, col: c });
          out.set(`${r}:${c}`, v == null ? "" : typeof v === "object" ? "#ERROR" : String(v));
        }));
        engine.destroy();
        if (alive) setComputed(out);
      } catch { if (alive) setComputed(new Map()); }
    })();
    return () => { alive = false; };
  }, [sheet, width]);

  const edit = (r: number, c: number, raw: string) => {
    const rows = sheet.rows.map(x => [...(x ?? [])]);
    while (rows.length <= r) rows.push([]);
    while (rows[r].length <= c) rows[r].push({ value: "" });
    const cell: Cell = raw.startsWith("=")
      ? { value: "", formula: raw.slice(1) }
      : { value: raw, ...(raw !== "" && !Number.isNaN(Number(raw)) ? { number: true } : {}) };
    rows[r][c] = cell;
    const sheets = open.book.sheets.map((s, i) => (i === open.sheet ? { ...s, rows } : s));
    setOpen({ ...open, book: { sheets } });
  };

  const shown = (r: number, c: number) => {
    const cell = (sheet.rows[r] ?? [])[c];
    if (!cell) return "";
    if (cell.formula) return computed.get(`${r}:${c}`) ?? "…";
    return cell.value;
  };
  const raw = (r: number, c: number) => {
    const cell = (sheet.rows[r] ?? [])[c];
    return cell?.formula ? `=${cell.formula}` : cell?.value ?? "";
  };

  return (
    <>
      {open.book.sheets.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-1">
          {open.book.sheets.map((s, i) => (
            <button key={i} onClick={() => setOpen({ ...open, sheet: i })} aria-pressed={i === open.sheet}
              className={cn("h-7 rounded-md border px-2.5 text-[12.5px]", i === open.sheet ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-fg")}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      <Card className="overflow-auto p-0">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 w-10 border-b border-r border-border bg-surface-2 p-1 text-[11px] text-faint" />
              {Array.from({ length: width }, (_, c) => (
                <th key={c} className="min-w-24 border-b border-r border-border bg-surface-2 p-1 text-[11px] font-medium text-muted">{columnName(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: height }, (_, r) => (
              <tr key={r}>
                <th className="sticky left-0 z-10 border-b border-r border-border bg-surface-2 p-1 text-[11px] font-normal text-faint">{r + 1}</th>
                {Array.from({ length: width }, (_, c) => {
                  const isFormula = !!(sheet.rows[r] ?? [])[c]?.formula;
                  return (
                    <td key={c} className="border-b border-r border-border p-0">
                      <input
                        defaultValue={raw(r, c)} key={`${r}:${c}:${raw(r, c)}`}
                        aria-label={`${columnName(c)}${r + 1}`}
                        onBlur={e => { if (e.target.value !== raw(r, c)) edit(r, c, e.target.value); }}
                        onFocus={e => e.currentTarget.select()}
                        className={cn("w-full bg-transparent px-1.5 py-1 outline-none focus:bg-accent-soft", isFormula && "text-accent")}
                        title={isFormula ? `= ${(sheet.rows[r] ?? [])[c]!.formula} → ${shown(r, c)}` : undefined} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => download(new Blob([sheetToCsv(sheet)], { type: "text/csv" }), `${sheet.name}.csv`)}>
          <Download size={13} /> This sheet as CSV
        </Button>
        <p className="text-[12px] text-faint">Start a cell with = for a formula. What it works out to shows when the cell is not being typed in.</p>
      </div>
    </>
  );
}

// ── PowerPoint ─────────────────────────────────────────────────────────────

function DeckEditor({ open, setOpen }: { open: Extract<Open, { kind: "pptx" }>; setOpen: (o: Open) => void }) {
  const slide = open.deck.slides[open.slide];
  const set = (slides: Deck["slides"], show = open.slide) =>
    setOpen({ ...open, deck: { slides }, slide: Math.max(0, Math.min(show, slides.length - 1)) });
  const change = (patch: Partial<Deck["slides"][number]>) =>
    set(open.deck.slides.map((s, i) => (i === open.slide ? { ...s, ...patch } : s)));

  return (
    <div className="flex flex-col gap-4 lg:flex-row">
      <aside className="shrink-0 lg:w-48">
        <SectionTitle>Slides</SectionTitle>
        <div className="flex gap-2 overflow-x-auto lg:flex-col">
          {open.deck.slides.map((s, i) => (
            <button key={i} onClick={() => setOpen({ ...open, slide: i })} aria-pressed={i === open.slide}
              className={cn("w-36 shrink-0 rounded-lg border p-2 text-left lg:w-full", i === open.slide ? "border-accent bg-accent-soft" : "border-border hover:border-border-strong")}>
              <p className="truncate text-[11.5px] font-medium">{i + 1}. {s.title || "Untitled"}</p>
              <p className="truncate text-[11px] text-muted">{s.body.filter(Boolean).length} lines</p>
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-1">
          {/* A new slide is the one you want to be on: anything else means typing over the last. */}
          <Button size="sm" onClick={() => set([...open.deck.slides, { title: "New slide", body: [""] }], open.deck.slides.length)}>
            <Plus size={13} /> Add
          </Button>
          {open.deck.slides.length > 1 && (
            <Button size="sm" variant="ghost" onClick={() => set(open.deck.slides.filter((_, i) => i !== open.slide))}><Trash2 size={13} /></Button>
          )}
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <SectionTitle>Slide {open.slide + 1}</SectionTitle>
        <Card className="aspect-[4/3] w-full max-w-3xl p-8">
          <input value={slide.title} onChange={e => change({ title: e.target.value })} aria-label="Slide title"
            placeholder="Title" className="serif w-full border-0 bg-transparent p-0 text-[28px] outline-none" />
          <textarea value={slide.body.join("\n")} onChange={e => change({ body: e.target.value.split("\n") })}
            aria-label="Slide text" placeholder="What goes on this slide, a line at a time"
            className="mt-4 h-[60%] w-full resize-none border-0 bg-transparent p-0 text-[15px] leading-relaxed outline-none" />
        </Card>
      </div>
    </div>
  );
}

function Icon({ label, on, active, children }: { label: string; on: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={on} title={label} aria-label={label} aria-pressed={active}
      className={cn("grid size-7 place-items-center rounded text-faint hover:bg-surface-2 hover:text-fg", active && "bg-accent-soft text-accent")}>
      {children}
    </button>
  );
}

