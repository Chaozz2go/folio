import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EpubView } from "./EpubView";
import { loadPosition, savePosition } from "../hefte/readingState";
import type { EpubHandle, Located } from "./foliate";

const m = vi.hoisted(() => ({
  openEpub: vi.fn(),
  fetchPdfBytes: vi.fn(),
  openUrl: vi.fn(),
  opts: null as null | {
    at: string | null;
    onRelocate(l: Located): void;
    onExternalLink(h: string): void;
    onKey(e: KeyboardEvent): void;
    onWheel(e: WheelEvent): void;
  },
}));
vi.mock("./foliate", () => ({ openEpub: m.openEpub }));
vi.mock("../pdf/backgroundExtract", () => ({ fetchPdfBytes: m.fetchPdfBytes }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: m.openUrl }));

const ID = "Lesen/01 Romane/01 Der Roman.epub";
let handle: EpubHandle & { [k: string]: ReturnType<typeof vi.fn> | unknown };
let edge = { start: false, end: false };

beforeEach(() => {
  edge = { start: false, end: false };
  handle = {
    toc: [
      { label: "Erstes Kapitel", href: "k1.xhtml" },
      { label: "Zweites Kapitel", href: "k2.xhtml", subitems: [{ label: "Ein Abschnitt", href: "k2.xhtml#a" }] },
    ],
    title: "Der Roman",
    next: vi.fn(async () => {}),
    prev: vi.fn(async () => {}),
    atStart: () => edge.start,
    atEnd: () => edge.end,
    goTo: vi.fn(async () => {}),
    setStyle: vi.fn(),
    destroy: vi.fn(),
  };
  m.fetchPdfBytes.mockResolvedValue(new ArrayBuffer(4));
  m.openEpub.mockImplementation(async (_c: HTMLElement, _f: Blob, o: typeof m.opts) => {
    m.opts = o;
    return handle;
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});

const show = (extra: Partial<Parameters<typeof EpubView>[0]> = {}) =>
  render(<EpubView pageId={ID} title="Der Roman" shelf="C:/R" active onError={vi.fn()} {...extra} />);

describe("EpubView", () => {
  it("opens where the reader stopped and keeps each new place", async () => {
    savePosition("C:/R", ID, { cfi: "epubcfi(/6/4!/4/2)", fraction: 0.3 });
    show();
    await waitFor(() => expect(m.openEpub).toHaveBeenCalled());
    expect(m.opts!.at).toBe("epubcfi(/6/4!/4/2)");
    act(() => m.opts!.onRelocate({ cfi: "epubcfi(/6/8!/4/2)", fraction: 0.42, chapter: "Zweites Kapitel" }));
    expect(screen.getByText("42 %")).toBeInTheDocument();
    expect(screen.getByText("Zweites Kapitel")).toBeInTheDocument();
    expect(loadPosition("C:/R", ID)).toEqual({ cfi: "epubcfi(/6/8!/4/2)", fraction: 0.42 });
  });

  it("turns with the keys, and hands over at either end", async () => {
    const onPastEnd = vi.fn();
    const onBeforeStart = vi.fn();
    show({ onPastEnd, onBeforeStart });
    await waitFor(() => expect(m.opts).not.toBeNull());
    await act(async () => void fireEvent.keyDown(window, { key: "ArrowRight" }));
    await act(async () => void fireEvent.keyDown(window, { key: "PageDown" }));
    expect(handle.next).toHaveBeenCalledTimes(2);
    edge.end = true;
    await act(async () => void fireEvent.keyDown(window, { key: " " }));
    expect(onPastEnd).toHaveBeenCalledTimes(1);
    await act(async () => void fireEvent.keyDown(window, { key: "ArrowLeft" }));
    expect(handle.prev).toHaveBeenCalledTimes(1);
    edge.start = true;
    await act(async () => void fireEvent.keyDown(window, { key: "PageUp" }));
    expect(onBeforeStart).toHaveBeenCalledTimes(1);
    // Keys typed inside the book's frame count the same.
    edge.end = false;
    await act(async () => m.opts!.onKey(new KeyboardEvent("keydown", { key: "ArrowRight" })));
    expect(handle.next).toHaveBeenCalledTimes(3);
  });

  it("passes F11 and Esc from the book's frame on to the app (full screen)", async () => {
    show();
    await waitFor(() => expect(m.opts).not.toBeNull());
    const seen: string[] = [];
    const listen = (e: KeyboardEvent) => seen.push(e.key);
    window.addEventListener("keydown", listen);
    m.opts!.onKey(new KeyboardEvent("keydown", { key: "F11" }));
    m.opts!.onKey(new KeyboardEvent("keydown", { key: "Escape" }));
    window.removeEventListener("keydown", listen);
    expect(seen).toEqual(["F11", "Escape"]);
  });

  it("leaves the keys to the other half when it is not in front", async () => {
    show({ active: false });
    await waitFor(() => expect(m.opts).not.toBeNull());
    await act(async () => void fireEvent.keyDown(window, { key: "ArrowRight" }));
    expect(handle.next).not.toHaveBeenCalled();
  });

  it("makes the text bigger and smaller, and remembers it", async () => {
    show();
    await waitFor(() => expect(handle.setStyle).toHaveBeenCalled());
    expect((handle.setStyle as ReturnType<typeof vi.fn>).mock.lastCall![0].fontSize).toBe(100);
    fireEvent.click(screen.getByRole("button", { name: "Schrift größer" }));
    expect((handle.setStyle as ReturnType<typeof vi.fn>).mock.lastCall![0].fontSize).toBe(110);
    cleanup();
    show();
    await waitFor(() => expect((handle.setStyle as ReturnType<typeof vi.fn>).mock.lastCall![0].fontSize).toBe(110));
    fireEvent.click(screen.getByRole("button", { name: "Schrift kleiner" }));
    fireEvent.click(screen.getByRole("button", { name: "Schrift kleiner" }));
    expect((handle.setStyle as ReturnType<typeof vi.fn>).mock.lastCall![0].fontSize).toBe(90);
  });

  it("Ctrl + mouse wheel sizes the text, also over the book's frame", async () => {
    show();
    await waitFor(() => expect(handle.setStyle).toHaveBeenCalled());
    const last = () => (handle.setStyle as ReturnType<typeof vi.fn>).mock.lastCall![0].fontSize;
    fireEvent.wheel(document.querySelector(".epub-view")!, { deltaY: -100, ctrlKey: true });
    expect(last()).toBe(110);
    act(() => m.opts!.onWheel(new WheelEvent("wheel", { deltaY: 100, ctrlKey: true, cancelable: true })));
    expect(last()).toBe(100);
    fireEvent.wheel(document.querySelector(".epub-view")!, { deltaY: -100 });
    expect(last()).toBe(100);
  });

  it("jumps to a chapter from the contents", async () => {
    show();
    await waitFor(() => expect(m.opts).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Inhalt" }));
    fireEvent.click(screen.getByRole("button", { name: "Ein Abschnitt" }));
    expect(handle.goTo).toHaveBeenCalledWith("k2.xhtml#a");
    expect(screen.queryByRole("button", { name: "Erstes Kapitel" })).toBeNull();
  });

  it("opens links to the web in the browser", async () => {
    show();
    await waitFor(() => expect(m.opts).not.toBeNull());
    m.opts!.onExternalLink("https://example.org/");
    expect(m.openUrl).toHaveBeenCalledWith("https://example.org/");
  });

  it("says so when the book cannot be shown", async () => {
    m.openEpub.mockRejectedValue(new Error("kaputt"));
    show();
    expect(await screen.findByText(/E-Book konnte nicht angezeigt werden/)).toBeInTheDocument();
  });

  it("closes the book when it goes", async () => {
    const ui = show();
    await waitFor(() => expect(m.opts).not.toBeNull());
    ui.unmount();
    expect(handle.destroy).toHaveBeenCalled();
  });
});
