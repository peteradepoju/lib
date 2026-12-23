import type { LucideIcon } from "lucide-react";

// What a Workshop tool is. Every tool declares what it takes and what it can be told, and one
// runner drives them all — so adding a tool is writing the work it does, not another screen.

export type Group = "organise" | "optimise" | "convert" | "edit" | "secure" | "lima";

export const GROUPS: [Group, string, string][] = [
  ["organise", "Organise", "Put pages where you want them"],
  ["optimise", "Optimise", "Make a file smaller or sounder"],
  ["convert", "Convert", "Into a PDF, and out of one"],
  ["edit", "Edit", "Marks on the page"],
  ["secure", "Secure", "Locks, signatures and redaction"],
  ["lima", "With Lima", "Work that needs reading, not rearranging"],
];

/** What a tool will take in. */
export type Accepts = "pdf" | "pdfs" | "images" | "office" | "html";

export interface Option {
  id: string;
  label: string;
  /**
   * The last five are drawn by the runner rather than being a plain box: a pad to sign on, a
   * picture to choose, the fields of whatever form the chosen PDF turns out to hold, `place` — the
   * document itself, open, with the marks you put on it wherever you want them — and `frame`, the
   * same document with a frame you drag around the part to keep.
   */
  kind: "text" | "number" | "select" | "toggle" | "pages" | "signature" | "file" | "form" | "place" | "frame";
  /** For select. For `place`, which kinds of mark the tool allows; all of them when left out. */
  choices?: [string, string][];
  placeholder?: string;
  min?: number;
  max?: number;
  hint?: string;
  /** Only shown when another option has this value. */
  when?: [string, string];
  value: string;
}

export interface InFile { name: string; blob: Blob }
export interface OutFile { name: string; blob: Blob }
export interface Result { files: OutFile[]; message?: string; keepable?: boolean }

export interface Job {
  files: InFile[];
  options: Record<string, string>;
  /** Called as the work goes along, so a long job shows where it is. */
  progress: (done: number, total: number, what?: string) => void;
  signal?: AbortSignal;
}

export interface Tool {
  id: string;
  name: string;
  group: Group;
  blurb: string;
  icon: LucideIcon;
  accepts: Accepts;
  /** More than one file at a time (merge, compare). */
  many?: boolean;
  options?: Option[];
  /** An honest word about what this cannot quite do, shown with the tool. */
  limit?: string;
  /** Not built yet: the room says so rather than pretending. */
  soon?: string;
  run?: (job: Job) => Promise<Result>;
}

export class ToolError extends Error {}

/** The name a result should carry: the original, with something added and the right ending. */
export function named(original: string, suffix: string, ext = "pdf"): string {
  const base = original.replace(/\.[^.]+$/, "").trim() || "document";
  return `${base} ${suffix}.${ext}`;
}
