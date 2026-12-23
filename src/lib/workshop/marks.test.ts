import { describe, expect, it } from "vitest";
import {
  clamp, clampFrame, cssFont, fitInside, FONTS, frameOnPage, placeOnPage, standardFont, readColour, readFrame, readMarks, WHOLE_PAGE, writeFrame,
  writeMarks, type Mark,
} from "./marks";

const mark = (over: Partial<Mark> = {}): Mark =>
  ({ id: "m", page: 1, kind: "box", x: 0, y: 0, w: 0.5, h: 0.25, ...over });

/** The four corners of a rotated drawing, so a test can say where it actually ended up. */
const corners = (at: { x: number; y: number; width: number; height: number; angle: number }) => {
  const rad = (at.angle * Math.PI) / 180;
  const put = (a: number, b: number) => [
    Math.round(at.x + a * Math.cos(rad) - b * Math.sin(rad)),
    Math.round(at.y + a * Math.sin(rad) + b * Math.cos(rad)),
  ];
  return [put(0, 0), put(at.width, 0), put(at.width, at.height), put(0, at.height)];
};

/** The box a drawing covers on the page, however it was turned to get there. */
const covers = (at: ReturnType<typeof placeOnPage>) => {
  const c = corners(at);
  const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};

const W = 600, H = 800;

describe("putting a mark where it was dropped", () => {
  it("turns the top-left corner of the screen into the bottom-left of the page", () => {
    // A mark filling the top half, left edge: in PDF terms that is the upper half, measured up.
    const at = placeOnPage({ x: 0, y: 0, w: 1, h: 0.5 }, W, H);
    expect(at).toMatchObject({ x: 0, y: 400, width: 600, height: 400, angle: 0 });
  });

  it("puts a signature dropped at the foot of the page at the foot of the page", () => {
    const at = placeOnPage({ x: 0.6, y: 0.85, w: 0.3, h: 0.1 }, W, H);
    expect(at.x).toBeCloseTo(360);
    // 0.85 + 0.1 from the top is 0.95 down, so 0.05 up: 40 points.
    expect(at.y).toBeCloseTo(40);
  });
});

describe("a page the viewer turns before you see it", () => {
  // The same mark — top-left corner of what is on screen — on each rotation. Wherever the page is
  // turned to, it must end up covering the corner the person was actually looking at.
  const topLeft = { x: 0, y: 0, w: 0.25, h: 0.1 };

  it("is upright on screen whichever way the page is stored", () => {
    for (const r of [0, 90, 180, 270]) {
      expect(placeOnPage(topLeft, W, H, r).angle).toBe(r);
    }
  });

  it("covers the right part of the page at a quarter turn", () => {
    // Displayed 800 wide and 600 tall, so the mark is 200 x 60 on screen.
    const box = covers(placeOnPage(topLeft, W, H, 90));
    expect(box).toMatchObject({ w: 60, h: 200 });
    // Screen top-left under a 90° clockwise display is the page's own bottom-left corner.
    expect(box.x).toBe(0);
    expect(box.y).toBe(0);
  });

  it("covers the right part of the page upside down", () => {
    const box = covers(placeOnPage(topLeft, W, H, 180));
    expect(box).toMatchObject({ w: 150, h: 80 });
    // Upside down, the top of the screen is the foot of the page and the left of the screen is its
    // right-hand edge — so a mark in the screen's top-left corner belongs at the page's bottom-right.
    expect(box.x + box.w).toBe(W);
    expect(box.y).toBe(0);
  });

  it("covers the right part of the page at three quarter turns", () => {
    const box = covers(placeOnPage(topLeft, W, H, 270));
    expect(box).toMatchObject({ w: 60, h: 200 });
    expect(box.x + box.w).toBe(W);
    expect(box.y + box.h).toBe(H);
  });

  it("treats a rotation nobody expects as the nearest quarter turn", () => {
    expect(placeOnPage(topLeft, W, H, -90).angle).toBe(270);
    expect(placeOnPage(topLeft, W, H, 450).angle).toBe(90);
  });
});

describe("keeping a mark on the page", () => {
  it("pulls one dragged past the edge back on", () => {
    expect(clamp(mark({ x: 0.9, y: -0.3, w: 0.5, h: 0.25 }))).toMatchObject({ x: 0.5, y: 0 });
  });

  it("will not let one be resized away to nothing", () => {
    expect(clamp(mark({ w: 0, h: -1 })).w).toBeGreaterThan(0);
    expect(clamp(mark({ w: 0, h: -1 })).h).toBeGreaterThan(0);
  });

  it("leaves a mark that is already on the page alone", () => {
    const m = mark({ x: 0.2, y: 0.3, w: 0.4, h: 0.1 });
    expect(clamp(m)).toEqual(m);
  });
});

describe("colour", () => {
  it("reads the usual form", () => {
    expect(readColour("#ff0000")).toEqual([1, 0, 0]);
    expect(readColour("000000")).toEqual([0, 0, 0]);
  });
  it("comes back black rather than throwing on nonsense", () => {
    expect(readColour("rebeccapurple")).toEqual([0, 0, 0]);
    expect(readColour(undefined)).toEqual([0, 0, 0]);
  });
});

describe("marks travelling as an option's text", () => {
  it("goes out and comes back the same", () => {
    const marks = [mark(), mark({ id: "n", page: 3, kind: "text", text: "signed" })];
    expect(readMarks(writeMarks(marks))).toEqual(marks);
  });
  it("reads nothing from nothing, and from rubbish", () => {
    expect(readMarks("")).toEqual([]);
    expect(readMarks("{oh dear")).toEqual([]);
    expect(readMarks('{"not":"a list"}')).toEqual([]);
  });
  it("drops an entry that is not a mark rather than failing the lot", () => {
    expect(readMarks('[{"page":1,"kind":"box"},null,{"nope":true}]')).toHaveLength(1);
  });
});

describe("the part of a page to keep", () => {
  const view = { x: 0, y: 0, width: W, height: H };

  it("keeps the whole page when the frame is the whole page", () => {
    expect(frameOnPage(WHOLE_PAGE, view)).toEqual({ x: 0, y: 0, width: W, height: H });
  });

  it("agrees with where a mark of the same shape would land", () => {
    // The two are separate pieces of arithmetic over the same idea, so they must not drift apart:
    // the box a frame keeps is the box a mark of the same shape covers.
    const shape = { x: 0.18, y: 0.07, w: 0.44, h: 0.31 };
    for (const r of [0, 90, 180, 270]) {
      const asMark = covers(placeOnPage(shape, W, H, r));
      const asFrame = frameOnPage(shape, view, r);
      expect({
        x: Math.round(asFrame.x), y: Math.round(asFrame.y),
        w: Math.round(asFrame.width), h: Math.round(asFrame.height),
      }).toEqual(asMark);
    }
  });

  it("trims from the top of the page as seen, not the bottom", () => {
    // The top tenth taken off: PDF measures up, so what is left starts at the bottom and stops short.
    const at = frameOnPage({ x: 0, y: 0.1, w: 1, h: 0.9 }, view);
    expect(at).toEqual({ x: 0, y: 0, width: W, height: 720 });
  });

  it("starts from where a page already cropped once begins, not from zero", () => {
    const offset = { x: 50, y: 30, width: 400, height: 600 };
    const at = frameOnPage({ x: 0.25, y: 0.5, w: 0.5, h: 0.5 }, offset);
    expect(at).toEqual({ x: 50 + 100, y: 30, width: 200, height: 300 });
  });

  it("will not let the frame be dragged off the page or shut to nothing", () => {
    expect(clampFrame({ x: 1.4, y: -0.2, w: 0.5, h: 0.5 })).toMatchObject({ x: 0.5, y: 0 });
    expect(clampFrame({ x: 0, y: 0, w: 0, h: 0 }).w).toBeGreaterThan(0);
  });

  it("travels as an option's text, and an empty option means no frame yet", () => {
    const f = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    expect(readFrame(writeFrame(f))).toEqual(f);
    expect(readFrame("")).toBeNull();
    expect(readFrame("{oh dear")).toBeNull();
    expect(readFrame('{"x":1}')).toBeNull();
  });
});

describe("a picture keeps the shape it had on screen", () => {
  // A signature pad is 640x160 — four to one. Dropped into a box of any other shape, the picture
  // must keep its own proportions, not take the box's, because the editor shows it that way.
  const pad = { width: 640, height: 160 };

  it("fits a wide picture into a tall box without stretching it", () => {
    const at = { x: 100, y: 200, width: 300, height: 300, angle: 0 };
    const got = fitInside(at, pad);
    expect(got.width / got.height).toBeCloseTo(4);
    expect(got.width).toBe(300);          // as wide as the box allows
    expect(got.height).toBe(75);
    expect(got.x).toBe(100);              // and centred in what is left
    expect(got.y).toBe(200 + (300 - 75) / 2);
  });

  it("fits a wide picture into a wider box without stretching it", () => {
    const got = fitInside({ x: 0, y: 0, width: 800, height: 100, angle: 0 }, pad);
    expect(got.width / got.height).toBeCloseTo(4);
    expect(got.height).toBe(100);         // as tall as the box allows
    expect(got.x).toBe((800 - 400) / 2);
  });

  it("fills a box of its own shape exactly, with nothing left over", () => {
    expect(fitInside({ x: 10, y: 20, width: 320, height: 80, angle: 0 }, pad))
      .toEqual({ x: 10, y: 20, width: 320, height: 80 });
  });

  it("centres it along the box as the page is turned, not along the page", () => {
    // At a quarter turn the box's own width runs up the page, so the slack moves with it.
    const at = { x: 500, y: 100, width: 300, height: 300, angle: 90 };
    const got = fitInside(at, pad);
    expect(got.width).toBe(300);
    expect(got.height).toBe(75);
    // Offset of (0, 112.5) in the box's frame, turned a quarter: x drops by 112.5, y unchanged.
    expect(got.x).toBeCloseTo(500 - 112.5);
    expect(got.y).toBeCloseTo(100);
  });

  it("does not divide by zero on a picture with no size", () => {
    expect(fitInside({ x: 0, y: 0, width: 10, height: 10, angle: 0 }, { width: 0, height: 0 }))
      .toMatchObject({ width: 0, height: 0 });
  });
});

describe("typefaces", () => {
  it("names each face the way the PDF specification spells it", () => {
    expect(standardFont("sans")).toBe("Helvetica");
    expect(standardFont("sans", true)).toBe("Helvetica-Bold");
    expect(standardFont("sans", false, true)).toBe("Helvetica-Oblique");
    expect(standardFont("sans", true, true)).toBe("Helvetica-BoldOblique");
    expect(standardFont("mono", true, true)).toBe("Courier-BoldOblique");
  });

  it("gets Times right, which is spelt unlike the other two", () => {
    // Upright it is Times-Roman, not Times; and it slants to Italic, not Oblique.
    expect(standardFont("serif")).toBe("Times-Roman");
    expect(standardFont("serif", false, true)).toBe("Times-Italic");
    expect(standardFont("serif", true)).toBe("Times-Bold");
    expect(standardFont("serif", true, true)).toBe("Times-BoldItalic");
  });

  it("offers only faces that every PDF reader already has", () => {
    // The base-14. If one of these were wrong the file would still save and then fail to open.
    const base14 = new Set([
      "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique",
      "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic",
      "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique",
    ]);
    for (const f of FONTS) for (const bold of [false, true]) for (const italic of [false, true]) {
      expect(base14, `${f.id} bold=${bold} italic=${italic}`).toContain(standardFont(f.id, bold, italic));
    }
  });

  it("falls back to Helvetica when a mark says nothing about its face", () => {
    expect(standardFont()).toBe("Helvetica");
    expect(cssFont()).toMatch(/Helvetica/);
  });

  it("gives each family a css stack a browser can honour", () => {
    expect(cssFont("serif")).toMatch(/Times/);
    expect(cssFont("mono")).toMatch(/Courier/);
  });
});
