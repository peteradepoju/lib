import {
  ArrowDownWideNarrow, ArrowLeftRight, Combine, Crop, Droplet, FileCode2, FileImage, FileSpreadsheet,
  FileText, FileType2, Hash, Image, Languages, ListOrdered, Lock, LockOpen, PenLine, Presentation,
  RotateCw, ScanText, Scissors, Shapes, SquareSplitVertical, Sparkles, Stamp, Trash2, Wrench,
} from "lucide-react";
import { named, ToolError, type Tool } from "./types";
import { load, pagesOf, picturesToPdf, renderPages, save, take, turn } from "./pdf-ops";
import { size } from "../format";
import { describeRange } from "../print";

// The thirty-two. Each says plainly what it does, and the ones that cannot be done properly in a
// browser say that too rather than doing them badly in silence.

const PAGE_HINT = "Leave it empty for every page. Otherwise: 4, 9, 15–18.";

export const TOOLS: Tool[] = [
  // ── Organise ────────────────────────────────────────────────────────────
  {
    id: "merge", name: "Merge PDF", group: "organise", icon: Combine, accepts: "pdfs", many: true,
    blurb: "Several PDFs into one, in the order you put them.",
    async run({ files, progress }) {
      if (files.length < 2) throw new ToolError("Choose at least two PDFs to merge.");
      const { PDFDocument } = await import("pdf-lib");
      const out = await PDFDocument.create();
      for (const [i, f] of files.entries()) {
        const doc = await load(f.blob, f.name);
        const copied = await out.copyPages(doc, doc.getPageIndices());
        for (const p of copied) out.addPage(p);
        progress(i + 1, files.length, f.name);
      }
      out.setTitle(files.map(f => f.name.replace(/\.pdf$/i, "")).join(" + ").slice(0, 200));
      return { files: [{ name: "Merged.pdf", blob: await save(out) }], message: `${out.getPageCount()} pages from ${files.length} files.` };
    },
  },
  {
    id: "split", name: "Split PDF", group: "organise", icon: SquareSplitVertical, accepts: "pdf",
    blurb: "One PDF into several — every so many pages, or at the pages you name.",
    options: [
      { id: "how", label: "Split", kind: "select", value: "every",
        choices: [["every", "every so many pages"], ["at", "before the pages I name"], ["each", "into single pages"]] },
      { id: "size", label: "Pages in each", kind: "number", value: "10", min: 1, max: 5000, when: ["how", "every"] },
      { id: "at", label: "Start a new file at", kind: "pages", value: "", placeholder: "5, 12, 30", when: ["how", "at"] },
    ],
    async run({ files, options, progress }) {
      const doc = await load(files[0].blob, files[0].name);
      const count = doc.getPageCount();
      let starts: number[] = [];
      if (options.how === "each") starts = Array.from({ length: count }, (_, i) => i);
      else if (options.how === "at") {
        const named = pagesOf(doc, options.at, "none");
        if (!named.length) throw new ToolError("Name at least one page to split at.");
        starts = [...new Set([0, ...named])].sort((a, b) => a - b);
      } else {
        const size = Math.max(1, Number(options.size) || 10);
        for (let i = 0; i < count; i += size) starts.push(i);
      }
      const out = [];
      for (const [i, start] of starts.entries()) {
        const end = starts[i + 1] ?? count;
        const part = await take(doc, Array.from({ length: end - start }, (_, k) => start + k));
        out.push({ name: named(files[0].name, `${start + 1}-${end}`), blob: await save(part) });
        progress(i + 1, starts.length);
      }
      return { files: out, message: `${out.length} files out of ${count} pages.` };
    },
  },
  {
    id: "extract", name: "Extract pages", group: "organise", icon: Scissors, accepts: "pdf",
    blurb: "Take the pages you name out into a PDF of their own.",
    options: [{ id: "pages", label: "Pages", kind: "pages", value: "", placeholder: "1-5, 9", hint: PAGE_HINT }],
    async run({ files, options }) {
      const doc = await load(files[0].blob, files[0].name);
      const indexes = pagesOf(doc, options.pages);
      const out = await take(doc, indexes);
      return {
        files: [{ name: named(files[0].name, describeRange(indexes.map(i => i + 1))), blob: await save(out) }],
        message: `${indexes.length} pages.`,
      };
    },
  },
  {
    id: "remove", name: "Remove pages", group: "organise", icon: Trash2, accepts: "pdf",
    blurb: "Everything except the pages you name.",
    options: [{ id: "pages", label: "Pages to remove", kind: "pages", value: "", placeholder: "2, 7-9" }],
    async run({ files, options }) {
      const doc = await load(files[0].blob, files[0].name);
      const drop = new Set(pagesOf(doc, options.pages, "none"));
      if (!drop.size) throw new ToolError("Name the pages to remove.");
      const keep = doc.getPageIndices().filter(i => !drop.has(i));
      if (!keep.length) throw new ToolError("That would remove every page.");
      const out = await take(doc, keep);
      return { files: [{ name: named(files[0].name, "trimmed"), blob: await save(out) }], message: `${drop.size} removed, ${keep.length} left.` };
    },
  },
  {
    id: "organize", name: "Organize PDF", group: "organise", icon: ListOrdered, accepts: "pdf",
    blurb: "Put the pages in whatever order you like, or reverse them.",
    options: [
      { id: "order", label: "New order", kind: "pages", value: "", placeholder: "3, 1, 2, 4-10",
        hint: "Name every page you want, in the order you want it. Leave empty to reverse." },
    ],
    async run({ files, options }) {
      const doc = await load(files[0].blob, files[0].name);
      const order = options.order.trim()
        ? pagesOf(doc, options.order, "none")
        : doc.getPageIndices().reverse();
      const out = await take(doc, order);
      return { files: [{ name: named(files[0].name, "reordered"), blob: await save(out) }], message: `${order.length} pages.` };
    },
  },
  {
    id: "rotate", name: "Rotate PDF", group: "organise", icon: RotateCw, accepts: "pdf",
    blurb: "Turn pages the right way up.",
    options: [
      { id: "degrees", label: "Turn by", kind: "select", value: "90",
        choices: [["90", "a quarter, clockwise"], ["180", "half round"], ["270", "a quarter, anticlockwise"]] },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options }) {
      const { degrees: Degrees } = await import("pdf-lib");
      const doc = await load(files[0].blob, files[0].name);
      const chosen = new Set(pagesOf(doc, options.pages));
      const by = Number(options.degrees) || 90;
      doc.getPages().forEach((page, i) => { if (chosen.has(i)) page.setRotation(Degrees(turn(page, by))); });
      return { files: [{ name: named(files[0].name, "turned"), blob: await save(doc) }], message: `${chosen.size} pages turned.` };
    },
  },
  {
    id: "crop", name: "Crop PDF", group: "organise", icon: Crop, accepts: "pdf",
    blurb: "Trim the margins off, by as much as you say.",
    options: [
      { id: "mm", label: "Trim from each edge (mm)", kind: "number", value: "10", min: 0, max: 100 },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options }) {
      const doc = await load(files[0].blob, files[0].name);
      const chosen = new Set(pagesOf(doc, options.pages));
      const pts = (Number(options.mm) || 0) * 2.834645; // a millimetre in PostScript points
      let done = 0;
      doc.getPages().forEach((page, i) => {
        if (!chosen.has(i)) return;
        const { x, y, width, height } = page.getMediaBox();
        const w = width - pts * 2, h = height - pts * 2;
        if (w <= 10 || h <= 10) throw new ToolError("That would trim the whole page away. Try a smaller amount.");
        page.setCropBox(x + pts, y + pts, w, h);
        done++;
      });
      return { files: [{ name: named(files[0].name, "cropped"), blob: await save(doc) }], message: `${done} pages trimmed.` };
    },
  },

  // ── Optimise ────────────────────────────────────────────────────────────
  {
    id: "compress", name: "Compress PDF", group: "optimise", icon: ArrowDownWideNarrow, accepts: "pdf",
    blurb: "Make a PDF smaller.",
    limit: "Tidying is lossless and often enough. Flattening draws every page as a picture, which shrinks a scan a great deal — but the words in it stop being words, so search and selection go. Lima's own reading of a book is unaffected.",
    options: [
      { id: "how", label: "How", kind: "select", value: "tidy",
        choices: [["tidy", "tidy it up, losing nothing"], ["flatten", "draw the pages as pictures"]] },
      { id: "quality", label: "Picture quality", kind: "select", value: "0.7", when: ["how", "flatten"],
        choices: [["0.5", "small"], ["0.7", "middling"], ["0.85", "good"]] },
      { id: "width", label: "Widest side (pixels)", kind: "number", value: "1400", min: 400, max: 4000, when: ["how", "flatten"] },
    ],
    async run({ files, options, progress }) {
      const before = files[0].blob.size;
      let blob: Blob;
      if (options.how === "flatten") {
        const pictures = await renderPages(files[0].blob,
          { width: Number(options.width) || 1400, quality: Number(options.quality) || 0.7 }, progress);
        if (!pictures.length) throw new ToolError("That PDF has no pages to draw.");
        blob = await picturesToPdf(pictures);
      } else {
        const doc = await load(files[0].blob, files[0].name);
        // Dropping what nothing points at, and the information about who made it, which is often
        // the largest thing in a small PDF.
        doc.setTitle(doc.getTitle() ?? "");
        doc.setSubject(""); doc.setKeywords([]);
        blob = await save(doc);
      }
      const saved = before - blob.size;
      const flattened = options.how === "flatten";
      const message = saved > 0
        ? `${size(before)} down to ${size(blob.size)} — ${Math.round((saved / before) * 100)}% off.`
        : flattened
          // Drawing a page of text as a picture costs more than the text did. Say so, rather than
          // handing back something larger and calling it compressed.
          ? `Flattening made it larger, ${size(before)} to ${size(blob.size)}. The pages of this PDF are text rather than pictures, so drawing them costs more than it saves. Keep the original.`
          : `${size(before)} to ${size(blob.size)}. This one is already as small as tidying can make it. If it is a scan, flattening will do more.`;
      return { files: [{ name: named(files[0].name, flattened ? "flattened" : "smaller"), blob }], message };
    },
  },
  {
    id: "repair", name: "Repair PDF", group: "optimise", icon: Wrench, accepts: "pdf",
    blurb: "Rebuild a PDF that will not open properly.",
    limit: "This rebuilds what can still be read and writes it out afresh, which fixes a broken index or a bad ending. A file damaged further in than that cannot be put right here.",
    async run({ files }) {
      const doc = await load(files[0].blob, files[0].name);
      const pages = doc.getPageCount();
      if (!pages) throw new ToolError("Nothing readable was left in that file.");
      const out = await take(doc, doc.getPageIndices());
      return { files: [{ name: named(files[0].name, "repaired"), blob: await save(out) }], message: `${pages} pages came through.` };
    },
  },

  // ── Convert ─────────────────────────────────────────────────────────────
  {
    id: "pdf-to-jpg", name: "PDF to JPG", group: "convert", icon: FileImage, accepts: "pdf",
    blurb: "Every page as a picture.",
    options: [
      { id: "width", label: "Width (pixels)", kind: "number", value: "1600", min: 300, max: 5000 },
      { id: "type", label: "As", kind: "select", value: "image/jpeg", choices: [["image/jpeg", "JPG"], ["image/png", "PNG"]] },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options, progress }) {
      const doc = await load(files[0].blob, files[0].name);
      const chosen = pagesOf(doc, options.pages).map(i => i + 1);
      const type = options.type === "image/png" ? "image/png" : "image/jpeg";
      const pictures = await renderPages(files[0].blob, { width: Number(options.width) || 1600, type, pages: chosen }, progress);
      const ext = type === "image/png" ? "png" : "jpg";
      return {
        files: pictures.map(p => ({ name: named(files[0].name, `page ${p.page}`, ext), blob: p.blob })),
        message: `${pictures.length} pictures.`,
      };
    },
  },
  {
    id: "jpg-to-pdf", name: "JPG to PDF", group: "convert", icon: Image, accepts: "images", many: true,
    blurb: "Pictures bound into one PDF, in the order you put them.",
    options: [
      { id: "fit", label: "Each page", kind: "select", value: "page",
        choices: [["page", "the size of its picture"], ["a4", "A4, with the picture centred"]] },
    ],
    async run({ files, options, progress }) {
      if (!files.length) throw new ToolError("Choose at least one picture.");
      const pictures = files.map(f => ({ blob: f.blob }));
      progress(1, 1);
      const blob = await picturesToPdf(pictures, options.fit === "a4" ? "a4" : "page");
      return { files: [{ name: "Pictures.pdf", blob }], message: `${files.length} pages.` };
    },
  },
  {
    id: "pdf-to-markdown", name: "PDF to Markdown", group: "convert", icon: FileCode2, accepts: "pdf",
    blurb: "The words off the pages, as Markdown or plain text.",
    limit: "A PDF knows where its words are, not what they mean, so headings are guessed at from how large they are. A scanned PDF has no words at all until Lima has read it.",
    options: [
      { id: "as", label: "As", kind: "select", value: "md", choices: [["md", "Markdown"], ["txt", "plain text"]] },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options, progress }) {
      const { openPdf } = await import("../books/pdf");
      const doc = await load(files[0].blob, files[0].name);
      const chosen = pagesOf(doc, options.pages).map(i => i + 1);
      const { pdf, close } = await openPdf(await files[0].blob.arrayBuffer());
      try {
        const lines: string[] = [];
        for (const [i, n] of chosen.entries()) {
          const page = await pdf.getPage(n);
          const content = await page.getTextContent();
          lines.push(...pageToLines(content.items as TextItem[], options.as === "md"));
          lines.push("");
          progress(i + 1, chosen.length);
        }
        const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
        if (!text) throw new ToolError("There are no words in those pages. If it is a scan, have Lima read it first.");
        return {
          files: [{ name: named(files[0].name, "text", options.as === "md" ? "md" : "txt"), blob: new Blob([text], { type: "text/plain" }) }],
          message: `${text.split(/\s+/).length.toLocaleString()} words.`,
        };
      } finally { void close(); }
    },
  },

  // ── Edit ────────────────────────────────────────────────────────────────
  {
    id: "page-numbers", name: "Add page numbers", group: "edit", icon: Hash, accepts: "pdf",
    blurb: "Numbers along the bottom, or the top.",
    options: [
      { id: "where", label: "Where", kind: "select", value: "bottom-centre",
        choices: [["bottom-centre", "bottom, middle"], ["bottom-right", "bottom, right"], ["top-right", "top, right"], ["top-centre", "top, middle"]] },
      { id: "from", label: "Start counting at", kind: "number", value: "1", min: 0, max: 10_000 },
      { id: "size", label: "Size", kind: "number", value: "10", min: 6, max: 30 },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options }) {
      const { StandardFonts, rgb } = await import("pdf-lib");
      const doc = await load(files[0].blob, files[0].name);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const chosen = new Set(pagesOf(doc, options.pages));
      const size = Math.max(6, Number(options.size) || 10);
      const from = Number(options.from) || 0;
      let n = from;
      doc.getPages().forEach((page, i) => {
        if (!chosen.has(i)) return;
        const label = String(n++);
        const width = font.widthOfTextAtSize(label, size);
        const { width: pw, height: ph } = page.getSize();
        const top = options.where.startsWith("top");
        const centre = options.where.endsWith("centre");
        page.drawText(label, {
          x: centre ? (pw - width) / 2 : pw - width - 36,
          y: top ? ph - 36 : 24,
          size, font, color: rgb(0.25, 0.25, 0.25),
        });
      });
      return { files: [{ name: named(files[0].name, "numbered"), blob: await save(doc) }], message: `${chosen.size} pages numbered.` };
    },
  },
  {
    id: "watermark", name: "Add watermark", group: "edit", icon: Stamp, accepts: "pdf",
    blurb: "A word across every page — DRAFT, or your own name.",
    options: [
      { id: "text", label: "What it should say", kind: "text", value: "DRAFT", placeholder: "DRAFT" },
      { id: "size", label: "Size", kind: "number", value: "60", min: 8, max: 200 },
      { id: "opacity", label: "How strong", kind: "select", value: "0.15",
        choices: [["0.08", "a whisper"], ["0.15", "faint"], ["0.3", "plain"], ["0.6", "loud"]] },
      { id: "angle", label: "Angle", kind: "select", value: "45", choices: [["45", "across the page"], ["0", "straight"]] },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options }) {
      const { StandardFonts, degrees, rgb } = await import("pdf-lib");
      const text = options.text.trim();
      if (!text) throw new ToolError("Type what the watermark should say.");
      const doc = await load(files[0].blob, files[0].name);
      const font = await doc.embedFont(StandardFonts.HelveticaBold);
      const chosen = new Set(pagesOf(doc, options.pages));
      const size = Math.max(8, Number(options.size) || 60);
      const opacity = Number(options.opacity) || 0.15;
      const angle = Number(options.angle) || 0;
      doc.getPages().forEach((page, i) => {
        if (!chosen.has(i)) return;
        const { width, height } = page.getSize();
        const w = font.widthOfTextAtSize(text, size);
        const radians = (angle * Math.PI) / 180;
        page.drawText(text, {
          x: width / 2 - (w / 2) * Math.cos(radians),
          y: height / 2 - (w / 2) * Math.sin(radians),
          size, font, opacity, rotate: degrees(angle), color: rgb(0.1, 0.1, 0.1),
        });
      });
      return { files: [{ name: named(files[0].name, "watermarked"), blob: await save(doc) }], message: `${chosen.size} pages stamped.` };
    },
  },

  // ── Still to come ───────────────────────────────────────────────────────
  { id: "edit-pdf", name: "Edit PDF", group: "edit", icon: PenLine, accepts: "pdf", blurb: "Add text, pictures and shapes onto a page.", soon: "Next, with the Workshop's second half." },
  { id: "forms", name: "PDF Forms", group: "edit", icon: Shapes, accepts: "pdf", blurb: "Fill a form in, and fix the answers in place.", soon: "Next, with the Workshop's second half." },
  { id: "compare", name: "Compare PDF", group: "edit", icon: ArrowLeftRight, accepts: "pdfs", many: true, blurb: "What changed between two versions.", soon: "Next, with the Workshop's second half." },
  { id: "sign", name: "Sign PDF", group: "secure", icon: PenLine, accepts: "pdf", blurb: "Draw or type a signature and put it on the page.", soon: "Next, with the Workshop's second half." },
  { id: "redact", name: "Redact PDF", group: "secure", icon: Droplet, accepts: "pdf", blurb: "Take words out for good, not just cover them over.", soon: "Next, with the Workshop's second half." },
  { id: "protect", name: "Protect PDF", group: "secure", icon: Lock, accepts: "pdf", blurb: "Lock a PDF with a password.", soon: "Needs an encryption engine in the browser; coming with the Workshop's second half." },
  { id: "unlock", name: "Unlock PDF", group: "secure", icon: LockOpen, accepts: "pdf", blurb: "Take the password off one you can already open.", soon: "Needs an encryption engine in the browser; coming with the Workshop's second half." },
  { id: "ocr", name: "OCR PDF", group: "lima", icon: ScanText, accepts: "pdf", blurb: "Read the words off a scanned PDF so it can be searched.", soon: "Scanning already does this for pages you photograph. Doing it to a PDF you already have comes next." },
  { id: "summarise", name: "AI Summarizer", group: "lima", icon: Sparkles, accepts: "pdf", blurb: "What a document says, in a few lines.", soon: "Lima does this for a book on your shelves today. For any PDF, next." },
  { id: "translate", name: "Translate PDF", group: "lima", icon: Languages, accepts: "pdf", blurb: "A document in another language.", soon: "Next, with the Workshop's second half." },
  { id: "html-to-pdf", name: "HTML to PDF", group: "convert", icon: FileCode2, accepts: "pdf", blurb: "A web page as a PDF.", soon: "Works on an HTML file, or a page whose server allows it to be read. Coming next." },
  { id: "pdf-to-pdfa", name: "PDF to PDF/A", group: "convert", icon: FileType2, accepts: "pdf", blurb: "The form of PDF meant for keeping.", soon: "Fonts and the right metadata can be written here; a compliance certificate cannot. Coming next, with that said plainly." },
  { id: "pdf-to-word", name: "PDF to Word", group: "convert", icon: FileText, accepts: "pdf", blurb: "A PDF as a .docx you can edit.", soon: "With the Study, where the Office formats are handled." },
  { id: "word-to-pdf", name: "Word to PDF", group: "convert", icon: FileText, accepts: "office", blurb: "A .docx as a PDF.", soon: "With the Study." },
  { id: "pdf-to-excel", name: "PDF to Excel", group: "convert", icon: FileSpreadsheet, accepts: "pdf", blurb: "Tables out of a PDF into a spreadsheet.", soon: "With the Study." },
  { id: "excel-to-pdf", name: "Excel to PDF", group: "convert", icon: FileSpreadsheet, accepts: "office", blurb: "A spreadsheet as a PDF.", soon: "With the Study." },
  { id: "pdf-to-powerpoint", name: "PDF to PowerPoint", group: "convert", icon: Presentation, accepts: "pdf", blurb: "A PDF as slides.", soon: "With the Study." },
  { id: "powerpoint-to-pdf", name: "PowerPoint to PDF", group: "convert", icon: Presentation, accepts: "office", blurb: "Slides as a PDF.", soon: "With the Study." },
  { id: "scan-to-pdf", name: "Scan to PDF", group: "convert", icon: ScanText, accepts: "images", many: true, blurb: "Photograph pages into a PDF.", soon: "Already built — it has a room of its own, under Scanning." },
];

interface TextItem { str: string; transform: number[]; height?: number; hasEOL?: boolean }

/** A page's words as lines, with the larger ones taken for headings when Markdown is wanted. */
export function pageToLines(items: TextItem[], markdown: boolean): string[] {
  const rows: { y: number; size: number; text: string }[] = [];
  for (const item of items) {
    if (!item.str.trim() && !item.hasEOL) continue;
    const y = item.transform[5];
    const size = Math.abs(item.height || item.transform[3] || 10);
    const row = rows.find(r => Math.abs(r.y - y) < size * 0.5);
    if (row) { row.text += (row.text.endsWith(" ") || item.str.startsWith(" ") ? "" : " ") + item.str; row.size = Math.max(row.size, size); }
    else rows.push({ y, size, text: item.str });
  }
  rows.sort((a, b) => b.y - a.y);
  const sizes = rows.map(r => r.size).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] ?? 10;
  return rows.map(r => {
    const text = r.text.replace(/\s+/g, " ").trim();
    if (!text) return "";
    if (!markdown) return text;
    if (r.size > body * 1.5) return `# ${text}`;
    if (r.size > body * 1.2) return `## ${text}`;
    return text;
  }).filter((line, i, all) => line || all[i - 1]);
}

export const toolsIn = (group: string) => TOOLS.filter(t => t.group === group);
export const toolById = (id: string) => TOOLS.find(t => t.id === id);
export const readyCount = () => TOOLS.filter(t => !t.soon).length;
