import { useState } from "react";

export type Theme = "system" | "light" | "dark";

const KEY = "folio.theme";
const ORDER: Theme[] = ["system", "light", "dark"];
const NAME: Record<Theme, string> = { system: "Automatisch", light: "Hell", dark: "Dunkel" };
const ICON: Record<Theme, string> = { system: "🖥", light: "☀", dark: "🌙" };

/** The chosen look; "system" follows the Windows setting. */
export function getTheme(): Theme {
  const t = localStorage.getItem(KEY);
  return t === "light" || t === "dark" || t === "system" ? t : "system";
}

const systemQuery = () => window.matchMedia?.("(prefers-color-scheme: dark)");

function show() {
  const t = getTheme();
  const dark = t === "dark" || (t === "system" && !!systemQuery()?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

let watching = false;

/** Sets the look on the page now and keeps following Windows while on "system". */
export function applyTheme() {
  show();
  if (watching) return;
  systemQuery()?.addEventListener?.("change", show);
  watching = true;
}

export function setTheme(t: Theme) {
  localStorage.setItem(KEY, t);
  show();
}

/** Switches between Automatisch, Hell and Dunkel. */
export function ThemeButton({ className }: { className?: string }) {
  const [theme, setState] = useState(getTheme);
  const next = () => {
    const t = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
    setTheme(t);
    setState(t);
  };
  return (
    <button
      type="button"
      className={className}
      aria-label={`Darstellung: ${NAME[theme]} (klicken zum Wechseln)`}
      title="Darstellung wechseln: Automatisch (wie Windows), Hell, Dunkel"
      onClick={next}
    >
      {ICON[theme]} {NAME[theme]}
    </button>
  );
}
