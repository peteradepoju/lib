import { ArrowLeft, Check, Download, FileUp, GripVertical, Library, Loader2, Play, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { download } from "../lib/download";
import { newId, type Book } from "../lib/model";
import { create, useColl } from "../lib/store";
import { addBookFile, bookFile } from "../lib/sync";
import { GROUPS, ToolError, type InFile, type OutFile, type Option, type Tool } from "../lib/workshop/types";
import { TOOLS, toolById, toolsIn } from "../lib/workshop/tools";
import { size } from "../lib/format";
import { Button, Card, PageTitle, Progress, SectionTitle, cn, toast } from "../components/ui";
import { Cover } from "../components/cover";

const ACCEPT: Record<string, string> = {
  pdf: "application/pdf,.pdf",
  pdfs: "application/pdf,.pdf",
  images: "image/*",
  office: ".docx,.xlsx,.pptx",
  html: "text/html,.html,.htm",
};

/** The Workshop: the bench, and everything on it. */
export function Workshop() {
  const [params, setParams] = useSearchParams();
  const tool = toolById(params.get("tool") ?? "");
  if (tool) return <Bench tool={tool} onBack={() => setParams({})} />;

  const ready = TOOLS.filter(t => !t.soon).length;
  return (
    <>
      <PageTitle sub={`${ready} of ${TOOLS.length} tools ready to use`}>Workshop</PageTitle>
      <p className="mb-6 max-w-prose text-[13.5px] text-muted">
        Work on a book from your shelves, or on a file you drop in. Everything happens on this
        device — nothing is sent anywhere, which is the part most tools like these get wrong.
      </p>
      {GROUPS.map(([group, name, blurb]) => {
        const tools = toolsIn(group);
        if (!tools.length) return null;
        return (
          <section key={group} className="mb-7">
            <SectionTitle>{name}</SectionTitle>
            <p className="-mt-1 mb-3 text-[12.5px] text-muted">{blurb}</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {tools.map(t => (
                <button key={t.id} onClick={() => setParams({ tool: t.id })} className="text-left" disabled={!!t.soon}>
                  <Card className={cn("flex h-full gap-3 p-3 transition", t.soon ? "opacity-55" : "hover:border-border-strong")}>
                    <t.icon size={16} className={cn("mt-0.5 shrink-0", t.soon ? "text-faint" : "text-accent")} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium">{t.name}</p>
                      <p className="mt-0.5 text-[12px] leading-snug text-muted">{t.blurb}</p>
                      {t.soon && <p className="mt-1 text-[11.5px] text-faint">{t.soon}</p>}
                    </div>
                  </Card>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

/** One tool, with whatever it needs and whatever it makes. */
function Bench({ tool, onBack }: { tool: Tool; onBack: () => void }) {
  const books = useColl("books");
  const [files, setFiles] = useState<InFile[]>([]);
  const [options, setOptions] = useState<Record<string, string>>(
    () => Object.fromEntries((tool.options ?? []).map(o => [o.id, o.value])),
  );
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState<{ done: number; total: number; what?: string } | null>(null);
  const [out, setOut] = useState<{ files: OutFile[]; message?: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const shelved = useMemo(
    () => books.filter(b => (tool.accepts === "images" ? false : b.format === "pdf" || b.format === "scan")),
    [books, tool.accepts],
  );

  const addFiles = (chosen: File[]) => {
    const wanted = tool.many ? chosen : chosen.slice(0, 1);
    setFiles(f => (tool.many ? [...f, ...wanted.map(x => ({ name: x.name, blob: x }))] : wanted.map(x => ({ name: x.name, blob: x }))));
    setOut(null); setProblem(null);
  };

  const addFromShelf = async (book: Book) => {
    setPicking(false);
    const blob = await bookFile(book.id);
    if (!blob) { toast.error("That book's file isn't on this device", "Open it once, or bring it back from Reserve Storage."); return; }
    const f = { name: `${book.title}.pdf`, blob };
    setFiles(x => (tool.many ? [...x, f] : [f]));
    setOut(null); setProblem(null);
  };

  const shown = (tool.options ?? []).filter(o => !o.when || options[o.when[0]] === o.when[1]);

  const run = async () => {
    if (!tool.run || !files.length) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setBusy(true); setProblem(null); setOut(null); setAt({ done: 0, total: 1 });
    try {
      const result = await tool.run({
        files, options, signal: ctrl.signal,
        progress: (done, total, what) => setAt({ done, total, what }),
      });
      setOut(result);
      toast.success(`${tool.name} done`, result.message);
    } catch (e) {
      setProblem(e instanceof ToolError ? e.message : (e as Error).message || "That did not work.");
    } finally { setBusy(false); setAt(null); }
  };

  /** Keeping what came out: it goes on the shelves like any other book. */
  const shelve = async (file: OutFile) => {
    const id = newId();
    const title = file.name.replace(/\.pdf$/i, "");
    const driveId = await addBookFile(id, file.blob, title, "pdf");
    create("books", {
      id, title, author: "", format: "pdf", ...(driveId ? { driveId } : {}),
      size: file.blob.size, shelf: "active", position: Math.min(0, ...books.map(b => b.position)) - 1,
      page: 1, bookmarks: [], tags: ["workshop"], addedAt: Date.now(),
    } as Book);
    toast.success(`"${title}" is on the shelves`);
  };

  return (
    <div
      onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={e => { const fs = [...e.dataTransfer.files]; if (fs.length) { e.preventDefault(); addFiles(fs); } }}>
      <button onClick={onBack} className="mb-3 flex items-center gap-1.5 text-[13px] text-muted hover:text-fg">
        <ArrowLeft size={14} /> All tools
      </button>
      <PageTitle sub={tool.blurb}>{tool.name}</PageTitle>
      {tool.limit && (
        <Card className="mb-5 p-3"><p className="text-[12.5px] text-muted">{tool.limit}</p></Card>
      )}

      <SectionTitle right={files.length > 1 ? <button onClick={() => setFiles([])} className="text-[12px] text-danger hover:underline">Clear</button> : undefined}>
        {tool.many ? "Files" : "File"}
      </SectionTitle>
      <Card className="mb-5 p-4">
        {files.length > 0 && (
          <ul className="mb-3 space-y-1.5">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-2 text-[13px]">
                {tool.many && <GripVertical size={13} className="shrink-0 text-faint" />}
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="shrink-0 text-[11.5px] text-muted">{size(f.blob.size)}</span>
                <button onClick={() => setFiles(x => x.filter((_, k) => k !== i))} aria-label={`Remove ${f.name}`}
                  className="shrink-0 text-faint hover:text-danger"><X size={13} /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => input.current?.click()}><FileUp size={14} /> {files.length && !tool.many ? "Choose another" : "Choose a file"}</Button>
          {tool.accepts !== "images" && tool.accepts !== "office" && shelved.length > 0 && (
            <Button variant="ghost" onClick={() => setPicking(p => !p)}><Library size={14} /> From my shelves</Button>
          )}
          <input ref={input} type="file" hidden multiple={tool.many} accept={ACCEPT[tool.accepts]}
            aria-label={`Choose ${tool.many ? "files" : "a file"}`}
            onChange={e => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; addFiles(fs); }} />
        </div>
        {picking && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {shelved.map(b => (
              <button key={b.id} onClick={() => void addFromShelf(b)} className="text-left" aria-label={b.title}>
                <Card className="flex items-center gap-3 p-2 transition hover:border-border-strong">
                  <div className="w-7 shrink-0"><Cover book={b} /></div>
                  <span className="min-w-0 flex-1 truncate text-[12.5px]">{b.title}</span>
                </Card>
              </button>
            ))}
          </div>
        )}
        {!files.length && <p className="mt-3 text-[12px] text-faint">You can also drop files anywhere on this page.</p>}
      </Card>

      {shown.length > 0 && (
        <>
          <SectionTitle>Settings</SectionTitle>
          <Card className="mb-5 divide-y divide-border">
            {shown.map(o => (
              <Field key={o.id} option={o} value={options[o.id] ?? o.value} file={files[0]}
                onChange={v => setOptions(s => ({ ...s, [o.id]: v }))} />
            ))}
          </Card>
        </>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => void run()} disabled={busy || !files.length}>
          {busy ? <><Loader2 size={14} className="animate-spin" /> Working…</> : <><Play size={14} /> {tool.name}</>}
        </Button>
        {at && at.total > 1 && (
          <div className="min-w-40 flex-1">
            <Progress value={at.done / at.total} />
            <p className="mt-1 text-[11.5px] text-muted">{at.what ?? `${at.done} of ${at.total}`}</p>
          </div>
        )}
      </div>

      {problem && <Card className="mt-5 p-4"><p className="text-[13px] text-danger">{problem}</p></Card>}

      {out && (
        <Card className="mt-5 p-4">
          <p className="mb-3 flex items-center gap-2 text-[13.5px] font-medium"><Check size={16} className="text-success" /> {out.message ?? "Done."}</p>
          <ul className="space-y-2">
            {out.files.map((f, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="shrink-0 text-[11.5px] text-muted">{size(f.blob.size)}</span>
                <Button size="sm" onClick={() => download(f.blob, f.name)}><Download size={13} /> Save</Button>
                {f.blob.type === "application/pdf" && (
                  <Button size="sm" variant="ghost" onClick={() => void shelve(f)}><Library size={13} /> Put on the shelves</Button>
                )}
              </li>
            ))}
          </ul>
          {out.files.length > 2 && (
            <Button className="mt-3" onClick={() => out.files.forEach((f, i) => setTimeout(() => download(f.blob, f.name), i * 250))}>
              <Download size={14} /> Save all {out.files.length}
            </Button>
          )}
        </Card>
      )}
    </div>
  );
}

function Field({ option, value, onChange, file }: { option: Option; value: string; onChange: (v: string) => void; file?: InFile }) {
  if (option.kind === "signature") return <SignaturePad label={option.label} value={value} onChange={onChange} />;
  if (option.kind === "form") return <FormFields label={option.label} value={value} onChange={onChange} file={file} />;
  if (option.kind === "file") return <PickPicture label={option.label} value={value} onChange={onChange} />;
  return (
    <label className="block px-4 py-3">
      <span className="eyebrow">{option.label}</span>
      {option.kind === "select" ? (
        <select value={value} onChange={e => onChange(e.target.value)} aria-label={option.label} className="field mt-1 max-w-sm">
          {(option.choices ?? []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      ) : option.kind === "toggle" ? (
        <button role="switch" aria-checked={value === "on"} aria-label={option.label} onClick={() => onChange(value === "on" ? "off" : "on")}
          className={cn("relative mt-1 block h-6 w-10 rounded-full border transition", value === "on" ? "border-accent bg-accent" : "border-border bg-surface-2")}>
          <span className={cn("absolute top-0.5 size-4 rounded-full bg-surface transition-all", value === "on" ? "left-[1.1rem]" : "left-0.5")} />
        </button>
      ) : (
        <input
          type={option.kind === "number" ? "number" : "text"}
          inputMode={option.kind === "number" ? "numeric" : undefined}
          min={option.min} max={option.max}
          value={value} onChange={e => onChange(e.target.value)}
          placeholder={option.placeholder} aria-label={option.label}
          className="field mt-1 max-w-sm" />
      )}
      {option.hint && <span className="mt-1 block text-[11.5px] text-faint">{option.hint}</span>}
    </label>
  );
}

/** Somewhere to sign: draw with a finger or a mouse, or type it and have it set in a hand. */
function SignaturePad({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [typed, setTyped] = useState("");

  const clear = () => {
    const c = canvas.current;
    if (!c) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    onChange("");
    setTyped("");
  };

  const at = (e: React.PointerEvent) => {
    const c = canvas.current!;
    const box = c.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * c.width, y: ((e.clientY - box.top) / box.height) * c.height };
  };

  const keep = () => { const c = canvas.current; if (c) onChange(c.toDataURL("image/png")); };

  const setType = (text: string) => {
    setTyped(text);
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!text.trim()) { onChange(""); return; }
    ctx.fillStyle = "#111";
    ctx.font = `48px "Cormorant Garamond", Georgia, serif`;
    ctx.textBaseline = "middle";
    ctx.fillText(text, 24, c.height / 2);
    onChange(c.toDataURL("image/png"));
  };

  return (
    <div className="px-4 py-3">
      <span className="eyebrow">{label}</span>
      <canvas ref={canvas} width={640} height={160} aria-label="Sign here"
        className="mt-1 block w-full max-w-sm cursor-crosshair touch-none rounded-lg border border-dashed border-border-strong bg-surface"
        onPointerDown={e => {
          drawing.current = true;
          (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
          const ctx = canvas.current!.getContext("2d")!;
          const { x, y } = at(e);
          ctx.beginPath(); ctx.moveTo(x, y);
          ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.strokeStyle = "#111";
        }}
        onPointerMove={e => {
          if (!drawing.current) return;
          const ctx = canvas.current!.getContext("2d")!;
          const { x, y } = at(e);
          ctx.lineTo(x, y); ctx.stroke();
        }}
        onPointerUp={() => { drawing.current = false; keep(); }}
        onPointerLeave={() => { if (drawing.current) { drawing.current = false; keep(); } }} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input value={typed} onChange={e => setType(e.target.value)} placeholder="…or type your name"
          aria-label="Type your signature" className="field h-8 max-w-48 py-0 text-[13px]" />
        <Button size="sm" variant="ghost" onClick={clear}>Clear</Button>
        {value && <span className="flex items-center gap-1 text-[12px] text-success"><Check size={12} /> ready</span>}
      </div>
    </div>
  );
}

/** A picture to put on the page. */
function PickPicture({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="px-4 py-3">
      <span className="eyebrow">{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => input.current?.click()}><FileUp size={13} /> Choose a picture</Button>
        {value && <img src={value} alt="" className="h-10 rounded border border-border" />}
        {value && <Button size="sm" variant="ghost" onClick={() => onChange("")}>Remove</Button>}
      </div>
      <input ref={input} type="file" accept="image/*" hidden aria-label={label}
        onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const r = new FileReader();
          r.onload = () => onChange(String(r.result));
          r.readAsDataURL(f);
        }} />
    </div>
  );
}

/** Whatever form the chosen PDF turns out to hold, with a box for each of its fields. */
function FormFields({ label, value, onChange, file }: { label: string; value: string; onChange: (v: string) => void; file?: InFile }) {
  const [fields, setFields] = useState<{ name: string; kind: string; choices?: string[] }[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const answers: Record<string, string> = useMemo(() => { try { return JSON.parse(value || "{}"); } catch { return {}; } }, [value]);

  useEffect(() => {
    let alive = true;
    setFields(null); setProblem(null);
    if (!file) return;
    void (async () => {
      try {
        // instanceof, not constructor.name: class names do not survive minification.
        const { PDFCheckBox, PDFDocument, PDFDropdown, PDFRadioGroup } = await import("@cantoo/pdf-lib");
        const doc = await PDFDocument.load(await file.blob.arrayBuffer(), { ignoreEncryption: true });
        const found = doc.getForm().getFields().map(f => {
          const kind = f instanceof PDFCheckBox ? "check"
            : f instanceof PDFDropdown ? "choose"
            : f instanceof PDFRadioGroup ? "choose"
            : "text";
          const base = { name: f.getName(), kind };
          try {
            if (f instanceof PDFDropdown || f instanceof PDFRadioGroup) return { ...base, choices: f.getOptions() };
          } catch { /* a field that will not say its options is still a field */ }
          return base;
        });
        if (alive) { setFields(found); if (!found.length) setProblem("There is no form in this document."); }
      } catch (e) { if (alive) setProblem((e as Error).message); }
    })();
    return () => { alive = false; };
  }, [file]);

  const set = (name: string, v: string) => onChange(JSON.stringify({ ...answers, [name]: v }));

  return (
    <div className="px-4 py-3">
      <span className="eyebrow">{label}</span>
      {!file ? <p className="mt-1 text-[12.5px] text-muted">Choose a PDF above and its fields appear here.</p>
        : problem ? <p className="mt-1 text-[12.5px] text-muted">{problem}</p>
        : !fields ? <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted"><Loader2 size={12} className="animate-spin" /> Looking for a form…</p>
        : (
          <div className="mt-2 space-y-2">
            {fields.map(f => (
              <label key={f.name} className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="min-w-32 flex-1 truncate text-muted" title={f.name}>{f.name}</span>
                {f.kind === "check" ? (
                  <input type="checkbox" checked={answers[f.name] === "on"} aria-label={f.name}
                    onChange={e => set(f.name, e.target.checked ? "on" : "off")} className="size-4" />
                ) : f.choices?.length ? (
                  <select value={answers[f.name] ?? ""} aria-label={f.name} onChange={e => set(f.name, e.target.value)} className="field h-8 max-w-48 py-0 text-[13px]">
                    <option value="">—</option>
                    {f.choices.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                ) : (
                  <input value={answers[f.name] ?? ""} aria-label={f.name} onChange={e => set(f.name, e.target.value)}
                    className="field h-8 max-w-48 py-0 text-[13px]" />
                )}
              </label>
            ))}
          </div>
        )}
    </div>
  );
}
