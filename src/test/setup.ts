import "@testing-library/jest-dom/vitest";

// jsdom has no layout. ProseMirror measures text when it scrolls the selection
// into view (e.g. after `focus()`), so give ranges and elements empty boxes.
const emptyRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
const emptyRect = () => new DOMRect(0, 0, 0, 0);
if (typeof Range !== "undefined") {
  for (const proto of [Range.prototype, Element.prototype] as { getClientRects?: unknown; getBoundingClientRect?: unknown }[]) {
    proto.getClientRects ??= emptyRects;
    proto.getBoundingClientRect ??= emptyRect;
  }
}

// pdf.js uses Promise.try (in browsers and the WebView since 2024, in Node only from 23).
if (!("try" in Promise)) {
  Object.defineProperty(Promise, "try", {
    value: <T>(fn: (...args: unknown[]) => T | PromiseLike<T>, ...args: unknown[]) => new Promise<T>((resolve) => resolve(fn(...args))),
    configurable: true,
    writable: true,
  });
}
// … and Uint8Array.prototype.toHex (in browsers since 2025, in Node from 25).
if (!("toHex" in Uint8Array.prototype)) {
  Object.defineProperty(Uint8Array.prototype, "toHex", {
    value(this: Uint8Array) {
      return Array.from(this, (b) => b.toString(16).padStart(2, "0")).join("");
    },
    configurable: true,
    writable: true,
  });
}
