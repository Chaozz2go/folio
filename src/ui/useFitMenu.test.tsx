import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BookMenu } from "../shelf/BookMenu";

describe("menus stay inside the window", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const open = (x: number, y: number) => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 220, height: 300 } as DOMRect);
    Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 600, configurable: true });
    const noop = () => {};
    render(
      <BookMenu
        x={x}
        y={y}
        hasCover={false}
        onRename={noop}
        onRegal={noop}
        onChangeCover={noop}
        onRemoveCover={noop}
        onColor={noop}
        onReveal={noop}
        onExport={noop}
        onDelete={noop}
        onClose={noop}
      />,
    );
    return screen.getByRole("menu");
  };

  it("opens downwards where there is room", () => {
    const menu = open(100, 50);
    expect(menu.style.top).toBe("50px");
    expect(menu.style.left).toBe("100px");
  });

  it("opens upwards near the bottom and to the left near the right edge", () => {
    const menu = open(900, 500);
    expect(menu.style.top).toBe("200px");
    expect(menu.style.left).toBe("680px");
  });
});
