import { useEffect, useMemo, useState } from "react";
import { readTemplate } from "../api/shelf";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import "../ui/dialog.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";
import { useAppMaybe } from "../state/AppState";
import { automaticValues, fill, placeholders } from "../templates/placeholders";

interface Props {
  templates: string[];
  /** Creates the page; the dialog closes afterwards. */
  onCreate(title: string, content: string): void;
  onDelete(name: string): Promise<void>;
  onClose(): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Picks a template for a new page: list on the left, its text on the right. */
export function TemplatePicker({ templates, onCreate, onDelete, onClose }: Props) {
  const [askDelete, setAskDelete] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(templates[0] ?? null);
  const [text, setText] = useState<string | null>(null);
  const [title, setTitle] = useState(templates[0] ?? "");
  const [titleEdited, setTitleEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What was typed for the template's placeholders (`{{Server}}` …), by name. */
  const [values, setValues] = useState<Record<string, string>>({});
  const asked = useMemo(() => (text ? placeholders(text) : []), [text]);
  const user = useAppMaybe()?.team?.userName ?? "";

  // The list may shrink (a template was deleted): keep a valid choice.
  useEffect(() => {
    if (chosen === null || !templates.includes(chosen)) choose(templates[0] ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templates]);

  useEffect(() => {
    if (chosen === null) return;
    let cancelled = false;
    setText(null);
    readTemplate(chosen)
      .then((t) => !cancelled && setText(t))
      .catch((e) => !cancelled && setError(errText(e)));
    return () => {
      cancelled = true;
    };
  }, [chosen]);

  function choose(name: string | null) {
    setChosen(name);
    setError(null);
    if (!titleEdited) setTitle(name ?? "");
  }

  const canCreate = chosen !== null && text !== null && title.trim() !== "";
  const create = () => canCreate && onCreate(title.trim(), fill(text!, { ...automaticValues(user, title), ...values }));

  const overlay = useDialogOverlay(onClose);
  return (
    <div {...overlay}>
      <div
        className="dialog history-dialog"
        role="dialog"
        aria-label="Neue Seite aus Vorlage"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2>Neue Seite aus Vorlage</h2>
        {error && (
          <p className="dialog-detail history-error" role="alert">
            {error}
          </p>
        )}
        <div className="history-body">
          <ul className="history-list">
            {templates.map((t) => (
              <li key={t} className={t === chosen ? "on" : undefined} onClick={() => choose(t)}>
                {t}
              </li>
            ))}
          </ul>
          <pre className="history-text">{text ?? ""}</pre>
        </div>
        <label className="template-title">
          Titel der Seite
          <input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleEdited(true);
            }}
            onKeyDown={(e) => e.key === "Enter" && create()}
          />
        </label>
        {asked.length > 0 && (
          <fieldset className="template-fields">
            <legend>Ausfüllen</legend>
            {asked.map((name) => (
              <label key={name} className="template-title">
                {name}
                <input
                  value={values[name] ?? ""}
                  placeholder={`{{${name}}}`}
                  onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
                  onKeyDown={(e) => e.key === "Enter" && create()}
                />
              </label>
            ))}
            <small>Leer gelassen bleibt der Platzhalter auf der Seite stehen.</small>
          </fieldset>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="danger template-delete"
            disabled={chosen === null}
            onClick={() => chosen && setAskDelete(chosen)}
          >
            Vorlage löschen
          </button>
          <button type="button" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" disabled={!canCreate} onClick={create}>
            Seite anlegen
          </button>
        </div>
      </div>
      {askDelete && (
        <ConfirmDialog
          label="Vorlage löschen"
          message={`Die Vorlage „${askDelete}“ löschen? Seiten, die schon daraus entstanden sind, bleiben.`}
          confirmLabel="Löschen"
          danger
          onCancel={() => setAskDelete(null)}
          onConfirm={() => {
            const name = askDelete;
            setAskDelete(null);
            void onDelete(name).catch((e) => setError(errText(e)));
          }}
        />
      )}
    </div>
  );
}
