import type { Page } from "../api/types";

/** The pages before and after `id`, in the order of the sidebar (across chapters). */
export function neighbors(pages: Page[], id: string): { prev: Page | null; next: Page | null } {
  const i = pages.findIndex((p) => p.id === id);
  if (i < 0) return { prev: null, next: null };
  return { prev: pages[i - 1] ?? null, next: pages[i + 1] ?? null };
}
