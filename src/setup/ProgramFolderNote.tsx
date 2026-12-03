import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { shelfFolderSuggestion } from "../api/shelf";

interface Props {
  /** The folder to check; null: the open shelf. */
  path: string | null;
  /** "choose": a folder about to be picked (take the subfolder instead); "move": the open shelf (move its books there). */
  mode: "choose" | "move";
  onUse(sub: string): void;
}

/**
 * A note when the shelf folder is Folio's own program folder (the portable one): the
 * program's files would mix with the books, and the webview keeps some of them locked.
 */
export function ProgramFolderNote({ path, mode, onUse }: Props) {
  const [sub, setSub] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setSub(null);
    Promise.resolve()
      .then(() => shelfFolderSuggestion(path))
      .then(
        (s) => live && setSub(s ?? null),
        () => {},
      );
    return () => {
      live = false;
    };
  }, [path]);
  if (!sub) return null;
  return (
    <div className="program-folder-note" role="alert">
      <TriangleAlert size={17} />
      <div>
        <strong>Das ist der Programmordner von Folio.</strong>{" "}
        {mode === "choose"
          ? "Bücher und Programmdateien würden sich dort mischen. Besser ist ein eigener Unterordner:"
          : "Bücher und Programmdateien liegen hier gemischt. Folio kann die Bücher in einen eigenen Unterordner umziehen (das Programm bleibt, wo es ist):"}
        <code>{sub}</code>
        <button type="button" className="btn-secondary" onClick={() => onUse(sub)}>
          {mode === "choose" ? "Unterordner „Bücherregal“ nehmen" : "Bücher in den Unterordner umziehen…"}
        </button>
      </div>
    </div>
  );
}
