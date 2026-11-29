import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { addSection, removeSection, sectionsInOrder, sectionTree, updateBook } from "./actions";
import type { Book } from "./model";
import { _reset, all, create, get, snapshot } from "./store";

// Sections are the one thing Selah's library never had, so the rules are worth pinning down:
// they nest, deleting one keeps its books, and a bad merge must not hang the page.

const book = (id: string, sectionId?: string) =>
  create("books", { id, title: id, author: "", format: "paper", shelf: "active", position: 0, page: 1, bookmarks: [], tags: [], addedAt: 1, ...(sectionId ? { sectionId } : {}) } as Book);

beforeEach(() => _reset());

describe("nesting", () => {
  it("lists sections depth-first, with how deep each sits", () => {
    const faith = addSection("Faith")!;
    const prayer = addSection("Prayer", faith.id)!;
    addSection("Intercession", prayer.id);
    addSection("Law");
    expect(sectionsInOrder().map(x => [x.section.name, x.depth])).toEqual([
      ["Faith", 0], ["Prayer", 1], ["Intercession", 2], ["Law", 0],
    ]);
  });

  it("gathers a section and everything inside it", () => {
    const faith = addSection("Faith")!;
    const prayer = addSection("Prayer", faith.id)!;
    const deep = addSection("Intercession", prayer.id)!;
    const law = addSection("Law")!;
    expect(sectionTree(faith.id)).toEqual(new Set([faith.id, prayer.id, deep.id]));
    expect(sectionTree(law.id)).toEqual(new Set([law.id]));
  });

  it("refuses an empty name", () => {
    expect(addSection("   ")).toBeNull();
    expect(all("sections")).toHaveLength(0);
  });

  it("trims a very long name rather than storing it whole", () => {
    expect(addSection("x".repeat(200))!.name).toHaveLength(80);
  });
});

describe("deleting a section", () => {
  it("keeps its books, moving them up to the section above", () => {
    const faith = addSection("Faith")!;
    const prayer = addSection("Prayer", faith.id)!;
    book("b1", prayer.id);
    removeSection(prayer.id);
    expect(get("books", "b1")!.sectionId).toBe(faith.id);
    expect(all("books")).toHaveLength(1);
  });

  it("unshelves books when there is no section above", () => {
    const law = addSection("Law")!;
    book("b1", law.id);
    removeSection(law.id);
    // Cleared fields are written empty, not undefined, so the change reaches other devices.
    expect(get("books", "b1")!.sectionId).toBeFalsy();
  });

  it("really clears the field, rather than leaving it pointing at a section that is gone", () => {
    const law = addSection("Law")!;
    book("b1", law.id);
    removeSection(law.id);
    const stamped = snapshot().books.b1;
    expect(stamped.f.sectionId).toBe("");
    expect(stamped.t.sectionId).toBeTruthy(); // stamped, so it wins against an older copy
  });

  it("lets a book be moved back to Unshelved by hand", () => {
    const law = addSection("Law")!;
    book("b1", law.id);
    updateBook("b1", { sectionId: "" });
    expect(get("books", "b1")!.sectionId).toBeFalsy();
  });

  it("lets a finished book be un-finished", () => {
    book("b1");
    updateBook("b1", { shelf: "finished" });
    expect(get("books", "b1")!.finishedAt).toBeTruthy();
    updateBook("b1", { shelf: "active" });
    expect(get("books", "b1")!.finishedAt).toBeFalsy();
  });

  it("lifts the sections inside it rather than orphaning them", () => {
    const faith = addSection("Faith")!;
    const prayer = addSection("Prayer", faith.id)!;
    const deep = addSection("Intercession", prayer.id)!;
    removeSection(prayer.id);
    expect(get("sections", deep.id)!.parentId).toBe(faith.id);
    expect(sectionsInOrder().map(x => x.section.name)).toEqual(["Faith", "Intercession"]);
  });
});

describe("surviving bad data", () => {
  it("does not hang when two sections claim each other as parent", () => {
    const a = addSection("A")!;
    const b = addSection("B", a.id)!;
    // Two devices could in principle merge into this; the page must still render.
    create("sections", { ...a, parentId: b.id });
    const out = sectionsInOrder();
    expect(out.length).toBeLessThanOrEqual(2);
  });

  it("sorts siblings by position, then by name", () => {
    const first = addSection("Zebra")!;
    const second = addSection("Apple")!;
    expect(second.position).toBeGreaterThan(first.position);
    expect(sectionsInOrder().map(x => x.section.name)).toEqual(["Zebra", "Apple"]);
  });
});
