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
  akteImport: vi.fn(),
  createExampleList: vi.fn(),
  listDocLists: vi.fn(),
  setAkteList: vi.fn(),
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

const LIST = {
  pageId: "V/01 K/01 L.md",
  title: "L",
  types: [
    { nr: "01", name: "Erstantrag" },
    { nr: "07", name: "Einkommensnachweis" },
  ],
};
const loose = (name: string, extra: object = {}) => ({
  name,
  path: `/r/2025/Max/${name}`,
  size: 10,
  settling: false,
  printable: true,
  suggested: null,
  ...extra,
});
const filed = (n: string, t: string) => ({
  pageId: `2025/Max/01 Akte/${n}`,
  name: n,
  docType: t,
  known: true,
  printable: true,
  path: `/r/2025/Max/01 Akte/${n}`,
});
const VIEW: View = {
  list: LIST,
  loose: [loose("07_gehalt.pdf", { suggested: "Einkommensnachweis" }), loose("neu.pdf", { settling: true }), loose("scan.pdf")],
  filed: [filed("01 Erstantrag.pdf", "Erstantrag"), filed("02 Einkommensnachweis.pdf", "Einkommensnachweis")],
};

describe("AkteView", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.akteView.mockResolvedValue(VIEW);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })),
    );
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

  it("works through a stack of scans in the order they came, counting along", async () => {
    render(<AkteView bookId="2025/Max" title="Max" stack={["scan.pdf", "07_gehalt.pdf"]} onOpenPage={vi.fn()} onError={vi.fn()} />);
    await screen.findByText("07_gehalt.pdf");
    expect(screen.getByText("Vorschau scan.pdf")).toBeInTheDocument();
    expect(screen.getByText("1 von 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Dokumentart"), { target: { value: "Erstantrag" } });
    api.akteView.mockResolvedValue({ ...VIEW, loose: VIEW.loose.filter((l) => l.name !== "scan.pdf") });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Zuordnen" }));
    });
    expect(await screen.findByText("Vorschau 07_gehalt.pdf")).toBeInTheDocument();
    expect(screen.getByText("2 von 2")).toBeInTheDocument();
  });

  it("starts with the first of the files dropped on it", async () => {
    api.akteImport.mockImplementation(async (_b: string, name: string) => name);
    await show();
    api.akteView.mockResolvedValue({ ...VIEW, loose: [...VIEW.loose, loose("b.pdf"), loose("a.pdf")] });
    await act(async () => {
      fireEvent.drop(screen.getByRole("region", { name: "Noch zuzuordnen" }).closest(".akte")!, {
        dataTransfer: { files: [new File(["x"], "b.pdf"), new File(["x"], "a.pdf")], types: ["Files"] },
      });
    });
    expect(await screen.findByText("Vorschau b.pdf")).toBeInTheDocument();
    expect(screen.getByText("1 von 2")).toBeInTheDocument();
  });

  it("makes printing the main action only once nothing waits to be filed", async () => {
    await show();
    expect(screen.getByRole("button", { name: /Akte drucken/ })).not.toHaveClass("primary");
    cleanup();
    api.akteView.mockResolvedValue({ ...VIEW, loose: [] });
    render(<AkteView bookId="2025/Max" title="Max" onOpenPage={vi.fn()} onError={vi.fn()} />);
    expect(await screen.findByRole("button", { name: /Akte drucken/ })).toHaveClass("primary");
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

  it("lets you choose the list when there are several", async () => {
    api.akteView.mockResolvedValue({ list: null, loose: [loose("scan.pdf")], filed: [] });
    api.listDocLists.mockResolvedValue([LIST, { pageId: "V/01 K/02 M.md", title: "Master", types: [] }]);
    render(<AkteView bookId="2025/Max" title="Max" onOpenPage={vi.fn()} onError={vi.fn()} />);
    api.setAkteList.mockResolvedValue(undefined);
    const pick = await screen.findByLabelText("Dokumentliste der Akte");
    api.akteView.mockResolvedValue(VIEW);
    fireEvent.change(pick, { target: { value: "V/01 K/02 M.md" } });
    await waitFor(() => expect(api.setAkteList).toHaveBeenCalledWith("2025/Max", "V/01 K/02 M.md"));
    await waitFor(() => expect(api.akteView).toHaveBeenCalledTimes(2));
  });

  it("does not open an empty print when nothing could be read", async () => {
    merge.mergeDocuments.mockResolvedValue({ pdf: new Uint8Array([1]), skipped: ["01 Erstantrag.pdf", "02 Einkommensnachweis.pdf"] });
    await show();
    fireEvent.click(screen.getByRole("button", { name: /Akte drucken/ }));
    const dialog = screen.getByRole("dialog", { name: "Akte drucken" });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Drucken" }));
    });
    expect(api.printPdf).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("alert")).toHaveTextContent("01 Erstantrag.pdf");
  });

  it("names a document that is gone meanwhile", async () => {
    merge.mergeDocuments.mockImplementation(async (files) => ({ pdf: new Uint8Array([1]), skipped: [], files }) as never);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({ ok: !url.includes("01 Erstantrag"), arrayBuffer: async () => new ArrayBuffer(4) })),
    );
    await show();
    fireEvent.click(screen.getByRole("button", { name: /Akte drucken/ }));
    const dialog = screen.getByRole("dialog", { name: "Akte drucken" });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Drucken" }));
    });
    expect(merge.mergeDocuments.mock.calls[0][0].map((f) => f.name)).toEqual(["02 Einkommensnachweis.pdf"]);
    // Nothing goes out incomplete without asking.
    expect(api.printPdf).not.toHaveBeenCalled();
    const alert = within(dialog).getByRole("alert");
    expect(alert).toHaveTextContent("1 von 2 Dokumenten bereit. Es fehlt: 01 Erstantrag.pdf");
    // Tried again: still missing. Then on with the one there is.
    await act(async () => {
      fireEvent.click(within(alert).getByRole("button", { name: "Erneut versuchen" }));
    });
    expect(merge.mergeDocuments).toHaveBeenCalledTimes(2);
    expect(api.printPdf).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Mit 1 Dokument fortfahren" }));
    });
    expect(api.printPdf).toHaveBeenCalledTimes(1);
  });

  it("asks before saving an incomplete PDF too, and saves where chosen", async () => {
    merge.mergeDocuments.mockImplementation(async () => ({ pdf: new Uint8Array([1]), skipped: [] }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({ ok: !url.includes("01 Erstantrag"), arrayBuffer: async () => new ArrayBuffer(4) })),
    );
    const dialogApi = await import("@tauri-apps/plugin-dialog");
    vi.mocked(dialogApi.save).mockResolvedValue("C:/out.pdf");
    await show();
    fireEvent.click(screen.getByRole("button", { name: /Akte drucken/ }));
    const dialog = screen.getByRole("dialog", { name: "Akte drucken" });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Speichern unter…" }));
    });
    expect(api.saveExport).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Mit 1 Dokument fortfahren" }));
    });
    expect(api.saveExport).toHaveBeenCalledWith("C:/out.pdf", expect.any(Uint8Array));
  });

  it("chooses all or none at once and counts the chosen", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: /Akte drucken/ }));
    const dialog = screen.getByRole("dialog", { name: "Akte drucken" });
    expect(within(dialog).getByText("2 von 2 ausgewählt")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keine" }));
    expect(
      within(dialog)
        .getAllByRole("checkbox")
        .some((b) => (b as HTMLInputElement).checked),
    ).toBe(false);
    expect(within(dialog).getByText("0 von 2 ausgewählt")).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole("checkbox")[1]);
    expect(within(dialog).getByText("1 von 2 ausgewählt")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Alle" }));
    expect(within(dialog).getByText("2 von 2 ausgewählt")).toBeInTheDocument();
  });

  it("says why the order may be off", async () => {
    api.akteView.mockResolvedValue({ ...VIEW, note: "Anna arbeitet gerade in dieser Akte; die Reihenfolge wird danach angepasst." });
    await show();
    expect(screen.getByText(/Anna arbeitet gerade in dieser Akte/)).toBeInTheDocument();
  });
});
