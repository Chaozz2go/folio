import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import * as mergeMod from "./merge";
import type { AkteView as View } from "../api/types";
import { AkteView } from "./AkteView";

vi.mock("../api/shelf", () => ({
  akteView: vi.fn(),
  akteAssign: vi.fn(),
  akteUnassign: vi.fn(),
  createExampleList: vi.fn(),
  printPdf: vi.fn(),
  saveExport: vi.fn(),
  fileUrl: (p: string) => `asset://${p}`,
}));
vi.mock("./merge", async (orig) => ({
  ...(await orig<typeof import("./merge")>()),
  mergeDocuments: vi.fn(),
}));
vi.mock("./FilePreview", () => ({ FilePreview: ({ name }: { name: string }) => <div>Vorschau {name}</div> }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("../state/AppState", () => ({ useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);
const merge = vi.mocked(mergeMod);

const LIST = { pageId: "V/01 K/01 L.md", title: "L", types: [{ nr: "01", name: "Erstantrag" }, { nr: "07", name: "Einkommensnachweis" }] };
const loose = (name: string, extra: object = {}) => ({ name, path: `/r/2025/Max/${name}`, size: 10, settling: false, printable: true, suggested: null, ...extra });
const filed = (n: string, t: string) => ({ pageId: `2025/Max/01 Akte/${n}`, name: n, docType: t, known: true, printable: true, path: `/r/2025/Max/01 Akte/${n}` });
const VIEW: View = {
  list: LIST,
  loose: [loose("07_gehalt.pdf", { suggested: "Einkommensnachweis" }), loose("neu.pdf", { settling: true }), loose("scan.pdf")],
  filed: [filed("01 Erstantrag.pdf", "Erstantrag"), filed("02 Einkommensnachweis.pdf", "Einkommensnachweis")],
};

describe("AkteView", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.akteView.mockResolvedValue(VIEW);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const show = async () => {
    render(<AkteView bookId="2025/Max" title="Max" onOpenPage={vi.fn()} onError={vi.fn()} />);
    await screen.findByText("07_gehalt.pdf");
  };

  it("suggests the kind from the file name and files it", async () => {
    await show();
    fireEvent.click(screen.getByText("07_gehalt.pdf"));
    expect(screen.getByLabelText("Dokumentart")).toHaveValue("Einkommensnachweis");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Zuordnen" }));
    });
    expect(api.akteAssign).toHaveBeenCalledWith("2025/Max", "07_gehalt.pdf", "Einkommensnachweis");
  });

  it("waits for files still being copied", async () => {
    await show();
    fireEvent.click(screen.getByText("neu.pdf"));
    expect(screen.getByText("Die Datei wird noch kopiert …")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zuordnen" })).toBeDisabled();
  });

  it("prints the chosen documents as one PDF named after the Akte", async () => {
    merge.mergeDocuments.mockResolvedValue({ pdf: new Uint8Array([1]), skipped: [] });
    await show();
    fireEvent.click(screen.getByRole("button", { name: /Akte drucken/ }));
    const dialog = screen.getByRole("dialog", { name: "Akte drucken" });
    const boxes = within(dialog).getAllByRole("checkbox");
    expect(boxes).toHaveLength(2);
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    fireEvent.click(boxes[0]);
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Drucken" }));
    });
    await waitFor(() => expect(api.printPdf).toHaveBeenCalled());
    const files = merge.mergeDocuments.mock.calls[0][0];
    expect(files.map((f) => f.name)).toEqual(["02 Einkommensnachweis.pdf"]);
    expect(api.printPdf.mock.calls[0][0]).toMatch(/^Max \d{4}-\d{2}-\d{2} \d{2}-\d{2}\.pdf$/);
  });

  it("offers an example list when there is none", async () => {
    api.akteView.mockResolvedValue({ list: null, loose: [loose("scan.pdf")], filed: [] });
    api.createExampleList.mockResolvedValue("Vorgaben/01 Listen/01 Dokumentliste BAföG.md");
    render(<AkteView bookId="2025/Max" title="Max" onOpenPage={vi.fn()} onError={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Beispiel-Liste anlegen" }));
    await waitFor(() => expect(api.createExampleList).toHaveBeenCalled());
  });
});
