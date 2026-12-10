import { useState, type ReactNode } from "react";
import { markReviewed, setReview } from "../api/shelf";
import type { Area } from "../api/types";
import { ReviewDialog } from "./ReviewDialog";
import { REVIEWS_CHANGED } from "./review";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Options {
  area: Area;
  /** The page open in the editor (it is saved first and loaded again after a change). */
  openPageId: string | null;
  flush(): Promise<void>;
  reloadEditor(): Promise<void> | undefined;
  people: string[];
  onError(message: string): void;
}

/** The Prüfdatum of a book's pages: its dialog, and "Geprüft". */
export function useReview({ area, openPageId, flush, reloadEditor, people, onError }: Options): {
  dialog: ReactNode;
  edit(pageId: string, title: string): void;
  checked(pageId: string): void;
} {
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);

  const change = async (pageId: string, what: string, run: () => Promise<void>) => {
    try {
      if (pageId === openPageId) await flush();
      await run();
      if (pageId === openPageId) await reloadEditor();
      window.dispatchEvent(new Event(REVIEWS_CHANGED));
    } catch (e) {
      onError(`${what} ging nicht: ${errText(e)}`);
    }
  };

  const dialog = editing && (
    <ReviewDialog
      pageId={editing.id}
      pageTitle={editing.title}
      people={people}
      onCancel={() => setEditing(null)}
      onSubmit={(months, owner) => {
        const id = editing.id;
        setEditing(null);
        void change(id, "Prüfdatum festlegen", () => setReview(id, months, owner));
      }}
    />
  );

  return {
    dialog,
    edit: (id, title) => setEditing({ id, title }),
    checked: (id) => void change(id, "Als geprüft vermerken", () => markReviewed(area, id)),
  };
}
