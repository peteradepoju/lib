import { describe, expect, it } from "vitest";
import { looksStale } from "./stale";

describe("knowing a page has been left behind by a new build", () => {
  it("recognises what each browser says when a piece of the app has gone", () => {
    // The real wordings. They differ by browser, and none of them means anything to a reader.
    for (const said of [
      "Failed to fetch dynamically imported module: https://example.com/lib/assets/es-CeWmqI-6.js",
      "error loading dynamically imported module",
      "Importing a module script failed.",
      "Unable to load dynamically imported module",
    ]) {
      expect(looksStale(new TypeError(said)), said).toBe(true);
    }
  });

  it("is not fooled by an ordinary failure", () => {
    expect(looksStale(new Error("That page range does not match any page of this document."))).toBe(false);
    expect(looksStale(new Error("Failed to fetch"))).toBe(false);
    expect(looksStale(new Error("NetworkError when attempting to fetch resource."))).toBe(false);
  });

  it("copes with something thrown that is not an error at all", () => {
    expect(looksStale("Failed to fetch dynamically imported module")).toBe(true);
    expect(looksStale(undefined)).toBe(false);
    expect(looksStale(null)).toBe(false);
  });
});
