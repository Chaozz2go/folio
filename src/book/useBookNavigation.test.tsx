import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("../api/shelf", () => ({ openAttachment: vi.fn(), resolveLink: vi.fn() }));

import { openUrl } from "@tauri-apps/plugin-opener";
import * as shelfApi from "../api/shelf";
import { UnresolvedConflictError } from "./ConflictDialog";
import { useLeave } from "./useBookNavigation";

const api = vi.mocked(shelfApi);
const opened = vi.mocked(openUrl);

function setup(flushAll: () => Promise<void> = () => Promise.resolve()) {
  const props = {
    flushAll: vi.fn(flushAll),
    setLeaveGuard: vi.fn(),
    bookId: "Handbuch",
    pageId: "Handbuch/01 PKI/01 CA.md",
    openBook: vi.fn(),
    onPreview: vi.fn(),
    onError: vi.fn(),
  };
  const { result, unmount } = renderHook(() => useLeave(props));
  return { props, result, unmount };
}

describe("following a link in a page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    opened.mockResolvedValue(undefined);
    api.openAttachment.mockResolvedValue(undefined);
  });

  it("gives web and mail links to the system, without saving or leaving", async () => {
    const { props, result } = setup();
    await act(() => result.current.followLink("https://example.org/x"));
    await act(() => result.current.followLink("MAILTO:team@example.org"));
    expect(opened.mock.calls.map((c) => c[0])).toEqual(["https://example.org/x", "MAILTO:team@example.org"]);
    expect(props.flushAll).not.toHaveBeenCalled();
    expect(props.openBook).not.toHaveBeenCalled();
  });

  it("shows a text file of the book in the preview and opens other files with their program", async () => {
    const { props, result } = setup();
    await act(() => result.current.followLink("<../dateien/server.log>"));
    expect(props.onPreview).toHaveBeenCalledWith("<../dateien/server.log>");
    await act(() => result.current.followLink("../dateien/bericht.docx"));
    await act(() => result.current.followLink("../bilder/plan.png"));
    expect(api.openAttachment.mock.calls).toEqual([
      ["Handbuch", "../dateien/bericht.docx"],
      ["Handbuch", "../bilder/plan.png"],
    ]);
    expect(api.resolveLink).not.toHaveBeenCalled();
  });

  it("saves first, then opens a page of the same book in the same tab and another book in a new one", async () => {
    const { props, result } = setup();
    api.resolveLink.mockResolvedValueOnce({ bookId: "Handbuch", pageId: "Handbuch/01 PKI/02 CRL.md" } as never);
    await act(() => result.current.followLink("02 CRL.md"));
    expect(props.flushAll).toHaveBeenCalledTimes(1);
    expect(props.openBook).toHaveBeenLastCalledWith("Handbuch", "Handbuch/01 PKI/02 CRL.md", { newTab: false });

    api.resolveLink.mockResolvedValueOnce({ bookId: "Runbooks", pageId: "Runbooks/01 A/01 B.md" } as never);
    await act(() => result.current.followLink("../../Runbooks/01 A/01 B.md"));
    expect(props.openBook).toHaveBeenLastCalledWith("Runbooks", "Runbooks/01 A/01 B.md", { newTab: true });

    api.resolveLink.mockResolvedValueOnce({ bookId: "Handbuch", pageId: "Handbuch/01 PKI/03 OCSP.md" } as never);
    await act(() => result.current.followLink("03 OCSP.md", undefined, true));
    expect(props.openBook).toHaveBeenLastCalledWith("Handbuch", "Handbuch/01 PKI/03 OCSP.md", { newTab: true });
  });

  it("says so when the target is gone, and stays", async () => {
    const { props, result } = setup();
    api.resolveLink.mockResolvedValueOnce(null as never);
    await act(() => result.current.followLink("weg.md"));
    expect(props.onError).toHaveBeenCalledWith("Verweis-Ziel gibt es nicht mehr.");
    expect(props.openBook).not.toHaveBeenCalled();
  });

  it("stays on the page when saving fails, and says why", async () => {
    const { props, result } = setup(() => Promise.reject(new Error("Netzlaufwerk weg")));
    api.resolveLink.mockResolvedValue({ bookId: "Handbuch", pageId: "Handbuch/01 PKI/02 CRL.md" } as never);
    await act(() => result.current.followLink("02 CRL.md"));
    expect(props.openBook).not.toHaveBeenCalled();
    expect(props.onError).toHaveBeenCalledWith("Speichern fehlgeschlagen: Netzlaufwerk weg");
  });

  it("asks to settle a conflict first instead of leaving", async () => {
    const { props, result } = setup(() => Promise.reject(new UnresolvedConflictError()));
    const next = vi.fn();
    await act(() => result.current.leave(next));
    expect(next).not.toHaveBeenCalled();
    expect(props.onError).toHaveBeenCalledWith(new UnresolvedConflictError().message);
  });

  it("registers itself as the leave guard while the book is open", () => {
    const { props, unmount } = setup();
    expect(props.setLeaveGuard).toHaveBeenCalledWith(expect.any(Function));
    unmount();
    expect(props.setLeaveGuard).toHaveBeenLastCalledWith(null);
  });
});
