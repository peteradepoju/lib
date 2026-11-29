import { openZip, zipBlob, zipText, type Zip } from "./zip";

// Reads an EPUB into lib's own book format: chapters of paragraphs, plus the book's own look.
// Plain string parsing rather than a DOM, so it runs in the browser and in tests alike.

export interface Chapter { title: string; heading?: string; paras: string[] }
export interface BookLook { bg?: string; fg?: string }
export interface ParsedEpub { title: string; author: string; chapters: Chapter[]; cover?: Blob; look: BookLook; words: number }

const ENT: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–",
  hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

const stripTags = (s: string) => decodeEntities(s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1];

/** Resolves an href inside the EPUB against the file that mentions it. */
export function resolve(base: string, href: string): string {
  const dir = base.includes("/") ? base.slice(0, base.lastIndexOf("/") + 1) : "";
  const parts = (dir + decodeURIComponent(href.split("#")[0])).split("/");
  const out: string[] = [];
  for (const p of parts) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); }
  return out.join("/");
}

/** One XHTML file to its headings and paragraphs, in order. */
export function xhtmlBlocks(xhtml: string): { kind: "h" | "p"; text: string }[] {
  const body = (xhtml.match(/<body[\s\S]*?>([\s\S]*)<\/body>/i)?.[1] ?? xhtml).replace(/<(script|style)[\s\S]*?<\/\1>/gi, "");
  const out: { kind: "h" | "p"; text: string }[] = [];
  const re = /<(h[1-6]|p|li|blockquote|pre|div)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const tag = m[1].toLowerCase();
    // A wrapper div holding real blocks: step inside it rather than flattening it.
    if (tag === "div" && /<(p|h[1-6]|div)\b/i.test(m[2])) { re.lastIndex = m.index + m[0].indexOf(">") + 1; continue; }
    const text = stripTags(m[2]);
    if (text) out.push({ kind: tag[0] === "h" ? "h" : "p", text });
  }
  return out;
}

const PLAIN = /^(#fff(fff)?|white|transparent|inherit|initial|unset|none|currentcolor|rgba?\(\s*255\s*,\s*255\s*,\s*255\s*(,\s*1(\.0+)?\s*)?\)|rgba\([^)]*,\s*0(\.0+)?\s*\))$/i;
const KEYWORDS = /^(no-repeat|repeat|repeat-x|repeat-y|round|space|center|top|bottom|left|right|fixed|scroll|local|cover|contain|auto|border-box|padding-box|content-box|none|inherit|initial|unset|revert)$/i;

/** The colour in a `background` shorthand, e.g. "url(bg.jpg) #f4ecd8 no-repeat" to "#f4ecd8". */
const colorIn = (v: string): string | undefined => {
  const tokens = v.replace(/url\([^)]*\)/gi, " ").replace(/\(([^)]*)\)/g, m => m.replace(/\s+/g, "")).split(/[\s/]+/).filter(Boolean);
  return tokens.find(t => /^#[0-9a-f]{3,8}$/i.test(t) || /^(rgb|hsl)a?\(/i.test(t) || (/^[a-z]+$/i.test(t) && !KEYWORDS.test(t)));
};

/**
 * The page colours the book's own stylesheets give it: rules for html, body, or the classes on
 * its <body>, in cascade order, then the body's own style attribute. Plain white counts as none,
 * so a book that simply didn't say anything keeps lib's paper instead.
 */
export function lookFromCss(sheets: string[], bodyClasses: string[], bodyStyle = ""): BookLook {
  const out: BookLook = {};
  const matches = (sel: string) => {
    const t = sel.trim().toLowerCase().replace(/\s+/g, " ");
    if (t === "html" || t === "body" || t === "html body" || t === ":root") return true;
    const cls = t.match(/^(?:body|html)?((?:\.[\w-]+)+)$/)?.[1];
    return !!cls && cls.split(".").filter(Boolean).every(c => bodyClasses.includes(c));
  };
  const apply = (decls: string) => {
    for (const d of decls.split(";")) {
      const i = d.indexOf(":");
      if (i < 0) continue;
      const prop = d.slice(0, i).trim().toLowerCase(), val = d.slice(i + 1).replace(/!important/i, "").trim();
      if (prop === "background-color") out.bg = val;
      else if (prop === "background") { const c = colorIn(val); if (c) out.bg = c; }
      else if (prop === "color") out.fg = val;
    }
  };
  for (const css of sheets) {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{([\s\S]*?\})\s*\}/g, "").replace(/@[a-z-]+[^{;]*;/gi, "");
    for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].split(",").some(matches)) apply(m[2]);
  }
  if (bodyStyle) apply(bodyStyle);
  if (out.bg && PLAIN.test(out.bg.trim())) out.bg = undefined;
  if (!out.bg) out.fg = undefined; // text colour without a page colour just fights the theme
  else if (out.fg && PLAIN.test(out.fg.trim())) out.fg = undefined;
  return out;
}

export class EpubError extends Error {}

export function parseEpub(data: ArrayBuffer | Uint8Array): ParsedEpub {
  let zip: Zip;
  try { zip = openZip(data); } catch { throw new EpubError("not_epub"); }

  const container = zipText(zip, "META-INF/container.xml");
  const opfPath = container && attr(container.match(/<rootfile\b[^>]*>/i)?.[0] ?? "", "full-path");
  if (!opfPath) throw new EpubError("not_epub");
  const opf = zipText(zip, opfPath) ?? "";
  const meta = (tag: string) => stripTags(opf.match(new RegExp(`<dc:${tag}\\b[^>]*>([\\s\\S]*?)</dc:${tag}>`, "i"))?.[1] ?? "");

  const manifest = new Map<string, { href: string; type: string; props: string }>();
  for (const t of opf.match(/<item\b[^>]*\/?>/gi) ?? []) {
    const id = attr(t, "id"), href = attr(t, "href");
    if (id && href) manifest.set(id, { href: resolve(opfPath, href), type: attr(t, "media-type") ?? "", props: attr(t, "properties") ?? "" });
  }
  const spine = (opf.match(/<itemref\b[^>]*\/?>/gi) ?? []).map(t => attr(t, "idref")).filter((x): x is string => !!x);

  // Chapter names from the table of contents, when the book has one.
  const names = new Map<string, string>();
  const nav = [...manifest.values()].find(m => m.props.includes("nav"));
  const ncxId = opf.match(/<spine\b[^>]*\btoc=["']([^"']+)["']/i)?.[1];
  const ncx = ncxId ? manifest.get(ncxId) : undefined;
  if (nav) {
    const html = zipText(zip, nav.href) ?? "";
    for (const a of html.match(/<a\b[^>]*href=["'][^"']+["'][^>]*>[\s\S]*?<\/a>/gi) ?? []) {
      const href = attr(a, "href");
      if (href) names.set(resolve(nav.href, href), stripTags(a));
    }
  } else if (ncx) {
    const x = zipText(zip, ncx.href) ?? "";
    for (const pt of x.match(/<navPoint\b[\s\S]*?<\/navPoint>/gi) ?? []) {
      const label = stripTags(pt.match(/<text>([\s\S]*?)<\/text>/i)?.[1] ?? "");
      const src = attr(pt.match(/<content\b[^>]*>/i)?.[0] ?? "", "src");
      if (src && label && !names.has(resolve(ncx.href, src))) names.set(resolve(ncx.href, src), label);
    }
  }

  const chapters: Chapter[] = [];
  let first: { href: string; xhtml: string } | null = null;
  for (const idref of spine) {
    const item = manifest.get(idref);
    if (!item || !/html|xml/.test(item.type)) continue;
    const xhtml = zipText(zip, item.href) ?? "";
    const blocks = xhtmlBlocks(xhtml);
    const paras = blocks.filter(b => b.kind === "p").map(b => b.text);
    // Covers, title pages and blank separators carry almost no text; they are not chapters.
    if (!paras.length || paras.join(" ").length < 80) continue;
    if (!first) first = { href: item.href, xhtml };
    const heading = blocks.find(b => b.kind === "h")?.text;
    const title = names.get(item.href) ?? heading ?? `Chapter ${chapters.length + 1}`;
    chapters.push({ title, heading: heading && heading !== title ? heading : undefined, paras });
  }
  if (!chapters.length) throw new EpubError("no_text");

  let cover: Blob | undefined;
  const coverId = attr(opf.match(/<meta\b[^>]*name=["']cover["'][^>]*>/i)?.[0] ?? "", "content");
  const coverItem = (coverId ? manifest.get(coverId) : undefined) ?? [...manifest.values()].find(m => m.props.includes("cover-image"));
  if (coverItem && /^image\//.test(coverItem.type)) cover = zipBlob(zip, coverItem.href, coverItem.type);

  let look: BookLook = {};
  if (first) {
    try {
      const head = first.xhtml.match(/<head[\s\S]*?<\/head>/i)?.[0] ?? "";
      const sheets: string[] = [];
      for (const link of head.match(/<link\b[^>]*>/gi) ?? []) {
        if (!/stylesheet/i.test(attr(link, "rel") ?? "")) continue;
        const href = attr(link, "href");
        const css = href && zipText(zip, resolve(first.href, href));
        if (css) sheets.push(css);
      }
      for (const m of head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) sheets.push(m[1]);
      const bodyTag = first.xhtml.match(/<body\b[^>]*>/i)?.[0] ?? "";
      look = lookFromCss(sheets, (attr(bodyTag, "class") ?? "").split(/\s+/).filter(Boolean), attr(bodyTag, "style") ?? "");
    } catch { look = {}; }
  }

  const words = chapters.reduce((n, c) => n + c.paras.reduce((m, p) => m + (p.match(/\S+/g)?.length ?? 0), 0), 0);
  return { title: meta("title") || "", author: meta("creator") || "", chapters, cover, look, words };
}

/** EPUBs have no pages of their own, so lib gives them steady ones to count progress by. */
export const WORDS_PER_PAGE = 280;
export const epubPages = (words: number) => Math.max(1, Math.round(words / WORDS_PER_PAGE));
