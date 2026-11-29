import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BookCover } from "./BookCover";
import type { BookSummary } from "../api/types";

vi.mock("../api/shelf", () => ({ fileUrl: (p: string) => `asset://${p}` }));

const book: BookSummary = {
  id: "Kochen",
  title: "Kochen",
  color: "#2980b9",
  cover: null,
  chapterCount: 2,
  pageCount: 3,
  regal: null,
};

describe("BookCover", () => {
  afterEach(cleanup);

  it("renders title and counts", () => {
    render(<BookCover book={book} size="large" />);
    expect(screen.getByText("Kochen")).toBeInTheDocument();
    expect(screen.getByText("2 Kapitel · 3 Seiten")).toBeInTheDocument();
  });

  it("uses singular forms", () => {
    render(<BookCover book={{ ...book, chapterCount: 1, pageCount: 1, regal: null }} size="large" />);
    expect(screen.getByText("1 Kapitel · 1 Seite")).toBeInTheDocument();
  });

  it("uses a gradient of the color without cover", () => {
    const { container } = render(<BookCover book={book} size="large" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.background).toContain("linear-gradient");
    expect(root.style.background.toLowerCase()).toMatch(/#2980b9|rgb\(41, 128, 185\)/);
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows the cover image with overlay", () => {
    const { container } = render(
      <BookCover book={{ ...book, cover: "C:/R/Kochen/cover.png" }} size="large" />,
    );
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("asset://C:/R/Kochen/cover.png");
    expect(container.querySelector(".book-cover-overlay")).not.toBeNull();
  });

  it("appends a cache-busting version", () => {
    const { container } = render(
      <BookCover book={{ ...book, cover: "C:/R/Kochen/cover.png" }} size="mini" version={5} />,
    );
    expect(container.querySelector("img")!.getAttribute("src")).toBe(
      "asset://C:/R/Kochen/cover.png?v=5",
    );
  });
});
