# lib — the plan

A standalone library app, replacing Lumen's Library section. Built from Selah's Library (shelf,
reader, highlights, daily reading, stats, AI), with the additions Lumen's Library had on top of it
(EPUB, note export, free classics), on Cadence's architecture (static site, Drive + IndexedDB,
no server).

## Decisions

| | |
| --- | --- |
| **Repository** | `peteradepoju/lib`, published at `https://peteradepoju.github.io/lib/` |
| **Who it is for** | One person. No members, no lending, no due dates. |
| **Hosting** | GitHub Pages only. No Vercel, no Supabase, no server of any kind. |
| **Stack** | Vite + React 19 + React Router, Tailwind 4, TypeScript |
| **Storage** | A `Library` folder in the user's Google Drive; working copy in IndexedDB; field-level CRDT sync between devices (ported from Cadence) |
| **Sign-in** | Google Identity Services token flow, in the browser. No refresh token, no server. |
| **AI** | "Lima", the Library Assistant. The user's own Gemini key, called from the device. |
| **Look** | Cormorant Garamond + Jost, paper and ink, hairline borders, no heavy shadows |
| **Office conversions** | Fast JavaScript converters by default; LibreOffice-WASM as an opt-in per device (~300 MB, cached) for exact fidelity |

## The rooms

- **Catalogue** — the shelves, sections (user-named, nestable), search, Today's Reading
- **Reading Room** — the reader, plus a quiet full-screen mode
- **Lecture Room** — Lima teaches the day's reading, chapter by chapter, in turns, with Q&A
- **Print Room** — page range / chapter / highlights → a clean PDF
- **Scanning** — camera or file → OCR → a catalogued, readable item
- **Workshop** — the 32 PDF tools
- **Study** — read and edit Word, Excel, PowerPoint
- **Reserve Storage** — the Reserve shelf, and eviction of files from the device
- **Office** — admin and settings

## Lima

1. The open page: summarise, ask about it, explain a selection, write the daily teaser
2. Across the whole catalogue: "where did I read about X", answered from every book with book and
   page cited. Needs an on-device full-text index — extracted text per book in IndexedDB, an
   inverted index, keyword retrieval feeding the best passages to Gemini. Keyword rather than
   embeddings, so it builds offline and costs no API calls.
3. Whole book and chapter: summarise, build a contents list for books that lack one, outline
   arguments, compare two books
4. Recommend and acquire: what to read next from these shelves, what to get, find free editions

## Phases

| # | Phase | Delivers |
| --- | --- | --- |
| 1 | Foundation ✅ | SPA skeleton, Pages workflow, design system, Google sign-in, Drive client, IndexedDB, CRDT store, sync, the rooms as navigation |
| 2 | Catalogue ✅ | Books, sections, shelves, covers, PDF/EPUB import, the bookshelf |
| 3 | Reader + Reading Room ✅ | Both engines, highlights, bookmarks, in-book search, themes, read aloud |
| 4 | Daily reading + stats ✅ | The rotation, streak, heatmap, yearly goal |
| 5 | Lima ✅ | Key setup, page-level help, then the index and catalogue-wide search |
| 6 | Lecture Room ✅ | Needs 4 and 5 |
| 7 | Print Room, Scanning, Reserve Storage ✅ | |
| 8 | Office ✅ | Settings, import from Selah and Lumen, export, offline/PWA |
| 9 | Workshop ✅ (26 of 33; the rest are the Office conversions, which belong with the Study) | The 32 PDF tools |
| 10 | Study | Word, Excel, PowerPoint |

Each phase ends deployed and usable. The library is readable from phase 3.

## The 32 Workshop tools

Taken from iLovePDF's own list, nothing left out.

**Faithful in the browser** (`pdf-lib`, `pdf.js`, `qpdf`-WASM, `tesseract.js`, Gemini):
Merge · Split · Organize · Remove pages · Rotate · Crop · Add page numbers · Add watermark ·
JPG to PDF · PDF to JPG · Protect · Unlock · Sign · Redact · Compare · OCR · Scan to PDF ·
PDF to Markdown · AI Summarizer · Translate · PDF Forms · Edit PDF

**Close, with a stated limit:**

- **Compress** — re-encodes embedded images, drops duplicate objects, strips metadata. Not
  Ghostscript-grade.
- **Repair** — qpdf's recovery handles most damage, not all.
- **PDF to PDF/A** — embeds fonts and writes the right XMP metadata and flags. Not a guarantee of
  veraPDF-clean compliance.
- **HTML to PDF** — works on an HTML file, or a URL whose server allows cross-origin reads. Not
  "any URL".

**The six Office conversions** (PDF↔Word, PDF↔PowerPoint, PDF↔Excel) — the only place where having
no server costs real fidelity. Fast path: mammoth / SheetJS / a pptx renderer going in, and
`docx` / SheetJS / `pptxgenjs` coming out; recognisable, but fonts, complex tables, charts and
SmartArt drift, and reconstructing editable layout out of a PDF is guesswork. Exact path:
LibreOffice-WASM, opt-in per device.

## Office editing (the Study)

- **Excel** — SheetJS round-trips xlsx faithfully for data; HyperFormula for formulas. Charts and
  pivot tables display but are not editable.
- **Word** — read in, edit in TipTap, write back with `docx`. Tracked changes, comments and exotic
  section layouts do not survive the round trip; lib warns on open when a file contains them.
- **PowerPoint** — slides render, text/images/shapes editable, saves back. Animations, transitions,
  SmartArt and embedded media do not round-trip.

## Open questions

- **Free classics.** Lumen proxied Project Gutenberg through its own server. Whether Gutendex allows
  direct browser calls is unverified — `gutenberg.org` returns 503 to datacenter addresses, so it has
  to be tested from a real browser. If CORS refuses, the feature is dropped and adding your own EPUB
  stands in its place.

## Defaults taken

Existing Selah and Lumen books imported with highlights and progress · Lumen's Library left alone
until lib works, then removed in its own change · "Send a highlight to Selah's Saved" and "make a
task in Cadence" kept · reading reminders as Google Calendar events.
