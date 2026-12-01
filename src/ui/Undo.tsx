import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Undo2, X } from "lucide-react";
import { finishDeleted, restoreDeleted } from "../api/shelf";

/** How long a deletion can be taken back. */
export const UNDO_MS = 8000;

interface Offer {
  token: string;
  message: string;
  onRestored(id: string): void;
  onError(message: string): void;
}

type OfferUndo = (offer: Offer) => void;

const UndoContext = createContext<OfferUndo | null>(null);

/** The held entry goes to the trash; failures are left for the next start. */
function sendToTrash(token: string) {
  void Promise.resolve()
    .then(() => finishDeleted(token))
    .catch(() => {});
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * "„Seite“ gelöscht · Rückgängig": after a deletion, the entry waits a few seconds
 * before it goes to the trash. Without the provider (tests) it goes there at once.
 */
export function useOfferUndo(): OfferUndo {
  const offer = useContext(UndoContext);
  return useCallback(
    (o: Offer) => {
      if (!o.token) return;
      if (offer) offer(o);
      else sendToTrash(o.token);
    },
    [offer],
  );
}

export function UndoProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Offer | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef<Offer | null>(null);

  const finish = useCallback((o: Offer | null) => {
    if (o) sendToTrash(o.token);
  }, []);

  const offer = useCallback(
    (o: Offer) => {
      // A new deletion ends the undo time of the previous one.
      finish(live.current);
      clearTimeout(timer.current);
      live.current = o;
      setCurrent(o);
      timer.current = setTimeout(() => {
        finish(live.current);
        live.current = null;
        setCurrent(null);
      }, UNDO_MS);
    },
    [finish],
  );

  // Leaving the app: whatever is held goes to the trash (also done at the next start).
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      finish(live.current);
    },
    [finish],
  );

  const undo = async () => {
    const o = live.current;
    if (!o) return;
    clearTimeout(timer.current);
    live.current = null;
    setCurrent(null);
    try {
      o.onRestored(await restoreDeleted(o.token));
    } catch (e) {
      o.onError(`Zurückholen fehlgeschlagen: ${errText(e)}`);
    }
  };

  const close = () => {
    clearTimeout(timer.current);
    finish(live.current);
    live.current = null;
    setCurrent(null);
  };

  return (
    <UndoContext.Provider value={offer}>
      {children}
      {current && (
        <div className="undo-toast" role="status">
          <span>{current.message}</span>
          <button type="button" className="undo-btn" onClick={() => void undo()}>
            <Undo2 size={15} /> Rückgängig
          </button>
          <button type="button" className="icon-btn" aria-label="Hinweis schließen" onClick={close}>
            <X size={15} />
          </button>
        </div>
      )}
    </UndoContext.Provider>
  );
}
