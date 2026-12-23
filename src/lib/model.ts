// What lib keeps. Every record syncs field by field (crdt.ts), so the same book read on a phone
// and catalogued on a laptop at the same time keeps both edits.

/** Where a book sits. "reserve" is the Reserve Storage shelf; its file may be off this device. */
export type Shelf = "active" | "reserve" | "finished";
export type Format = "pdf" | "epub" | "docx" | "xlsx" | "pptx" | "scan" | "paper";

/** A book, or any catalogued item. A paper book has no file: you track it by page number. */
export interface Book {
  id: string;
  title: string;
  author: string;
  format: Format;
  /** The file in Drive. Absent for paper books. */
  driveId?: string;
  /** Bytes, so Reserve Storage can tell you what evicting a book would free. */
  size?: number;
  pages?: number;
  /** A small JPEG data URL, drawn from page 1 or the EPUB's own cover. */
  cover?: string;
  /** Sections are yours to name and nest; a book sits in one. "" or absent means Unshelved. */
  sectionId?: string;
  shelf: Shelf;
  /** Order on the shelf. Smaller sorts first, so a new book goes to the front. */
  position: number;
  page: number;
  bookmarks: number[];
  /** 1 to 5. 0 means unrated: see put() on why cleared fields are empty rather than undefined. */
  rating?: number;
  tags: string[];
  review?: string;
  /** The publisher's own look, read out of an EPUB, so a book keeps its own paper colour. */
  look?: { bg?: string; fg?: string; font?: string };
  /** True once the full text has been indexed for Lima's catalogue-wide search. */
  indexed?: boolean;
  addedAt: number;
  startedAt?: number;
  /** 0 means not finished. */
  finishedAt?: number;
  lastReadAt?: number;
  /** Set when the file has been evicted to Reserve Storage: it stays in Drive, not on this device. */
  evicted?: boolean;
  deleted?: boolean;
}

/** A shelf section you name yourself. Nestable: a section's parent is another section. */
export interface Section {
  id: string;
  name: string;
  parentId?: string;
  position: number;
  deleted?: boolean;
}

/**
 * A highlight. In a PDF it is boxes on a page, each [x, y, width, height] as fractions of the page,
 * so it lands in the right place at any zoom. In a reflowable book it is a range within a chapter.
 */
export interface Highlight {
  id: string;
  bookId: string;
  page: number;
  /** Chapter and paragraph, for EPUBs and other reflowable text. */
  ch?: number;
  p?: number;
  from?: number;
  to?: number;
  rects?: [number, number, number, number][];
  text: string;
  color: string;
  note?: string;
  at: number;
  deleted?: boolean;
}

/** Time and pages read on one day, for the streak and the heatmap. */
export interface ReadingDay {
  /**
   * `${bookId}:${day}:${device}`. The device is in the key on purpose: these numbers are added to
   * as you read, and two devices adding to one record would each overwrite the other's total.
   * One record per device means they merge by addition when they are read back instead.
   */
  id: string;
  bookId: string;
  day: string;
  seconds: number;
  pages: number;
  deleted?: boolean;
}

/**
 * One unbroken stretch of one book inside a day's reading: a whole part of it, never half of one.
 * `title` is what that part is about, so the day can be shown as what you will read rather than
 * as a span of page numbers.
 */
export interface Stint {
  bookId: string;
  from: number;
  to: number;
  title?: string;
}

/**
 * Today's reading, chosen once a day so it doesn't move while you read.
 *
 * `stints` is the whole of it and may hold several parts, of more than one book. `bookId`, `from`
 * and `to` mirror the first stint: everything that only ever dealt with one book still works, and
 * a day stored before parts existed still reads back.
 */
export interface DailyPick {
  /** The day, as YYYY-MM-DD. */
  id: string;
  bookId: string;
  from: number;
  to: number;
  kind: "start" | "continue";
  /** Every stretch of today's reading, in the order to read them. Absent on days chosen by page count. */
  stints?: Stint[];
  /** A sentence or two about today's pages, written by Lima. */
  teaser?: string;
  /** Set once Lima has taught these pages in the Lecture Room. */
  lecturedAt?: number;
  /** Set once Lima has asked you about this day's reading and you have finished answering. */
  askedAt?: number;
  deleted?: boolean;
}

/**
 * A self-contained stretch of a book — a chapter, a section, one movement of an argument — worked
 * out once by Lima so that a day's reading can stop where a thought finishes rather than wherever
 * a page count happens to land.
 */
export interface BookPart {
  /** `${bookId}:${n}`, so finding a book's parts again replaces them rather than doubling them. */
  id: string;
  bookId: string;
  /** Its place in the book, from 0. */
  n: number;
  from: number;
  to: number;
  /** What this part covers, in a few words. */
  title: string;
  deleted?: boolean;
}

/** One exchange in the Lecture Room, kept so a lecture can be picked up where it stopped. */
export interface LectureTurn {
  id: string;
  /** The DailyPick this lecture belongs to. */
  pickId: string;
  bookId: string;
  role: "lima" | "me";
  /**
   * True when Lima is answering something you stopped her to ask, rather than teaching the next
   * part. Without this, asking questions would carry the lecture to its end without her having
   * taught any more of it.
   */
  answer?: boolean;
  text: string;
  at: number;
  deleted?: boolean;
}

export const HL_COLORS: [string, string, string][] = [
  ["yellow", "Yellow", "#F6D55C"], ["green", "Green", "#8ED081"], ["blue", "Blue", "#8EC5F0"], ["pink", "Pink", "#F4A3C8"],
  ["purple", "Purple", "#C3A6F2"], ["orange", "Orange", "#F7B267"], ["teal", "Teal", "#7FD6CB"], ["red", "Red", "#F28B82"],
];
export const colorHex = (c: string) => HL_COLORS.find(([k]) => k === c)?.[2] ?? "#F6D55C";
export const colorName = (c: string) => HL_COLORS.find(([k]) => k === c)?.[1] ?? "Yellow";

export const SHELVES: [Shelf, string][] = [["active", "On the shelf"], ["reserve", "Reserve"], ["finished", "Finished"]];

/**
 * The look of the page, kept per device rather than synced, because screens and rooms differ.
 * On "paper", a book that carries its own page colour is shown in it; sepia and night override it.
 */
export type PageTheme = "paper" | "sepia" | "night";

export interface Settings {
  id: "main";
  /**
   * How long you want to read in a day, in minutes. A day's reading is built from whole parts of
   * a book to fill roughly this long — the length is the budget, not the target, because a day
   * ends where the content ends.
   */
  minutesPerDay: number;
  dailyOn: boolean;
  /** When to remind you, as HH:MM on this device's clock. */
  remindAt: string;
  remindOn: boolean;
  /** Books finished this year, as a target. */
  yearGoal: number;
  /** Lima's model, and whether she may read whole books rather than just the open page. */
  limaModel: string;
  /** Keep at most this many megabytes of books on this device; the rest live in Reserve Storage. */
  deviceBudgetMb: number;
  /** Life OS: the token that lets lib say what you are reading, and pick up what it asks (lib/lifeos.ts). */
  lifeosToken: string;
  deleted?: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  id: "main",
  minutesPerDay: 30,
  dailyOn: true,
  remindAt: "20:00",
  remindOn: false,
  yearGoal: 12,
  limaModel: "gemini-2.5-flash",
  deviceBudgetMb: 2048,
  lifeosToken: "",
};

export interface Collections {
  books: Book;
  sections: Section;
  highlights: Highlight;
  readingLog: ReadingDay;
  daily: DailyPick;
  parts: BookPart;
  lectures: LectureTurn;
  settings: Settings;
}
export type CollName = keyof Collections;
export const COLLECTIONS: CollName[] = ["books", "sections", "highlights", "readingLog", "daily", "parts", "lectures", "settings"];

/** A short, stable, URL-safe id. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(b, x => "abcdefghijklmnopqrstuvwxyz0123456789"[x % 36]).join("");
}

/** The local day, as YYYY-MM-DD, so a day boundary follows the reader rather than UTC. */
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
