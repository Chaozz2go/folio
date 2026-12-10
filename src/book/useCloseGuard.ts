import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { closeToTray } from "../api/shelf";
import { UnresolvedConflictError } from "./ConflictDialog";
import { errText } from "./bookViewUtil";

/**
 * Write pending edits before the window closes. Inside the app the app asks every open half
 * (two books side by side close the window only when both saved); alone, this view decides.
 */
export function useCloseGuard(
  flushAll: () => Promise<void>,
  setCloser: ((owner: string, closer: (() => Promise<boolean>) | null) => void) | undefined,
  paneKey: string | undefined,
  setCloseError: (message: string) => void,
) {
  useEffect(() => {
    if (setCloser) {
      setCloser(paneKey ?? "", async () => {
        try {
          await flushAll();
          return true;
        } catch (err) {
          // The editor's conflict dialog is open: the user decides first, nothing is written.
          if (!(err instanceof UnresolvedConflictError)) setCloseError(errText(err));
          return false;
        }
      });
      return () => setCloser(paneKey ?? "", null);
    }
    let disposed = false;
    let unlisten: (() => void) | null = null;
    const win = getCurrentWindow();
    win
      .onCloseRequested(async (e) => {
        e.preventDefault();
        try {
          await flushAll();
        } catch (err) {
          // The editor's conflict dialog is open: the user decides first, nothing is written.
          // (Visible again if it went to the notification area: the user has to answer.)
          void Promise.resolve()
            .then(() => win.show?.())
            .catch(() => {});
          if (err instanceof UnresolvedConflictError) return;
          // Never lose edits silently: let the user decide (fix the cause or close anyway).
          setCloseError(errText(err));
          return;
        }
        // Folio keeps running in the notification area: the window is only hidden.
        const toTray = await Promise.resolve()
          .then(() => closeToTray())
          .catch(() => false);
        if (toTray) return;
        await win.destroy();
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
    // setCloseError is a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flushAll, setCloser, paneKey]);
}
