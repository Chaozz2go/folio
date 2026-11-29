/**
 * Dropping a file anywhere outside a drop zone would make the webview open it,
 * navigating away from the app. Window listeners run after every drop zone (they
 * handle the event while it bubbles up), so cancelling the default here only
 * affects drops nobody took. Returns a function that removes the guard.
 */
export function installFileDropGuard(target: Window): () => void {
  const guard = (e: Event) => {
    const types = (e as DragEvent).dataTransfer?.types;
    if (types && Array.from(types).includes("Files")) e.preventDefault();
  };
  target.addEventListener("dragover", guard);
  target.addEventListener("drop", guard);
  return () => {
    target.removeEventListener("dragover", guard);
    target.removeEventListener("drop", guard);
  };
}
