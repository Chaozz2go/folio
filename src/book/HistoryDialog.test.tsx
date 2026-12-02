import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HistoryDialog } from "./HistoryDialog";
import * as shelfApi from "../api/shelf";

vi.mock("../api/shelf", () => ({ listVersions: vi.fn(), readVersion: vi.fn(), readPage: vi.fn() }));
const api = vi.mocked(shelfApi);
const PAGE = "B/01 K/01 Seite.md";

describe("HistoryDialog", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  it("lists versions newest first and shows the chosen one", async () => {
    api.listVersions.mockResolvedValue([
      { id: "2000", time: new Date(2026, 10, 30, 14, 5).getTime() },
      { id: "1000", time: new Date(2026, 10, 29, 9, 30).getTime() },
    ]);
    api.readVersion.mockImplementation(async (_p, id) => (id === "2000" ? "# Neu" : "# Alt"));
    const onRestore = vi.fn().mockResolvedValue(undefined);
    render(<HistoryDialog pageId={PAGE} onRestore={onRestore} onClose={() => {}} />);
    const items = await screen.findAllByRole("option");
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining("30.11.2026, 14:05"),
      expect.stringContaining("29.11.2026, 09:30"),
    ]);
    expect(await screen.findByText("# Neu")).toBeInTheDocument();
    fireEvent.click(items[1]);
    expect(await screen.findByText("# Alt")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Diese Fassung wiederherstellen" }));
    await waitFor(() => expect(onRestore).toHaveBeenCalledWith("1000"));
  });

  it("explains an empty history", async () => {
    api.listVersions.mockResolvedValue([]);
    render(<HistoryDialog pageId={PAGE} onRestore={vi.fn()} onClose={() => {}} />);
    expect(await screen.findByText(/Noch keine früheren Fassungen/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Diese Fassung wiederherstellen" })).toBeNull();
  });

  it("shows a failing restore and stays open", async () => {
    api.listVersions.mockResolvedValue([{ id: "1", time: 1 }]);
    api.readVersion.mockResolvedValue("Text");
    const onClose = vi.fn();
    render(
      <HistoryDialog pageId={PAGE} onRestore={() => Promise.reject("kaputt")} onClose={onClose} />,
    );
    await screen.findByText("Text");
    fireEvent.click(screen.getByRole("button", { name: "Diese Fassung wiederherstellen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("kaputt");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("names who wrote a version and shows what changed since", async () => {
    api.listVersions.mockResolvedValue([{ id: "1000", time: new Date(2026, 10, 29, 9, 30).getTime(), author: "Anna" }]);
    api.readVersion.mockResolvedValue("# Titel\nalt\nbleibt");
    api.readPage.mockResolvedValue("# Titel\nneu\nbleibt");
    render(<HistoryDialog pageId={PAGE} onRestore={vi.fn()} onClose={() => {}} />);
    expect(await screen.findByRole("option")).toHaveTextContent("Anna");
    await screen.findByText(/alt/);
    fireEvent.click(screen.getByRole("button", { name: "Was sich seitdem geändert hat" }));
    const diff = await screen.findByLabelText("Änderungen seit dieser Fassung");
    await waitFor(() => expect(diff.querySelector(".diff-removed")).toHaveTextContent("alt"));
    expect(diff.querySelector(".diff-added")).toHaveTextContent("neu");
    expect(api.readPage).toHaveBeenCalledWith(PAGE);
  });
});
