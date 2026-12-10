import { useCallback, useRef } from "react";
import type { FormEvent, KeyboardEvent, MouseEvent } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** Marks an overlay, so nested ones know which is innermost. */
const MARK = "data-dialog-overlay";

function focusables(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.closest("[hidden], [inert]") && el.getAttribute("aria-hidden") !== "true",
  );
}

/** Whether `target` belongs to this overlay itself, not to one opened inside it. */
function innermost(box: HTMLElement, target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${MARK}]`) === box;
}

/**
 * The behaviour every modal dialog shares, as props for its dark backdrop
 * (`<div {...overlay}>`):
 * - Tab and Shift+Tab stay inside the dialog (they used to wander to the page behind it);
 * - screen readers hear it as modal (`aria-modal` on its `role="dialog"`);
 * - when it closes, the focus goes back to where it was;
 * - a click on the backdrop closes it, unless something was typed or chosen in it
 *   already (a slip of the mouse must not throw that away) or the press started inside
 *   (selecting text and letting go beside it). Escape and Abbrechen still close it.
 *
 * `isolate`: a click on the backdrop goes no further (a question inside another dialog).
 */
export function useDialogOverlay(onDismiss?: () => void, { isolate = false }: { isolate?: boolean } = {}) {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const changed = useRef(false);
  /** null: no press seen (a click from code); else whether it started on the backdrop. */
  const pressedOnBackdrop = useRef<boolean | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  // Where the focus is before the dialog appears (read while rendering: by the time the
  // backdrop is attached, a field in the dialog may have taken the focus already).
  const open = useRef(false);
  const focusBefore = useRef<HTMLElement | null>(null);
  if (!open.current && typeof document !== "undefined") {
    focusBefore.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  const ref = useCallback((box: HTMLDivElement | null) => {
    cleanup.current?.();
    cleanup.current = null;
    open.current = !!box;
    if (!box) return;
    changed.current = false;
    const before = focusBefore.current;
    for (const d of box.querySelectorAll('[role="dialog"], [role="alertdialog"]')) {
      if (d.closest(`[${MARK}]`) === box) d.setAttribute("aria-modal", "true");
    }
    if (!box.contains(document.activeElement)) {
      // No field took the focus on its own: the dialog's first control does.
      queueMicrotask(() => {
        if (box.isConnected && !box.contains(document.activeElement)) focusables(box)[0]?.focus();
      });
    }
    cleanup.current = () => {
      // Back to where it was, unless the focus went somewhere else on purpose meanwhile.
      queueMicrotask(() => {
        const now = document.activeElement;
        if (before?.isConnected && (!now || now === document.body || !now.isConnected)) before.focus();
      });
    };
  }, []);

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || e.defaultPrevented || !innermost(e.currentTarget, e.target)) return;
    const all = focusables(e.currentTarget).filter((el) => innermost(e.currentTarget, el));
    if (all.length === 0) {
      e.preventDefault();
      return;
    }
    const first = all[0];
    const last = all[all.length - 1];
    const at = document.activeElement;
    if (!e.currentTarget.contains(at)) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && at === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  }, []);

  const onInput = useCallback((e: FormEvent<HTMLDivElement>) => {
    if (innermost(e.currentTarget, e.target)) changed.current = true;
  }, []);

  const onMouseDown = useCallback((e: MouseEvent<HTMLDivElement>) => {
    pressedOnBackdrop.current = e.target === e.currentTarget;
  }, []);

  const onClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (isolate) e.stopPropagation();
      const pressed = pressedOnBackdrop.current;
      pressedOnBackdrop.current = null;
      if (e.target !== e.currentTarget || pressed === false || changed.current) return;
      dismiss.current?.();
    },
    [isolate],
  );

  return { ref, className: "dialog-overlay", [MARK]: "", onKeyDown, onInput, onMouseDown, onClick };
}
