import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { X } from "lucide-react";

// The small set of pieces every room is built from. Hairline borders, pill buttons, no heavy shadows.

export function cn(...xs: (string | false | null | undefined)[]) { return xs.filter(Boolean).join(" "); }

type Variant = "default" | "primary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  default: "bg-surface border border-border hover:border-border-strong text-fg",
  primary: "bg-primary text-on-primary border border-transparent hover:opacity-90",
  ghost: "bg-transparent border border-transparent text-muted hover:bg-surface-2 hover:text-fg",
  danger: "bg-transparent border border-transparent text-danger hover:bg-danger/10",
};

export function Button({ variant = "default", size = "md", className, ...p }: { variant?: Variant; size?: "sm" | "md" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...p} className={cn("inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium transition disabled:opacity-50",
    size === "sm" ? "h-7 px-2.5 text-[12.5px]" : "h-9 px-3.5 text-[13.5px]", VARIANTS[variant], className)} />;
}

/** Passes everything else through, so a card can carry a label, a role or a handler. */
export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cn("card", className)}>{children}</div>;
}

export function PageTitle({ children, sub, actions }: { children: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-[27px] leading-tight">{children}</h1>
        {sub && <p className="mt-0.5 text-[13.5px] text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return <div className="mb-2 flex items-center gap-2"><h2 className="eyebrow">{children}</h2><span className="flex-1" />{right}</div>;
}

export function Pill({ active, className, ...p }: { active?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...p} className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] transition",
    active ? "border-accent bg-accent-soft font-medium text-accent" : "border-border text-muted hover:border-border-strong hover:text-fg", className)} />;
}

export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border-strong px-6 py-12 text-center">
      <p className="serif text-[19px]">{title}</p>
      {hint && <p className="mx-auto mt-1.5 max-w-sm text-[13.5px] text-muted">{hint}</p>}
      {children && <div className="mt-4 flex justify-center gap-2">{children}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-label="Loading" className={cn("size-5 animate-spin text-faint", className)}>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="42 14" strokeLinecap="round" />
    </svg>
  );
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-1 overflow-hidden rounded-full bg-surface-2", className)}>
      <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
    </div>
  );
}

/** A dialog. Closes on Escape and on a click outside, and puts focus back where it was. */
export function Modal({ open, onClose, className, labelledBy, children }: { open: boolean; onClose: () => void; className?: string; labelledBy?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const returnTo = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.querySelector<HTMLElement>("[autofocus], input, textarea, button")?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      (returnTo.current as HTMLElement | null)?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 sm:items-center sm:p-4" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={labelledBy}
        className={cn("sheet-up max-h-[92vh] w-full overflow-hidden rounded-t-2xl border border-border bg-surface shadow-float sm:rounded-2xl", className ?? "max-w-lg")}>
        {children}
      </div>
    </div>
  );
}

export function ModalHeader({ title, onClose, id }: { title: ReactNode; onClose: () => void; id?: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-border px-4 py-3">
      <h2 id={id} className="serif min-w-0 flex-1 truncate text-[18px]">{title}</h2>
      <button onClick={onClose} aria-label="Close" className="grid size-7 place-items-center rounded-full text-faint hover:bg-surface-2 hover:text-fg"><X size={15} /></button>
    </div>
  );
}

// ── Toasts ─────────────────────────────────────────────────────────────────
interface Toast { id: number; text: string; sub?: string; kind: "info" | "error" | "success"; action?: { label: string; run: () => void } }
let toasts: Toast[] = [];
const tSubs = new Set<() => void>();
const tEmit = () => { toasts = [...toasts]; tSubs.forEach(f => f()); };
let seq = 0;

/** The second argument may be the smaller line under the message, or the full set of options. */
export function toast(text: string, opts: string | { sub?: string; kind?: Toast["kind"]; ms?: number; action?: Toast["action"] } = {}) {
  const o = typeof opts === "string" ? { sub: opts } : opts;
  const id = ++seq;
  toasts.push({ id, text, sub: o.sub, kind: o.kind ?? "info", action: o.action });
  tEmit();
  setTimeout(() => { toasts = toasts.filter(t => t.id !== id); tEmit(); }, o.ms ?? 4200);
}
toast.error = (text: string, sub?: string) => toast(text, { kind: "error", sub, ms: 7000 });
toast.success = (text: string, sub?: string) => toast(text, { kind: "success", sub });

export function Toaster() {
  const list = useSyncExternalStore(cb => { tSubs.add(cb); return () => tSubs.delete(cb); }, () => toasts);
  if (!list.length) return null;
  return (
    <div className="safe-bottom pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4" role="status" aria-live="polite">
      {list.map(t => (
        <div key={t.id} className={cn("fade-up pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border bg-surface px-3.5 py-2.5 shadow-float",
          t.kind === "error" ? "border-danger/40" : t.kind === "success" ? "border-success/40" : "border-border")}>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium">{t.text}</p>
            {t.sub && <p className="mt-0.5 text-[12.5px] text-muted">{t.sub}</p>}
          </div>
          {t.action && <button onClick={t.action.run} className="shrink-0 text-[12.5px] font-medium text-accent hover:underline">{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
}

// ── Confirm ────────────────────────────────────────────────────────────────
interface Ask { title: string; body?: string; confirm?: string; danger?: boolean }
const ConfirmCtx = createContext<(a: Ask) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<{ a: Ask; resolve: (v: boolean) => void } | null>(null);
  const id = useId();
  const run = (a: Ask) => new Promise<boolean>(resolve => setAsk({ a, resolve }));
  const done = (v: boolean) => { ask?.resolve(v); setAsk(null); };
  return (
    <ConfirmCtx.Provider value={run}>
      {children}
      <Modal open={!!ask} onClose={() => done(false)} className="max-w-sm" labelledBy={id}>
        {ask && (
          <div className="p-5">
            <h2 id={id} className="serif text-[19px]">{ask.a.title}</h2>
            {ask.a.body && <p className="mt-1.5 text-[13.5px] text-muted">{ask.a.body}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => done(false)}>Cancel</Button>
              <Button variant={ask.a.danger ? "danger" : "primary"} className={ask.a.danger ? "border border-danger/40" : ""} onClick={() => done(true)} autoFocus>
                {ask.a.confirm ?? "Confirm"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </ConfirmCtx.Provider>
  );
}
