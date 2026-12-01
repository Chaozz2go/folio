import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import App from "./App";
import * as shelfApi from "./api/shelf";
import { open } from "@tauri-apps/plugin-dialog";
import { act } from "@testing-library/react";
import { runBackgroundExtraction } from "./pdf/backgroundExtract";

vi.mock("./api/shelf", () => ({
  getShelfPath: vi.fn(),
  setShelfPath: vi.fn(),
  scanShelf: vi.fn(),
  bookAbsPath: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
const events = vi.hoisted(() => ({ handlers: [] as ((e: { payload: unknown }) => void)[] }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_name: string, h: (e: { payload: unknown }) => void) => {
    events.handlers.push(h);
    return () => {};
  }),
}));
vi.mock("./pdf/backgroundExtract", () => ({ runBackgroundExtraction: vi.fn() }));

const api = vi.mocked(shelfApi);
const dialog = vi.mocked(open);

describe("App", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    events.handlers = [];
    api.scanShelf.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("shows first-start screen when no shelf path is set", async () => {
    api.getShelfPath.mockResolvedValue(null);
    render(<App />);
    expect(await screen.findByText("Bestehenden Ordner wählen")).toBeInTheDocument();
  });

  it("renders nothing while the path is loading", () => {
    api.getShelfPath.mockReturnValue(new Promise(() => {}));
    render(<App />);
    expect(screen.queryByText("Bestehenden Ordner wählen")).toBeNull();
    expect(screen.queryByRole("heading", { level: 1, name: "Bücherregal" })).toBeNull();
  });

  it("shows the shelf when a path is set", async () => {
    api.getShelfPath.mockResolvedValue("C:/Regal");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Bücherregal" })).toBeInTheDocument();
  });

  it("extracts pdf text again for every external change batch except pure page edits", async () => {
    api.getShelfPath.mockResolvedValue("C:/Regal");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Bücherregal" })).toBeInTheDocument();
    const runs = vi.mocked(runBackgroundExtraction);
    await vi.waitFor(() => expect(runs).toHaveBeenCalledTimes(1));
    const emit = (ids: string[]) =>
      act(() => events.handlers.forEach((h) => h({ payload: { ids } })));
    emit(["B/01 K/01 a.pdf"]);
    expect(runs).toHaveBeenCalledTimes(2);
    emit(["B/02 Neu"]);
    expect(runs).toHaveBeenCalledTimes(3);
    emit(["B/01 K/01 Seite.md", "B/01 K/02 x.md"]);
    expect(runs).toHaveBeenCalledTimes(3);
  });

  it("creates a Bücherregal subfolder in the chosen folder", async () => {
    api.getShelfPath.mockResolvedValue(null);
    api.setShelfPath.mockResolvedValue(undefined);
    dialog.mockResolvedValue("C:/Dokumente");
    render(<App />);
    fireEvent.click(await screen.findByText("Neuen Regal-Ordner anlegen"));
    expect(await screen.findByRole("heading", { level: 1, name: "Bücherregal" })).toBeInTheDocument();
    expect(api.setShelfPath).toHaveBeenCalledWith("C:/Dokumente/Bücherregal");
  });

  it("uses an existing folder as chosen", async () => {
    api.getShelfPath.mockResolvedValue(null);
    api.setShelfPath.mockResolvedValue(undefined);
    dialog.mockResolvedValue("C:/Alt");
    render(<App />);
    fireEvent.click(await screen.findByText("Bestehenden Ordner wählen"));
    expect(await screen.findByRole("heading", { level: 1, name: "Bücherregal" })).toBeInTheDocument();
    expect(api.setShelfPath).toHaveBeenCalledWith("C:/Alt");
  });

  it("does nothing when the dialog is cancelled", async () => {
    api.getShelfPath.mockResolvedValue(null);
    dialog.mockResolvedValue(null);
    render(<App />);
    fireEvent.click(await screen.findByText("Bestehenden Ordner wählen"));
    await vi.waitFor(() => expect(dialog).toHaveBeenCalled());
    expect(api.setShelfPath).not.toHaveBeenCalled();
    expect(screen.getByText("Bestehenden Ordner wählen")).toBeInTheDocument();
  });

  it("shows the error when setShelfPath rejects", async () => {
    api.getShelfPath.mockResolvedValue(null);
    api.setShelfPath.mockRejectedValue("Ordner nicht beschreibbar");
    dialog.mockResolvedValue("C:/Alt");
    render(<App />);
    fireEvent.click(await screen.findByText("Bestehenden Ordner wählen"));
    expect(await screen.findByText("Ordner nicht beschreibbar")).toBeInTheDocument();
  });

  it("changes the shelf folder from the shelf header", async () => {
    api.getShelfPath.mockResolvedValue("C:/Regal");
    api.setShelfPath.mockResolvedValue(undefined);
    dialog.mockResolvedValue("C:/Neu");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Einstellungen" }));
    fireEvent.click(await screen.findByText("Regal-Ordner ändern…"));
    await vi.waitFor(() => expect(api.setShelfPath).toHaveBeenCalledWith("C:/Neu"));
    expect(await screen.findByRole("heading", { level: 1, name: "Bücherregal" })).toBeInTheDocument();
  });
});
