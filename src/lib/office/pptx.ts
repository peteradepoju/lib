import { strToU8, unzipSync, zipSync } from "fflate";
import { escapeXml } from "./xlsx";

// Slides. Written here rather than by a library for the same reason as the spreadsheet: the one
// everybody uses drags in a picture parser with a hole in it, and a .pptx is a zip of XML.

/** A point on a slide. `level` 0 is a bullet, 1 a sub-point, 2 a sub-sub-point. */
export interface Bullet { text: string; level?: number }

export interface Slide {
  title: string;
  /** The plain words, which is all anything reading a deck back needs. */
  body: string[];
  /** The same words with their indent levels, when there are any. Used in preference to `body`. */
  bullets?: Bullet[];
  /** What the speaker says while this slide is up. */
  notes?: string;
  /** `title` opens the deck, `section` divides it, `bullets` is an ordinary slide. */
  layout?: "title" | "section" | "bullets";
}

export interface Deck { slides: Slide[] }

export class SlideError extends Error {}

const decoder = new TextDecoder();

const unescape = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");

/** The words in one shape, with each paragraph kept apart. */
function paragraphs(xml: string): string[] {
  const out: string[] = [];
  for (const p of xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? []) {
    const runs = [...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(m => unescape(m[1]));
    const line = runs.join("").trim();
    if (line) out.push(line);
  }
  return out;
}

/** The paragraphs of a shape with the indent level PowerPoint stored on each. */
function levelled(xml: string): Bullet[] {
  const out: Bullet[] = [];
  for (const p of xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? []) {
    const text = [...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(m => unescape(m[1])).join("").trim();
    if (!text) continue;
    const level = Number(/<a:pPr\b[^>]*\blvl="(\d)"/.exec(p)?.[1] ?? 0);
    out.push(level ? { text, level } : { text });
  }
  return out;
}

export function readPptx(data: ArrayBuffer | Uint8Array): Deck {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(data instanceof Uint8Array ? data : new Uint8Array(data)); }
  catch { throw new SlideError("That file is not a slide deck lib can read."); }

  const paths = Object.keys(files)
    .filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  if (!paths.length) throw new SlideError("That file is not a .pptx deck, or it has no slides.");

  const slides: Slide[] = paths.map(path => {
    const n = Number(path.match(/\d+/)![0]);
    const xml = decoder.decode(files[path]);
    const shapes = xml.match(/<p:sp\b[\s\S]*?<\/p:sp>/g) ?? [];
    let title = "";
    const bullets: Bullet[] = [];
    for (const shape of shapes) {
      const lines = levelled(shape);
      if (!lines.length) continue;
      // The shape PowerPoint marks as the title; otherwise the first with words in it.
      const isTitle = /<p:ph\b[^>]*type="(ctrTitle|title)"/.test(shape);
      if (isTitle && !title) title = lines.map(b => b.text).join(" ");
      else bullets.push(...lines);
    }
    if (!title && bullets.length) title = bullets.shift()!.text;

    // The speaker's notes live in a part of their own, beside the slide rather than inside it.
    const notesPart = files[`ppt/notesSlides/notesSlide${n}.xml`];
    let notes: string | undefined;
    if (notesPart) {
      const nx = decoder.decode(notesPart);
      const said = (nx.match(/<p:sp\b[\s\S]*?<\/p:sp>/g) ?? [])
        .filter(sp => !/type="(sldImg|sldNum)"/.test(sp))
        .flatMap(paragraphs)
        .filter(line => line && !/^\d+$/.test(line));
      if (said.length) notes = said.join("\n");
    }

    const slide: Slide = { title, body: bullets.map(b => b.text) };
    if (bullets.some(b => b.level)) slide.bullets = bullets;
    if (notes) slide.notes = notes;
    return slide;
  });

  return { slides };
}

const SLIDE_W = 9144000, SLIDE_H = 6858000; // a 4:3 slide, in the units the format uses

/** A paragraph of body text at its indent level, with a bullet glyph on all but the deepest. */
const para = (b: Bullet) => {
  const level = Math.min(2, Math.max(0, b.level ?? 0));
  const size = [1800, 1600, 1400][level];
  return `<a:p><a:pPr lvl="${level}" indent="-228600" marL="${342900 + level * 342900}">`
    + `<a:buChar char="${level === 0 ? "\u2022" : level === 1 ? "\u2013" : "\u00b7"}"/></a:pPr>`
    + `<a:r><a:rPr lang="en-GB" sz="${size}"/><a:t>${escapeXml(b.text)}</a:t></a:r></a:p>`;
};

/** A shape holding one run of text, placed by hand. Everything on a slide here is one of these. */
const shape = (
  id: number, name: string, ph: string,
  at: { x: number; y: number; w: number; h: number },
  body: string, anchor = "t",
) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr>
<p:spPr><a:xfrm><a:off x="${at.x}" y="${at.y}"/><a:ext cx="${at.w}" cy="${at.h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
<p:txBody><a:bodyPr anchor="${anchor}"/><a:lstStyle/>${body}</p:txBody></p:sp>`;

const MARGIN = 685800;
const WIDE = SLIDE_W - MARGIN * 2;

const slideXml = (slide: Slide) => {
  const bullets: Bullet[] = slide.bullets?.length
    ? slide.bullets
    : slide.body.map(text => ({ text, level: 0 }));

  let shapes: string;
  if (slide.layout === "title") {
    // The opening slide: the title in the middle of the page, its one line of subtitle beneath.
    shapes = shape(2, "Title", '<p:ph type="ctrTitle"/>', { x: MARGIN, y: SLIDE_H * 0.3, w: WIDE, h: 1600200 },
      `<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-GB" sz="4400" b="1"/><a:t>${escapeXml(slide.title)}</a:t></a:r></a:p>`, "ctr")
      + shape(3, "Subtitle", '<p:ph type="subTitle" idx="1"/>', { x: MARGIN, y: SLIDE_H * 0.3 + 1700000, w: WIDE, h: 900000 },
        (bullets.length ? bullets : [{ text: "" }]).map(b =>
          `<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-GB" sz="2000"><a:solidFill><a:schemeClr val="accent3"/></a:solidFill></a:rPr><a:t>${escapeXml(b.text)}</a:t></a:r></a:p>`).join(""), "ctr");
  } else if (slide.layout === "section") {
    // A divider: nothing but the name of what comes next, so a room knows where it is.
    shapes = shape(2, "Title", '<p:ph type="title"/>', { x: MARGIN, y: SLIDE_H * 0.38, w: WIDE, h: 1400000 },
      `<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-GB" sz="3600" b="1"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:rPr><a:t>${escapeXml(slide.title)}</a:t></a:r></a:p>`, "ctr");
  } else {
    shapes = shape(2, "Title", '<p:ph type="title"/>', { x: MARGIN, y: 609600, w: WIDE, h: 1143000 },
      `<a:p><a:r><a:rPr lang="en-GB" sz="3200" b="1"/><a:t>${escapeXml(slide.title)}</a:t></a:r></a:p>`)
      + shape(3, "Body", '<p:ph type="body" idx="1"/>', { x: MARGIN, y: 1981200, w: WIDE, h: SLIDE_H - 2590800 },
        (bullets.length ? bullets : [{ text: "" }]).map(para).join(""));
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree>
<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
<p:grpSpPr/>
${shapes}
</p:spTree></p:cSld><p:clrMapOvr><a:overrideClrMapping bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr></p:sld>`;
};

/** What the speaker says, in the part PowerPoint shows under the slide and in presenter view. */
const notesXml = (slide: Slide, n: number) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree>
<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>
<p:txBody><a:bodyPr/><a:lstStyle/>${
  (slide.notes ?? "").split(/\n+/).filter(Boolean).map(line =>
    `<a:p><a:r><a:rPr lang="en-GB"/><a:t>${escapeXml(line)}</a:t></a:r></a:p>`).join("") || "<a:p/>"
}</p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="10"/></p:nvPr></p:nvSpPr><p:spPr/>
<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{B1E8A9F7-0D5B-4E4C-9A4E-${String(n).padStart(12, "0")}}" type="slidenum"><a:rPr lang="en-GB"/><a:t>${n}</a:t></a:fld></a:p></p:txBody></p:sp>
</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;

const NOTES_MASTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:notesStyle></p:notesMaster>`;

export function writePptx(deck: Deck): Blob {
  if (!deck.slides.length) throw new SlideError("A deck needs at least one slide.");
  // Notes parts are only written for slides that have notes: an empty notes slide on every page is
  // weight for nothing, and a notes master with nothing pointing at it is a file some readers trip on.
  const notes = deck.slides.map((s, i) => (s.notes?.trim() ? i : -1)).filter(i => i >= 0);
  const hasNotes = notes.length > 0;

  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
${deck.slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("\n")}
${hasNotes ? `<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>` : ""}
${notes.map(i => `<Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`).join("\n")}
</Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`),
    "ppt/presentation.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst>
${hasNotes ? `<p:notesMasterIdLst><p:notesMasterId r:id="rIdNotesMaster"/></p:notesMasterIdLst>` : ""}
<p:sldIdLst>${deck.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldIdLst>
<p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/><p:notesSz cx="${SLIDE_H}" cy="${SLIDE_W}"/></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
${hasNotes ? `<Relationship Id="rIdNotesMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>` : ""}
${deck.slides.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join("\n")}
</Relationships>`),
    "ppt/slideMasters/slideMaster1.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rIdLayout"/></p:sldLayoutIdLst></p:sldMaster>`),
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdLayout" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
<Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`),
    "ppt/slideLayouts/slideLayout1.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="obj">
<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`),
    "ppt/theme/theme1.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="lib"><a:themeElements>
<a:clrScheme name="lib"><a:dk1><a:srgbClr val="1C1813"/></a:dk1><a:lt1><a:srgbClr val="FFFDF8"/></a:lt1><a:dk2><a:srgbClr val="3B2F20"/></a:dk2><a:lt2><a:srgbClr val="F6F2E9"/></a:lt2>
<a:accent1><a:srgbClr val="7C4A2A"/></a:accent1><a:accent2><a:srgbClr val="A87A4D"/></a:accent2><a:accent3><a:srgbClr val="6E675C"/></a:accent3><a:accent4><a:srgbClr val="3F7F55"/></a:accent4><a:accent5><a:srgbClr val="B5832B"/></a:accent5><a:accent6><a:srgbClr val="B23A2E"/></a:accent6>
<a:hlink><a:srgbClr val="7C4A2A"/></a:hlink><a:folHlink><a:srgbClr val="6E675C"/></a:folHlink></a:clrScheme>
<a:fontScheme name="lib"><a:majorFont><a:latin typeface="Georgia"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="lib"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
</a:themeElements></a:theme>`),
  };
  if (hasNotes) {
    files["ppt/notesMasters/notesMaster1.xml"] = strToU8(NOTES_MASTER);
    files["ppt/notesMasters/_rels/notesMaster1.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`);
  }

  deck.slides.forEach((slide, i) => {
    const mine = slide.notes?.trim();
    files[`ppt/slides/slide${i + 1}.xml`] = strToU8(slideXml(slide));
    files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLayout" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>${
      mine ? `<Relationship Id="rIdNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${i + 1}.xml"/>` : ""
    }</Relationships>`);
    if (!mine) return;
    files[`ppt/notesSlides/notesSlide${i + 1}.xml`] = strToU8(notesXml(slide, i + 1));
    files[`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdNotesMaster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>
<Relationship Id="rIdSlide" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${i + 1}.xml"/></Relationships>`);
  });

  const zipped = zipSync(files);
  return new Blob([zipped.slice().buffer as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  });
}
