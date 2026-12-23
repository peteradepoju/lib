import type { Slide } from "./pptx";

/**
 * Turning a document into a talk.
 *
 * A slide a page is not a presentation. It is the document again, cut at the page breaks, with
 * whatever happened to be at the top of each page promoted to a heading. What a person wants when
 * they ask for slides is the argument of the thing: a title, the shape of it, a handful of points
 * a room can read from the back, and something to say while each one is up.
 *
 * So Lima is given the words and asked to plan the deck. What comes back is a line-based outline
 * rather than JSON, parsed forgivingly, for the reason every other Lima feature here does the same:
 * a model that strays from a format strays a little, and a parser that shrugs gets a usable deck
 * where a strict one gets nothing.
 */

/** How long a talk should be, in slides, which is really a question about how much detail. */
export const LENGTHS = [
  ["brief", "brief — about 8 slides"],
  ["standard", "standard — about 14 slides"],
  ["thorough", "thorough — about 22 slides"],
] as const;

export type Length = (typeof LENGTHS)[number][0];

const TARGET: Record<Length, number> = { brief: 8, standard: 14, thorough: 22 };

export const DECK_VOICE =
  "You are Lima, a library assistant who prepares presentations. You work only from the document "
  + "given: every claim on a slide must be in it. You never invent figures, names or dates, and "
  + "where the document is silent you leave the point out rather than filling it in.";

export function deckPrompt(name: string, text: string, length: Length, audience: string): string {
  const slides = TARGET[length] ?? 14;
  return [
    `Plan a presentation of about ${slides} slides from this document.`,
    audience.trim() ? `It is for: ${audience.trim()}. Pitch the language and the detail for them.` : "",
    "",
    "Make it a talk, not the document cut into pieces. Find the argument and lay it out: open with",
    "what this is and why it matters, group the material into a few sections that each make one",
    "point, and close with what it means or what happens next. Ignore title pages, contents pages,",
    "page numbers, headers and footers.",
    "",
    "A slide holds at most five bullets and a bullet is at most about twelve words — a phrase a room",
    "can read, not a sentence lifted from the page. Put the sentence in the notes instead: the notes",
    "are what the speaker says, two or three sentences, in full.",
    "",
    "Answer in exactly this form and nothing else. No preamble, no markdown, no numbering:",
    "",
    "TITLE: the title of the whole deck",
    "SUBTITLE: one line under it",
    "SECTION: the name of a section",
    "SLIDE: the title of a slide",
    "- a bullet",
    "-- a sub-point under the bullet above",
    "NOTES: what to say while this slide is up",
    "",
    "Repeat SECTION, SLIDE, bullets and NOTES as needed. Every SLIDE has NOTES. A SECTION line makes",
    "a divider slide of its own, so use them sparingly — three to five in a whole deck.",
    "",
    `The document is called ${name}. Its words follow.`,
    "",
    text,
  ].filter(l => l !== "").join("\n");
}

/** A line of the outline, once its marker has been read off. */
type Kind = "title" | "subtitle" | "section" | "slide" | "bullet" | "notes";

function readLine(raw: string): { kind: Kind; level: number; text: string } | null {
  // Models like to decorate. Strip bold, leading list numbers and stray hashes before matching.
  const line = raw.replace(/\*\*/g, "").replace(/^\s*#+\s*/, "").trimEnd();
  if (!line.trim()) return null;
  const labelled = /^\s*(TITLE|SUBTITLE|SECTION|SLIDE|NOTES)\s*:\s*(.*)$/i.exec(line);
  if (labelled) {
    const text = labelled[2].trim();
    return text || labelled[1].toUpperCase() === "NOTES"
      ? { kind: labelled[1].toLowerCase() as Kind, level: 0, text }
      : null;
  }
  // Bullets: one dash for a point, two for a sub-point. A bullet indented with spaces counts too.
  const bullet = /^(\s*)(-{1,3}|[•*])\s+(.*)$/.exec(line);
  if (bullet) {
    const dashes = /^-+$/.test(bullet[2]) ? bullet[2].length : 1;
    const spaced = Math.min(2, Math.floor(bullet[1].length / 2));
    return { kind: "bullet", level: Math.min(2, Math.max(dashes - 1, spaced)), text: bullet[3].trim() };
  }
  return null;
}

/**
 * The outline as slides.
 *
 * Anything unrecognised is dropped rather than thrown: a stray sentence before the first TITLE is
 * the commonest way a model goes wrong, and it should cost that line, not the deck.
 */
export function parseDeck(answer: string): { title: string; slides: Slide[] } {
  let title = "";
  let subtitle = "";
  const slides: Slide[] = [];
  let current: Slide | null = null;
  let inNotes = false;

  const close = () => {
    if (current && (current.title || current.bullets?.length)) slides.push(current);
    current = null;
    inNotes = false;
  };

  for (const raw of answer.split("\n")) {
    const line = readLine(raw);
    if (!line) {
      // A blank line ends a note; prose inside one is part of it.
      if (inNotes && !raw.trim()) inNotes = false;
      else if (inNotes && current) current.notes = `${current.notes ?? ""} ${raw.trim()}`.trim();
      continue;
    }
    if (line.kind !== "notes") inNotes = false;
    switch (line.kind) {
      case "title": if (!title) title = line.text; break;
      case "subtitle": if (!subtitle) subtitle = line.text; break;
      case "section":
        close();
        slides.push({ title: line.text, body: [], layout: "section" });
        break;
      case "slide":
        close();
        current = { title: line.text, body: [], bullets: [], layout: "bullets" };
        break;
      case "bullet":
        // A bullet before any SLIDE line still belongs somewhere, so it starts one.
        current ??= { title: "", body: [], bullets: [], layout: "bullets" };
        current.bullets!.push({ text: line.text, level: line.level });
        break;
      case "notes":
        current ??= { title: "", body: [], bullets: [], layout: "bullets" };
        current.notes = line.text;
        inNotes = true;
        break;
    }
  }
  close();

  // `body` is the plain text of the bullets, so anything that only knows about body still works.
  for (const s of slides) s.body = (s.bullets ?? []).map(b => b.text);

  const opening: Slide[] = title
    ? [{ title, body: subtitle ? [subtitle] : [], layout: "title" }]
    : [];
  return { title, slides: [...opening, ...slides] };
}
