import type { DocBlock } from "./docx";

/**
 * Giving a document its shape back.
 *
 * A PDF records where ink went, not what it meant. Everything downstream of that has to guess:
 * a heading is a short line in a larger face, a list is a line starting with a dash, a table is a
 * row of words with gaps in it, and a paragraph is whatever lies between two blank lines — except
 * that a paragraph in a PDF is broken into one line per line of type, often with a hyphen where a
 * word was split. The guesses are reasonable and they are wrong often enough to matter.
 *
 * Lima can read the page and say what it was. The important difference from the slide deck is that
 * this is a conversion and not a summary: every word must survive. A tool that quietly shortened
 * your document while claiming to convert it would be a trap, so the instruction is fidelity, the
 * asking is done a chunk at a time so nothing is squeezed out by a length limit, and the limit
 * shown in the Workshop says plainly what Lima can and cannot be trusted with.
 */

export const STRUCTURE_VOICE =
  "You are Lima, a library assistant who restores the structure of documents. You reproduce what "
  + "is in front of you. You never summarise, never shorten, never explain, and never add a word "
  + "that was not there. Your only judgement is about what each piece of text WAS — a heading, a "
  + "paragraph, a list, a quotation, a table — not about what it should say.";

/** Pages are sent in batches: enough for context, small enough that nothing is cut off. */
export const BATCH = 6;

export function structurePrompt(name: string, text: string, tablesOnly = false): string {
  return [
    tablesOnly
      ? "Find every table in these pages and give each one back as a Markdown table."
      : "Give these pages back as Markdown, with the structure they had on the page.",
    "",
    "Rules, which matter more than anything else:",
    "- Reproduce the text exactly. Do not summarise, shorten, rewrite or explain.",
    "- Join lines that are one paragraph broken across lines of type, and mend words split with a",
    "  hyphen at a line end.",
    "- Drop running headers, running footers and bare page numbers. Nothing else.",
    tablesOnly
      ? "- Give nothing but the tables. Put a line of the form `## <what the table is>` before each."
      : "- Use # ## ### for headings at the level they were, - for list items, > for quotations,"
        + " and Markdown tables for tables. Plain paragraphs otherwise.",
    "- If a page holds nothing but a header or a page number, give nothing back for it.",
    "- Answer with the Markdown alone. No preamble, no code fence around the whole thing.",
    "",
    `From ${name}. The pages follow.`,
    "",
    text,
  ].join("\n");
}

const DIVIDER = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;
const cells = (line: string) => line.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(c => c.trim());

/**
 * Markdown as blocks a document can be written from.
 *
 * Written here rather than pulled in, because what is needed is a handful of shapes — headings,
 * paragraphs, list items, quotations, tables — and a parser for the whole of Markdown would be a
 * dependency many times the size of this file for no gain.
 */
export function parseMarkdown(md: string): DocBlock[] {
  const out: DocBlock[] = [];
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  let fenced = false;

  const flush = () => {
    // Lima is asked to mend words split at a line end, but a backstop costs nothing and the
    // failure is unmistakable: a hyphen with a space after it, in the middle of a word. A hyphen
    // kept deliberately at a line end is rare enough, and "employ- ment" is the worse of the two.
    const text = para.reduce((a, b) =>
      /[a-z\u00e0-\u00ff]-$/.test(a) && /^[a-z\u00e0-\u00ff]/.test(b) ? a.slice(0, -1) + b : `${a} ${b}`, "").trim();
    if (text) out.push({ kind: "p", text });
    para = [];
  };
  const inline = (s: string) =>
    s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|\W)\*(?!\s)(.+?)\*/g, "$1$2")
      .replace(/`(.+?)`/g, "$1").replace(/\[(.+?)\]\((.*?)\)/g, "$1").trim();

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s*```/.test(raw)) { flush(); fenced = !fenced; continue; }
    if (fenced) { if (raw.trim()) out.push({ kind: "p", text: raw }); continue; }

    const line = raw.trim();
    if (!line) { flush(); continue; }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const level = Math.min(3, heading[1].length);
      out.push({ kind: `h${level}` as "h1" | "h2" | "h3", text: inline(heading[2]) });
      continue;
    }

    // A table is a row of cells with a row of dashes under it. Without the dashes it is prose.
    if (line.includes("|") && DIVIDER.test(lines[i + 1] ?? "")) {
      flush();
      const rows: string[][] = [cells(line).map(inline)];
      i++;
      while (i + 1 < lines.length && lines[i + 1].includes("|") && lines[i + 1].trim()) {
        rows.push(cells(lines[++i]).map(inline));
      }
      // Ragged rows make a spreadsheet that does not line up, so they are squared off here.
      const width = Math.max(...rows.map(r => r.length));
      out.push({ kind: "table", rows: rows.map(r => [...r, ...Array(width - r.length).fill("")]), text: rows[0].join(" | ") });
      continue;
    }

    const bullet = /^([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) { flush(); out.push({ kind: "li", text: inline(bullet[2]) }); continue; }

    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) { flush(); out.push({ kind: "quote", text: inline(quote[1]) }); continue; }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flush(); continue; }

    para.push(inline(line));
  }
  flush();
  return out;
}

/** The tables among the blocks, each with the heading that came before it for a sheet name. */
export function tablesFrom(blocks: DocBlock[]): { name: string; rows: string[][] }[] {
  const out: { name: string; rows: string[][] }[] = [];
  let heading = "";
  for (const b of blocks) {
    if (b.kind === "h1" || b.kind === "h2" || b.kind === "h3") heading = b.text;
    else if (b.kind === "table" && b.rows.length) {
      out.push({ name: heading || `Table ${out.length + 1}`, rows: b.rows });
      heading = "";
    }
  }
  return out;
}

/** Blocks back to Markdown, for the tool that asked for Markdown in the first place. */
export function toMarkdown(blocks: DocBlock[]): string {
  const out: string[] = [];
  for (const [i, b] of blocks.entries()) {
    // A list runs on with no blank lines inside it, but what follows it needs one.
    if (b.kind !== "li" && blocks[i - 1]?.kind === "li") out.push("");
    if (b.kind === "table") {
      const [head, ...rest] = b.rows;
      out.push(`| ${head.join(" | ")} |`, `|${head.map(() => " --- ").join("|")}|`,
        ...rest.map(r => `| ${r.join(" | ")} |`), "");
    } else if (b.kind === "li") out.push(`- ${b.text}`);
    else if (b.kind === "quote") out.push(`> ${b.text}`, "");
    else if (b.kind === "p") out.push(b.text, "");
    else out.push(`${"#".repeat(Number(b.kind[1]))} ${b.text}`, "");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
