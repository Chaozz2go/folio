import { useApp } from "../state/AppState";

// Placeholder: replaced by the real book view in Task 9.
export function BookView() {
  const { openShelf } = useApp();
  return (
    <div>
      <button type="button" onClick={openShelf}>
        Zurück
      </button>
      <h1>Buch</h1>
    </div>
  );
}
