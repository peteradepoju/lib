import { BookOpen, Cloud, CloudOff, Library, Presentation, Printer, ScanLine, Settings, Sparkles, Archive, Wrench, FileText, RefreshCw } from "lucide-react";
import { NavLink, useLocation } from "react-router";
import { type ReactNode } from "react";
import { connect, useGoogle } from "../lib/google";
import { syncNow, useSync } from "../lib/sync";
import { cn } from "./ui";

// The building. Every room is a door in the same corridor, and Lima is reachable from all of them.

export const ROOMS = [
  { to: "/catalogue", label: "Catalogue", icon: Library, hint: "The shelves" },
  { to: "/reading", label: "Reading Room", icon: BookOpen, hint: "Quiet reading" },
  { to: "/lecture", label: "Lecture Room", icon: Presentation, hint: "Be taught by Lima" },
  { to: "/print", label: "Print Room", icon: Printer, hint: "Print pages and highlights" },
  { to: "/scanning", label: "Scanning", icon: ScanLine, hint: "Bring paper in" },
  { to: "/workshop", label: "Workshop", icon: Wrench, hint: "Work on PDFs" },
  { to: "/study", label: "Study", icon: FileText, hint: "Word, Excel, PowerPoint" },
  { to: "/reserve", label: "Reserve Storage", icon: Archive, hint: "Kept back" },
  { to: "/office", label: "Office", icon: Settings, hint: "Admin and settings" },
] as const;

/**
 * The reader takes the whole window. The Reading Room itself is an ordinary room — you choose a
 * book there, and quiet reading happens inside the reader, at /read/:id?quiet=1.
 */
const BARE = [/^\/read\//];

export function Shell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  if (BARE.some(r => r.test(pathname))) return <>{children}</>;
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <Corridor />
      <main className="min-w-0 flex-1 pb-24 lg:pb-0">
        <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-10">{children}</div>
      </main>
      <BottomBar />
    </div>
  );
}

function Corridor() {
  return (
    <nav aria-label="Rooms" className="safe-top sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-surface/60 px-3 py-5 lg:flex">
      <NavLink to="/catalogue" className="mb-6 flex items-center gap-2.5 px-2">
        <Mark />
        <span className="serif text-[21px] leading-none">lib</span>
      </NavLink>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto no-scrollbar">
        {ROOMS.map(r => (
          <NavLink key={r.to} to={r.to} className={({ isActive }) => cn(
            "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] transition",
            isActive ? "bg-surface-2 font-medium text-fg" : "text-muted hover:bg-surface-2 hover:text-fg")}>
            <r.icon size={16} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{r.label}</span>
          </NavLink>
        ))}
      </div>
      <LimaButton />
      <SyncRow />
    </nav>
  );
}

/** On a phone the main rooms sit along the bottom; the rest live in the Catalogue's own menu. */
function BottomBar() {
  const main = [ROOMS[0], ROOMS[1], ROOMS[2], ROOMS[5], ROOMS[8]];
  return (
    <nav aria-label="Rooms" className="safe-bottom fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-surface/95 backdrop-blur lg:hidden">
      {main.map(r => (
        <NavLink key={r.to} to={r.to} className={({ isActive }) => cn(
          "flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[10.5px]",
          isActive ? "text-accent" : "text-muted")}>
          <r.icon size={18} />
          <span className="max-w-full truncate px-0.5">{r.label.replace(" Room", "").replace(" Storage", "")}</span>
        </NavLink>
      ))}
    </nav>
  );
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path d="M9 9v14M16 8.5c-2 0-4 .6-5 1.2v13c1-.6 3-1.2 5-1.2s4 .6 5 1.2v-13c-1-.6-3-1.2-5-1.2Z" fill="none" stroke="var(--on-primary)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M23 9v14" fill="none" stroke="var(--accent-strong)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function LimaButton() {
  return (
    <NavLink to="/lima" className={({ isActive }) => cn(
      "mt-2 flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-[13.5px] transition",
      isActive ? "border-accent bg-accent-soft font-medium text-accent" : "border-border text-muted hover:border-border-strong hover:text-fg")}>
      <Sparkles size={16} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">Ask Lima</span>
    </NavLink>
  );
}

/** Sync is quiet: a line of text, and a way back when Google's hour runs out. */
function SyncRow() {
  const g = useGoogle();
  const s = useSync();
  if (!g.account) {
    return (
      <button onClick={() => void connect()} disabled={g.busy}
        className="mt-3 flex w-full items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-left text-[12.5px] text-muted hover:border-border-strong hover:text-fg">
        <CloudOff size={14} className="shrink-0" />
        <span className="min-w-0 flex-1">{g.busy ? "Connecting…" : "Keep this in my Drive"}</span>
      </button>
    );
  }
  const label = s.status === "syncing" ? (s.detail || "Syncing…")
    : s.status === "paused" ? "Tap to resume"
    : s.status === "offline" ? "Offline — saved here"
    : s.status === "error" ? "Sync had trouble"
    : s.at ? `Saved ${new Date(s.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "In your Drive";
  const act = s.status === "paused" ? () => void connect().then(ok => { if (ok) void syncNow(); }) : () => void syncNow();
  return (
    <button onClick={act} title={s.error ?? undefined}
      className="mt-3 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-muted hover:bg-surface-2 hover:text-fg">
      {s.status === "syncing" ? <RefreshCw size={14} className="shrink-0 animate-spin" />
        : s.status === "offline" || s.status === "error" ? <CloudOff size={14} className="shrink-0" />
        : <Cloud size={14} className="shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}
