import {
  ArrowDownWideNarrow, ArrowLeftRight, Combine, Crop, Droplet, FileCode2, FileImage, FileSpreadsheet,
  FileText, FileType2, Hash, Image, Languages, ListOrdered, Lock, LockOpen, Pencil, PenLine, Presentation,
  RotateCw, ScanText, Scissors, Shapes, SquareSplitVertical, Sparkles, Stamp, Trash2, Wrench,
} from "lucide-react";
import { named, ToolError, type Tool } from "./types";
import { load, pagesOf, picturesToPdf, renderPages, save, take, turn } from "./pdf-ops";
import { boxesForTerm, type Box } from "./draw";
import { compareAsMarkdown, comparePages } from "./compare";
import { LENGTHS } from "../office/deck";
import { applyMarks, frameOnPage, readFrame, readMarks } from "./marks";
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
      const { PDFDocument } = await import("@cantoo/pdf-lib");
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
      const { degrees: Degrees } = await import("@cantoo/pdf-lib");
      const doc = await load(files[0].blob, files[0].name);
      const chosen = new Set(pagesOf(doc, options.pages));
      const by = Number(options.degrees) || 90;
      doc.getPages().forEach((page, i) => { if (chosen.has(i)) page.setRotation(Degrees(turn(page, by))); });
      return { files: [{ name: named(files[0].name, "turned"), blob: await save(doc) }], message: `${chosen.size} pages turned.` };
    },
  },
  {
    id: "crop", name: "Crop PDF", group: "organise", icon: Crop, accepts: "pdf",
    blurb: "Open it and draw a frame around the part to keep.",
    limit: "Cropping hides what is outside the frame rather than deleting it; a determined reader can set it back. To be rid of something for good, use Redact.",
    options: [
      { id: "frame", label: "The part to keep", kind: "frame", value: "" },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options }) {
      const frame = readFrame(options.frame);
      if (!frame) throw new ToolError("Drag the frame around the part you want to keep.");
      if (frame.w > 0.999 && frame.h > 0.999) throw new ToolError("That frame is the whole page, so there is nothing to trim.");
      const doc = await load(files[0].blob, files[0].name);
      const chosen = new Set(pagesOf(doc, options.pages));
      let done = 0;
      doc.getPages().forEach((page, i) => {
        if (!chosen.has(i)) return;
        // The frame was drawn over the page as a reader sees it, which is its crop box, not its
        // media box: a page cropped once already starts somewhere other than the corner of the sheet.
        const view = page.getCropBox();
        const at = frameOnPage(frame, view, page.getRotation().angle);
        if (at.width <= 10 || at.height <= 10) throw new ToolError("That leaves too little of the page. Try a larger frame.");
        page.setCropBox(at.x, at.y, at.width, at.height);
        done++;
      });
      if (!done) throw new ToolError("That page range does not match any page of this document.");
      return { files: [{ name: named(files[0].name, "cropped"), blob: await save(doc) }], message: `${done} page${done === 1 ? "" : "s"} trimmed.` };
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
    limit: "A PDF knows where its words are, not what they mean. Guessing from type sizes gets headings roughly right and leaves paragraphs broken at every line of type. Lima reads the pages instead and gives back proper headings, lists, quotations and tables, with paragraphs joined up and hyphenated words mended. Lima is told to reproduce every word and never to summarise, and the pages are sent a few at a time so nothing is cut off by a length limit. It is still a reading of your document rather than a copy of it, so check anything that matters against the original. A scanned PDF has no words at all until OCR has read it.",
    options: [
      { id: "how", label: "How", kind: "select", value: "lima",
        choices: [["lima", "Lima works out the structure"], ["sizes", "guess from the type sizes"]] },
      { id: "as", label: "As", kind: "select", value: "md", choices: [["md", "Markdown"], ["txt", "plain text"]] },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options, progress, signal }) {
      if (options.how === "lima") {
        const blocks = await limaStructure(files[0], options.pages, false, progress, signal);
        if (!blocks.length) throw new ToolError("Lima could not make anything of this one. Try \u201cguess from the type sizes\u201d to get the words across as they are.");
        const { toMarkdown } = await import("../office/structure");
        const md = toMarkdown(blocks);
        const text = options.as === "md" ? md : md.replace(/^#+\s+|^[->]\s+/gm, "").replace(/^\|.*$/gm, l => l.replace(/\s*\|\s*/g, "\t").trim());
        const blob = new Blob([text], { type: options.as === "md" ? "text/markdown" : "text/plain" });
        const headings = blocks.filter(b => /^h[123]$/.test(b.kind)).length;
        const tables = blocks.filter(b => b.kind === "table").length;
        return {
          files: [{ name: named(files[0].name, "", options.as), blob }],
          message: `${headings} heading${headings === 1 ? "" : "s"}${tables ? `, ${tables} table${tables === 1 ? "" : "s"}` : ""}, ${text.split(/\s+/).filter(Boolean).length} words.`,
        };
      }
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
      const { StandardFonts, rgb } = await import("@cantoo/pdf-lib");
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
      const { StandardFonts, degrees, rgb } = await import("@cantoo/pdf-lib");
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

  // ── Secure ──────────────────────────────────────────────────────────────
  {
    id: "protect", name: "Protect PDF", group: "secure", icon: Lock, accepts: "pdf",
    blurb: "Lock a PDF with a password.",
    limit: "The lock is real AES encryption written into the file, done here on your device. Nobody else is given the password, which also means nobody can give it back to you if you forget it.",
    options: [
      { id: "password", label: "Password to open it", kind: "text", value: "", placeholder: "Choose a password" },
      { id: "owner", label: "A second password for changing it", kind: "text", value: "", placeholder: "Optional", hint: "Leave empty and the first one does both." },
    ],
    async run({ files, options }) {
      const password = options.password.trim();
      if (password.length < 4) throw new ToolError("Choose a password of at least four characters.");
      const doc = await load(files[0].blob, files[0].name);
      doc.encrypt({ userPassword: password, ownerPassword: options.owner.trim() || password });
      return {
        files: [{ name: named(files[0].name, "locked"), blob: await save(doc) }],
        message: "Locked. It will ask for that password before it opens — here, and anywhere else.",
      };
    },
  },
  {
    id: "unlock", name: "Unlock PDF", group: "secure", icon: LockOpen, accepts: "pdf",
    blurb: "Take the password off one you can already open.",
    limit: "You have to know the password. This takes a lock off a document that is yours, it does not get past one that is not.",
    options: [{ id: "password", label: "Its password", kind: "text", value: "", placeholder: "The password it asks for" }],
    async run({ files, options }) {
      const { PDFDocument } = await import("@cantoo/pdf-lib");
      let doc;
      try {
        doc = await PDFDocument.load(await files[0].blob.arrayBuffer(), { password: options.password.trim() });
      } catch {
        throw new ToolError(options.password.trim()
          ? "That password was not accepted. Check it and try again."
          : "This one needs its password. Type it above.");
      }
      const out = await take(doc, doc.getPageIndices());
      return { files: [{ name: named(files[0].name, "unlocked"), blob: await save(out) }], message: "Unlocked. It opens with no password now." };
    },
  },
  {
    id: "sign", name: "Sign PDF", group: "secure", icon: PenLine, accepts: "pdf",
    blurb: "Open it and put your signature where it belongs.",
    limit: "A signature you can see, as a pen on paper leaves. It is not a cryptographic signature, so it proves nothing about who put it there — which is also true of most signatures on most documents.",
    options: [
      // Only a signature or a picture: a signing page is not the place for a highlighter.
      { id: "marks", label: "The document", kind: "place", value: "", choices: [["image", "Signature"]] },
    ],
    async run({ files, options }) {
      const marks = readMarks(options.marks);
      if (!marks.length) throw new ToolError("Sign, then put the signature on the page where you want it.");
      const doc = await load(files[0].blob, files[0].name);
      const drawn = await applyMarks(doc, marks);
      const pages = new Set(marks.map(m => m.page)).size;
      return {
        files: [{ name: named(files[0].name, "signed"), blob: await save(doc) }],
        message: `Signed on ${pages} page${pages === 1 ? "" : "s"}${drawn === marks.length ? "" : ` (${marks.length - drawn} mark${marks.length - drawn === 1 ? "" : "s"} fell outside the document and were left off)`}.`,
      };
    },
  },
  {
    id: "redact", name: "Redact PDF", group: "secure", icon: Droplet, accepts: "pdf",
    blurb: "Take words out for good, not just cover them over.",
    limit: "The pages that held the words are drawn afresh as pictures with the words gone, so nothing is left underneath to be copied out or found by searching. That means those pages stop being selectable text — which is the price of actually removing something.",
    options: [
      { id: "terms", label: "Words to take out", kind: "text", value: "", placeholder: "a name, an address, a number",
        hint: "Separate several with commas. Upper and lower case are treated the same. Or leave this empty and draw over what should go." },
      // Only blocks: a highlight that can be seen through is the opposite of redaction.
      { id: "marks", label: "…or draw over it yourself", kind: "place", value: "", choices: [["box", "Block out"]] },
    ],
    async run({ files, options, progress }) {
      const terms = options.terms.split(",").map(t => t.trim()).filter(Boolean);
      const drawn = readMarks(options.marks).filter(m => m.kind === "box");
      if (!terms.length && !drawn.length) throw new ToolError("Type a word to take out, or draw over what should go.");
      const { openPdf } = await import("../books/pdf");
      const { pdf, close } = await openPdf(await files[0].blob.arrayBuffer());
      let boxes: Box[] = [];
      try {
        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n);
          const content = await page.getTextContent();
          const height = page.getViewport({ scale: 1 }).height;
          for (const term of terms) boxes.push(...boxesForTerm(content.items as never[], height, term, n));
          progress(n, pdf.numPages, "looking");
        }
      } finally { void close(); }
      if (terms.length && !boxes.length && !drawn.length) {
        throw new ToolError("None of those words are in this document. A scanned page has no words to find until Lima has read it — or you can draw over what should go.");
      }

      // Cover them, then draw those pages again as pictures so nothing survives underneath.
      const { rgb } = await import("@cantoo/pdf-lib");
      const doc = await load(files[0].blob, files[0].name);
      // Anything drawn by hand is covered the same way, and its page redrawn with the rest. The
      // colour is yours: a redaction is black by default, but what is underneath goes either way,
      // because the page is redrawn as a picture afterwards.
      await applyMarks(doc, drawn);
      const touched = [...new Set([...boxes.map(b => b.page), ...drawn.map(m => m.page)])].sort((a, b) => a - b);
      const all = doc.getPages();
      for (const box of boxes) {
        const page = all[box.page - 1];
        if (page) page.drawRectangle({ x: box.x, y: box.y, width: box.width, height: box.height, color: rgb(0, 0, 0) });
      }
      const covered = await save(doc);
      const pictures = await renderPages(covered, { width: 1700, quality: 0.9, pages: touched },
        (done, total) => progress(done, total, "redrawing"));

      const flattened = await load(covered, files[0].name);
      const { PDFDocument } = await import("@cantoo/pdf-lib");
      const out = await PDFDocument.create();
      for (let i = 0; i < flattened.getPageCount(); i++) {
        const picture = pictures.find(p => p.page === i + 1);
        if (picture) {
          const image = await out.embedJpg(new Uint8Array(await picture.blob.arrayBuffer()));
          const page = out.addPage([image.width, image.height]);
          page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
        } else {
          const [copied] = await out.copyPages(flattened, [i]);
          out.addPage(copied);
        }
      }
      return {
        files: [{ name: named(files[0].name, "redacted"), blob: await save(out) }],
        message: `${boxes.length ? `${boxes.length} found and taken out` : ""}${boxes.length && drawn.length ? ", " : ""}${drawn.length ? `${drawn.length} drawn over` : ""}, across ${touched.length} page${touched.length === 1 ? "" : "s"}.`,
      };
    },
  },

  // ── Edit ────────────────────────────────────────────────────────────────
  {
    id: "edit-pdf", name: "Edit PDF", group: "edit", icon: Pencil, accepts: "pdf",
    blurb: "Open it and put words, pictures, highlights or blocks anywhere you like.",
    limit: "This adds to a page. Changing words that are already there is not something a PDF allows — the Study's PDF to Word is the way round that. Marks go on top, so the text underneath is still there; to take words out for good, use Redact.",
    options: [
      { id: "marks", label: "The document", kind: "place", value: "" },
    ],
    async run({ files, options }) {
      const marks = readMarks(options.marks);
      if (!marks.length) throw new ToolError("Open the document and put something on it first.");
      const doc = await load(files[0].blob, files[0].name);
      const drawn = await applyMarks(doc, marks);
      if (!drawn) throw new ToolError("None of those marks landed on a page of this document.");
      const pages = new Set(marks.map(m => m.page)).size;
      return {
        files: [{ name: named(files[0].name, "edited"), blob: await save(doc) }],
        message: `${drawn} mark${drawn === 1 ? "" : "s"} on ${pages} page${pages === 1 ? "" : "s"}.`,
      };
    },
  },
  {
    id: "forms", name: "PDF Forms", group: "edit", icon: Shapes, accepts: "pdf",
    blurb: "Fill a form in, and fix the answers in place.",
    limit: "Forms built the modern way (AcroForm) can be read and filled. The older XFA kind, which a few government forms still use, cannot be.",
    options: [
      { id: "fields", label: "The form", kind: "form", value: "" },
      { id: "flatten", label: "Fix the answers in place", kind: "toggle", value: "on",
        hint: "On, the answers become part of the page and cannot be changed. Off, it stays a form." },
    ],
    async run({ files, options }) {
      const doc = await load(files[0].blob, files[0].name);
      const form = doc.getForm();
      const fields = form.getFields();
      if (!fields.length) throw new ToolError("There is no form in this document. If it is an older XFA form, lib cannot read it.");
      // instanceof, not constructor.name: a minified build renames every class, and the names
      // would stop matching the moment this left development.
      const { PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFTextField } = await import("@cantoo/pdf-lib");
      let answers: Record<string, string> = {};
      try { answers = JSON.parse(options.fields || "{}"); } catch { answers = {}; }
      let filled = 0;
      for (const field of fields) {
        const value = answers[field.getName()];
        if (value === undefined || value === "") continue;
        try {
          if (field instanceof PDFTextField) { field.setText(value); filled++; }
          else if (field instanceof PDFCheckBox) { if (value === "on") field.check(); else field.uncheck(); filled++; }
          else if (field instanceof PDFDropdown) { field.select(value); filled++; }
          else if (field instanceof PDFRadioGroup) { field.select(value); filled++; }
        } catch { /* a field that will not take that answer is left as it was */ }
      }
      if (options.flatten === "on") form.flatten();
      return {
        files: [{ name: named(files[0].name, options.flatten === "on" ? "filled in" : "filled"), blob: await save(doc) }],
        message: `${filled} of ${fields.length} fields filled${options.flatten === "on" ? ", and fixed in place" : ""}.`,
      };
    },
  },
  {
    id: "compare", name: "Compare PDF", group: "edit", icon: ArrowLeftRight, accepts: "pdfs", many: true,
    blurb: "What changed between two versions.",
    limit: "Words, not layout: this compares what the two documents say, not how they look. A scanned page has no words to compare until Lima has read it.",
    async run({ files, progress }) {
      if (files.length !== 2) throw new ToolError("Choose exactly two PDFs: the older one first.");
      const { openPdf, pageText } = await import("../books/pdf");
      const read = async (blob: Blob, which: number) => {
        const { pdf, close } = await openPdf(await blob.arrayBuffer());
        try {
          const pages: string[] = [];
          for (let n = 1; n <= pdf.numPages; n++) {
            pages.push(await pageText(pdf, n));
            progress(n, pdf.numPages, which === 0 ? "reading the first" : "reading the second");
          }
          return pages;
        } finally { void close(); }
      };
      const before = await read(files[0].blob, 0);
      const after = await read(files[1].blob, 1);
      const result = comparePages(before, after);
      const markdown = compareAsMarkdown(result, [files[0].name, files[1].name]);
      return {
        files: [{ name: "What changed.md", blob: new Blob([markdown], { type: "text/markdown" }) }],
        message: result.pages.length
          ? `${result.added} words added, ${result.removed} removed, across ${result.pages.length} page${result.pages.length === 1 ? "" : "s"}.`
          : "The two say the same thing.",
      };
    },
  },

  // ── Convert ─────────────────────────────────────────────────────────────
  {
    id: "pdf-to-pdfa", name: "PDF to PDF/A", group: "convert", icon: FileType2, accepts: "pdf",
    blurb: "The form of PDF meant for keeping.",
    limit: "This writes the metadata and the colour marker PDF/A asks for, and embeds the fonts it can. It cannot promise a validator will pass it — a document whose own fonts are missing cannot be made conformant by anything that does not have them either. Treat it as PDF/A-flavoured rather than certified.",
    options: [
      { id: "level", label: "Flavour", kind: "select", value: "2b", choices: [["1b", "PDF/A-1b"], ["2b", "PDF/A-2b"], ["3b", "PDF/A-3b"]] },
      { id: "title", label: "Title", kind: "text", value: "", placeholder: "Left as it is if empty" },
    ],
    async run({ files, options }) {
      const doc = await load(files[0].blob, files[0].name);
      const title = options.title.trim() || doc.getTitle() || files[0].name.replace(/\.pdf$/i, "");
      doc.setTitle(title);
      doc.setCreationDate(doc.getCreationDate() ?? new Date());
      doc.setModificationDate(new Date());
      const part = options.level[0];
      const conformance = options.level[1].toUpperCase();
      const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>${part}</pdfaid:part>
   <pdfaid:conformance>${conformance}</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title.replace(/[<>&]/g, "")}</rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
      const { PDFName, PDFRawStream } = await import("@cantoo/pdf-lib");
      const stream = PDFRawStream.of(
        doc.context.obj({ Type: "Metadata", Subtype: "XML", Length: xmp.length }),
        new TextEncoder().encode(xmp),
      );
      doc.catalog.set(PDFName.of("Metadata"), doc.context.register(stream));
      return {
        files: [{ name: named(files[0].name, `PDF-A-${options.level}`), blob: await save(doc) }],
        message: `Marked as PDF/A-${options.level}. Check it with a validator before trusting it to an archive.`,
      };
    },
  },
  {
    id: "html-to-pdf", name: "HTML to PDF", group: "convert", icon: FileCode2, accepts: "html",
    blurb: "A web page, as it looks, into a PDF.",
    limit: "An HTML file you have, laid out by your own browser and sent to its print window — where “Save as PDF” gives you the file. A page still on the internet cannot be fetched from here unless its server allows it, which most do not.",
    options: [],
    async run({ files }) {
      const html = await files[0].blob.text();
      if (!html.trim()) throw new ToolError("That file has nothing in it.");
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-same-origin allow-modals");
      frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff;z-index:60";
      document.body.append(frame);
      const doc = frame.contentDocument!;
      doc.open();
      // Scripts are stripped: this is somebody else's file, and it is only here to be looked at.
      doc.write(html.replace(/<script[\s\S]*?<\/script>/gi, ""));
      doc.close();
      await new Promise(r => setTimeout(r, 400));
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      await new Promise(r => setTimeout(r, 800));
      frame.remove();
      return { files: [], message: "Sent to your browser's print window. Choose “Save as PDF” there to keep it as a file." };
    },
  },

  // ── With Lima ───────────────────────────────────────────────────────────
  {
    id: "ocr", name: "OCR PDF", group: "lima", icon: ScanText, accepts: "pdf",
    blurb: "Read the words off a scanned PDF.",
    limit: "Each page is drawn as a picture and shown to Lima, on your own key. The words come back as a file beside the PDF; the PDF itself is unchanged, because putting an invisible layer of text behind a scan is a poor bargain when the reading can be wrong.",
    options: [{ id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT }],
    async run({ files, options, progress, signal }) {
      const { readPage } = await import("../scan");
      const doc = await load(files[0].blob, files[0].name);
      const chosen = pagesOf(doc, options.pages).map(i => i + 1);
      const pictures = await renderPages(files[0].blob, { width: 1700, quality: 0.9, pages: chosen },
        (done, total) => progress(done, total, "drawing the pages"));
      const parts: string[] = [];
      for (const [i, picture] of pictures.entries()) {
        progress(i + 1, pictures.length, `reading page ${picture.page}`);
        const text = await readPage(picture.blob, signal);
        parts.push(`[page ${picture.page}]\n${text || "(nothing readable on this page)"}`);
      }
      const all = parts.join("\n\n");
      return {
        files: [{ name: named(files[0].name, "read", "txt"), blob: new Blob([all], { type: "text/plain" }) }],
        message: `${pictures.length} page${pictures.length === 1 ? "" : "s"} read.`,
      };
    },
  },
  {
    id: "summarise", name: "AI Summarizer", group: "lima", icon: Sparkles, accepts: "pdf",
    blurb: "What a document says, in a few lines.",
    limit: "Lima reads the words in the document, not a picture of them. A scan needs OCR first.",
    options: [
      { id: "how", label: "How much", kind: "select", value: "short",
        choices: [["short", "a few lines"], ["full", "a page, section by section"]] },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options, progress, signal }) {
      const { ask } = await import("../gemini");
      const { openPdf, pageText } = await import("../books/pdf");
      const doc = await load(files[0].blob, files[0].name);
      const chosen = pagesOf(doc, options.pages).map(i => i + 1);
      const { pdf, close } = await openPdf(await files[0].blob.arrayBuffer());
      let text = "";
      try {
        for (const [i, n] of chosen.entries()) {
          text += (await pageText(pdf, n)) + "\n\n";
          progress(i + 1, chosen.length, "reading");
          if (text.length > 60_000) break;
        }
      } finally { void close(); }
      if (text.trim().length < 50) throw new ToolError("There are no words in this document to sum up. If it is a scan, use OCR first.");
      const answer = await ask(
        `This is ${files[0].name}.\n\n${text.slice(0, 60_000)}\n\n` +
        (options.how === "full"
          ? "Sum it up section by section, a short paragraph each, then a line on what it is for."
          : "Sum it up in four or five sentences: what it is, what it says, and what it is for."),
        { system: "You are Lima, a library assistant. Work only from the document given. Say plainly when it does not say something. No preamble.", signal, maxTokens: 1600 },
      );
      return {
        files: [{ name: named(files[0].name, "summary", "md"), blob: new Blob([answer], { type: "text/markdown" }) }],
        message: answer.split(/\s+/).length + " words.",
      };
    },
  },
  {
    id: "translate", name: "Translate PDF", group: "lima", icon: Languages, accepts: "pdf",
    blurb: "A document in another language.",
    limit: "The words come back translated, as a document of their own. They are not put back onto the original pages: a translation is rarely the same length as what it came from, and forcing it into the old layout breaks the layout.",
    options: [
      { id: "into", label: "Into", kind: "text", value: "French", placeholder: "French, Yoruba, Mandarin…" },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options, progress, signal }) {
      const into = options.into.trim();
      if (!into) throw new ToolError("Say which language to put it into.");
      const { ask } = await import("../gemini");
      const { openPdf, pageText } = await import("../books/pdf");
      const doc = await load(files[0].blob, files[0].name);
      const chosen = pagesOf(doc, options.pages).map(i => i + 1);
      const { pdf, close } = await openPdf(await files[0].blob.arrayBuffer());
      const out: string[] = [];
      try {
        for (const [i, n] of chosen.entries()) {
          const text = (await pageText(pdf, n)).trim();
          progress(i + 1, chosen.length, `page ${n}`);
          if (!text) continue;
          const done = await ask(
            `Put this into ${into}. Give back the translation and nothing else — no notes, no preamble, no explanation. Keep the paragraph breaks.\n\n${text.slice(0, 12_000)}`,
            { system: "You translate faithfully and plainly, keeping the register of the original.", signal, maxTokens: 3000 },
          );
          out.push(`[page ${n}]\n${done.trim()}`);
        }
      } finally { void close(); }
      if (!out.length) throw new ToolError("There are no words in those pages to translate. If it is a scan, use OCR first.");
      return {
        files: [{ name: named(files[0].name, into, "txt"), blob: new Blob([out.join("\n\n")], { type: "text/plain" }) }],
        message: `${out.length} page${out.length === 1 ? "" : "s"} put into ${into}.`,
      };
    },
  },

  // ── The Office formats ──────────────────────────────────────────────────
  {
    id: "pdf-to-word", name: "PDF to Word", group: "convert", icon: FileText, accepts: "pdf",
    blurb: "A PDF as a .docx you can edit.",
    limit: "A PDF records where ink went, not what it meant. Left to itself the shape has to be guessed at \u2014 short lines taken for headings, a paragraph broken wherever the type broke. Lima reads the pages and says what each piece was, which gives you real headings, lists, tables and joined-up paragraphs. Lima is told to reproduce every word and never to summarise, and the pages are sent a few at a time so nothing is cut off by a length limit. It is still a reading of your document rather than a copy of it, so check anything that matters against the original. Styling does not survive either way, and a scan has no words until OCR has read it.",
    options: [
      { id: "how", label: "How", kind: "select", value: "lima",
        choices: [["lima", "Lima works out the structure"], ["plain", "paragraphs only, no reading"]] },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options, progress, signal }) {
      if (options.how === "plain") {
        progress(0, 1, "reading the pages");
        const { pdfToDocx } = await import("../office/convert");
        const blob = await pdfToDocx(files[0].blob, files[0].name, options.pages);
        progress(1, 1);
        return { files: [{ name: named(files[0].name, "as a document", "docx"), blob }], message: `${size(blob.size)}. Open it in the Study to go on with it.` };
      }
      const blocks = await limaStructure(files[0], options.pages, false, progress, signal);
      if (!blocks.length) throw new ToolError("Lima could not make anything of this one. Try \u201cparagraphs only\u201d to get the words across as they are.");
      const { writeDocx } = await import("../office/docx");
      const blob = await writeDocx(blocks, files[0].name);
      const tables = blocks.filter(b => b.kind === "table").length;
      const headings = blocks.filter(b => /^h[123]$/.test(b.kind)).length;
      return {
        files: [{ name: named(files[0].name, "as a document", "docx"), blob }],
        message: `${headings} heading${headings === 1 ? "" : "s"}${tables ? `, ${tables} table${tables === 1 ? "" : "s"}` : ""}, ${blocks.length} blocks. ${size(blob.size)}. Open it in the Study to go on with it.`,
      };
    },
  },
  {
    id: "word-to-pdf", name: "Word to PDF", group: "convert", icon: FileText, accepts: "office",
    blurb: "A .docx as a PDF.",
    limit: "The words, the headings, the lists and the quotes are laid out afresh in Times. The document's own fonts, its page setup, its headers and footers are not carried over — doing that properly needs the whole of Word, and this has a browser.",
    async run({ files, progress }) {
      progress(0, 1, "reading the document");
      const { docxToPdf } = await import("../office/convert");
      const blob = await docxToPdf(files[0].blob, files[0].name);
      progress(1, 1);
      return { files: [{ name: named(files[0].name, "as a PDF"), blob }], message: size(blob.size) + "." };
    },
  },
  {
    id: "pdf-to-excel", name: "PDF to Excel", group: "convert", icon: FileSpreadsheet, accepts: "pdf",
    blurb: "The tables out of a PDF, into a spreadsheet.",
    limit: "Splitting on the gaps only finds a table that was laid out with spacing; one drawn with ruled lines comes apart badly, and every other line of the page becomes a row whether it belongs in the table or not. Lima instead finds the tables and gives back only those, one sheet each, with figures as figures you can sum. Lima is told to reproduce every word and never to summarise, and the pages are sent a few at a time so nothing is cut off by a length limit. It is still a reading of your document rather than a copy of it, so check anything that matters against the original.",
    options: [
      { id: "how", label: "How", kind: "select", value: "lima",
        choices: [["lima", "Lima finds the tables"], ["gaps", "split on the gaps, no reading"]] },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options, progress, signal }) {
      if (options.how === "gaps") {
        progress(0, 1, "reading the pages");
        const { pdfToXlsx } = await import("../office/convert");
        const blob = await pdfToXlsx(files[0].blob, files[0].name, options.pages);
        progress(1, 1);
        return { files: [{ name: named(files[0].name, "as a spreadsheet", "xlsx"), blob }], message: `${size(blob.size)}. Open it in the Study to tidy it up.` };
      }
      const blocks = await limaStructure(files[0], options.pages, true, progress, signal);
      const { tablesFrom } = await import("../office/structure");
      const found = tablesFrom(blocks);
      if (!found.length) throw new ToolError("Lima found no tables in these pages. If you expected one, try \u201csplit on the gaps\u201d, which makes a sheet of every line whether it is a table or not.");
      const { writeXlsx } = await import("../office/xlsx");
      // A figure that arrives as text cannot be summed, which is most of why a table is wanted in a
      // spreadsheet at all. Currency marks, thousands separators and a trailing % are set aside to
      // see whether what is left is a number; a percentage is stored as the fraction it means.
      const asCell = (raw: string) => {
        const text = raw.trim();
        const bare = text.replace(/[\s,\u00a0]/g, "").replace(/^[\u00a3$\u20ac\u20a6]/, "");
        const negative = /^\((.+)\)$/.exec(bare);
        const body = negative ? negative[1] : bare;
        const percent = body.endsWith("%");
        const digits = percent ? body.slice(0, -1) : body;
        if (!/^[+-]?\d+(\.\d+)?$/.test(digits)) return { value: text };
        const n = Number(digits) * (percent ? 0.01 : 1) * (negative ? -1 : 1);
        return { value: String(n), number: true };
      };
      // Sheet names have to be unique, at most 31 characters, and free of the characters Excel
      // reserves; two tables under the same heading would otherwise make a file that will not open.
      const taken = new Set<string>();
      const blob = writeXlsx({
        sheets: found.map(({ name, rows }, i) => {
          let clean = (name.replace(/[\\/?*[\]:]/g, " ").trim() || `Table ${i + 1}`).slice(0, 31);
          while (taken.has(clean.toLowerCase())) clean = `${clean.slice(0, 28)} ${i + 1}`;
          taken.add(clean.toLowerCase());
          // The first row is the header, so it stays text even when it reads as a number.
          return { name: clean, rows: rows.map((r, k) => r.map(c => (k === 0 ? { value: c } : asCell(c)))) };
        }),
      });
      const cells = found.reduce((n, t) => n + t.rows.length, 0);
      return {
        files: [{ name: named(files[0].name, "as a spreadsheet", "xlsx"), blob }],
        message: `${found.length} table${found.length === 1 ? "" : "s"}, ${cells} rows. ${size(blob.size)}. Open it in the Study to tidy it up.`,
      };
    },
  },
  {
    id: "excel-to-pdf", name: "Excel to PDF", group: "convert", icon: FileSpreadsheet, accepts: "office",
    blurb: "A spreadsheet as a PDF.",
    limit: "The values, sheet by sheet, laid out as a readable page. Cell borders, colours and charts are not drawn.",
    async run({ files, progress }) {
      progress(0, 1, "reading the spreadsheet");
      const { xlsxToPdf } = await import("../office/convert");
      const blob = await xlsxToPdf(files[0].blob, files[0].name);
      progress(1, 1);
      return { files: [{ name: named(files[0].name, "as a PDF"), blob }], message: size(blob.size) + "." };
    },
  },
  {
    id: "pdf-to-powerpoint", name: "PDF to PowerPoint", group: "convert", icon: Presentation, accepts: "pdf",
    blurb: "A document as a talk.",
    limit: "Lima works only from the words in the document, so a scan needs OCR first, and pictures and layout do not come across. Read the deck before you give it: a summary is a reading of something, and this one was not done by you.",
    options: [
      { id: "how", label: "How", kind: "select", value: "lima",
        choices: [["lima", "Lima plans the talk"], ["pages", "a slide a page"]] },
      { id: "length", label: "How long", kind: "select", value: "standard", when: ["how", "lima"],
        choices: LENGTHS.map(([id, label]) => [id, label] as [string, string]) },
      { id: "audience", label: "Who it is for", kind: "text", value: "", when: ["how", "lima"],
        placeholder: "a board, new engineers, a class…", hint: "Lima pitches the language and the detail for them. Leave it empty for a general audience." },
      { id: "pages", label: "Pages", kind: "pages", value: "", hint: PAGE_HINT },
    ],
    async run({ files, options, progress, signal }) {
      if (options.how === "pages") {
        progress(0, 1, "reading the pages");
        const { pdfToPptx } = await import("../office/convert");
        const blob = await pdfToPptx(files[0].blob, files[0].name, options.pages);
        progress(1, 1);
        return { files: [{ name: named(files[0].name, "as slides", "pptx"), blob }], message: `${size(blob.size)}. Open it in the Study to arrange it.` };
      }

      const { ask } = await import("../gemini");
      const { deckPrompt, parseDeck, DECK_VOICE } = await import("../office/deck");
      const { writePptx } = await import("../office/pptx");
      const { openPdf, pageText } = await import("../books/pdf");

      const doc = await load(files[0].blob, files[0].name);
      const chosen = pagesOf(doc, options.pages).map(i => i + 1);
      const { pdf, close } = await openPdf(await files[0].blob.arrayBuffer());
      let text = "";
      try {
        for (const [i, n] of chosen.entries()) {
          text += (await pageText(pdf, n)) + "\n\n";
          progress(i + 1, chosen.length, "reading");
          if (text.length > 60_000) break;
        }
      } finally { void close(); }
      if (text.trim().length < 200) {
        throw new ToolError("There are not enough words in this document to make a talk out of. If it is a scan, use OCR first.");
      }

      progress(0, 1, "planning the talk");
      const answer = await ask(
        deckPrompt(files[0].name, text.slice(0, 60_000), options.length as never, options.audience),
        { system: DECK_VOICE, signal, maxTokens: 6000 },
      );
      const { slides } = parseDeck(answer);
      // Two slides is a title and one point: whatever came back, it was not a talk.
      if (slides.length < 3) {
        throw new ToolError("Lima could not make a talk out of this one. Try again, or choose \u201ca slide a page\u201d to get the pages across as they are.");
      }
      progress(1, 1);

      const blob = writePptx({ slides });
      const spoken = slides.filter(s => s.notes?.trim()).length;
      return {
        files: [{ name: named(files[0].name, "as a talk", "pptx"), blob }],
        message: `${slides.length} slides${spoken ? `, ${spoken} with notes to speak from` : ""}. ${size(blob.size)}. Open it in the Study to arrange it.`,
      };
    },
  },
  {
    id: "powerpoint-to-pdf", name: "PowerPoint to PDF", group: "convert", icon: Presentation, accepts: "office",
    blurb: "Slides as a PDF.",
    limit: "A landscape page a slide, with its title and its words. Pictures, animations and the deck's own design are not drawn.",
    async run({ files, progress }) {
      progress(0, 1, "reading the deck");
      const { pptxToPdf } = await import("../office/convert");
      const blob = await pptxToPdf(files[0].blob, files[0].name);
      progress(1, 1);
      return { files: [{ name: named(files[0].name, "as a PDF"), blob }], message: size(blob.size) + "." };
    },
  },
  { id: "scan-to-pdf", name: "Scan to PDF", group: "convert", icon: ScanText, accepts: "images", many: true, blurb: "Photograph pages into a PDF.", soon: "Already built \u2014 it has a room of its own, under Scanning." },
];


/**
 * Lima reading a document's shape back out of it, a few pages at a time.
 *
 * Batched because a document is longer than one answer may be: asked for forty pages at once a
 * model runs out of room and quietly stops, and a conversion that loses the end of your document
 * without saying so is worse than one that never ran. Each batch is its own question, and the
 * answers are joined.
 */
async function limaStructure(
  file: { name: string; blob: Blob }, range: string, tablesOnly: boolean,
  progress: (done: number, total: number, label?: string) => void,
  signal?: AbortSignal,
) {
  const { ask } = await import("../gemini");
  const { BATCH, parseMarkdown, structurePrompt, STRUCTURE_VOICE } = await import("../office/structure");
  const { openPdf, pageText } = await import("../books/pdf");
  const doc = await load(file.blob, file.name);
  const chosen = pagesOf(doc, range).map(i => i + 1);
  if (!chosen.length) throw new ToolError("That page range does not match any page of this document.");

  const { pdf, close } = await openPdf(await file.blob.arrayBuffer());
  const batches: string[] = [];
  try {
    for (let i = 0; i < chosen.length; i += BATCH) {
      const group = chosen.slice(i, i + BATCH);
      let text = "";
      for (const n of group) text += `\n\n--- page ${n} ---\n` + (await pageText(pdf, n));
      if (text.trim().length > 40) batches.push(text);
      progress(Math.min(i + BATCH, chosen.length), chosen.length, "reading");
    }
  } finally { void close(); }
  if (!batches.length) throw new ToolError("There are no words in this document for Lima to read. If it is a scan, use OCR first.");

  const out: string[] = [];
  for (const [i, text] of batches.entries()) {
    progress(i, batches.length, batches.length > 1 ? `pages ${i * BATCH + 1}-${Math.min((i + 1) * BATCH, chosen.length)}` : "reading it properly");
    out.push(await ask(structurePrompt(file.name, text.slice(0, 40_000), tablesOnly),
      { system: STRUCTURE_VOICE, signal, maxTokens: 8000 }));
  }
  progress(batches.length, batches.length);
  return parseMarkdown(out.join("\n\n"));
}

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
