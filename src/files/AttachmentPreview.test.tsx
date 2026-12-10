import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { AttachmentPreview, looksLikeText } from "./AttachmentPreview";

vi.mock("../api/shelf", () => ({ attachmentInfo: vi.fn(), openAttachment: vi.fn(), fileUrl: (p: string) => `asset://${p}` }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn(() => Promise.resolve()) }));
const api = vi.mocked(shelfApi);

const LOG =
  "12:00:01 postfix started\n12:00:05 connect from mx1\n12:00:07 ERROR relay denied\n12:00:09 disconnect\n12:01:00 ERROR timeout\n";

function serve(bytes: Uint8Array | string) {
  const body = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(body.buffer.slice(0)) })),
  );
}

describe("AttachmentPreview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.openAttachment.mockResolvedValue(undefined);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows a log with line numbers and finds the lines with the search word", async () => {
    api.attachmentInfo.mockResolvedValue({ path: "C:/Regal/INC/dateien/postfix.log", size: LOG.length });
    serve(LOG);
    render(<AttachmentPreview bookId="INC" href="../dateien/postfix.log" onClose={vi.fn()} onError={vi.fn()} />);
    const dialog = await screen.findByRole("dialog", { name: "postfix.log" });
    expect(await within(dialog).findByText("12:00:05 connect from mx1")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("In der Datei suchen"), { target: { value: "error" } });
    expect(within(dialog).getByText("2 Treffer")).toBeInTheDocument();
    // Only the lines with hits, unless switched off.
    const lines = within(dialog).getAllByRole("row");
    expect(lines.map((l) => l.textContent)).toEqual(["312:00:07 ERROR relay denied", "512:01:00 ERROR timeout"]);
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Nur Trefferzeilen" }));
    expect(within(dialog).getAllByRole("row")).toHaveLength(5);
  });

  it("offers the program and the folder for a capture, which it cannot show", async () => {
    api.attachmentInfo.mockResolvedValue({ path: "C:/Regal/INC/dateien/core.pcap", size: 2048 });
    serve(new Uint8Array([212, 195, 178, 161, 2, 0, 4, 0, 0, 0, 0, 0]));
    render(<AttachmentPreview bookId="INC" href="../dateien/core.pcap" onClose={vi.fn()} onError={vi.fn()} />);
    const dialog = await screen.findByRole("dialog", { name: "core.pcap" });
    expect(await within(dialog).findByText(/Wireshark/)).toBeInTheDocument();
    expect(within(dialog).getByText("2 KB")).toBeInTheDocument();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /Mit Programm öffnen/ })));
    expect(api.openAttachment).toHaveBeenCalledWith("INC", "../dateien/core.pcap");
  });

  it("tells text from binary by the bytes, not the name", () => {
    expect(looksLikeText(new TextEncoder().encode("ä ö ü – Zeile\r\n\tweiter"))).toBe(true);
    expect(looksLikeText(new Uint8Array([212, 195, 178, 161, 0, 0]))).toBe(false);
    expect(looksLikeText(new Uint8Array([]))).toBe(true);
  });
});
