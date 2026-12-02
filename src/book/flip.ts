import type { Page } from "../api/types";

/** The pages before and after `id`, in the order of the sidebar (across chapters). */
export function neighbors(pages: Page[], id: string): { prev: Page | null; next: Page | null } {
  const i = pages.findIndex((p) => p.id === id);
  if (i < 0) return { prev: null, next: null };
  return { prev: pages[i - 1] ?? null, next: pages[i + 1] ?? null };
}

/**
 * The open tabs after opening `openId`.
 * - `replaceId` (flipping through the book): the new page takes that tab's place.
 * - A PDF or file from the sidebar reuses an open tab of the same kind.
 * - Text pages get a tab of their own.
 */
export function nextTabs(tabs: string[], pages: Page[], openId: string, replaceId: string | null): string[] {
  const at = (id: string) => tabs.indexOf(id);
  if (replaceId && at(replaceId) >= 0) {
    if (at(openId) >= 0) return tabs.filter((id) => id !== replaceId);
    return tabs.map((id) => (id === replaceId ? openId : id));
  }
  if (at(openId) >= 0) return tabs;
  const kind = pages.find((p) => p.id === openId)?.kind;
  if (kind === "pdf" || kind === "file") {
    const same = tabs.find((id) => pages.find((p) => p.id === id)?.kind === kind);
    if (same) return tabs.map((id) => (id === same ? openId : id));
  }
  return [...tabs, openId];
}
