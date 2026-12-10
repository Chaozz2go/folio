import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BookCover, longestWord, motifFor } from "./BookCover";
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

  it("renders title, subtitle and symbol; counts stand below the cover", () => {
    const { container } = render(<BookCover book={{ ...book, subtitle: "Rezepte und Tipps", icon: "chef-hat" }} size="large" />);
    expect(screen.getByText("Kochen")).toBeInTheDocument();
    expect(screen.getByText("Rezepte und Tipps")).toBeInTheDocument();
    expect(container.querySelector(".cover-icon svg")).not.toBeNull();
    expect(screen.queryByText("2 Kapitel · 3 Seiten")).toBeNull();
  });

  it("shows counts with singular forms on an own cover image", () => {
    render(<BookCover book={{ ...book, cover: "C:/R/K/cover.png", chapterCount: 1, pageCount: 1 }} size="large" />);
    expect(screen.getByText("1 Kapitel · 1 Seite")).toBeInTheDocument();
  });

  it("draws a gradient of the color with dark or light text to suit it", () => {
    const { container } = render(<BookCover book={book} size="large" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.background).toContain("linear-gradient");
    expect(root).toHaveClass("cover-dark");
    expect(container.querySelector("img")).toBeNull();
    cleanup();
    const light = render(<BookCover book={{ ...book, color: "#e8e1d3" }} size="large" />);
    expect(light.container.firstElementChild).toHaveClass("cover-light");
  });

  it("picks a picture that suits the color", () => {
    expect(motifFor("#2f5d4a")).toBe("waves");
    expect(motifFor("#2b3442")).toBe("mountains");
    expect(motifFor("#e8e1d3")).toBe("leaf");
    expect(motifFor("#ece8df")).toBe("lines");
  });

  it("shows the ribbon of a favorite", () => {
    const { container, rerender } = render(<BookCover book={book} size="large" />);
    expect(container.querySelector(".cover-ribbon")).toBeNull();
    rerender(<BookCover book={book} size="large" favorite />);
    expect(container.querySelector(".cover-ribbon")).not.toBeNull();
  });

  it("shows the cover image with overlay", () => {
    const { container } = render(<BookCover book={{ ...book, cover: "C:/R/Kochen/cover.png" }} size="large" />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("asset://C:/R/Kochen/cover.png");
    expect(container.querySelector(".book-cover-overlay")).not.toBeNull();
  });

  it("appends a cache-busting version", () => {
    const { container } = render(<BookCover book={{ ...book, cover: "C:/R/Kochen/cover.png" }} size="mini" version={5} />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("asset://C:/R/Kochen/cover.png?v=5");
  });
});

describe("longestWord", () => {
  it("counts the letters of the longest word, also across hyphens and slashes", () => {
    expect(longestWord("Betriebshandbuch")).toBe(16);
    expect(longestWord("Persönliche Notizen")).toBe(11);
    expect(longestWord("IT-Handbuch")).toBe(8);
    expect(longestWord("")).toBe(1);
  });
});
