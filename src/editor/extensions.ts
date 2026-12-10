import { Tags } from "./Tags";
import { JumpFlash } from "./JumpFlash";
import type { Editor, Extensions } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Markdown } from "@tiptap/markdown";
import { BookImage } from "./BookImage";
import { CodeBlock } from "./CodeBlock";
import { QuoteOrCallout } from "./Callout";
import Paragraph from "@tiptap/extension-paragraph";
import { keepBrokenLinesAsText } from "./lineStarts";
import { RecurringTasks } from "../tasks/RecurringTasks";

// After a line break (Shift+Enter) the next line is still the paragraph's text; one starting
// like "- …" or "# …" would be read as a list item or heading when the file is opened again.
const TextParagraph = Paragraph.extend({
  renderMarkdown(node, helpers, ctx) {
    return keepBrokenLinesAsText(this.parent?.(node, helpers, ctx) ?? "");
  },
});

// The stock table serializer wraps its output in newlines, which leaves an extra
// blank line around every table. Trim them so a table is separated from its
// neighbours by exactly one blank line, like every other block.
const GfmTable = Table.extend({
  renderMarkdown(node, helpers, ctx) {
    return (this.parent?.(node, helpers, ctx) ?? "").replace(/^\n+|\n+$/g, "");
  },
});

export interface ExtensionOptions {
  /** Maps a relative image src (`../bilder/x.png`) to a loadable URL for rendering. */
  resolveImage: (relSrc: string) => string;
  /** Ticked-off tasks stay even when they name someone (an incident book's record). */
  keepTicked?: () => boolean;
  /** A task for someone ticked off in the page went from it (for "Erledigt"). */
  onTaskRemoved?: (line: string, before: string | null) => void;
  /** A server's maintenance ticked off (logbook pages only): note it in the logbook. */
  onMaintenanceDone?: (editor: Editor, line: string) => void;
  /** The page is a server's in a logbook. */
  maintenance?: () => boolean;
}

/** The single extension set used by the editor UI and by Markdown parse/serialize. */
export function createExtensions(opts: ExtensionOptions): Extensions {
  return [
    JumpFlash,
    Tags,
    // TipTap 3's StarterKit already bundles Underline and Link; configure them here
    // instead of registering the standalone packages a second time.
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true },
      // Replaced by the highlighting code block and the quote that can be a notice box.
      codeBlock: false,
      blockquote: false,
      paragraph: false,
    }),
    TextParagraph,
    CodeBlock,
    QuoteOrCallout,
    TaskList,
    TaskItem.configure({ nested: true }),
    RecurringTasks.configure({
      keepTicked: opts.keepTicked ?? (() => false),
      onTaskRemoved: opts.onTaskRemoved,
      onMaintenanceDone: opts.onMaintenanceDone,
      maintenance: opts.maintenance ?? (() => false),
    }),
    GfmTable.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    BookImage.configure({ resolveImage: opts.resolveImage }),
    Markdown.configure({ markedOptions: { gfm: true } }),
  ];
}
