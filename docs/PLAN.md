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
| **Office conversions** | JavaScript converters in the browser. The LibreOffice-WASM opt-in was dropped: no npm package of it could be verified, and a ~300 MB download could not be tested honestly |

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
| 9 | Workshop ✅ | The 32 PDF tools |
| 10 | Study ✅ | Word, Excel, PowerPoint |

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

### Putting things on a page by hand

Sign, Edit PDF, Redact and Crop used to ask *where* with a dropdown or a number of millimetres:
bottom right, middling, the middle, trim 10mm from each edge.
That is a way of describing a placement to a program, not a way of placing anything. They now open
the document instead: the page is in front of you, and you tap where a mark goes, drag it, resize
it by its corner, and move it between pages.

A mark's position is kept as a fraction of the page it was dropped on, measured from the top-left
of what is on screen. That survives zooming, a different screen and a page that is not the same
size as its neighbours, and it is the only frame of reference a person actually has while dragging
something around. `lib/workshop/marks.ts` is the single place where that becomes a position in the
PDF's own co-ordinates — bottom-left origin, and a rotation the viewer applies before you ever see
the page. Its tests cover all four rotations, because the arithmetic is where this goes wrong.

The runner learnt two new option kinds, so a tool opts into a canvas by declaring one, the way every
other tool declares its settings. `place` is the mark canvas: Sign allows a signature only; Redact
allows black blocks only, and now works with nothing typed at all — draw over what should go; Edit
PDF allows text, pictures, highlights and blocks. `frame` is Crop's: one rectangle you drag by any
of its eight grips, with everything outside it dimmed, because asking someone to measure a page they
cannot see and trust the arithmetic was the same mistake in a different hat. Both draw the page
through one `usePageCanvas`, so a mark and a crop frame sit over exactly the same picture of it.

Crop also now measures from the page's **crop box** rather than its media box. That is what a viewer
renders and so what the frame was drawn over; a page cropped once already does not start at the
corner of the sheet, and the old code quietly assumed it did.

A picture is fitted inside the box it was placed in and centred, keeping its own proportions, which
is what the editor's `object-contain` does on screen. Filling the box instead stretched a signature
into a shape nobody ever drew — the first thing anyone noticed about the saved file, and the reason
`fitInside` exists rather than a line of arithmetic inside the drawing loop.

The corner-placement helpers in `draw.ts` went with the dropdowns.

### Files that real Office will open

The deck opened in LibreOffice, so I called it checked. PowerPoint refused it, saying only that it
could not read the file. That is worth writing down twice: a hand-written `.pptx` that passes a
well-formedness check, passes a content-types check, and opens in LibreOffice can still be refused
outright by the program it is actually for, and the error message tells you nothing.

LibreOffice is forgiving by design, and our own reader forgives its own mistakes, so neither could
find this. What could: python-pptx ships a genuine PowerPoint file and writes genuine ones, so a
deck built by it is a reference to compare against part by part. Three things were wrong.

A theme part may belong to one master only. The slide master and the notes master were both
pointing at `theme1.xml`; a real file has `theme2.xml` for the notes master, and LibreOffice had
been quietly writing one on save, which is why the sharing went unseen. That alone is fatal.

The notes master declared no placeholders, while the notes slides referred to `sldImg`, `body` and
`sldNum` — and at indices (`body idx="1"`, `sldNum idx="10"`) that a real file does not use. A
placeholder with nothing to inherit from is a placeholder PowerPoint cannot place. The master now
declares all three at the standard indices, with the standard notes-page geometry.

There was one empty layout for three kinds of slide, so every slide referred to placeholders its
layout did not have. There are now three layouts, one per kind, each declaring what its slides use;
slides also inherit the master's colours instead of overriding them with an identical map, and the
deck carries the `docProps` parts a reader expects.

The same question then had to be asked of the other hand-written writer. The spreadsheet was short
two things Excel insists on: a stylesheet must declare both reserved fills, index 0 `none` and
index 1 `gray125`, and a workbook with one fill is reported as corrupt; and the `Normal` cell style
every cell inherits was missing. The Word writer goes through the `docx` library and was fine.

The lesson is in the tests. 343 of them passed on a file PowerPoint would not open, because they
checked that the XML was well formed rather than that the package was coherent. The new ones check
what actually breaks: every relationship points at a part that exists, every `r:id` is declared
where it is used, no two masters share a theme, every placeholder a slide or notes slide uses is
declared in its layout or master at the same index. Each was confirmed to fail when the bug it
describes is put back. Every output is now reopened with python-pptx, openpyxl and python-docx with
warnings treated as errors, which is a check that does not forgive what we wrote.

### A document as a talk

PDF to PowerPoint was a slide a page: the document cut at the page breaks, with whatever happened
to be at the top of each page promoted to a heading. That is not a presentation, it is the document
again in a wider box.

Lima now plans the deck. It is given the words and asked for the argument: an opening, three to five
sections that each make one point, slides of at most five short bullets, and a closing. What a
speaker would actually say goes in the notes, in full sentences, which is where the document's own
prose belongs. You choose roughly how long and who it is for; "a slide a page" is still there for
when you want the pages as they are.

The writer grew to match: a centred title slide, section dividers in the accent colour, bullets with
real indent levels, and speaker notes as the separate parts a `.pptx` keeps them in — notes master,
notes slides, content types, and a relationship each way between a slide and its notes. Notes parts
are written only for slides that have notes.

### Giving a document its shape back

The same thought, carried through the rest of the conversions. A PDF records where ink went, not
what it meant, so PDF to Word, PDF to Excel and PDF to Markdown all had to guess: a heading was a
short line, a list was a line starting with a dash, a table was a row of words with gaps in it, and
a paragraph was whatever lay between two blank lines — except that a paragraph in a PDF is broken
once per line of type, often with a hyphen where a word was split.

Lima now reads the pages and says what each piece was. One prompt and one parser serve all three,
in `office/structure.ts`: Lima answers in Markdown, and the Markdown becomes headings, paragraphs,
lists, quotations and tables. PDF to Excel asks for the tables alone and gets one sheet each, named
from the heading above it, with figures stored as figures — a sum works on what arrives, while the
header row stays text.

The difference from the slide deck matters and is said plainly in each tool: a deck is a summary,
but a conversion is not. Lima is told to reproduce every word and never to shorten, the pages go in
batches of six so nothing is squeezed out by a length limit, and the limit text still says it is a
reading of your document rather than a copy, so check what matters. The parser also mends a word
split at a line end itself, since Lima is asked to and may not.

Tables then had to become something a document can hold, so `DocBlock` gained a table kind, the
Word writer draws it with a repeating header row, and the Study shows it as a table rather than as
one loose line per cell. That last part was a real bug found by walking the path rather than
trusting it: the conversion wrote a proper table, and reopening the result in the Study pulled it
apart again, because the reader swept up each cell's paragraph on its way past.

### Typing on the page

Words were placed on the page but edited in a field underneath it — and a page is often two
thousand pixels tall, so the field was off the bottom of the screen and clicking the words did
nothing. You now type where they sit: dropping text leaves you already typing, double-tapping opens
them again, Enter or Escape or touching the page elsewhere puts the pen down. The tool row moved
above the page for the same reason.

Typography is the three families every PDF reader is required to have — Helvetica, Times, Courier —
with bold, italic, alignment, eleven colours and a size in real points. Nothing is embedded, so the
file stays small and looks the same wherever it opens. The names that go into a file are the
specification's own spelling, not pdf-lib's enum keys, which look similar enough to pass a reading
and are different strings; Times is the odd one out twice (`Times-Roman` upright, and `Italic` where
the others are `Oblique`), so all twelve combinations are checked against the base-14 list in tests.

When you stop typing the box grows to hold the words, so the outline is the truth and the slack you
can see is the slack alignment will have.

### A tab left open across a publish

Most of lib arrives in pieces fetched only when first needed — the PDF machinery, qpdf, the
spreadsheet engine — and each piece is named after its contents, so a new build renames them all and
GitHub Pages stops serving the old names. A tab open across a publish therefore worked perfectly
until it reached for a piece it had not loaded yet, and then said *Failed to fetch dynamically
imported module*, which tells a reader nothing and reads like a broken file.

Two things were wrong. The service worker deleted the previous build's files the moment a new worker
activated, so the one copy that could have saved that page was thrown away; it now keeps one
generation back, and `caches.match` searches every cache it holds. And nothing recognised the
failure: `lib/stale.ts` does, the Workshop says it in words, and the update banner stops being a
polite offer and becomes *Load it again*, with no way to wave it off, because by then the page
genuinely cannot do what was asked.

**The six Office conversions** (PDF↔Word, PDF↔PowerPoint, PDF↔Excel) — the only place where having
no server costs real fidelity. Fast path: mammoth / SheetJS / a pptx renderer going in, and
`docx` / SheetJS / `pptxgenjs` coming out; recognisable, but fonts, complex tables, charts and
SmartArt drift, and reconstructing editable layout out of a PDF is guesswork. Exact path:
JavaScript, in the browser. See the note in the table above on LibreOffice-WASM.

## Office editing (the Study)

What was planned here is not quite what was built; this records what runs.

- **Excel** — reader and writer written here on `fflate`, not SheetJS: the build SheetJS publishes
  to npm is years behind and carries a known prototype-pollution hole, and these are files other
  people made. HyperFormula works out the formulas. Charts and pivot tables do not survive.
- **Word** — `mammoth` reads, a block editor edits, `docx` writes. Tracked changes, comments,
  footnotes and headers/footers do not survive the round trip, and lib says so before you start,
  not after you save. (TipTap was planned and not used; the block editor is smaller and enough.)
- **PowerPoint** — reader and writer written here as well, for the same reason: `pptxgenjs` pulls in
  a vulnerable `image-size`. Title and body text edit and save. Animations, transitions, SmartArt
  and embedded media do not round-trip.

## Open questions

- **Free classics.** Lumen proxied Project Gutenberg through its own server. Whether Gutendex allows
  direct browser calls is unverified — `gutenberg.org` returns 503 to datacenter addresses, so it has
  to be tested from a real browser. If CORS refuses, the feature is dropped and adding your own EPUB
  stands in its place.

## Defaults taken

Lumen's Library left alone until lib works, then removed in its own change · "Send a highlight to
Selah's Saved" and "make a task in Cadence" kept · reading reminders as Google Calendar events.

## Where a day ends

A day used to be a page count, which is the one thing a book knows nothing about. Now Lima maps
each book into parts when she reads it — from the book's own chapter names where it has them,
from her reading of it where it does not — and a day is built from whole parts until it fills the
time you have. Parts are never split: a part longer than the whole budget becomes the day on its
own, because splitting is the thing this exists to avoid. A day runs into a second book only when
the first has no parts left. An unmapped book still falls back to a run of pages, so the feature
degrades to the old behaviour rather than to nothing.

Two bugs worth recording, both found by tests rather than by use. The last part of every book was
being swallowed: a passage knows the page it begins on and not the one it ends on, so the final
chapter came out one page long, short enough to be folded into the chapter before it. And a book's
front matter had nowhere to go — a one-page title page has no previous part to join, so it now
joins the one after instead of becoming a reading day of its own.

## Still open

Three things were agreed and are not built. They are listed here rather than quietly dropped.

- **Importing Selah's and Lumen's books with their highlights and progress.** You add the files
  yourself and start from page one. Reading what another app wrote means reaching into its storage,
  and nothing was built to do it.
- **Free classics**, above: never attempted, and Gutendex could not be reached to settle the CORS
  question (522 from here, 503 from Gutenberg itself).
- **Removing Lumen's Library section.** lib works now, so this is due. It is a change to Lumen, not
  to lib.
