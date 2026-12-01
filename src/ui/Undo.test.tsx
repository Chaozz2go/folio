import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UNDO_MS, UndoProvider, useOfferUndo } from "./Undo";
import * as shelfApi from "../api/shelf";

vi.mock("../api/shelf", () => ({ restoreDeleted: vi.fn(), finishDeleted: vi.fn() }));
const api = vi.mocked(shelfApi);

function Deleter({ onRestored = vi.fn(), onError = vi.fn(), token = "ab12" }) {
  const offer = useOfferUndo();
  return (
    <button type="button" onClick={() => offer({ token, message: "„Seite“ gelöscht", onRestored, onError })}>
      löschen
    </button>
  );
}

describe("undo after deleting", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    api.finishDeleted.mockResolvedValue(undefined);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("brings the entry back on Rückgängig", async () => {
    api.restoreDeleted.mockResolvedValue("B/01 K/02 Seite.md");
    const onRestored = vi.fn();
    render(<UndoProvider><Deleter onRestored={onRestored} /></UndoProvider>);
    fireEvent.click(screen.getByText("löschen"));
    expect(screen.getByRole("status")).toHaveTextContent("„Seite“ gelöscht");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Rückgängig/ })));
    expect(api.restoreDeleted).toHaveBeenCalledWith("ab12");
    expect(onRestored).toHaveBeenCalledWith("B/01 K/02 Seite.md");
    expect(screen.queryByRole("status")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS + 100));
    expect(api.finishDeleted).not.toHaveBeenCalled();
  });

  it("sends it to the trash when the time is over, or the next deletion comes", async () => {
    render(
      <UndoProvider>
        <Deleter />
        <Deleter token="cd34" />
      </UndoProvider>,
    );
    fireEvent.click(screen.getAllByText("löschen")[0]);
    fireEvent.click(screen.getAllByText("löschen")[1]);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.finishDeleted).toHaveBeenCalledWith("ab12");
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS + 100));
    expect(api.finishDeleted).toHaveBeenCalledWith("cd34");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reports a failed restore", async () => {
    api.restoreDeleted.mockRejectedValue(new Error("Kapitel fehlt"));
    const onError = vi.fn();
    render(<UndoProvider><Deleter onError={onError} /></UndoProvider>);
    fireEvent.click(screen.getByText("löschen"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Rückgängig/ })));
    expect(onError).toHaveBeenCalledWith("Zurückholen fehlgeschlagen: Kapitel fehlt");
  });

  it("without the frame (tests, old views) goes to the trash at once", async () => {
    render(<Deleter />);
    fireEvent.click(screen.getByText("löschen"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.finishDeleted).toHaveBeenCalledWith("ab12");
  });
});
