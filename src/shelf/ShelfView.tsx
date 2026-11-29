import { open } from "@tauri-apps/plugin-dialog";
import { useApp } from "../state/AppState";

// Placeholder: replaced by the real shelf view in Task 7.
export function ShelfView() {
  const { setShelfPath } = useApp();

  async function changeFolder() {
    const chosen = await open({ directory: true });
    if (typeof chosen === "string") await setShelfPath(chosen);
  }

  return (
    <header className="shelf-header">
      <h1>Mein Regal</h1>
      <button type="button" onClick={changeFolder}>
        Regal-Ordner ändern…
      </button>
    </header>
  );
}
