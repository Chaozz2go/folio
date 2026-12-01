import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { FileView } from "./FileView";
import { fileSize, groupOf } from "./fileKinds";

vi.mock("../api/shelf", () => ({
  pageFileInfo: vi.fn(),
  openPageFile: vi.fn(),
  fileUrl: (p: string) => `asset://${p}`,
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn() }));
const api = vi.mocked(shelfApi);

describe("FileView", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  it("shows the file and opens it with its program", async () => {
    api.pageFileInfo.mockResolvedValue({ path: "C:/Regal/B/01 K/02 Angebot.xlsx", size: 12_800 });
    api.openPageFile.mockResolvedValue(undefined);
    render(<FileView pageId="B/01 K/02 Angebot.xlsx" title="Angebot" onError={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByRole("heading")).toHaveTextContent("Angebot.xlsx");
    expect(screen.getByText(/13 KB/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Öffnen/ }));
    });
    expect(api.openPageFile).toHaveBeenCalledWith("B/01 K/02 Angebot.xlsx");
  });

  it("previews pictures", async () => {
    api.pageFileInfo.mockResolvedValue({ path: "C:/Regal/B/01 K/03 Plan.png", size: 2000 });
    render(<FileView pageId="B/01 K/03 Plan.png" title="Plan" onError={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByRole("img", { name: "Plan" })).toHaveAttribute("src", "asset://C:/Regal/B/01 K/03 Plan.png");
  });

  it("knows the kinds of files and their sizes", () => {
    expect(groupOf("xlsx")).toBe("sheet");
    expect(groupOf("ps1")).toBe("text");
    expect(groupOf("exe")).toBe("other");
    expect(fileSize(512)).toBe("512 Byte");
    expect(fileSize(3 * 1024 * 1024)).toBe("3 MB");
  });
});
