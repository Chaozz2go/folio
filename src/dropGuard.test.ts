import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installFileDropGuard } from "./dropGuard";

function dragEvent(type: "dragover" | "drop", types: string[]): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "dataTransfer", { value: { types, files: [] } });
  return e;
}

describe("file drop guard", () => {
  let uninstall: () => void;
  beforeEach(() => {
    uninstall = installFileDropGuard(window);
  });
  afterEach(() => {
    uninstall();
    document.body.innerHTML = "";
  });

  it.each(["dragover", "drop"] as const)(
    "prevents the webview from opening a file %s outside drop zones",
    (type) => {
      const e = dragEvent(type, ["Files"]);
      document.body.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
    },
  );

  it("leaves text and internal drags alone", () => {
    const e = dragEvent("drop", ["text/plain"]);
    document.body.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it("drop zones still receive the drop first", () => {
    const zone = document.createElement("div");
    document.body.appendChild(zone);
    const seen: boolean[] = [];
    zone.addEventListener("drop", (e) => seen.push(e.defaultPrevented));
    const e = dragEvent("drop", ["Files"]);
    zone.dispatchEvent(e);
    expect(seen).toEqual([false]);
    expect(e.defaultPrevented).toBe(true);
  });

  it("uninstalling removes the guard", () => {
    uninstall();
    const e = dragEvent("drop", ["Files"]);
    document.body.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    uninstall = () => {};
  });
});
