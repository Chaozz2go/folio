import { useState } from "react";
import { Layers } from "lucide-react";
import type { DocList } from "../api/types";

export type NewBookKind = "book" | "incident" | "akte" | "logbuch" | "hefte";

interface Props {
  /** The kind chosen at first (from where the dialog was opened). */
  initialKind?: NewBookKind;
  heading: string;
  initialValue?: string;
  submitLabel: string;
  /** Offers a choice between a normal book and an incident book. */
  offerKinds?: boolean;
  onSubmit(title: string, kind: NewBookKind, list: string | null, regal: string | null): void;
  regale?: string[];
  initialRegal?: string | null;
  onCancel(): void;
  /** The document lists to choose from for a new Akte. */
  docLists?: DocList[];
}

export function NewBookDialog({
  initialKind, heading, initialValue = "", submitLabel, offerKinds = false, onSubmit, onCancel, docLists = [], regale = [], initialRegal = null }: Props) {
  const [title, setTitle] = useState(initialValue);
  const [kind, setKind] = useState<NewBookKind>(initialKind ?? "book");
  const [list, setList] = useState<string>("");
  const [regal, setRegal] = useState(initialRegal ?? "");
  const selectedList = list || (docLists.length === 1 ? docLists[0].pageId : "");
  const trimmed = title.trim();
  const submit = () => {
    if (trimmed && !(kind === "akte" && docLists.length > 1 && !selectedList)) onSubmit(trimmed, kind, kind === "akte" ? selectedList || null : null, regal && regal !== "Allgemein" ? regal : null);
  };
  return (
    <div className="shelf-overlay" onClick={onCancel}>
      <div
        className="shelf-dialog"
        role="dialog"
        aria-label={heading}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{heading}</h2>
        <input
          autoFocus
          placeholder="Titel"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            else if (e.key === "Escape") onCancel();
          }}
        />
        {offerKinds && (
          <div className="book-regal">
            <span className="book-regal-label">Regal</span>
            <div className="book-regal-chips" role="radiogroup" aria-label="Regal">
              {/* "" is the standard Regal "Allgemein". */}
              {["", ...regale.filter((r) => r !== "Allgemein")].map((r) => (
                <button
                  key={r || "__standard"}
                  type="button"
                  role="radio"
                  aria-checked={regal === r || (r === "" && regal === "Allgemein")}
                  className={`book-regal-chip${regal === r || (r === "" && regal === "Allgemein") ? " active" : ""}`}
                  title={r ? undefined : "Das Standard-Regal"}
                  onClick={() => setRegal(r)}
                >
                  <Layers size={14} strokeWidth={1.7} aria-hidden="true" />
                  {r || "Allgemein"}
                </button>
              ))}
            </div>
          </div>
        )}
        {offerKinds && (
          <div className="book-kinds" role="radiogroup" aria-label="Art des Buchs">
            {(
              [
                ["book", "Buch", "Kapitel und Seiten, frei gestaltet"],
                ["incident", "Incident-Buch", "Störungen mit Nummer, Status, Priorität und Zeitlinie"],
                ["akte", "Akte", "Dokumente nach einer Liste zuordnen, sortieren und drucken"],
                ["logbuch", "Server-Logbuch", "Eine Seite pro Server, Einträge mit Zeit, Art, Screenshots und Dateien"],
                ["hefte", "Hefte", "Zeitschriften als PDF, nach Jahr mit Titelbildern; nicht in den Sicherungen"],
              ] as const
            ).map(([id, label, hint]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={kind === id}
                className={kind === id ? "active" : ""}
                onClick={() => {
                  setKind(id);
                  if (id === "incident" && !title.trim()) setTitle("Incidents");
                  if (id === "logbuch" && !title.trim()) setTitle("Server-Logbuch");
                  if (id === "hefte" && !title.trim()) setTitle("Hefte");
                }}
              >
                <b>{label}</b>
                <small>{hint}</small>
              </button>
            ))}
          </div>
        )}
        {offerKinds && kind === "akte" && docLists.length > 0 && (
          <label className="book-kind-list">
            <span>Dokumentliste</span>
            <select aria-label="Dokumentliste" value={selectedList} onChange={(e) => setList(e.target.value)}>
              <option value="">– bitte wählen –</option>
              {docLists.map((l) => (
                <option key={l.pageId} value={l.pageId}>
                  {l.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="shelf-dialog-actions">
          <button type="button" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" disabled={!trimmed || (kind === "akte" && docLists.length > 1 && !list)} onClick={submit}>
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
