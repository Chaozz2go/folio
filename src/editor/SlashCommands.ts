import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import { CALLOUTS, type CalloutType } from "./Callout";
import { CODE_LANGUAGES } from "./codeLanguages";

/** One entry of the "/" menu. `icon` names a symbol the menu knows. */
export interface SlashItem {
  id: string;
  label: string;
  hint?: string;
  icon: string;
  /** More words that find the entry ("h1", "liste", "code" …). */
  keywords?: string[];
  run(editor: Editor, range: Range): void;
}

/** What the menu shows; null when it is closed. */
export interface SlashMenuState {
  items: SlashItem[];
  rect: DOMRect | null;
  select(item: SlashItem): void;
}

/** Actions the page offers that need dialogs (pick an image, a file, a reference). */
export interface SlashActions {
  insertImage(): void;
  insertFile(): void;
  insertReference(): void;
  /** "Neue Aufgabe" with person, due date and rhythm. */
  insertTask(): void;
}

const del = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range);

/** The entries of the "/" menu, in the order they are offered. */
export function slashItems(actions: SlashActions): SlashItem[] {
  const callouts: SlashItem[] = CALLOUTS.map((c) => ({
    id: `callout-${c.id}`,
    label: c.label,
    hint: "Hinweisbox",
    icon: `callout-${c.id}`,
    keywords: ["hinweisbox", "box", "callout", c.id],
    run: (e, r) =>
      del(e, r)
        .setParagraph()
        .setCallout(c.id as CalloutType)
        .run(),
  }));
  return [
    { id: "p", label: "Text", icon: "text", keywords: ["absatz", "normal"], run: (e, r) => del(e, r).setParagraph().run() },
    { id: "h1", label: "Überschrift 1", icon: "h1", keywords: ["h1", "titel"], run: (e, r) => del(e, r).setHeading({ level: 1 }).run() },
    { id: "h2", label: "Überschrift 2", icon: "h2", keywords: ["h2"], run: (e, r) => del(e, r).setHeading({ level: 2 }).run() },
    { id: "h3", label: "Überschrift 3", icon: "h3", keywords: ["h3"], run: (e, r) => del(e, r).setHeading({ level: 3 }).run() },
    { id: "ul", label: "Aufzählung", icon: "list", keywords: ["liste", "punkte"], run: (e, r) => del(e, r).toggleBulletList().run() },
    {
      id: "ol",
      label: "Nummerierte Liste",
      icon: "list-ordered",
      keywords: ["liste", "nummer", "zahlen"],
      run: (e, r) => del(e, r).toggleOrderedList().run(),
    },
    {
      id: "todo",
      label: "Aufgabenliste",
      icon: "checklist",
      keywords: ["checkliste", "todo", "aufgabe"],
      run: (e, r) => del(e, r).toggleTaskList().run(),
    },
    {
      id: "task",
      label: "Aufgabe für jemanden …",
      hint: "mit Datum und Wiederholung",
      icon: "checklist",
      keywords: ["todo", "aufgabe", "wiederkehrend", "wiederholen", "termin", "person", "fällig"],
      run: (e, r) => (del(e, r).run(), actions.insertTask()),
    },
    ...callouts,
    {
      id: "quote",
      label: "Zitat",
      icon: "quote",
      keywords: ["blockquote"],
      run: (e, r) => del(e, r).setParagraph().toggleBlockquote().run(),
    },
    {
      id: "code",
      label: "Codeblock",
      icon: "code",
      keywords: ["code", "programm", "skript"],
      run: (e, r) => del(e, r).setCodeBlock().run(),
    },
    {
      id: "mermaid",
      label: "Diagramm",
      hint: "Mermaid",
      icon: "diagram",
      keywords: ["mermaid", "flussdiagramm", "ablauf", "graph", "netzwerkplan"],
      run: (e, r) =>
        del(e, r)
          .insertContent({
            type: "codeBlock",
            attrs: { language: "mermaid" },
            content: [{ type: "text", text: "flowchart LR\n  A[Start] --> B{Prüfen}\n  B -->|ok| C[Fertig]\n  B -->|Fehler| A" }],
          })
          .run(),
    },
    {
      id: "table",
      label: "Tabelle",
      icon: "table",
      keywords: ["tabelle"],
      run: (e, r) => del(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    { id: "hr", label: "Trennlinie", icon: "minus", keywords: ["linie", "trenner"], run: (e, r) => del(e, r).setHorizontalRule().run() },
    { id: "image", label: "Bild", icon: "image", keywords: ["foto", "grafik"], run: (e, r) => (del(e, r).run(), actions.insertImage()) },
    {
      id: "file",
      label: "Datei",
      hint: "Musik, Video, Dokument",
      icon: "file",
      keywords: ["anhang", "musik", "video"],
      run: (e, r) => (del(e, r).run(), actions.insertFile()),
    },
    {
      id: "ref",
      label: "Verweis",
      hint: "auf Buch, Kapitel oder Seite",
      icon: "ref",
      keywords: ["link", "seite"],
      run: (e, r) => (del(e, r).run(), actions.insertReference()),
    },
  ];
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** The entries matching `query`; from two letters on also "Codeblock: <Sprache>". */
export function filterSlashItems(all: SlashItem[], query: string): SlashItem[] {
  const q = norm(query.trim());
  if (!q) return all;
  const words = (it: SlashItem) => [it.label, it.hint ?? "", ...(it.keywords ?? [])].map(norm);
  const starts = all.filter((it) => words(it).some((w) => w.startsWith(q)));
  const contains = all.filter((it) => !starts.includes(it) && words(it).some((w) => w.includes(q)));
  const languages: SlashItem[] =
    q.length < 2
      ? []
      : CODE_LANGUAGES.filter((l) => l.id && (norm(l.label).includes(q) || l.id.startsWith(q))).map((l) => ({
          id: `code-${l.id}`,
          label: `Codeblock: ${l.label}`,
          icon: "code",
          run: (e: Editor, r: Range) => del(e, r).setCodeBlock({ language: l.id }).run(),
        }));
  return [...starts, ...contains, ...languages].slice(0, 12);
}

export const slashPluginKey = new PluginKey("slashCommands");

interface Options {
  /** The character that opens the menu ("/" for blocks, "@" for people). */
  char: string;
  pluginKey: PluginKey;
  items(query: string): SlashItem[];
  /** The menu opened, changed or closed (null). */
  onState(state: SlashMenuState | null): void;
  /** Keys while the menu is open; true when the menu used them. */
  onKey(event: KeyboardEvent): boolean;
}

const inCode = (editor: Editor) => editor.isActive("codeBlock") || editor.isActive("code");

/** Typing "/" at the start of a line or after a space opens the block menu. */
export const SlashCommands = Extension.create<Options>({
  name: "slashCommands",

  addOptions() {
    return { char: "/", pluginKey: slashPluginKey, items: () => [], onState: () => {}, onKey: () => false };
  },

  addProseMirrorPlugins() {
    const opts = this.options;
    const toState = (p: { items: SlashItem[]; clientRect?: (() => DOMRect | null) | null; command(i: SlashItem): void }) => ({
      items: p.items,
      rect: p.clientRect?.() ?? null,
      select: (item: SlashItem) => p.command(item),
    });
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        pluginKey: opts.pluginKey,
        char: opts.char,
        allow: ({ editor }) => editor.isEditable && !inCode(editor),
        items: ({ query }) => opts.items(query),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => ({
          onStart: (p) => opts.onState(toState(p)),
          onUpdate: (p) => opts.onState(toState(p)),
          onExit: () => opts.onState(null),
          onKeyDown: ({ event }) => (event.key === "Escape" ? false : opts.onKey(event)),
        }),
      }),
    ];
  },
});

export const mentionPluginKey = new PluginKey("mentions");

/** Typing "@" suggests the people of the team; picking one writes "@Name ". */
export const Mentions = SlashCommands.extend({ name: "mentions" });

/**
 * The people matching `query`, as menu entries that insert "@Name ". `onPicked` hears where
 * the mention now stands (to offer making a task of it).
 */
export function mentionItems(people: string[], query: string, onPicked?: (name: string, from: number, to: number) => void): SlashItem[] {
  const q = norm(query.trim());
  const starts = people.filter(
    (p) =>
      norm(p).startsWith(q) ||
      norm(p)
        .split(/\s+/)
        .some((w) => w.startsWith(q)),
  );
  const contains = people.filter((p) => !starts.includes(p) && norm(p).includes(q));
  return [...starts, ...contains].slice(0, 8).map((name) => ({
    id: `person-${name}`,
    label: name,
    icon: "user",
    run: (e: Editor, r: Range) => {
      e.chain().focus().deleteRange(r).insertContent(`@${name} `).run();
      onPicked?.(name, r.from, r.from + name.length + 2);
    },
  }));
}
