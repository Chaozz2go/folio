import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Undo2, X } from "lucide-react";
import { restoreDeleted } from "../api/shelf";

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

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * "„Seite“ gelöscht · Rückgängig": right after a deletion it can be taken back here;
 * later from the Papierkorb (kept 30 days). Without the provider (tests) no offer.
 */
export function useOfferUndo(): OfferUndo {
  const offer = useContext(UndoContext);
  return useCallback(
    (o: Offer) => {
      if (!o.token) return;
      offer?.(o);
    },
    [offer],
  );
}

export function UndoProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Offer | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef<Offer | null>(null);

  const offer = useCallback(
    (o: Offer) => {
      // A new deletion takes the place of the previous offer (that one stays in the Papierkorb).
      clearTimeout(timer.current);
      live.current = o;
      setCurrent(o);
      timer.current = setTimeout(() => {
        live.current = null;
        setCurrent(null);
      }, UNDO_MS);
    },
    [],
  );

  useEffect(() => () => clearTimeout(timer.current), []);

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
