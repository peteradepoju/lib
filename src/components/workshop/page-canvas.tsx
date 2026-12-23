import { useEffect, useRef, useState } from "react";
import { openPdf } from "../../lib/books/pdf";

/**
 * Draws one page of a PDF, and hands back the canvas and the measurements around it.
 *
 * Shared by everything in the Workshop that puts the document in front of you, so a mark and a crop
 * frame are drawn over exactly the same picture of the page.
 *
 * pdf.js is opened and closed on every change rather than held open: in the Workshop the file is
 * swapped out from under this more often than not, and a document left open is a document whose
 * memory is never given back.
 */
export function usePageCanvas(file: Blob | null, page: number, scale: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(0);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  /** The page in PDF points, which is what a type size is measured in. */
  const [points, setPoints] = useState<{ w: number; h: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!file) { setPages(0); setSize(null); setPoints(null); return; }
    let alive = true;
    let cancel: (() => void) | undefined;
    setBusy(true); setProblem(null);
    void (async () => {
      try {
        const { pdf, close } = await openPdf(await file.arrayBuffer());
        cancel = () => void close();
        if (!alive) return void close();
        setPages(pdf.numPages);
        const n = Math.min(Math.max(1, page), pdf.numPages);
        const p = await pdf.getPage(n);
        // At scale 1 a pdf.js viewport is the page in points, turned the way it will be shown.
        const base = p.getViewport({ scale: 1 });
        if (alive) setPoints({ w: base.width, h: base.height });
        const want = Math.min(900, Math.max(360, (sheet.current?.parentElement?.clientWidth ?? 700) - 8));
        const viewport = p.getViewport({ scale: (want / base.width) * scale });
        const c = canvas.current;
        if (!c || !alive) return void close();
        c.width = Math.round(viewport.width);
        c.height = Math.round(viewport.height);
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        await p.render({ canvas: c, viewport }).promise;
        if (alive) setSize({ w: c.width, h: c.height });
      } catch (e) {
        if (alive) setProblem((e as Error).message || "This file could not be opened.");
      } finally {
        if (alive) setBusy(false);
        cancel?.();
      }
    })();
    return () => { alive = false; cancel?.(); };
  }, [file, page, scale]);

  /** Where a pointer is, as fractions of the page, which is how every position here is kept. */
  const where = (e: { clientX: number; clientY: number }) => {
    const box = sheet.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  };

  return { canvas, sheet, pages, size, points, busy, problem, where };
}
