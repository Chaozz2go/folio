import { useContext, useEffect, useState, type ReactNode } from "react";
import { bookOfPage } from "../shelf/ids";
import { useFitMenu } from "../ui/useFitMenu";
import { DndContext, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors } from "@dnd-kit/core";
import type { CollisionDetection, DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { open } from "@tauri-apps/plugin-dialog";
import {
  createChapter,
  createPage,
  deleteEntry,
  deleteTemplate,
  importPdf,
  importPdfBytes,
  listTemplates,
  loadBook,
  movePage,
  movePageToBook,
  movePageToArea,
  readWordFile,
  importFiles,
  importFileBytes,
  saveFile,
  readPage,
  renameEntry,
  reorderChapters,
  saveTemplate,
  writePage,
} from "../api/shelf";
import type { Area, Book, Chapter, Page } from "../api/types";
import { extractAndStore, fetchPdfBytes, runBackgroundExtraction } from "../pdf/backgroundExtract";
import {
  BookOpen,
  BookOpenText,
  ChevronDown,
  FileText,
  FileType,
  FileUp,
  FolderOpen,
  Layers,
  Lock,
  LockOpen,
  MessageSquare,
  MoreVertical,
  PanelLeftClose,
  PencilLine,
  Paperclip,
  Plus,
} from "lucide-react";
import { type Layout, idAtPosition, layoutOf, moveInLayout, removeFromLayout, reorderLayout } from "./openPosition";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { PromptDialog } from "../ui/PromptDialog";
import { splitFrontMatter } from "../editor/markdown";
import { TemplatePicker } from "./TemplatePicker";
import { useOfferUndo } from "../ui/Undo";
import { MoveToBookDialog } from "./MoveToBookDialog";
import { extOf, fileIcon } from "../files/fileKinds";
import { titleFromFileName, wordToPages, type WordPage } from "../import/word";
import { splitAtLevel, splitIntoChapters, splitOptions, suggestedOption, type SplitOption } from "../import/split";
import { SplitDialog } from "../import/SplitDialog";
import { CommentCountsContext, OtherLocksContext } from "./usePageLock";
import "../shelf/shelf.css";

interface Props {
  book: Book;
  activePageId: string | null;
  /** The open page has unsaved edits. */
  activeDirty: boolean;
  onBack(): void;
  /** A page moved to another book (`pageId` there): open it. */
  onMovedAway?(bookId: string, pageId: string): void;
  /** Hides the chapter tree (the book view offers a button to bring it back). */
  onHide?(): void;
  /** Opens the export dialog (PDF / Word). */
  onExport?(): void;
  /** Shows the book (its id), a chapter or a page in the Explorer. */
  onReveal?(id: string): void;
  /** `newTab`: in a tab of its own (Ctrl+click, middle click, "In neuem Tab öffnen"). */
  onOpenPage(pageId: string, opts?: { newTab?: boolean; beside?: boolean }): void;
  /** Runs before every structural change (flushes the editor); a rejection aborts the change. */
  onBeforeChange(): Promise<void>;
  /** The book after a change, and the (possibly renamed) page to keep open; null = none. */
  onBookChanged(book: Book, activePageId: string | null): void;
  onError(message: string): void;
  /** Pages marked as runbook (for the menu's "Als Runbook markieren" / "Kein Runbook mehr"). */
  runbookIds?: Set<string>;
  /** Marks a page as runbook, or makes it an ordinary page again; without it the menu offers neither. */
  onToggleRunbook?(pageId: string, on: boolean): void;
  /** Opens the dialog for the page's Prüfdatum; without it the menu does not offer it. */
  onSetReview?(pageId: string, title: string): void;
  /** Pages marked as document list (for Akten). */
  docListIds?: Set<string>;
  /** Marks a page as document list, or not; without it the menu offers neither. */
  onToggleDocList?(pageId: string, on: boolean): void;
  /** A locked book: asks whether to unlock it for now; false = leave everything as it is. */
  mayChange?(): Promise<boolean>;
  /** "locked": locked; "open": locked but unlocked for now. */
  lockState?: "locked" | "open" | null;
  /** Locks the book, or takes the lock off (book menu). */
  onToggleLock?(): void;
  /** An Akte: its overview at the top of the tree, with how many files are left to file. */
  overview?: { count: number; active: boolean; onOpen(): void };
}

type DragData = { type: "chapter" } | { type: "page"; chapterId: string };
type Entry = { id: string; title: string };
type Editing = { kind: "rename"; id: string } | { kind: "newPage"; chapterId: string } | { kind: "newChapter" };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const isWithin = (id: string | null, entry: string) => id !== null && (id === entry || id.startsWith(`${entry}/`));

const dragTransform = (t: { x: number; y: number } | null) =>
  t ? `translate3d(${Math.round(t.x)}px, ${Math.round(t.y)}px, 0)` : undefined;

// Pages land on the page under the pointer, else on the chapter (appended);
// chapters only ever land on chapters.
const collision: CollisionDetection = (args) => {
  const type = (args.active.data.current as DragData | undefined)?.type;
  const of = (t: DragData["type"]) => args.droppableContainers.filter((c) => (c.data.current as DragData | undefined)?.type === t);
  if (type === "chapter") return closestCenter({ ...args, droppableContainers: of("chapter") });
  const pages = of("page");
  const onPage = pointerWithin({ ...args, droppableContainers: pages });
  if (onPage.length) return onPage;
  const onChapter = pointerWithin({ ...args, droppableContainers: of("chapter") });
  if (onChapter.length) return onChapter;
  return closestCenter({ ...args, droppableContainers: pages });
};

function InlineInput({ initial, onCommit, onCancel }: { initial: string; onCommit(value: string): void; onCancel(): void }) {
  const [value, setValue] = useState(initial);
  return (
    <input
      className="sb-input"
      autoFocus
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={onCancel}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && value.trim()) onCommit(value.trim());
        else if (e.key === "Escape") onCancel();
      }}
    />
  );
}

interface PageRowProps {
  page: Page;
  chapterId: string;
  active: boolean;
  dirty: boolean;
  renaming: boolean;
  /** `newTab`: Ctrl+click or the middle button. */
  onOpen(newTab: boolean): void;
  onRename(title: string | null): void;
  onStartRename(): void;
  onMenu(x: number, y: number): void;
}

function PageRow(p: PageRowProps) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: p.page.id,
    data: { type: "page", chapterId: p.chapterId } satisfies DragData,
  });
  const lockedBy = useContext(OtherLocksContext).get(p.page.id);
  const comments = useContext(CommentCountsContext).get(p.page.id) ?? 0;
  const EntryIcon = fileIcon(p.page.id);
  return (
    <div
      ref={setNodeRef}
      className={`sb-page${p.active ? " active" : ""}${isDragging ? " dragging" : ""}`}
      style={{ transform: dragTransform(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={(e) => p.onOpen(e.ctrlKey || e.metaKey)}
      onMouseDown={(e) => {
        // The middle button opens a tab, it does not start scrolling.
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          p.onOpen(true);
        }
      }}
      onDoubleClick={p.onStartRename}
      onContextMenu={(e) => {
        e.preventDefault();
        p.onMenu(e.clientX, e.clientY);
      }}
    >
      {p.renaming ? (
        <InlineInput initial={p.page.title} onCommit={(t) => p.onRename(t)} onCancel={() => p.onRename(null)} />
      ) : (
        <>
          {p.page.kind === "pdf" ? (
            <FileType size={15} strokeWidth={1.6} className="sb-page-icon" aria-label="PDF" />
          ) : p.page.kind === "epub" ? (
            <BookOpenText size={15} strokeWidth={1.6} className="sb-page-icon" aria-label="E-Book" />
          ) : p.page.kind === "file" ? (
            <EntryIcon size={15} strokeWidth={1.6} className="sb-page-icon" aria-label="Datei" />
          ) : (
            <FileText size={15} strokeWidth={1.6} className="sb-page-icon" aria-hidden="true" />
          )}
          <span data-testid="page-title">{p.page.title}</span>
          {p.page.kind === "file" && extOf(p.page.id) && <span className="sb-ext">.{extOf(p.page.id)}</span>}
        </>
      )}
      {comments > 0 && (
        <span className="sb-comments" title={`${comments} offene Kommentare`} aria-label={`${comments} offene Kommentare`}>
          <MessageSquare size={12} strokeWidth={1.8} />
          {comments}
        </span>
      )}
      {lockedBy && (
        <span className="sb-locked" title={`${lockedBy.user} bearbeitet diese Seite gerade`} aria-label={`${lockedBy.user} bearbeitet`}>
          <PencilLine size={13} strokeWidth={1.8} />
        </span>
      )}
      {p.active && p.dirty && (
        <span className="sb-dirty" title="Ungespeicherte Änderungen">
          •
        </span>
      )}
    </div>
  );
}

interface ChapterBlockProps {
  chapter: Chapter;
  collapsed: boolean;
  onToggle(): void;
  number: number;
  activePageId: string | null;
  activeDirty: boolean;
  editing: Editing | null;
  setEditing(e: Editing | null): void;
  onOpenPage(id: string, opts?: { newTab?: boolean; beside?: boolean }): void;
  onRename(entry: Entry, title: string): void;
  onCreatePage(chapterId: string, title: string): void;
  onImportPdf(chapterId: string): void;
  onImportWord(chapterId: string): void;
  onAddFiles(chapterId: string): void;
  /** Offered only when there are templates. */
  onFromTemplate?(chapterId: string): void;
  onDropFiles(chapterId: string, files: File[]): void;
  onMenu(entry: Entry, x: number, y: number): void;
}

function ChapterBlock(p: ChapterBlockProps) {
  const { chapter: c } = p;
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: c.id,
    data: { type: "chapter" } satisfies DragData,
  });
  const renamingChapter = p.editing?.kind === "rename" && p.editing.id === c.id;
  const addingPage = p.editing?.kind === "newPage" && p.editing.chapterId === c.id;
  const stopEditing = () => p.setEditing(null);

  return (
    <div
      ref={setNodeRef}
      className={`sb-chapter${isDragging ? " dragging" : ""}`}
      style={{ transform: dragTransform(transform), transition }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        p.onDropFiles(c.id, Array.from(e.dataTransfer.files));
      }}
    >
      <div
        ref={setActivatorNodeRef}
        className="sb-chapter-head"
        {...attributes}
        {...listeners}
        onDoubleClick={() => p.setEditing({ kind: "rename", id: c.id })}
        onContextMenu={(e) => {
          e.preventDefault();
          p.onMenu(c, e.clientX, e.clientY);
        }}
      >
        <button
          type="button"
          className="sb-fold"
          aria-label={p.collapsed ? `Kapitel ${c.title} aufklappen` : `Kapitel ${c.title} einklappen`}
          aria-expanded={!p.collapsed}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={p.onToggle}
        >
          <ChevronDown size={15} className={p.collapsed ? "closed" : undefined} />
        </button>
        <span className="sb-chapter-num">{p.number}. </span>
        {renamingChapter ? (
          <InlineInput
            initial={c.title}
            onCommit={(t) => {
              stopEditing();
              p.onRename(c, t);
            }}
            onCancel={stopEditing}
          />
        ) : (
          <span data-testid="chapter-title">{c.title}</span>
        )}
      </div>
      <SortableContext items={p.collapsed ? [] : c.pages.map((pg) => pg.id)} strategy={verticalListSortingStrategy}>
        {!p.collapsed &&
          c.pages.map((pg) => (
            <PageRow
              key={pg.id}
              page={pg}
              chapterId={c.id}
              active={pg.id === p.activePageId}
              dirty={p.activeDirty}
              renaming={p.editing?.kind === "rename" && p.editing.id === pg.id}
              onOpen={(newTab) => (newTab ? p.onOpenPage(pg.id, { newTab: true }) : p.onOpenPage(pg.id))}
              onStartRename={() => p.setEditing({ kind: "rename", id: pg.id })}
              onRename={(t) => {
                stopEditing();
                if (t !== null) p.onRename(pg, t);
              }}
              onMenu={(x, y) => p.onMenu(pg, x, y)}
            />
          ))}
      </SortableContext>
      {p.collapsed ? null : addingPage ? (
        <div className="sb-page">
          <InlineInput
            initial="Neue Seite"
            onCommit={(t) => {
              stopEditing();
              p.onCreatePage(c.id, t);
            }}
            onCancel={stopEditing}
          />
        </div>
      ) : (
        <div className="sb-add-row">
          <button type="button" className="sb-add" onClick={() => p.setEditing({ kind: "newPage", chapterId: c.id })}>
            <Plus size={13} /> Seite
          </button>
          <button type="button" className="sb-add" title="PDF als Seite importieren" onClick={() => p.onImportPdf(c.id)}>
            <FileUp size={13} /> PDF importieren…
          </button>
          <button type="button" className="sb-add" title="Word-Datei (.docx) als Seite übernehmen" onClick={() => p.onImportWord(c.id)}>
            <FileText size={13} /> Word importieren…
          </button>
          <button
            type="button"
            className="sb-add"
            title="Beliebige Dateien in diesem Kapitel ablegen (Excel, ZIP, Bilder …)"
            onClick={() => p.onAddFiles(c.id)}
          >
            <Paperclip size={13} /> Datei ablegen…
          </button>
          {p.onFromTemplate && (
            <button type="button" className="sb-add" title="Neue Seite aus einer Vorlage" onClick={() => p.onFromTemplate!(c.id)}>
              <Layers size={13} /> Aus Vorlage…
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Book navigation: chapters and pages, with create, rename, delete and drag & drop. */
export function Sidebar(props: Props) {
  const { book, activePageId, runbookIds, onToggleRunbook, docListIds, onToggleDocList } = props;
  const bookId = book.summary.id;
  const [editing, setEditing] = useState<Editing | null>(null);
  const offerUndo = useOfferUndo();
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [bookMenu, setBookMenu] = useState<{ x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ entry: Entry; x: number; y: number } | null>(null);
  const [confirmRunbookOff, setConfirmRunbookOff] = useState<Entry | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Entry | null>(null);
  const [moveFor, setMoveFor] = useState<Entry | null>(null);
  const [docxDrop, setDocxDrop] = useState<{ chapterId: string; files: File[] } | null>(null);
  /**
   * A long text with headings: how to cut it into pages. Either a Word file being imported
   * into `chapterId`, or the existing page `pageId` (its front matter stays on the first part).
   */
  const [splitAsk, setSplitAsk] = useState<{
    chapterId: string;
    title: string;
    markdown: string;
    options: SplitOption[];
    initial: number;
    page?: { id: string; frontMatter: string };
  } | null>(null);
  // Page templates (`.buchapp/vorlagen`): saving a page as one, and new pages from one.
  const [templates, setTemplates] = useState<string[]>([]);
  const [pickFor, setPickFor] = useState<string | null>(null);
  const [nameFor, setNameFor] = useState<Entry | null>(null);
  const [replace, setReplace] = useState<{ name: string; content: string } | null>(null);
  const refreshTemplates = () =>
    listTemplates()
      .then((t) => setTemplates(t ?? []))
      .catch(() => setTemplates([]));
  useEffect(() => {
    void refreshTemplates();
  }, []);

  async function storeTemplate(name: string, content: string) {
    try {
      await saveTemplate(name, content);
    } catch (e) {
      props.onError(`Vorlage konnte nicht gespeichert werden: ${errText(e)}`);
    }
    await refreshTemplates();
  }

  async function saveAsTemplate(entry: Entry, name: string) {
    let content: string;
    try {
      await props.onBeforeChange(); // the page's latest text is on disk
      content = splitFrontMatter(await readPage(entry.id)).body;
    } catch (e) {
      props.onError(`Vorlage konnte nicht gespeichert werden: ${errText(e)}`);
      return;
    }
    if (templates.includes(name)) setReplace({ name, content });
    else await storeTemplate(name, content);
  }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  /**
   * Flushes the editor, runs `op` and reports the new book plus the page to keep
   * open (`pick` maps the open page to its id after the change).
   */
  async function change(op: () => Promise<Book>, pick: (fresh: Book) => string | null) {
    if (props.mayChange && !(await props.mayChange())) return;
    try {
      await props.onBeforeChange();
      const fresh = await op();
      props.onBookChanged(fresh, pick(fresh));
      // Renames and moves change page ids, the key of the stored PDF text.
      void runBackgroundExtraction();
    } catch (e) {
      // The operation may have failed half-way: continue with fresh ids from disk.
      const fresh = await loadBook(bookId).catch(() => null);
      if (fresh) {
        props.onBookChanged(fresh, activePageId);
        void runBackgroundExtraction();
      }
      props.onError(errText(e));
    }
  }

  /** Picks the page at the open page's position in `layout` (the book with the change applied). */
  const atPosition = (layout: Layout) => (fresh: Book) => idAtPosition(fresh, layout, activePageId);
  // Creating pages and chapters only appends, so no open page moves.
  const keepOpen = atPosition(layoutOf(book));

  function rename(entry: Entry, title: string) {
    if (title === entry.title) return;
    let newId = entry.id;
    void change(
      async () => {
        newId = await renameEntry(entry.id, title);
        return loadBook(bookId);
      },
      () => (isWithin(activePageId, entry.id) ? newId + activePageId!.slice(entry.id.length) : activePageId),
    );
  }

  function addPage(chapterId: string, title: string, content = "") {
    let created: Page | null = null;
    void change(
      async () => {
        created = await createPage(chapterId, title, null, content);
        return loadBook(bookId);
      },
      () => created!.id,
    );
  }

  /** Imports PDFs as new pages at the end of the chapter and opens the last one. */
  function importPdfs(run: () => Promise<Page[]>) {
    let created: Page[] = [];
    void change(
      async () => {
        created = await run();
        return loadBook(bookId);
      },
      (fresh) => (created.length ? created[created.length - 1].id : keepOpen(fresh)),
    ).then(() => {
      // Make the new PDFs searchable; never blocks or fails the import.
      for (const pg of created) {
        void fetchPdfBytes(pg.id)
          .then((bytes) => extractAndStore(pg.id, bytes))
          .catch((e) => console.error("PDF-Text konnte nicht gelesen werden", e));
      }
    });
  }

  async function pickPdf(chapterId: string) {
    let path: string | null = null;
    try {
      const chosen = await open({
        multiple: false,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      path = typeof chosen === "string" ? chosen : null;
    } catch (e) {
      props.onError(errText(e));
      return;
    }
    if (path) importPdfs(async () => [await importPdf(chapterId, path)]);
  }

  async function pickWord(chapterId: string) {
    let path: string | null;
    try {
      const chosen = await open({ multiple: false, filters: [{ name: "Word", extensions: ["docx"] }] });
      path = typeof chosen === "string" ? chosen : null;
    } catch (e) {
      props.onError(errText(e));
      return;
    }
    if (!path) return;
    const file = path;
    void convertWord(chapterId, titleFromFileName(file), () => readWordFile(file));
  }

  /** Converts a Word file; with headings to cut at, it asks whether (and how) it becomes several pages. */
  async function convertWord(chapterId: string, title: string, read: () => Promise<ArrayBuffer>) {
    try {
      const { pages } = await wordToPages(await read(), title, (name, bytes) => saveFile(bookId, name, bytes));
      const markdown = pages[0].markdown;
      const options = splitOptions(markdown, title);
      if (options.length) setSplitAsk({ chapterId, title, markdown, options, initial: suggestedOption(markdown, options) });
      else createWordPages(chapterId, pages);
    } catch (e) {
      props.onError(`Word-Datei konnte nicht gelesen werden: ${errText(e)}`);
    }
  }

  /** Heading 1 → a new chapter at the end of the book, heading 2 → its pages; text before goes to `chapterId`. */
  function createWordChapters(chapterId: string, markdown: string, title: string) {
    const { intro, chapters } = splitIntoChapters(markdown, title);
    let first: string | null = null;
    void change(
      async () => {
        if (intro) first = (await createPage(chapterId, intro.title, null, intro.markdown)).id;
        for (const c of chapters) {
          const chapter = await createChapter(bookId, c.title);
          for (const page of c.pages) {
            const created = await createPage(chapter.id, page.title, null, page.markdown);
            first ??= created.id;
          }
        }
        return loadBook(bookId);
      },
      (fresh) => first ?? keepOpen(fresh),
    );
  }

  /** "Seite aufteilen…": reads the page (with the latest edits) and asks how to cut it. */
  async function askSplitPage(entry: Entry) {
    const chapter = book.chapters.find((c) => c.pages.some((pg) => pg.id === entry.id));
    if (!chapter) return;
    let raw: string;
    try {
      await props.onBeforeChange(); // the page's latest text is on disk
      raw = await readPage(entry.id);
    } catch (e) {
      props.onError(`Seite konnte nicht gelesen werden: ${errText(e)}`);
      return;
    }
    const { frontMatter, body } = splitFrontMatter(raw.replace(/\r\n/g, "\n"));
    const options = splitOptions(body, entry.title, false);
    if (!options.length) {
      props.onError(`„${entry.title}“ hat keine Überschriften, an denen sie sich aufteilen ließe.`);
      return;
    }
    setSplitAsk({
      chapterId: chapter.id,
      title: entry.title,
      markdown: body,
      options,
      initial: suggestedOption(body, options),
      page: { id: entry.id, frontMatter },
    });
  }

  /**
   * Cuts an existing page: it keeps the first part (renamed after its heading, so its history and
   * comments stay with it), the other parts become new pages right after it.
   */
  function splitPage(pageId: string, chapterId: string, title: string, frontMatter: string, parts: WordPage[]) {
    // Where the open page will be: the new pages are inserted after the one cut.
    const layout = layoutOf(book).map((c) => {
      const at = c.pages.indexOf(pageId);
      if (at < 0) return c;
      const pages = [...c.pages];
      pages.splice(at + 1, 0, ...parts.slice(1).map((_, i) => `\u0000neu-${i}`));
      return { ...c, pages };
    });
    void change(async () => {
      await writePage(pageId, frontMatter + parts[0].markdown);
      let id = parts[0].title !== title ? await renameEntry(pageId, parts[0].title) : pageId;
      for (const part of parts.slice(1)) id = (await createPage(chapterId, part.title, id, part.markdown)).id;
      return loadBook(bookId);
    }, atPosition(layout));
  }

  /** The choice in the split dialog. */
  function applySplit(option: SplitOption) {
    const ask = splitAsk;
    setSplitAsk(null);
    if (!ask) return;
    if (option.mode.kind === "chapters") {
      createWordChapters(ask.chapterId, ask.markdown, ask.title);
      return;
    }
    const parts = splitAtLevel(ask.markdown, option.mode.level, ask.title);
    if (ask.page) splitPage(ask.page.id, ask.chapterId, ask.title, ask.page.frontMatter, parts);
    else createWordPages(ask.chapterId, parts);
  }

  function createWordPages(chapterId: string, pages: WordPage[]) {
    let first: string | null = null;
    void change(
      async () => {
        for (const page of pages) {
          const created = await createPage(chapterId, page.title, null, page.markdown);
          first ??= created.id;
        }
        return loadBook(bookId);
      },
      (fresh) => first ?? keepOpen(fresh),
    );
  }

  /** Any files into the chapter, from the file dialog. */
  async function pickFiles(chapterId: string) {
    let paths: string[] = [];
    try {
      const chosen = await open({ multiple: true, title: "Dateien in diesem Kapitel ablegen" });
      paths = Array.isArray(chosen) ? chosen : typeof chosen === "string" ? [chosen] : [];
    } catch (e) {
      props.onError(errText(e));
      return;
    }
    if (paths.length) storeFiles(() => importFiles(chapterId, paths));
  }

  /** Stores files as entries at the end of the chapter and opens the last one. */
  function storeFiles(run: () => Promise<Page[]>) {
    let created: Page[] = [];
    void change(
      async () => {
        created = await run();
        return loadBook(bookId);
      },
      (fresh) => (created.length ? created[created.length - 1].id : keepOpen(fresh)),
    ).then(() => {
      for (const pg of created.filter((p) => p.kind === "pdf" || p.kind === "epub")) {
        void fetchPdfBytes(pg.id)
          .then((bytes) => extractAndStore(pg.id, bytes))
          .catch((e) => console.error("PDF-Text konnte nicht gelesen werden", e));
      }
    });
  }

  function dropFiles(chapterId: string, files: File[]) {
    const docx = files.filter((f) => f.name.toLowerCase().endsWith(".docx"));
    // Word files: convert to a page, or keep the file as it is? Folio asks.
    if (docx.length) setDocxDrop({ chapterId, files: docx });
    const others = files.filter((f) => !/\.(pdf|docx)$/i.test(f.name));
    if (others.length) {
      storeFiles(async () => {
        const pages: Page[] = [];
        for (const f of others) pages.push(await importFileBytes(chapterId, f.name, new Uint8Array(await f.arrayBuffer())));
        return pages;
      });
    }
    const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) return;
    importPdfs(async () => {
      const pages: Page[] = [];
      for (const f of pdfs) {
        pages.push(await importPdfBytes(chapterId, f.name, new Uint8Array(await f.arrayBuffer())));
      }
      return pages;
    });
  }

  function addChapter(title: string) {
    void change(async () => {
      await createChapter(bookId, title);
      return loadBook(bookId);
    }, keepOpen);
  }

  /** Moves a page into another book; the open page follows it there. */
  async function moveToBook(entry: Entry, targetChapterId: string, area: Area | null) {
    setMoveFor(null);
    if (props.mayChange && !(await props.mayChange())) return;
    try {
      await props.onBeforeChange();
      if (area) {
        // Into the other area: the page leaves this shelf.
        await movePageToArea(entry.id, area, targetChapterId);
        const fresh = await loadBook(bookId);
        props.onBookChanged(fresh, idAtPosition(fresh, removeFromLayout(layoutOf(book), entry.id), activePageId));
        return;
      }
      const newId = await movePageToBook(entry.id, targetChapterId);
      const fresh = await loadBook(bookId);
      void runBackgroundExtraction();
      if (entry.id === activePageId && props.onMovedAway) {
        props.onBookChanged(fresh, idAtPosition(fresh, removeFromLayout(layoutOf(book), entry.id), activePageId));
        props.onMovedAway(bookOfPage(newId), newId);
      } else {
        props.onBookChanged(fresh, atPosition(removeFromLayout(layoutOf(book), entry.id))(fresh));
      }
    } catch (e) {
      const fresh = await loadBook(bookId).catch(() => null);
      if (fresh) props.onBookChanged(fresh, activePageId);
      props.onError(errText(e));
    }
  }

  function remove(entry: Entry) {
    void change(
      async () => {
        const token = await deleteEntry(entry.id);
        offerUndo({
          token,
          message: `„${entry.title}“ gelöscht`,
          onRestored: (id) =>
            void change(
              () => loadBook(bookId),
              // A restored page opens again.
              (fresh) => (fresh.chapters.some((c) => c.pages.some((p) => p.id === id)) ? id : activePageId),
            ),
          onError: props.onError,
        });
        return loadBook(bookId);
      },
      atPosition(removeFromLayout(layoutOf(book), entry.id)),
    );
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const a = active.data.current as DragData;
    const o = over.data.current as DragData;
    const activeId = String(active.id);
    const overId = String(over.id);

    if (a.type === "chapter") {
      const ids = book.chapters.map((c) => c.id);
      const from = ids.indexOf(activeId);
      const to = ids.indexOf(o.type === "chapter" ? overId : o.chapterId);
      if (from < 0 || to < 0 || from === to) return;
      const ordered = arrayMove(ids, from, to);
      void change(() => reorderChapters(bookId, ordered), atPosition(reorderLayout(layoutOf(book), ordered)));
      return;
    }

    const targetId = o.type === "page" ? o.chapterId : overId;
    const target = book.chapters.find((c) => c.id === targetId);
    if (!target) return;
    const index = o.type === "page" ? target.pages.findIndex((pg) => pg.id === overId) : target.pages.length;
    if (a.chapterId === targetId && target.pages.findIndex((pg) => pg.id === activeId) === index) {
      return;
    }
    void change(() => movePage(activeId, targetId, index), atPosition(moveInLayout(layoutOf(book), activeId, targetId, index)));
  }

  return (
    <aside className="sidebar">
      <div className="sb-book">
        <BookOpen size={18} strokeWidth={1.6} className="sb-book-icon" />
        <b title={book.summary.title}>{book.summary.title}</b>
        {props.lockState === "locked" && (
          <span className="sb-lock" role="img" aria-label="Buch gesperrt" title="Gesperrt: Änderungen nur nach Nachfrage">
            <Lock size={14} />
          </span>
        )}
        {props.lockState === "open" && (
          <span
            className="sb-lock open"
            role="img"
            aria-label="Für diesmal entsperrt"
            title="Für diesmal entsperrt; beim Verlassen des Buchs wieder gesperrt"
          >
            <LockOpen size={14} />
          </span>
        )}
        {props.onHide && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Kapitelleiste ausblenden"
            title="Kapitelleiste ausblenden"
            onClick={props.onHide}
          >
            <PanelLeftClose size={17} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label="Buchmenü"
          aria-haspopup="menu"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setBookMenu({ x: r.left, y: r.bottom + 4 });
          }}
        >
          <MoreVertical size={17} />
        </button>
      </div>
      {bookMenu && (
        <>
          <div className="sb-menu-backdrop" onMouseDown={() => setBookMenu(null)} />
          <FitMenu x={bookMenu.x} y={bookMenu.y} onClick={() => setBookMenu(null)}>
            <button type="button" role="menuitem" onClick={props.onBack}>
              Zurück zum Bücherregal
            </button>
            {props.onExport && (
              <button type="button" role="menuitem" onClick={props.onExport}>
                Exportieren (PDF / Word)…
              </button>
            )}
            <button type="button" role="menuitem" onClick={() => setEditing({ kind: "newChapter" })}>
              Neues Kapitel
            </button>
            {props.onToggleLock && (
              <button type="button" role="menuitem" onClick={props.onToggleLock}>
                {book.summary.locked ? "Sperre aufheben" : "Buch sperren"}
              </button>
            )}
            {props.onReveal && (
              <button type="button" role="menuitem" onClick={() => props.onReveal?.(book.summary.id)}>
                Im Explorer öffnen
              </button>
            )}
          </FitMenu>
        </>
      )}
      <div className="sb-tree">
        {props.overview && (
          <button
            type="button"
            className={`sb-overview${props.overview.active ? " active" : ""}`}
            title={
              props.overview.count
                ? `${props.overview.count} ${props.overview.count === 1 ? "Datei" : "Dateien"} noch zuzuordnen`
                : "Übersicht der Akte"
            }
            onClick={props.overview.onOpen}
          >
            <FolderOpen size={15} strokeWidth={1.7} />
            <span>Übersicht</span>
            {props.overview.count > 0 && <b className="sb-overview-count">{props.overview.count}</b>}
          </button>
        )}
        <DndContext sensors={sensors} collisionDetection={collision} onDragEnd={onDragEnd}>
          <SortableContext items={book.chapters.map((c) => c.id)} strategy={verticalListSortingStrategy}>
            {book.chapters.map((c, i) => (
              <ChapterBlock
                key={c.id}
                chapter={c}
                number={i + 1}
                collapsed={folded.has(c.id)}
                onToggle={() =>
                  setFolded((f) => {
                    const next = new Set(f);
                    if (next.has(c.id)) next.delete(c.id);
                    else next.add(c.id);
                    return next;
                  })
                }
                activePageId={activePageId}
                activeDirty={props.activeDirty}
                editing={editing}
                setEditing={setEditing}
                onOpenPage={props.onOpenPage}
                onRename={rename}
                onCreatePage={(chapterId, title) => addPage(chapterId, title)}
                onFromTemplate={templates.length ? setPickFor : undefined}
                onImportPdf={(id) => void pickPdf(id)}
                onImportWord={(id) => void pickWord(id)}
                onAddFiles={(id) => void pickFiles(id)}
                onDropFiles={dropFiles}
                onMenu={(entry, x, y) => setMenu({ entry, x, y })}
              />
            ))}
          </SortableContext>
        </DndContext>
        {editing?.kind === "newChapter" ? (
          <div className="sb-chapter-head">
            <InlineInput
              initial="Neues Kapitel"
              onCommit={(t) => {
                setEditing(null);
                addChapter(t);
              }}
              onCancel={() => setEditing(null)}
            />
          </div>
        ) : (
          <button type="button" className="sb-add sb-add-chapter" onClick={() => setEditing({ kind: "newChapter" })}>
            + Kapitel
          </button>
        )}
      </div>
      {book.chapters.length > 0 && (
        <button
          type="button"
          className="sb-new-page"
          onClick={() => {
            // Into the chapter of the open page, else the last chapter.
            const own = book.chapters.find((c) => c.pages.some((pg) => pg.id === activePageId));
            const target = own ?? book.chapters[book.chapters.length - 1];
            setFolded((f) => {
              const next = new Set(f);
              next.delete(target.id);
              return next;
            });
            setEditing({ kind: "newPage", chapterId: target.id });
          }}
        >
          <Plus size={16} /> Neue Seite
        </button>
      )}

      {menu && (
        <>
          <div
            className="sb-menu-backdrop"
            onMouseDown={() => setMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu(null);
            }}
          />
          <FitMenu x={menu.x} y={menu.y}>
            {book.chapters.some((c) => c.pages.some((pg) => pg.id === menu.entry.id)) && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    props.onOpenPage(menu.entry.id, { newTab: true });
                    setMenu(null);
                  }}
                >
                  In neuem Tab öffnen
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    props.onOpenPage(menu.entry.id, { beside: true });
                    setMenu(null);
                  }}
                >
                  Nebeneinander öffnen
                </button>
              </>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setEditing({ kind: "rename", id: menu.entry.id });
                setMenu(null);
              }}
            >
              Umbenennen
            </button>
            {menu.entry.id.toLowerCase().endsWith(".md") && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setNameFor(menu.entry);
                  setMenu(null);
                }}
              >
                Als Vorlage speichern…
              </button>
            )}
            {menu.entry.id.toLowerCase().endsWith(".md") && book.chapters.some((c) => c.pages.some((pg) => pg.id === menu.entry.id)) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void askSplitPage(menu.entry);
                  setMenu(null);
                }}
              >
                An Überschriften aufteilen…
              </button>
            )}
            {onToggleRunbook && menu.entry.id.toLowerCase().endsWith(".md") && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  // Taking the mark off asks first; setting it does not.
                  if (runbookIds?.has(menu.entry.id)) setConfirmRunbookOff(menu.entry);
                  else onToggleRunbook(menu.entry.id, true);
                  setMenu(null);
                }}
              >
                {runbookIds?.has(menu.entry.id) ? "Kein Runbook mehr" : "Als Runbook markieren"}
              </button>
            )}
            {props.onSetReview && menu.entry.id.toLowerCase().endsWith(".md") && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  props.onSetReview?.(menu.entry.id, menu.entry.title);
                  setMenu(null);
                }}
              >
                Prüfdatum festlegen…
              </button>
            )}
            {onToggleDocList && menu.entry.id.toLowerCase().endsWith(".md") && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleDocList(menu.entry.id, !docListIds?.has(menu.entry.id));
                  setMenu(null);
                }}
              >
                {docListIds?.has(menu.entry.id) ? "Keine Dokumentliste mehr" : "Als Dokumentliste markieren"}
              </button>
            )}
            {!book.chapters.some((c) => c.id === menu.entry.id) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoveFor(menu.entry);
                  setMenu(null);
                }}
              >
                In anderes Buch verschieben…
              </button>
            )}
            {props.onReveal && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  props.onReveal?.(menu.entry.id);
                  setMenu(null);
                }}
              >
                Im Explorer zeigen
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => {
                setConfirmDelete(menu.entry);
                setMenu(null);
              }}
            >
              Löschen
            </button>
          </FitMenu>
        </>
      )}
      {nameFor && (
        <PromptDialog
          heading="Als Vorlage speichern"
          initialValue={nameFor.title}
          placeholder="Name der Vorlage"
          submitLabel="Speichern"
          onCancel={() => setNameFor(null)}
          onSubmit={(name) => {
            const entry = nameFor;
            setNameFor(null);
            void saveAsTemplate(entry, name);
          }}
        />
      )}
      {replace && (
        <ConfirmDialog
          label="Vorlage ersetzen"
          message={`Die Vorlage „${replace.name}“ gibt es schon. Ersetzen?`}
          confirmLabel="Ersetzen"
          onCancel={() => setReplace(null)}
          onConfirm={() => {
            const r = replace;
            setReplace(null);
            void storeTemplate(r.name, r.content);
          }}
        />
      )}
      {pickFor && templates.length > 0 && (
        <TemplatePicker
          templates={templates}
          onClose={() => setPickFor(null)}
          onCreate={(title, content) => {
            const chapterId = pickFor;
            setPickFor(null);
            addPage(chapterId, title, content);
          }}
          onDelete={async (name) => {
            await deleteTemplate(name);
            await refreshTemplates();
          }}
        />
      )}
      {docxDrop && (
        <ConfirmDialog
          label="Word-Datei"
          message={
            docxDrop.files.length === 1
              ? `„${docxDrop.files[0].name}“ als Seite übernehmen oder als Datei ablegen?`
              : `${docxDrop.files.length} Word-Dateien als Seiten übernehmen oder als Dateien ablegen?`
          }
          detail="Als Seite wird der Text bearbeitbar und durchsuchbar; als Datei bleibt sie unverändert und öffnet sich in Word."
          confirmLabel="Als Seite übernehmen"
          alternativeLabel="Als Datei ablegen"
          onAlternative={() => {
            const { chapterId, files } = docxDrop;
            setDocxDrop(null);
            storeFiles(async () => {
              const pages: Page[] = [];
              for (const f of files) pages.push(await importFileBytes(chapterId, f.name, new Uint8Array(await f.arrayBuffer())));
              return pages;
            });
          }}
          onConfirm={() => {
            const { chapterId, files } = docxDrop;
            setDocxDrop(null);
            for (const f of files) void convertWord(chapterId, titleFromFileName(f.name), () => f.arrayBuffer());
          }}
          onCancel={() => setDocxDrop(null)}
        />
      )}
      {splitAsk && (
        <SplitDialog
          label={splitAsk.page ? "Seite aufteilen" : "Word importieren"}
          message={
            splitAsk.page
              ? `„${splitAsk.title}“ an den Überschriften in mehrere Seiten aufteilen? Die neuen Seiten kommen direkt dahinter.`
              : `„${splitAsk.title}“ hat Überschriften. Große Dokumente lesen und bearbeiten sich als mehrere Seiten leichter.`
          }
          options={splitAsk.options}
          initial={splitAsk.initial}
          wholeLabel={splitAsk.page ? undefined : "Alles auf eine Seite"}
          onWhole={() => {
            const ask = splitAsk;
            setSplitAsk(null);
            createWordPages(ask.chapterId, [{ title: ask.title, markdown: ask.markdown }]);
          }}
          onSplit={applySplit}
          onCancel={() => setSplitAsk(null)}
        />
      )}
      {moveFor && (
        <MoveToBookDialog
          fromBookId={bookId}
          pageTitle={moveFor.title}
          onCancel={() => setMoveFor(null)}
          onMove={(chapterId, area) => void moveToBook(moveFor, chapterId, area)}
        />
      )}
      {confirmRunbookOff && (
        <ConfirmDialog
          label="Runbook-Markierung entfernen"
          message={`„${confirmRunbookOff.title}“ ist dann kein Runbook mehr. Der Text bleibt; Incidents finden die Seite aber nicht mehr über ihre Systeme.`}
          confirmLabel="Markierung entfernen"
          danger
          onCancel={() => setConfirmRunbookOff(null)}
          onConfirm={() => {
            const entry = confirmRunbookOff;
            setConfirmRunbookOff(null);
            onToggleRunbook?.(entry.id, false);
          }}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          label="Löschen"
          message={`„${confirmDelete.title}“ in den Papierkorb verschieben?`}
          confirmLabel="In den Papierkorb"
          danger
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            const entry = confirmDelete;
            setConfirmDelete(null);
            remove(entry);
          }}
        />
      )}
    </aside>
  );
}

/** The chapter tree's context menus, kept inside the window. */
function FitMenu({ x, y, onClick, children }: { x: number; y: number; onClick?(): void; children: ReactNode }) {
  const fit = useFitMenu<HTMLDivElement>(x, y);
  return (
    <div className="sb-menu" role="menu" ref={fit.ref} style={fit.style} onClick={onClick}>
      {children}
    </div>
  );
}
