import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { decodeEntities, epubPages, EpubError, lookFromCss, parseEpub, resolve, xhtmlBlocks } from "./epub";

// A real EPUB, built here, so the parser is tested against the format rather than a mock.

function makeEpub(over: Partial<{ title: string; author: string; css: string; bodyAttrs: string; chapters: string[]; nav: boolean }> = {}) {
  const title = over.title ?? "The Pilgrim's Progress";
  const author = over.author ?? "John Bunyan";
  const chapters = over.chapters ?? [
    "<h1>The First Stage</h1>" + `<p>${"As I walked through the wilderness of this world I lighted on a certain place where was a den. ".repeat(2)}</p><p>And I laid me down in that place to sleep, and as I slept I dreamed a dream.</p>`,
    "<h1>The Second Stage</h1>" + `<p>${"Now he had not run far from his own door when his wife and children perceiving it began to cry. ".repeat(2)}</p>`,
  ];
  const files: Record<string, Uint8Array> = {
    "mimetype": strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(`<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
    "OEBPS/content.opf": strToU8(`<?xml version="1.0"?>
<package><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>${title}</dc:title><dc:creator>${author}</dc:creator>
<meta name="cover" content="cov"/>
</metadata><manifest>
<item id="cov" href="cover.png" media-type="image/png"/>
<item id="css" href="style.css" media-type="text/css"/>
${over.nav === false ? "" : '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'}
${chapters.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join("")}
</manifest><spine>
${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join("")}
</spine></package>`),
    "OEBPS/style.css": strToU8(over.css ?? "body { background: #f4ecd8; color: #2b2b2b; }"),
    "OEBPS/cover.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    "OEBPS/nav.xhtml": strToU8(`<html><body><nav><ol>${chapters.map((_, i) => `<li><a href="c${i}.xhtml">Stage ${i + 1}</a></li>`).join("")}</ol></nav></body></html>`),
  };
  chapters.forEach((html, i) => {
    files[`OEBPS/c${i}.xhtml`] = strToU8(
      `<html><head><link rel="stylesheet" href="style.css"/></head><body ${over.bodyAttrs ?? ""}>${html}</body></html>`);
  });
  return zipSync(files);
}

describe("parseEpub", () => {
  it("reads the title, author, chapters and cover", () => {
    const b = parseEpub(makeEpub());
    expect(b.title).toBe("The Pilgrim's Progress");
    expect(b.author).toBe("John Bunyan");
    expect(b.chapters).toHaveLength(2);
    expect(b.cover?.type).toBe("image/png");
    expect(b.words).toBeGreaterThan(40);
  });

  it("takes chapter names from the table of contents, not the heading", () => {
    const b = parseEpub(makeEpub());
    expect(b.chapters.map(c => c.title)).toEqual(["Stage 1", "Stage 2"]);
    expect(b.chapters[0].heading).toBe("The First Stage");
  });

  it("falls back to the heading when there is no table of contents", () => {
    const b = parseEpub(makeEpub({ nav: false }));
    expect(b.chapters[0].title).toBe("The First Stage");
  });

  it("skips covers and title pages, which carry almost no text", () => {
    const b = parseEpub(makeEpub({ chapters: ["<p>Title page</p>", `<p>${"Real text that goes on for a while and is plainly a chapter. ".repeat(3)}</p>`] }));
    expect(b.chapters).toHaveLength(1);
  });

  it("refuses a file that is not an EPUB", () => {
    expect(() => parseEpub(zipSync({ "hello.txt": strToU8("nope") }))).toThrow(EpubError);
  });

  it("refuses an EPUB with no readable text", () => {
    expect(() => parseEpub(makeEpub({ chapters: ["<p>short</p>"] }))).toThrow(/no_text/);
  });
});

describe("the book's own look", () => {
  it("keeps a real page colour from the book's stylesheet", () => {
    expect(parseEpub(makeEpub()).look).toEqual({ bg: "#f4ecd8", fg: "#2b2b2b" });
  });

  it("ignores plain white, so the book keeps lib's paper", () => {
    expect(parseEpub(makeEpub({ css: "body { background: #ffffff; color: #000; }" })).look).toEqual({});
  });

  it("drops a text colour that comes with no page colour, so it can't fight the theme", () => {
    expect(lookFromCss(["body { color: #333 }"], [])).toEqual({});
  });

  it("reads the colour out of a background shorthand, past the image", () => {
    expect(lookFromCss(["body { background: url(bg.jpg) #e8dcc0 no-repeat center }"], []).bg).toBe("#e8dcc0");
  });

  it("matches a rule written for the body's own class", () => {
    expect(lookFromCss([".calibre { background: #102030 }"], ["calibre"]).bg).toBe("#102030");
  });

  it("ignores a class rule for a class the body does not have", () => {
    expect(lookFromCss([".other { background: #102030 }"], ["calibre"]).bg).toBeUndefined();
  });

  it("lets the body's own style attribute win, as the cascade says", () => {
    expect(lookFromCss(["body { background: #111 }"], [], "background: #222").bg).toBe("#222");
  });
});

describe("the small parts", () => {
  it("decodes named, decimal and hex entities", () => {
    expect(decodeEntities("Fish &amp; Chips &#8212; &#x201C;good&#x201D; &nosuch;")).toBe("Fish & Chips — “good” &nosuch;");
  });

  it("walks up out of a folder", () => {
    expect(resolve("OEBPS/text/c1.xhtml", "../images/a.png")).toBe("OEBPS/images/a.png");
    expect(resolve("OEBPS/c1.xhtml", "style.css#frag")).toBe("OEBPS/style.css");
  });

  it("steps inside a wrapper div rather than flattening it", () => {
    expect(xhtmlBlocks("<body><div><p>one</p><p>two</p></div></body>")).toEqual([
      { kind: "p", text: "one" }, { kind: "p", text: "two" },
    ]);
  });

  it("keeps headings apart from paragraphs", () => {
    expect(xhtmlBlocks("<body><h2>Title</h2><p>Body</p></body>")).toEqual([
      { kind: "h", text: "Title" }, { kind: "p", text: "Body" },
    ]);
  });

  it("gives an EPUB steady pages to count progress by", () => {
    expect(epubPages(2800)).toBe(10);
    expect(epubPages(0)).toBe(1);
  });
});
