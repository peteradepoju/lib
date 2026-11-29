import { Camera, Check, FileUp, Loader2, ScanLine, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { aiProblem, hasKey } from "../lib/gemini";

import { newId, type Book } from "../lib/model";
import { bindToPdf, readPage, rememberScan, ScanError, tidyPicture, type Sheet } from "../lib/scan";
import { create, useColl } from "../lib/store";
import { addBookFile } from "../lib/sync";
import { Button, Card, Empty, PageTitle, SectionTitle, cn, toast, useConfirm } from "../components/ui";
import { LimaKey } from "../components/lima-key";

/**
 * Scanning. Photograph a page, or drop in pictures you already have; Lima reads them, and they go
 * on the shelves as a book you can read, search and ask about.
 */
export function Scanning() {
  const nav = useNavigate();
  const confirm = useConfirm();
  const books = useColl("books");
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [title, setTitle] = useState("");
  const [camera, setCamera] = useState(false);
  const [filing, setFiling] = useState<string | null>(null);
  const [hasLima, setHasLima] = useState(hasKey());
  const fileInput = useRef<HTMLInputElement>(null);

  const add = async (files: File[]) => {
    for (const f of files) {
      try {
        const { blob, preview } = await tidyPicture(f);
        const sheet: Sheet = { id: newId(), blob, preview, reading: hasLima };
        setSheets(s => [...s, sheet]);
        if (hasLima) void read(sheet);
      } catch (e) {
        toast.error(e instanceof ScanError ? e.message : `Couldn't use ${f.name}`);
      }
    }
  };

  const read = async (sheet: Sheet) => {
    try {
      const text = await readPage(sheet.blob);
      setSheets(s => s.map(x => x.id === sheet.id
        ? { ...x, reading: false, text, ...(text ? {} : { problem: "No words found on this page." }) }
        : x));
    } catch (e) {
      setSheets(s => s.map(x => x.id === sheet.id ? { ...x, reading: false, problem: aiProblem(e, (e as Error).message) } : x));
    }
  };

  const file = async () => {
    const name = title.trim() || `Scan, ${new Date().toLocaleDateString()}`;
    setFiling("Binding the pages…");
    try {
      const pdf = await bindToPdf(sheets, name);
      const id = newId();
      setFiling("Saving…");
      const driveId = await addBookFile(id, pdf, name, "scan");
      const read = sheets.filter(s => s.text?.trim()).length;
      const book: Book = {
        id, title: name, author: "", format: "scan",
        ...(driveId ? { driveId } : {}),
        size: pdf.size, pages: sheets.length,
        ...(sheets[0]?.preview ? { cover: sheets[0].preview } : {}),
        shelf: "active", position: Math.min(0, ...books.map(b => b.position)) - 1,
        page: 1, bookmarks: [], tags: ["scan"], addedAt: Date.now(),
        ...(read === sheets.length && read > 0 ? { indexed: true } : {}),
      };
      create("books", book);
      const remembered = await rememberScan(id, sheets);
      toast.success(`"${name}" is on the shelves`,
        remembered ? `${sheets.length} page${sheets.length === 1 ? "" : "s"}, and Lima has read ${remembered} of them.` : `${sheets.length} page${sheets.length === 1 ? "" : "s"}.`);
      setSheets([]); setTitle("");
      nav(`/read/${id}`);
    } catch (e) {
      toast.error("Couldn't file that", (e as Error).message);
    } finally { setFiling(null); }
  };

  const clear = async () => {
    if (await confirm({ title: "Throw these pages away?", body: "They have not been filed, so they would be gone.", confirm: "Throw away", danger: true })) {
      setSheets([]);
    }
  };

  const reading = sheets.filter(s => s.reading).length;
  const ready = sheets.length > 0 && reading === 0;

  return (
    <>
      <PageTitle sub="Bring paper in">Scanning</PageTitle>

      {!hasLima && (
        <div className="mb-5">
          <p className="mb-3 max-w-prose text-[13.5px] text-muted">
            Pictures of pages can be filed without Lima, but they will be pictures only — not
            searchable, and nothing she can answer from. With your Gemini key she reads each page as
            it comes in.
          </p>
          <LimaKey onDone={() => setHasLima(true)} />
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setCamera(true)}><Camera size={14} /> Use the camera</Button>
        <Button onClick={() => fileInput.current?.click()}><FileUp size={14} /> Choose pictures</Button>
        <input ref={fileInput} type="file" accept="image/*" multiple hidden aria-label="Choose pictures of pages"
          onChange={e => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; void add(fs); }} />
      </div>

      {camera && <CameraSheet onShot={b => void add([new File([b], "page.jpg", { type: "image/jpeg" })])} onClose={() => setCamera(false)} />}

      {!sheets.length ? (
        <Empty title="Nothing on the glass yet"
          hint="Photograph a page, or drop in pictures you already have. They are bound into one document, read, and put on your shelves.">
          <Link to="/catalogue"><Button variant="ghost">Back to the Catalogue</Button></Link>
        </Empty>
      ) : (
        <>
          <SectionTitle right={<button onClick={() => void clear()} className="text-[12px] text-danger hover:underline">Throw them away</button>}>
            {sheets.length} page{sheets.length === 1 ? "" : "s"}{reading ? ` · reading ${reading}` : ""}
          </SectionTitle>

          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {sheets.map((s, i) => (
              <Card key={s.id} className="group relative overflow-hidden p-0">
                <img src={s.preview} alt={`Page ${i + 1}`} className="aspect-[3/4] w-full bg-surface-2 object-cover" />
                <button onClick={() => setSheets(x => x.filter(y => y.id !== s.id))} aria-label={`Remove page ${i + 1}`}
                  className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur transition group-hover:opacity-100 max-sm:opacity-100">
                  <Trash2 size={13} />
                </button>
                <div className="p-2 text-[11.5px]">
                  <p className="font-medium">Page {i + 1}</p>
                  {s.reading ? <p className="flex items-center gap-1 text-muted"><Loader2 size={11} className="animate-spin" /> Lima is reading…</p>
                    : s.problem ? <p className="text-warning">{s.problem}</p>
                    : s.text ? <p className="line-clamp-2 text-muted">{s.text}</p>
                    : <p className="text-faint">Not read</p>}
                </div>
              </Card>
            ))}
          </div>

          <Card className="p-4">
            <label className="block">
              <span className="eyebrow">What is it</span>
              <input value={title} onChange={e => setTitle(e.target.value)} aria-label="What this is"
                placeholder={`Scan, ${new Date().toLocaleDateString()}`} className="field mt-1 max-w-sm" />
            </label>
            {filing && <p className="mt-3 flex items-center gap-2 text-[13px] text-muted"><Loader2 size={13} className="animate-spin" /> {filing}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="primary" disabled={!ready || !!filing} onClick={() => void file()}>
                <Check size={14} /> Put it on the shelves
              </Button>
              {reading > 0 && <p className="text-[12.5px] text-muted">Waiting for Lima to finish reading.</p>}
            </div>
          </Card>
        </>
      )}
    </>
  );
}

/** The camera itself, in a sheet over the room. */
function CameraSheet({ onShot, onClose }: { onShot: (b: Blob) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [shots, setShots] = useState(0);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2400 }, height: { ideal: 1800 } },
        });
        if (!alive) { s.getTracks().forEach(t => t.stop()); return; }
        stream.current = s;
        if (video.current) { video.current.srcObject = s; void video.current.play(); }
      } catch (e) {
        setProblem((e as Error).name === "NotAllowedError"
          ? "Your browser did not allow the camera. Allow it for this site and try again."
          : "No camera could be opened. Choosing pictures works just as well.");
      }
    })();
    return () => { alive = false; stream.current?.getTracks().forEach(t => t.stop()); };
  }, []);

  const shoot = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    canvas.toBlob(b => { if (b) { onShot(b); setShots(n => n + 1); } }, "image/jpeg", 0.92);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4">
      <div className="mb-3 flex items-center gap-2 text-white">
        <ScanLine size={16} />
        <p className="min-w-0 flex-1 text-[13.5px]">{shots ? `${shots} page${shots === 1 ? "" : "s"} taken` : "Fill the frame with the page"}</p>
        <button onClick={onClose} aria-label="Close the camera" className="grid size-8 place-items-center rounded-full bg-white/15 text-white"><X size={16} /></button>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl bg-black">
        {problem
          ? <p className="grid h-full place-items-center px-6 text-center text-[13.5px] text-white/80">{problem}</p>
          : <video ref={video} playsInline muted className="size-full object-contain" />}
      </div>
      <div className="mt-4 flex items-center justify-center gap-3">
        <Button variant="ghost" className={cn("text-white", !shots && "invisible")} onClick={onClose}>Done</Button>
        <button onClick={shoot} disabled={!!problem} aria-label="Take the picture"
          className="size-16 rounded-full border-4 border-white bg-white/20 disabled:opacity-40" />
        <span className="w-20" />
      </div>
    </div>
  );
}

