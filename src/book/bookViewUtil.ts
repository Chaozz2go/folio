import type { Book, Page } from "../api/types";

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const allPages = (book: Book): Page[] => book.chapters.flatMap((c) => c.pages);
