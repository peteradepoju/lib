// pdf.js needs three sets of files at runtime that are not part of the bundle: character maps for
// non-Latin text, the standard fonts for PDFs that don't embed theirs, and WASM decoders for
// JPEG 2000 and JBIG2 images (which scanned books use). They are copied into public/pdfjs so the
// built site serves them under its own base path.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "pdfjs-dist");
const to = join(root, "public", "pdfjs");

rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm"]) {
  cpSync(join(from, dir), join(to, dir), { recursive: true });
}
console.log("copy-pdfjs: cmaps, standard_fonts and wasm copied into public/pdfjs");
