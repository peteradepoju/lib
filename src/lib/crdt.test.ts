import { describe, expect, it } from "vitest";
import { dominates, lastStamp, makeStamp, mergeData, mergeRec, observe, setFields, slimTombstones, stampAt, stampMs } from "./crdt";

// Two devices editing the same book at the same time must both keep their edit.

const rec = (id: string, f: Record<string, unknown>, device: string) => setFields(undefined, id, f, makeStamp(device));

describe("stamps", () => {
  it("sorts by time, then by the counter, as plain strings", () => {
    const a = makeStamp("aa", 1000), b = makeStamp("aa", 1000), c = makeStamp("aa", 2000);
    expect(a < b).toBe(true);
    expect(b < c).toBe(true);
    expect(stampMs(c)).toBe(2000);
  });
  it("moves past a stamp seen from elsewhere, so the next local edit wins", () => {
    const far = makeStamp("zz", Date.now() + 60_000);
    observe(far);
    expect(makeStamp("aa") > far).toBe(true);
  });
});

describe("merging one record", () => {
  it("keeps the newer value per field, not the newer record", () => {
    const base = rec("b1", { title: "Confessions", page: 1 }, "aa");
    const mine = setFields(base, "b1", { page: 40 }, makeStamp("aa"));
    const theirs = setFields(base, "b1", { title: "The Confessions" }, makeStamp("bb"));
    const merged = mergeRec(mine, theirs);
    expect(merged.f).toEqual({ title: "The Confessions", page: 40 });
  });
  it("returns the same object when nothing is added, so callers can tell", () => {
    const a = rec("b1", { page: 10 }, "aa");
    expect(mergeRec(a, a)).toBe(a);
  });
});

describe("merging a data set", () => {
  it("reports what changed and leaves the rest alone", () => {
    const base = { books: { b1: rec("b1", { page: 3 }, "aa") } };
    const inc = { books: { b2: rec("b2", { page: 1 }, "bb") } };
    const { data, changed } = mergeData(base, inc);
    expect(changed).toEqual([{ coll: "books", id: "b2" }]);
    expect(Object.keys(data.books)).toEqual(["b1", "b2"]);
  });
  it("ignores anything that is not a record", () => {
    const { changed } = mergeData({}, { books: { bad: { nope: 1 } } } as never);
    expect(changed).toHaveLength(0);
  });
});

describe("deleting", () => {
  it("never comes back from an older copy", () => {
    const old = rec("b1", { title: "Mere Christianity" }, "aa");
    const gone = setFields(old, "b1", { deleted: true }, makeStamp("aa"));
    expect(mergeRec(gone, old).f.deleted).toBe(true);
  });
  it("drops an old tombstone's other fields but keeps it deleted", () => {
    // stampAt, not makeStamp: makeStamp never goes backwards, so it cannot make an old stamp.
    const gone = setFields(rec("b1", { title: "x" }, "aa"), "b1", { deleted: true }, stampAt(Date.now() - 90 * 86400_000, "aa"));
    const slim = slimTombstones({ books: { b1: gone } }, 30 * 86400_000);
    expect(Object.keys(slim.books.b1.f)).toEqual(["deleted"]);
    expect(slim.books.b1.f.deleted).toBe(true);
  });
});

describe("dominates and lastStamp", () => {
  it("knows when one copy already holds another", () => {
    const a = { books: { b1: rec("b1", { page: 5 }, "aa") } };
    expect(dominates(a, a)).toBe(true);
    expect(dominates({}, a)).toBe(false);
  });
  it("finds the newest stamp on a record", () => {
    const r = setFields(rec("b1", { page: 1 }, "aa"), "b1", { page: 2 }, makeStamp("aa"));
    expect(lastStamp(r)).toBe(r.t.page);
  });
});
