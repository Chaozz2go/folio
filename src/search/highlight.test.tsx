import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { highlight } from "./highlight";

const html = (snippet: string, ranges: [number, number][]) => render(<p>{highlight(snippet, ranges)}</p>).container.innerHTML;

describe("highlight", () => {
  it("wraps a range in mark", () => {
    expect(html("abc def", [[4, 7]])).toBe("<p>abc <mark>def</mark></p>");
  });

  it("returns plain text without ranges", () => {
    expect(html("abc", [])).toBe("<p>abc</p>");
  });

  it("uses char offsets for umlauts and emoji", () => {
    expect(
      html("Müßig 😀 Äpfel", [
        [0, 5],
        [8, 13],
      ]),
    ).toBe("<p><mark>Müßig</mark> 😀 <mark>Äpfel</mark></p>");
  });

  it("merges overlapping and adjacent ranges and clamps out-of-range ones", () => {
    expect(
      html("abcdef", [
        [3, 5],
        [1, 3],
        [2, 4],
        [5, 99],
      ]),
    ).toBe("<p>a<mark>bcdef</mark></p>");
  });
});
