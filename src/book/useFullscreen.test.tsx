import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useFullscreen } from "./useFullscreen";

const win = vi.hoisted(() => ({ setFullscreen: vi.fn((_on: boolean) => Promise.resolve()) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));

let current: ReturnType<typeof useFullscreen> | null = null;
function Probe({ active, resetKey }: { active: boolean; resetKey?: string }) {
  current = useFullscreen(active, resetKey);
  return <div>{current.on ? "an" : "aus"}</div>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.documentElement.classList.remove("folio-fullscreen");
});

describe("full screen", () => {
  it("F11 switches it on and off, with the window and the page's look", async () => {
    const ui = render(<Probe active />);
    await act(async () => void fireEvent.keyDown(window, { key: "F11" }));
    expect(ui.getByText("an")).toBeInTheDocument();
    expect(win.setFullscreen).toHaveBeenLastCalledWith(true);
    expect(document.documentElement.classList.contains("folio-fullscreen")).toBe(true);
    await act(async () => void fireEvent.keyDown(window, { key: "F11" }));
    expect(ui.getByText("aus")).toBeInTheDocument();
    expect(win.setFullscreen).toHaveBeenLastCalledWith(false);
    expect(document.documentElement.classList.contains("folio-fullscreen")).toBe(false);
  });

  it("Esc ends it, but not while a dialog is open", async () => {
    const ui = render(<Probe active />);
    await act(async () => current!.toggle());
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    await act(async () => void fireEvent.keyDown(window, { key: "Escape" }));
    expect(ui.getByText("an")).toBeInTheDocument();
    dialog.remove();
    await act(async () => void fireEvent.keyDown(window, { key: "Escape" }));
    expect(ui.getByText("aus")).toBeInTheDocument();
  });

  it("ends when its half goes to the back", async () => {
    const ui = render(<Probe active />);
    await act(async () => current!.toggle());
    ui.rerender(<Probe active={false} />);
    await act(async () => {});
    expect(ui.getByText("aus")).toBeInTheDocument();
    expect(win.setFullscreen).toHaveBeenLastCalledWith(false);
  });

  it("Esc that closes a dialog does not end it too", async () => {
    const ui = render(<Probe active />);
    await act(async () => current!.toggle());
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    // The dialog closes on Esc (a bubbling handler), before a late listener would look.
    const close = () => dialog.remove();
    document.body.addEventListener("keydown", close);
    await act(async () => void fireEvent.keyDown(document.body, { key: "Escape" }));
    document.body.removeEventListener("keydown", close);
    expect(ui.getByText("an")).toBeInTheDocument();
  });

  it("an inactive half ignores F11", async () => {
    const ui = render(<Probe active={false} />);
    await act(async () => void fireEvent.keyDown(window, { key: "F11" }));
    expect(ui.getByText("aus")).toBeInTheDocument();
    expect(win.setFullscreen).not.toHaveBeenCalled();
  });

  it("ends when another book opens and when the view goes", async () => {
    const ui = render(<Probe active resetKey="A" />);
    await act(async () => current!.toggle());
    ui.rerender(<Probe active resetKey="B" />);
    await act(async () => {});
    expect(ui.getByText("aus")).toBeInTheDocument();
    expect(win.setFullscreen).toHaveBeenLastCalledWith(false);
    await act(async () => current!.toggle());
    win.setFullscreen.mockClear();
    ui.unmount();
    expect(win.setFullscreen).toHaveBeenCalledWith(false);
    expect(document.documentElement.classList.contains("folio-fullscreen")).toBe(false);
  });
});
