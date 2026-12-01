import { useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { PromptDialog } from "../ui/PromptDialog";

interface Props {
  editor: Editor;
  onInsertImage(): void;
  /** Inserts any file (music, video, documents …) from a file dialog. */
  onInsertFile(): void;
  /** Opens the picker for a reference to another book, chapter or page. */
  onInsertReference(): void;
  /** Opens the earlier versions of the page. */
  onShowHistory(): void;
  /** Disables every control (the page is locked, e.g. during a sidebar operation). */
  disabled?: boolean;
  /** Shown at the right end of the bar (e.g. the "Fertig" button). */
  trailing?: ReactNode;
}

const iconPaths = {"image":"M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5 M15 7h.01","clip":"M8 13l7-7a4 4 0 0 1 6 6L10 23a6 6 0 0 1-8-8L13 4 M6 17l9-9","link":"M10 13l4-4 M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0 M13 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0","clock":"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2","table":"M3 4h18v16H3z M3 10h18 M9 4v16 M15 4v16","ref":"M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5"};
function ToolIcon({ name }: { name: keyof typeof iconPaths }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={iconPaths[name]} /></svg>;
}

type Block = "p" | "h1" | "h2" | "h3";

/** Word-like formatting bar; button states follow the current selection. */
export function Toolbar({
  editor,
  onInsertImage,
  onInsertFile,
  onInsertReference,
  onShowHistory,
  disabled = false,
  trailing,
}: Props) {
  const [linkPrompt, setLinkPrompt] = useState<string | null>(null);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: (e.isActive("heading", { level: 1 })
        ? "h1"
        : e.isActive("heading", { level: 2 })
          ? "h2"
          : e.isActive("heading", { level: 3 })
            ? "h3"
            : "p") as Block,
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      taskList: e.isActive("taskList"),
      blockquote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      link: e.isActive("link"),
    }),
  });

  const chain = () => editor.chain().focus();

  const setBlock = (b: Block) => {
    if (b === "p") chain().setParagraph().run();
    else chain().setHeading({ level: Number(b[1]) as 1 | 2 | 3 }).run();
  };

  const applyLink = (url: string) => {
    setLinkPrompt(null);
    if (!url) {
      chain().extendMarkRange("link").unsetLink().run();
    } else if (editor.state.selection.empty && !editor.isActive("link")) {
      chain()
        .insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] })
        .run();
    } else {
      chain().extendMarkRange("link").setLink({ href: url }).run();
    }
  };

  const btn = (label: ReactNode, title: string, active: boolean, onClick: () => void) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      className={active ? "tb-btn on" : "tb-btn"}
      // Keep the editor selection while clicking.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatierung">
      <select
        className="tb-select"
        aria-label="Absatzformat"
        disabled={disabled}
        value={s.block}
        onChange={(e) => setBlock(e.target.value as Block)}
      >
        <option value="p">Text</option>
        <option value="h1">Überschrift 1</option>
        <option value="h2">Überschrift 2</option>
        <option value="h3">Überschrift 3</option>
      </select>
      <span className="tb-sep" />
      {btn(<b>F</b>, "Fett (Strg+B)", s.bold, () => chain().toggleBold().run())}
      {btn(<i>K</i>, "Kursiv (Strg+I)", s.italic, () => chain().toggleItalic().run())}
      {btn(<u>U</u>, "Unterstrichen (Strg+U)", s.underline, () => chain().toggleUnderline().run())}
      {btn(<s>S</s>, "Durchgestrichen", s.strike, () => chain().toggleStrike().run())}
      <span className="tb-sep" />
      {btn("• Liste", "Aufzählung", s.bulletList, () => chain().toggleBulletList().run())}
      {btn("1. Liste", "Nummerierte Liste", s.orderedList, () => chain().toggleOrderedList().run())}
      {btn("☑", "Aufgabenliste", s.taskList, () => chain().toggleTaskList().run())}
      {btn("❝", "Zitat", s.blockquote, () => chain().toggleBlockquote().run())}
      <span className="tb-sep" />
      {btn(<ToolIcon name="image" />, "Bild einfügen", false, onInsertImage)}
      {btn(<ToolIcon name="clip" />, "Musik, Video oder andere Datei einfügen", false, onInsertFile)}
      {btn(<ToolIcon name="table" />, "Tabelle einfügen", false, () =>
        chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      )}
      {btn("</> Code", "Codeblock", s.codeBlock, () => chain().toggleCodeBlock().run())}
      {btn(<ToolIcon name="ref" />, "Verweis auf Buch, Kapitel oder Seite (auch mit [[)", false, onInsertReference)}
      {btn(<ToolIcon name="link" />, "Link", s.link, () =>
        setLinkPrompt((editor.getAttributes("link").href as string | undefined) ?? ""),
      )}
      <span className="tb-sep" />
      {/* Also on locked pages: looking back never changes the page by itself. */}
      <button type="button" className="tb-btn" title="Frühere Fassungen dieser Seite" aria-label="Verlauf" onClick={onShowHistory}>
        <ToolIcon name="clock" /> Verlauf
      </button>
      {trailing && <span className="tb-trailing">{trailing}</span>}
      {linkPrompt !== null && (
        <PromptDialog
          heading="Link"
          placeholder="https://…"
          initialValue={linkPrompt}
          submitLabel="Übernehmen"
          allowEmpty
          onCancel={() => {
            setLinkPrompt(null);
            editor.commands.focus();
          }}
          onSubmit={applyLink}
        />
      )}
    </div>
  );
}
