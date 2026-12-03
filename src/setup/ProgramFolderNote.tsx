import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { shelfFolderSuggestion } from "../api/shelf";

interface Props {
  /** The folder to check; null: the open shelf. */
  path: string | null;
  /** Take the subfolder instead (for a folder about to be chosen); without it the note only says so. */
  onUse?(sub: string): void;
}

/**
 * A note when the shelf folder is Folio's own program folder (the portable one): the
 * program's files would mix with the books, and the webview keeps some of them locked.
 */
export function ProgramFolderNote({ path, onUse }: Props) {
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
        Bücher und Programmdateien mischen sich dort. Besser ist ein eigener Unterordner:
        <code>{sub}</code>
        {onUse && (
          <button type="button" className="btn-secondary" onClick={() => onUse(sub)}>
            Unterordner „Bücherregal“ nehmen
          </button>
        )}
      </div>
    </div>
  );
}
