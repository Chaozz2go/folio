import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Backlinks } from "./Backlinks";
import * as shelfApi from "../api/shelf";

vi.mock("../api/shelf", () => ({ backlinks: vi.fn() }));
const changed = vi.hoisted(() => ({ cb: null as null | ((ids: string[]) => void) }));
vi.mock("../state/AppState", () => ({
  useShelfChanged: (cb: (ids: string[]) => void) => {
    changed.cb = cb;
  },
}));
const api = vi.mocked(shelfApi);

describe("Backlinks", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  it("lists the pages that refer here and opens one on click", async () => {
    api.backlinks.mockResolvedValue([
      { pageId: "Q/01 K/01 S.md", bookId: "Q", label: "Quelle › K › S" },
    ]);
    const onOpen = vi.fn();
    render(<Backlinks pageId="Z/01 K/01 S.md" onOpen={onOpen} />);
    fireEvent.click(await screen.findByText("Quelle › K › S"));
    expect(api.backlinks).toHaveBeenCalledWith("Z/01 K/01 S.md");
    expect(screen.getByRole("heading", { name: "Backlinks (1)" })).toBeInTheDocument();
    expect(onOpen).toHaveBeenCalledWith("Q", "Q/01 K/01 S.md");
  });

  it("says so without references and reloads on shelf changes", async () => {
    api.backlinks.mockResolvedValue([]);
    render(<Backlinks pageId="Z/01 K/01 S.md" onOpen={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByText("Keine andere Seite verweist hierher.")).toBeInTheDocument();
    api.backlinks.mockResolvedValue([{ pageId: "Q/1/1.md", bookId: "Q", label: "Neu › 1 › 1" }]);
    await act(async () => changed.cb!(["Q/1/1.md"]));
    expect(await screen.findByText("Neu › 1 › 1")).toBeInTheDocument();
  });
});
