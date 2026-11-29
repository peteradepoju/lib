// What changed between two versions of a document. Word by word rather than line by line, because
// a paragraph that gained three words is not a paragraph that was replaced.

export type Change = { kind: "same" | "added" | "removed"; text: string };

const words = (text: string) => text.split(/(\s+)/).filter(w => w.length > 0);

/**
 * The longest run of words the two share, then what sits either side of it, worked out again.
 * Plain and recursive, which is fast enough for a page and easy to be sure of.
 */
export function diffWords(before: string, after: string): Change[] {
  return walk(words(before), words(after));
}

function walk(a: string[], b: string[]): Change[] {
  if (!a.length && !b.length) return [];
  if (!a.length) return [{ kind: "added", text: b.join("") }];
  if (!b.length) return [{ kind: "removed", text: a.join("") }];

  // Where the two agree longest, and where that run starts in each.
  let best = { a: 0, b: 0, length: 0 };
  let previous = new Array(b.length + 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    const current = new Array(b.length + 1).fill(0);
    for (let j = 0; j < b.length; j++) {
      if (a[i] !== b[j]) continue;
      current[j + 1] = previous[j] + 1;
      if (current[j + 1] > best.length) best = { a: i - current[j + 1] + 1, b: j - current[j + 1] + 1, length: current[j + 1] };
    }
    previous = current;
  }

  // A run of nothing but spaces is not something the two have in common; anchoring on one pulls
  // unrelated text into line with itself and makes a worse comparison than admitting no match.
  const anchor = a.slice(best.a, best.a + best.length).join("").trim();
  if (!best.length || !anchor) return [{ kind: "removed", text: a.join("") }, { kind: "added", text: b.join("") }];
  return [
    ...walk(a.slice(0, best.a), b.slice(0, best.b)),
    { kind: "same" as const, text: a.slice(best.a, best.a + best.length).join("") },
    ...walk(a.slice(best.a + best.length), b.slice(best.b + best.length)),
  ];
}

export interface PageChange { page: number; changes: Change[]; added: number; removed: number }

/** Two documents' pages, side by side, with the pages that are the same left out. */
export function comparePages(before: string[], after: string[]): { pages: PageChange[]; added: number; removed: number; same: number } {
  const count = Math.max(before.length, after.length);
  const pages: PageChange[] = [];
  let addedTotal = 0, removedTotal = 0, same = 0;
  for (let i = 0; i < count; i++) {
    const a = (before[i] ?? "").replace(/\s+/g, " ").trim();
    const b = (after[i] ?? "").replace(/\s+/g, " ").trim();
    if (a === b) { same++; continue; }
    const changes = diffWords(a, b);
    const added = changes.filter(c => c.kind === "added").reduce((n, c) => n + c.text.trim().split(/\s+/).filter(Boolean).length, 0);
    const removed = changes.filter(c => c.kind === "removed").reduce((n, c) => n + c.text.trim().split(/\s+/).filter(Boolean).length, 0);
    addedTotal += added; removedTotal += removed;
    pages.push({ page: i + 1, changes, added, removed });
  }
  return { pages, added: addedTotal, removed: removedTotal, same };
}

/** The comparison as something to keep or send on. */
export function compareAsMarkdown(result: ReturnType<typeof comparePages>, names: [string, string]): string {
  const lines = [
    `# What changed`, "",
    `_${names[0]} → ${names[1]}_`, "",
    `${result.added} words added, ${result.removed} removed, ${result.same} pages unchanged.`, "",
  ];
  if (!result.pages.length) lines.push("The two are the same.");
  for (const page of result.pages) {
    lines.push(`## Page ${page.page}`, "", `_${page.added} added, ${page.removed} removed_`, "");
    const text = page.changes.map(c =>
      c.kind === "added" ? `**+${c.text}**` : c.kind === "removed" ? `~~${c.text}~~` : c.text).join("");
    lines.push(text.trim(), "");
  }
  return lines.join("\n");
}
