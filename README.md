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
| **Lecture Room** | Lima teaches you the day's reading, chapter by chapter, in turns, with questions both ways — for when you missed a day or a book is heavy going |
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

Phases 1 and 2 are done. The building stands, your Drive and this device are in step, and the
shelves hold books: add a PDF or an EPUB (or drop one on the page), arrange them in sections you
name and nest yourself, move them between On the shelf, Reserve and Finished, rate them and say what
you thought. Covers are drawn from the book itself.

The reader is next, which is the point at which you can actually read in here. See
[docs/PLAN.md](docs/PLAN.md) for the whole plan and what each phase delivers.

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
