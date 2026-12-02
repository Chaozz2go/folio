import { useEffect, useMemo, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { Toolbar } from "../book/Toolbar";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor, splitFrontMatter } from "../editor/markdown";
import "../book/book.css";

interface Props {
  /** The template's name; empty for a new one. */
  name: string;
  /** Its Markdown (with any front matter). */
  markdown: string;
  /** Start in edit mode (a new template). */
  startEditing?: boolean;
  /** Names already taken (to warn before saving under one of them). */
  taken: string[];
  onSave(name: string, markdown: string): Promise<void>;
  onDelete?(): void;
  /** Leaves a new template unsaved. */
  onDiscard?(): void;
  /** Tells whether there are unsaved changes (to ask before leaving). */
  onDirty?(dirty: boolean): void;
}

const BAD_NAME = /[/\\:*?"<>|]|^\.|\.$/;

/** A template, formatted like a page; with "Bearbeiten" the same editor as on pages. */
export function TemplateEditor({ name, markdown, startEditing = false, taken, onSave, onDelete, onDiscard, onDirty }: Props) {
  const { frontMatter, body } = useMemo(() => splitFrontMatter(markdown.replace(/\r\n/g, "\n")), [markdown]);
  const [editing, setEditing] = useState(startEditing);
  const [title, setTitle] = useState(name);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editor = useEditor({
    extensions: createExtensions({ resolveImage: (src) => src }),
    content: parseMarkdown(body),
    editable: startEditing,
    editorProps: { attributes: { class: "page-body paper-content template-body", spellcheck: "true", lang: "de" } },
    onUpdate: () => setDirty(true),
  });

  useEffect(() => {
    editor?.setEditable(editing, false);
    if (editing) editor?.commands.focus("end");
  }, [editor, editing]);
  useEffect(() => {
    onDirty?.(dirty || title.trim() !== name);
  }, [dirty, title, name, onDirty]);

  const cleanTitle = title.trim();
  const titleProblem = !cleanTitle
    ? "Die Vorlage braucht einen Namen."
    : BAD_NAME.test(cleanTitle) || cleanTitle.length > 80
      ? "Der Name darf keines dieser Zeichen enthalten: / \\ : * ? \" < > | und nicht mit einem Punkt beginnen oder enden."
      : cleanTitle !== name && taken.some((t) => t.toLowerCase() === cleanTitle.toLowerCase() && t.toLowerCase() !== name.toLowerCase())
        ? `Es gibt schon eine Vorlage „${cleanTitle}“.`
        : null;

  const save = async () => {
    if (!editor || titleProblem) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(cleanTitle, frontMatter + serializeEditor(editor));
      setDirty(false);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    if (!name) {
      onDiscard?.();
      return;
    }
    editor?.commands.setContent(parseMarkdown(body), { emitUpdate: false });
    setTitle(name);
    setDirty(false);
    setEditing(false);
  };

  return (
    <section className={`template-editor${editing ? " editing" : ""}`} aria-label={name ? `Vorlage ${name}` : "Neue Vorlage"}>
      <header className="template-head">
        {editing ? (
          <input
            className="template-name"
            aria-label="Name der Vorlage"
            placeholder="Name der Vorlage, z. B. Besprechung"
            value={title}
            autoFocus={!name}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void save()}
          />
        ) : (
          <h2>{name}</h2>
        )}
        <div className="template-actions">
          {editing ? (
            <>
              <button type="button" onClick={cancel}>
                <X size={15} /> Abbrechen
              </button>
              <button type="button" className="primary" disabled={saving || !!titleProblem} onClick={() => void save()}>
                <Check size={15} /> Speichern
              </button>
            </>
          ) : (
            <>
              <button type="button" className="primary" onClick={() => setEditing(true)}>
                <Pencil size={15} /> Bearbeiten
              </button>
              {onDelete && (
                <button type="button" aria-label={`Vorlage ${name} löschen`} onClick={onDelete}>
                  <Trash2 size={15} /> Löschen
                </button>
              )}
            </>
          )}
        </div>
      </header>
      {editing && titleProblem && cleanTitle && <p className="template-problem">{titleProblem}</p>}
      {error && (
        <p className="template-problem" role="alert">
          {error}
        </p>
      )}
      {editing && editor && <Toolbar editor={editor} />}
      <div className="template-paper">
        <EditorContent editor={editor} />
      </div>
    </section>
  );
}
