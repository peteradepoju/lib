import { Check } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../ui";

/**
 * A pad to sign on, by hand or by typing. One implementation: it serves both the old flow, where
 * the signature is an option on its own, and the page editor, where it becomes something you then
 * put wherever you want on the page.
 */
export function SignatureCanvas({ value, onChange }: { value: string; onChange: (v: string) => void }) {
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
    <>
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
        <Button type="button" size="sm" variant="ghost" onClick={clear}>Clear</Button>
        {value && <span className="flex items-center gap-1 text-[12px] text-success"><Check size={12} /> ready</span>}
      </div>
    </>
  );
}

/** The pad inside the page editor: sign, then it becomes a mark you can put where you like. */
export function SignaturePadInline({ onDone }: { onDone: (src: string) => void }) {
  const [src, setSrc] = useState("");
  return (
    <div className="rounded-lg border border-border p-3">
      <span className="eyebrow">Sign here, then put it on the page</span>
      <SignatureCanvas value={src} onChange={setSrc} />
      <Button type="button" size="sm" variant="primary" className="mt-2" disabled={!src} onClick={() => onDone(src)}>
        Put it on the page
      </Button>
    </div>
  );
}
