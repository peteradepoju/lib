# lib

A library of your own. Shelves you arrange yourself, a real reader for PDFs and EPUBs, a librarian
called **Lima** who knows every book you have — and the rooms a physical library would give you:
somewhere quiet to read, somewhere to be taught, somewhere to print, scan and work on documents.

- **No server.** lib is plain files on GitHub Pages and runs entirely in your browser.
- **Your books, your Drive.** Everything lives on your device (so it works offline) and in a
  `Library` folder in your Google Drive. lib can only see the files it made.
- **Your AI.** Lima runs on your own Gemini key; calls go straight from your device to Google.

Live: https://peteradepoju.github.io/lib/

## The building

| Room | What it is |
| --- | --- |
| **Catalogue** | The shelves. Covers drawn from the book itself, progress on each, your own named and nestable sections, search |
| **Reading Room** | The reader: real pages, zoom, contents, thumbnails, search in the book, eight highlight colours with notes, bookmarks, read aloud, paper/sepia/night — and a quiet full-screen mode with nothing else on screen |
| **Lecture Room** | Lima teaches you the whole of the day's reading, a part at a time, with questions both ways — for when you missed a day or a book is heavy going |
| **Print Room** | A page range, a chapter, or your highlights → a clean PDF to print or keep |
| **Scanning** | Photograph a page or drop in a file; straightened, read with OCR, and filed as something you can read, highlight and search |
| **Workshop** | All 32 PDF tools: merge, split, organise, rotate, crop, number, watermark, compress, protect, unlock, repair, sign, redact, compare, OCR, forms, and conversion to and from Word, Excel, PowerPoint, JPG, Markdown and PDF/A |
| **Study** | Read and edit Word, Excel and PowerPoint, with a real formula engine for spreadsheets |
| **Reserve Storage** | Books you aren't reading stay in your Drive but come off this device to free space; opening one fetches it back |
| **Office** | Admin and settings: Google, Lima, reading, documents, storage, import and export |

Lima is reachable from every room.

## How sync works

Each device keeps its own file in `Library/sync/` in your Drive and reads the others. Only one device
ever writes a given file, so devices can't overwrite each other. Every field of every record carries a
timestamp (a hybrid logical clock), and merging keeps the newest value of each field — so marking a
book finished on your phone while renaming it on your laptop keeps both. Deletes are remembered, so
nothing deleted comes back from an older copy. See [src/lib/crdt.ts](src/lib/crdt.ts) and
[src/lib/sync.ts](src/lib/sync.ts).

Books themselves never travel through the sync file. They are uploaded once and then read from the
device, which is also what makes them readable offline.

## Where it is

Phases 1 to 3 are done, which means you can read in here.

The building stands, your Drive and this device are in step, the shelves hold books, and both
readers work: PDFs as real pages in a continuous scroll, and EPUBs set in proper columns with a
two-page spread on a wide screen. Highlight in eight colours with notes, bookmark, search inside a
book, follow its contents, switch between paper, sepia and night, have a page read aloud. Your place,
your marks and the time you spend are kept and travel between your devices.

Today's Reading ends where the reading ends. When Lima has read a book she also maps where it
divides — a chapter, a section, one step of an argument — and the day is built from whole parts of
it until it fills about the time you said you have. So a day stops at the end of something, never
half way through a thought, and the card tells you what today covers by name rather than by page
number. A day can hold several parts, and more than one book when one runs out. The same day shows
on every device. If a book has not been mapped yet, it falls back to a plain run of pages.

Then Lima asks about it. Once the day is read she puts three questions to you about what was in it,
answers what you say, and leaves you with the one thing worth carrying away. There is no score.

The Reading Room shows how it is going: your streak, the year's books against your goal, and an
eighteen-week map of the days you read.

Lima is in. She reads your books here on your device and remembers what is in them, so you can ask
where you read about something and get the book and page back. While you are reading she will sum up
the page, answer a question about it, or put a passage you selected into plainer words. Only the few
passages that bear on what you asked are ever sent to Google, on your own key.

The Lecture Room is open too. When you could not read the day's pages, Lima teaches them instead —
a part at a time, with a question at the end of each, and you can stop her to ask anything. Being
taught the reading counts as having done it.

The Print Room takes a few pages out of a book — the real pages, kept whole, or just the words off
them — and will set out everything you marked in it. Scanning photographs a page, has Lima read it,
and puts it on the shelves as something you can read, search and ask her about. Reserve Storage
shows what the library takes up here and lets a book go back to your Drive without leaving the shelf.

The Office is fitted out: Google, Lima's key, what this device is holding, installing lib as an app,
and taking the library out — a backup that merges rather than overwrites when you bring it back,
your highlights as Markdown, your catalogue as a spreadsheet. It works with no connection at all:
the shelves, your place, and any book already on the device.

The Workshop holds all thirty-two of iLovePDF's tools and one of its own, and every one of them
works: merging, splitting, extracting, removing, reordering, rotating, cropping, compressing,
repairing, PDF to JPG and back, PDF to Markdown, page numbers, watermarks, real password protection
and unlocking, signing, redaction that actually removes the words, editing, forms, comparison,
PDF/A, HTML to PDF, the six conversions to and from Word, Excel and PowerPoint, and — on your own
Gemini key — OCR, summaries and translation. Nothing leaves the device except what you ask Lima to
read. Scan to PDF is there too; it has a room of its own.

The Study opens, edits and saves .docx, .xlsx and .pptx, with a real formula engine for
spreadsheets. What a round trip cannot carry is said before you start, not discovered afterwards.

That is the whole of it. See [docs/PLAN.md](docs/PLAN.md) for how it was built.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173/lib/
```

```bash
npm test
```

```bash
npm run build      # dist/, ready for GitHub Pages
```

Without a Google client ID, lib runs in device-only mode and keeps everything in this browser.
To connect Google, see [SETUP.md](SETUP.md).
