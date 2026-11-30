import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { applyTheme, getTheme, ThemeButton } from "./theme";

let systemDark = false;
const listeners = new Set<() => void>();

beforeEach(() => {
  localStorage.clear();
  systemDark = false;
  listeners.clear();
  vi.stubGlobal("matchMedia", (q: string) => ({
    get matches() {
      return q.includes("dark") && systemDark;
    },
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const shown = () => document.documentElement.dataset.theme;

describe("theme", () => {
  it("follows Windows by default, also when Windows switches", () => {
    expect(getTheme()).toBe("system");
    applyTheme();
    expect(shown()).toBe("light");
    systemDark = true;
    listeners.forEach((f) => f());
    expect(shown()).toBe("dark");
  });

  it("the button cycles Automatisch → Hell → Dunkel and remembers the choice", () => {
    applyTheme();
    render(<ThemeButton />);
    const btn = screen.getByRole("button", { name: /Darstellung/ });
    expect(btn).toHaveTextContent("Automatisch");
    fireEvent.click(btn);
    expect(btn).toHaveTextContent("Hell");
    expect(shown()).toBe("light");
    fireEvent.click(btn);
    expect(btn).toHaveTextContent("Dunkel");
    expect(shown()).toBe("dark");
    expect(getTheme()).toBe("dark");
    // Windows switching no longer matters
    systemDark = false;
    listeners.forEach((f) => f());
    expect(shown()).toBe("dark");
    fireEvent.click(btn);
    expect(btn).toHaveTextContent("Automatisch");
    expect(shown()).toBe("light");
  });

  it("ignores a broken stored value", () => {
    localStorage.setItem("folio.theme", "lila");
    expect(getTheme()).toBe("system");
  });
});
