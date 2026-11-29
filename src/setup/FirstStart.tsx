import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { useApp } from "../state/AppState";

export default function FirstStart() {
  const { setShelfPath } = useApp();
  const [error, setError] = useState<string | null>(null);

  async function choose(title: string | undefined, subfolder?: string) {
    setError(null);
    try {
      const chosen = await open({ directory: true, title });
      if (typeof chosen !== "string") return;
      await setShelfPath(subfolder ? `${chosen.replace(/[\/]+$/, "")}/${subfolder}` : chosen);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <main className="first-start">
      <h1>Willkommen in der Buch-App</h1>
      <p>Wähle den Ordner, in dem dein Bücherregal liegt.</p>
      <div className="first-start-actions">
        <button type="button" onClick={() => choose(undefined)}>
          Bestehenden Ordner wählen
        </button>
        <button
          type="button"
          onClick={() => choose("Wo soll der Regal-Ordner angelegt werden?", "Bücherregal")}
        >
          Neuen Regal-Ordner anlegen
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </main>
  );
}
