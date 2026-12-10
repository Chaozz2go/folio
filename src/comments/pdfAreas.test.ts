// @vitest-environment node
import { describe, expect, it } from "vitest";
import { areaRects } from "./pdfAreas";

const box = { left: 100, top: 200, width: 400, height: 800 };

describe("areaRects", () => {
  it("turns the marked text's boxes into fractions of the page, one per line", () => {
    const rects = areaRects(
      [
        { left: 140, top: 240, width: 100, height: 16 },
        { left: 240, top: 241, width: 60, height: 15 },
        { left: 140, top: 260, width: 80, height: 16 },
        { left: 900, top: 900, width: 10, height: 10 },
      ],
      box,
    );
    expect(rects).toHaveLength(2);
    const [a, b] = rects;
    expect(a[0]).toBeCloseTo(0.1);
    expect(a[1]).toBeCloseTo(0.05);
    expect(a[2]).toBeCloseTo(0.4);
    expect(b[1]).toBeCloseTo(0.075);
  });

  it("works with the browser's own boxes (their sizes are getters)", () => {
    class R {
      constructor(
        private l: number,
        private t: number,
        private w: number,
        private h: number,
      ) {}
      get left() {
        return this.l;
      }
      get top() {
        return this.t;
      }
      get width() {
        return this.w;
      }
      get height() {
        return this.h;
      }
    }
    const [r] = areaRects([new R(140, 240, 100, 16)], new R(100, 200, 400, 800));
    expect(r.every((v) => Number.isFinite(v))).toBe(true);
    expect(r[0]).toBeCloseTo(0.1);
  });

  it("drops empty boxes", () => {
    expect(areaRects([{ left: 150, top: 250, width: 0, height: 10 }], box)).toEqual([]);
  });
});
