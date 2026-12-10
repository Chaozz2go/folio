import { useEffect, useState } from "react";
import { UserPen } from "lucide-react";
import { lastEdit } from "../api/shelf";
import type { Edit } from "../api/types";
import { useShelfChanged } from "../state/AppState";
import { dayAndTime } from "../ui/time";

const SAVED = "folio:page-saved";

/** Tells the "Zuletzt geändert" lines that this window saved a page. */
export function announceSaved(pageId: string) {
  window.dispatchEvent(new CustomEvent(SAVED, { detail: pageId }));
}

/** Who changed a page last in Folio, and when; null while loading or unknown. */
export function useLastEdit(pageId: string): Edit | null {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    // Never let this side note get in the page's way: any failure just hides it.
    Promise.resolve()
      .then(() => lastEdit(pageId))
      .then(
        (e) => !cancelled && setEdit(e ?? null),
        () => !cancelled && setEdit(null),
      );
    return () => {
      cancelled = true;
    };
  }, [pageId, tick]);
  useEffect(() => {
    const onSaved = (e: Event) => (e as CustomEvent<string>).detail === pageId && setTick((t) => t + 1);
    window.addEventListener(SAVED, onSaved);
    return () => window.removeEventListener(SAVED, onSaved);
  }, [pageId]);
  useShelfChanged((ids) => {
    if (ids.some((id) => id === pageId || pageId.startsWith(`${id}/`))) setTick((t) => t + 1);
  });
  return edit;
}

/** "Zuletzt geändert von Anna · Heute, 14:32" (nothing for pages not changed in Folio yet). */
export function LastEdit({ pageId, onClick }: { pageId: string; onClick?(): void }) {
  const edit = useLastEdit(pageId);
  if (!edit) return null;
  const label = (
    <>
      <UserPen size={13} strokeWidth={1.7} aria-hidden="true" />
      <span>
        Zuletzt geändert von <strong>{edit.name}</strong> · {dayAndTime(edit.time)}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className="last-edit" title="Frühere Fassungen ansehen" onClick={onClick}>
      {label}
    </button>
  ) : (
    <p className="last-edit">{label}</p>
  );
}
