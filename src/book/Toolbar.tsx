import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Grid2x2X,
  PanelTop,
  TableColumnsSplit,
  TableRowsSplit,
  Bold,
  BookMarked,
  ChevronDown,
  Code2,
  History,
  Image,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  MoreHorizontal,
  Paperclip,
  Quote,
  Redo2,
  Strikethrough,
  Table,
  Underline,
  Undo2,
} from "lucide-react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { PromptDialog } from "../ui/PromptDialog";
import { CALLOUTS } from "../editor/Callout";

interface Props {
  editor: Editor;
  /** The next four are left out where they make no sense (a template belongs to no book). */
  onInsertImage?(): void;
  /** Inserts any file (music, video, documents …) from a file dialog. */
  onInsertFile?(): void;
  /** Opens the picker for a reference to another book, chapter or page. */
  onInsertReference?(): void;
  /** Opens the earlier versions of the page. */
  onShowHistory?(): void;
  /** Disables every control (the page is locked, e.g. during a sidebar operation). */
  disabled?: boolean;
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
      blockquote: e.isActive("blockquote", { callout: null }),
      callout: (e.getAttributes("blockquote").callout as string | null) ?? null,
      codeBlock: e.isActive("codeBlock"),
      link: e.isActive("link"),
      table: e.isActive("table"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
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

  const btn = (label: ReactNode, title: string, active: boolean, onClick: () => void, off = false) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled || off}
      className={active ? "tb-btn on" : "tb-btn"}
      // Keep the editor selection while clicking.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );
  const I = { size: 17, strokeWidth: 1.7 };

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatierung">
      {btn(<Undo2 {...I} />, "Rückgängig (Strg+Z)", false, () => chain().undo().run(), !s.canUndo)}
      {btn(<Redo2 {...I} />, "Wiederholen (Strg+Y)", false, () => chain().redo().run(), !s.canRedo)}
      <span className="tb-sep" />
      <span className="tb-select-wrap">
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
        <ChevronDown size={15} className="tb-select-arrow" />
      </span>
      <span className="tb-sep" />
      {btn(<Bold {...I} />, "Fett (Strg+B)", s.bold, () => chain().toggleBold().run())}
      {btn(<Italic {...I} />, "Kursiv (Strg+I)", s.italic, () => chain().toggleItalic().run())}
      {btn(<Underline {...I} />, "Unterstrichen (Strg+U)", s.underline, () => chain().toggleUnderline().run())}
      {btn(<Strikethrough {...I} />, "Durchgestrichen", s.strike, () => chain().toggleStrike().run())}
      <span className="tb-sep" />
      {btn(<Code2 {...I} />, "Codeblock", s.codeBlock, () => chain().toggleCodeBlock().run())}
      {btn(<Link {...I} />, "Link", s.link, () =>
        setLinkPrompt((editor.getAttributes("link").href as string | undefined) ?? ""),
      )}
      {onInsertImage && btn(<Image {...I} />, "Bild einfügen", false, onInsertImage)}
      {btn(<Table {...I} />, "Tabelle einfügen", false, () =>
        chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      )}
      {btn(<ListChecks {...I} />, "Aufgabenliste", s.taskList, () => chain().toggleTaskList().run())}
      {btn(<List {...I} />, "Aufzählung", s.bulletList, () => chain().toggleBulletList().run())}
      {btn(<ListOrdered {...I} />, "Nummerierte Liste", s.orderedList, () => chain().toggleOrderedList().run())}
      {s.table && (
        <>
          <span className="tb-sep" />
          <span className="tb-group" role="group" aria-label="Tabelle">
            {btn(<BetweenHorizontalStart {...I} />, "Zeile darüber einfügen", false, () => chain().addRowBefore().run())}
            {btn(<BetweenHorizontalEnd {...I} />, "Zeile darunter einfügen", false, () => chain().addRowAfter().run())}
            {btn(<BetweenVerticalStart {...I} />, "Spalte links einfügen", false, () => chain().addColumnBefore().run())}
            {btn(<BetweenVerticalEnd {...I} />, "Spalte rechts einfügen", false, () => chain().addColumnAfter().run())}
            {btn(<TableRowsSplit {...I} />, "Zeile löschen", false, () => chain().deleteRow().run())}
            {btn(<TableColumnsSplit {...I} />, "Spalte löschen", false, () => chain().deleteColumn().run())}
            {btn(<PanelTop {...I} />, "Kopfzeile ein/aus", false, () => chain().toggleHeaderRow().run())}
            {btn(<Grid2x2X {...I} />, "Tabelle löschen", false, () => chain().deleteTable().run())}
          </span>
        </>
      )}
      <MoreMenu
        disabled={disabled}
        items={[
          { icon: <Quote size={16} />, label: "Zitat", active: s.blockquote, run: () => chain().toggleBlockquote().run() },
          ...CALLOUTS.map((c) => ({
            icon: <span className={`tb-callout-dot callout-${c.id}`} />,
            label: `Hinweisbox: ${c.label}`,
            active: s.callout === c.id,
            run: () => (s.callout === c.id ? chain().unsetCallout().run() : chain().setCallout(c.id).run()),
          })),
          { icon: <Minus size={16} />, label: "Trennlinie", run: () => chain().setHorizontalRule().run() },
          ...(onInsertReference
            ? [{ icon: <BookMarked size={16} />, label: "Verweis auf Buch, Kapitel oder Seite (auch mit [[)", run: onInsertReference }]
            : []),
          ...(onInsertFile ? [{ icon: <Paperclip size={16} />, label: "Musik, Video oder andere Datei einfügen", run: onInsertFile }] : []),
          // Also on locked pages: looking back never changes the page by itself.
          ...(onShowHistory ? [{ icon: <History size={16} />, label: "Verlauf", run: onShowHistory, always: true }] : []),
        ]}
      />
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

interface MoreItem {
  icon: ReactNode;
  label: string;
  run(): void;
  active?: boolean;
  /** Stays usable while the toolbar is disabled. */
  always?: boolean;
}

/** The "…" button with the less common commands. */
function MoreMenu({ items, disabled }: { items: MoreItem[]; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <span className="tb-more" ref={box}>
      <button
        type="button"
        className="tb-btn"
        title="Weitere Befehle"
        aria-label="Weitere Befehle"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        <MoreHorizontal size={17} strokeWidth={1.7} />
      </button>
      {open && (
        <div className="tb-menu" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              aria-label={it.label}
              className={it.active ? "on" : undefined}
              disabled={disabled && !it.always}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                it.run();
              }}
            >
              {it.icon}
              <span>{it.label.replace(/ \(.*\)$/, "")}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
