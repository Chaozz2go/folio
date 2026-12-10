import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { open } from "@tauri-apps/plugin-dialog";
import { bookAbsPath, fileUrl, importFile, importImage, readPage, restoreVersion, saveFile, writePage, noteDoneLine } from "../api/shelf";
import { mediaKind } from "../editor/media";
import { findInDoc, takeJumpTarget } from "../search/jump";
import { createExtensions } from "../editor/extensions";
import { flashAt } from "../editor/JumpFlash";
import { hasLossyContent, parseMarkdown, serializeEditor, splitFrontMatter } from "../editor/markdown";
import { useApp, useShelfChanged } from "../state/AppState";
import { TaskDialog } from "../tasks/TaskDialog";
import { takeText } from "./pageCache";
import { EDIT_AT_END, takeEditAtEnd } from "./editRequest";
import { QuickComment } from "../comments/QuickComment";
import { useAutosave } from "./useAutosave";
import { Toolbar } from "./Toolbar";
import { ConflictDialog, UnresolvedConflictError } from "./ConflictDialog";
import { LinkPicker } from "./LinkPicker";
import { HistoryDialog } from "./HistoryDialog";
import { LastEdit, announceSaved } from "./LastEdit";
import type { LinkTarget } from "../api/types";
import { usePageView } from "./pageView";
import { onSpellcheckChange, spellcheckOn } from "../ui/prefs";
import {
  Mentions,
  SlashCommands,
  filterSlashItems,
  mentionItems,
  mentionPluginKey,
  slashItems,
  type SlashActions,
  type SlashMenuState,
} from "../editor/SlashCommands";
import { SlashMenu } from "./SlashMenu";
import { FindReplace } from "../editor/FindReplace";
import { FindBar } from "./FindBar";
import { insertTimelineEntries, timelineAdditions } from "../incident/incident";
import { insertLogEntries, logAdditions, logLine } from "../logbook/logbook";
import { TimelineView } from "../incident/TimelineView";
import { CommentMarks } from "../comments/CommentMarks";
import { findSecrets, type Secret } from "../team/secrets";
import { ShieldAlert } from "lucide-react";
import { maintenanceLabel } from "../logbook/maintenance";

export interface PaperEditorHandle {
  /**
   * Writes pending edits now. While the conflict dialog is open it writes nothing
   * and rejects with `UnresolvedConflictError`.
   */
  flush(): Promise<void>;
  /** The TipTap editor (for tests and integrations). */
  readonly editor: Editor | null;
  /** Drops unsaved edits without writing them (the page was deleted). */
  discard(): void;
  /** Opens the earlier versions, at `versionId` if given. */
  showHistory(versionId?: string): void;
  /** Reads the page from disk again (no-op while there are unsaved edits). */
  reload(): Promise<void>;
}

/** What a page header (e.g. the incident fields) can do with the page. */
export interface PageHeaderContext {
  frontMatter: string;
  /** Replaces the front matter block and saves the page. */
  setFrontMatter(fm: string): void;
  /** The page can be edited right now. */
  editable: boolean;
  editor: Editor;
  reload(): Promise<void>;
}

interface Props {
  pageId: string;
  bookId: string;
  onDirtyChange(dirty: boolean): void;
  /** A save failed (also when it ran while this editor unmounted). */
  onSaveError(message: string): void;
  /** Loading the page or handling an image failed. */
  onError(message: string): void;
  /** The page no longer exists on disk. */
  onPageGone(): void;
  /** Makes the editor non-editable, e.g. while a sidebar operation runs. */
  readOnly?: boolean;
  /**
   * Edit mode. Off, the page can only be read: no toolbar, links open with a plain
   * click. Without `onEditingChange` the editor is always in edit mode.
   */
  editing?: boolean;
  /** Switches between reading and editing ("Bearbeiten" / "Fertig", Ctrl+E). */
  onEditingChange?(editing: boolean): void;
  /** Names offered after "@" (the people of the team). */
  people?: string[];
  /** Ticked-off tasks stay even when they name someone (an incident book's record). */
  keepTicked?: boolean;
  /** A server's page in a logbook: its maintenance, ticked off, goes into its logbook. */
  logbook?: boolean;
  /** Warns when the text looks like it holds a password or key (shared shelf). */
  warnSecrets?: boolean;
  /** Drawn on the paper above the text (e.g. the fields of an incident). */
  header?(ctx: PageHeaderContext): ReactNode;
  /** The page's side panel (outline, backlinks, versions), drawn beside the page. */
  panel?(editor: Editor): ReactNode;
  /** Ctrl+click on a link (a plain click while reading): `href` exactly as stored in the Markdown. */
  onFollowLink?(href: string): void;
  ref?: Ref<PaperEditorHandle>;
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp"];
const MEDIA_FOLDERS = ["bilder", "dateien"];

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isNotFound = (e: unknown) => /^not found:/i.test(errText(e));
const normalize = (raw: string) => raw.replace(/\r\n/g, "\n");

/** Maps a stored src (`../bilder/<file>`) to a URL the webview can load. */
export function resolveImageUrl(shelfPath: string | null, bookId: string, relSrc: string): string {
  const folder = MEDIA_FOLDERS.find((f) => relSrc.startsWith(`../${f}/`));
  if (!shelfPath || !folder) return relSrc;
  let file = relSrc.slice(folder.length + 4);
  try {
    file = decodeURIComponent(file);
  } catch {
    // keep the raw name
  }
  return fileUrl(`${bookAbsPath(shelfPath, bookId)}/${folder}/${file}`);
}

const droppedFiles = (list: FileList | File[] | null | undefined): File[] => Array.from(list ?? []);

/** What goes into the page for a stored file: images, music and videos embedded, the rest a link. */
function fileContent(src: string, name: string) {
  const embedded = /^\.\.\/bilder\//.test(src) || mediaKind(src) !== "image";
  if (embedded) return { type: "image", attrs: { src, alt: mediaKind(src) === "image" ? "" : name } };
  return { type: "text", text: `📎 ${name}`, marks: [{ type: "link", attrs: { href: src } }] };
}

/** A white sheet on a gray desk that edits one Markdown page and saves it automatically. */
export function PaperEditor({
  pageId,
  bookId,
  onDirtyChange,
  onSaveError,
  onError,
  onPageGone,
  onFollowLink,
  readOnly = false,
  editing = true,
  onEditingChange,
  panel,
  header,
  warnSecrets = false,
  people = [],
  keepTicked = false,
  logbook = false,
  ref,
}: Props) {
  const { shelfPath, paneActive = true, team } = useApp();
  const userName = team?.userName ?? "";
  // Two books side by side: keys belong to the one in front.
  const paneActiveRef = useRef(paneActive);
  paneActiveRef.current = paneActive;
  const [conflict, setConflictState] = useState(false);
  const conflictRef = useRef(false);
  const setConflict = (value: boolean) => {
    conflictRef.current = value;
    setConflictState(value);
  };
  /** Where the picked reference goes: replaces `from..to` (a selection becomes the link text). */
  const [picker, setPicker] = useState<{ from: number; to: number } | null>(null);
  /** The history dialog: closed, open, or open at a version id. */
  const [showHistory, setShowHistory] = useState<boolean | string>(false);
  const openPickerRef = useRef(setPicker);
  openPickerRef.current = setPicker;

  const callbacks = useRef({ onSaveError, onError, onPageGone, onFollowLink, onEditingChange });
  callbacks.current = { onSaveError, onError, onPageGone, onFollowLink, onEditingChange };
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const pageView = usePageView();
  /** The page has content the editor would change on save (see `hasLossyContent`)... */
  const [lossy, setLossy] = useState(false);
  /** ...unless the user chose to edit it anyway, for this page view. */
  const [unlocked, setUnlocked] = useState(false);
  const unlockedRef = useRef(false);
  const locked = lossy && !unlocked;
  // A locked page only matters once the user wants to edit it.
  const effectiveReadOnly = readOnly || !editing || locked;
  const readOnlyRef = useRef(effectiveReadOnly);
  readOnlyRef.current = effectiveReadOnly;
  const frontMatter = useRef("");
  /** The front matter for rendering the header (the ref is what saves use). */
  const [fmState, setFmState] = useState("");
  /** What the file is known to contain (normalized): last loaded or saved. */
  const lastDisk = useRef<string | null>(null);
  /** Content of the save in progress: the file may already hold it before the save resolves. */
  const inFlight = useRef<string | null>(null);
  // true until the page content is in the editor: nothing may be saved before.
  const loading = useRef(true);
  /** Put the cursor at the end once editing starts (the day's note). */
  const focusEnd = useRef(false);
  const editorRef = useRef<Editor | null>(null);

  const save = useCallback(
    async (md: string) => {
      inFlight.current = md;
      try {
        await writePage(pageId, md);
        lastDisk.current = md;
        announceSaved(pageId);
      } catch (e) {
        callbacks.current.onSaveError(`Speichern fehlgeschlagen: ${errText(e)}`);
        throw e;
      } finally {
        inFlight.current = null;
      }
    },
    [pageId],
  );
  const { schedule, flush, dirty, hasPending, discard, setPaused } = useAutosave(save);

  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyRef.current(dirty);
  }, [dirty]);

  /** Stores files in the book and inserts them (at `pos`, or at the cursor). */
  const insertImages = useCallback(
    async (files: File[], pos?: number) => {
      try {
        for (const file of files) {
          const ext = file.type.split("/")[1] || "png";
          const name = file.name || `bild.${ext}`;
          const src = await saveFile(bookId, name, new Uint8Array(await file.arrayBuffer()));
          const ed = editorRef.current;
          if (!ed || ed.isDestroyed) return;
          const node = fileContent(src, name);
          const chain = ed.chain().focus();
          (pos === undefined ? chain.insertContent(node) : chain.insertContentAt(pos, node)).unsetMark("link").run();
        }
      } catch (e) {
        callbacks.current.onError(`Datei konnte nicht gespeichert werden: ${errText(e)}`);
      }
    },
    [bookId],
  );
  const insertImagesRef = useRef(insertImages);
  insertImagesRef.current = insertImages;

  /** The search bar of this page (Ctrl+F); `token` refocuses it on every Ctrl+F. */
  const [find, setFind] = useState<{ open: boolean; replace: boolean; token: number } | null>(null);

  // "/" menu: its state lives here, the editor hands it the keys while it is open.
  const [slash, setSlash] = useState<SlashMenuState | null>(null);
  const slashKeys = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const keepTickedRef = useRef(keepTicked);
  keepTickedRef.current = keepTicked;
  const logbookRef = useRef(logbook);
  logbookRef.current = logbook;
  const userNameRef = useRef(userName);
  userNameRef.current = userName;
  const pageIdRef = useRef(pageId);
  pageIdRef.current = pageId;
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const slashActions = useRef<SlashActions>({
    insertImage: () => {},
    insertFile: () => {},
    insertReference: () => {},
    insertTask: () => {},
  });
  /** Where "Aufgabe für jemanden …" goes (the "/" menu's place). */
  const [taskAt, setTaskAt] = useState<number | null>(null);
  /** A name just picked after "@": where its mention stands, and the task text around it. */
  const [mentionTask, setMentionTask] = useState<{ name: string; from: number; to: number; text: string } | null>(null);

  const extensions = useMemo(
    () => [
      ...createExtensions({
        resolveImage: (src) => resolveImageUrl(shelfPath, bookId, src),
        keepTicked: () => keepTickedRef.current,
        // Ticked off here and gone: "Erledigt" in Meine Aufgaben remembers it.
        onTaskRemoved: (line, before) => void Promise.resolve(noteDoneLine(pageIdRef.current, line, before)).catch(() => {}),
        maintenance: () => logbookRef.current,
        // A server's maintenance done here: "Wartung: …" at the top of its logbook.
        onMaintenanceDone: (editor, line) =>
          void insertLogEntries(editor, [logLine(userNameRef.current, maintenanceLabel(line) || line, new Date(), "wartung")]),
      }),
      FindReplace,
      TimelineView,
      CommentMarks,
      Mentions.configure({
        char: "@",
        pluginKey: mentionPluginKey,
        items: (query: string) =>
          mentionItems(peopleRef.current, query, (name, from, to) => {
            // Offered as a task right away (due date, rhythm); "Nur erwähnen" keeps the mention.
            const ed = editorRef.current;
            if (!readOnlyRef.current && ed && taskMayGoAt(ed, from)) setMentionTask({ name, from, to, text: taskTextAround(ed, from, to) });
          }),
        onState: setSlash,
        onKey: (e) => slashKeys.current(e),
      }),
      SlashCommands.configure({
        items: (query) => filterSlashItems(slashItems(slashActions.current), query),
        onState: setSlash,
        onKey: (e) => slashKeys.current(e),
      }),
    ],
    [shelfPath, bookId],
  );

  const editor = useEditor(
    {
      extensions,
      editable: false,
      editorProps: {
        // Spellcheck follows the setting (Einstellungen); German is the default language.
        attributes: () => ({ class: "page-body paper-content", spellcheck: spellcheckOn() ? "true" : "false", lang: "de" }),
        handlePaste: (_view, event) => {
          const files = droppedFiles(event.clipboardData?.files);
          if (files.length === 0) return false;
          event.preventDefault();
          void insertImagesRef.current(files);
          return true;
        },
        // "[[" starts a reference: drop the brackets and open the picker there.
        handleTextInput: (view, from, to, text) => {
          if (text !== "[" || readOnlyRef.current || from < 1) return false;
          if (view.state.doc.textBetween(from - 1, from) !== "[") return false;
          view.dispatch(view.state.tr.delete(from - 1, to));
          openPickerRef.current({ from: from - 1, to: from - 1 });
          return true;
        },
        handleDOMEvents: {
          // Like Word: Ctrl+click follows a link, a plain click places the cursor.
          // While reading there is no cursor, so a plain click follows it too.
          click: (view, event) => {
            if (!(event.ctrlKey || event.metaKey) && view.editable) return false;
            const a = (event.target as HTMLElement | null)?.closest?.("a");
            const href = a?.getAttribute("href");
            if (!href) return false;
            event.preventDefault();
            callbacks.current.onFollowLink?.(href);
            return true;
          },
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const files = droppedFiles(event.dataTransfer?.files);
          if (files.length === 0) return false;
          event.preventDefault();
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void insertImagesRef.current(files, at?.pos);
          return true;
        },
      },
      onUpdate: ({ editor: ed, transaction }) => {
        if (loading.current || readOnlyRef.current || !transaction.docChanged) return;
        schedule(frontMatter.current + serializeEditor(ed));
      },
    },
    [extensions],
  );
  editorRef.current = editor;

  /** Puts file content into the editor; loading is neither an update (→ save) nor an undo step. */
  const applyContent = useCallback((raw: string) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    const text = normalize(raw);
    const { frontMatter: fm, body } = splitFrontMatter(text);
    frontMatter.current = fm;
    setFmState(fm);
    lastDisk.current = text;
    const isLossy = hasLossyContent(body);
    setLossy(isLossy);
    // Applies before the next render, so this load already honors the lock.
    if (isLossy && !unlockedRef.current) readOnlyRef.current = true;
    ed.chain().setMeta("addToHistory", false).setContent(parseMarkdown(body), { emitUpdate: false }).run();
    loading.current = false;
    ed.setEditable(!readOnlyRef.current, false);
  }, []);

  /** Opened from the search: select the match and scroll it to the middle. */
  const jumpToMatch = useCallback(() => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed || loading.current) return;
    const target = takeJumpTarget(pageId);
    const match = target && findInDoc(ed.state.doc, target.terms, target.nth);
    if (!match) return;
    // We scroll ourselves (to the middle); TipTap's scroll would only nudge it to the edge.
    ed.chain().setTextSelection(match).focus(null, { scrollIntoView: false }).run();
    setTimeout(() => {
      if (ed.isDestroyed) return;
      const { node } = ed.view.domAtPos(match.from);
      const el = node instanceof Element ? node : node.parentElement;
      el?.scrollIntoView?.({ block: "center" });
      // The line lights up for a moment, so the eye finds it.
      flashAt(ed.view, match.from);
    }, 0);
  }, [pageId]);

  useEffect(() => {
    window.addEventListener("buchapp:jump", jumpToMatch);
    return () => window.removeEventListener("buchapp:jump", jumpToMatch);
  }, [jumpToMatch]);

  useEffect(() => {
    if (!editor) return;
    let cancelled = false;
    loading.current = true;
    // Read ahead while the page before was shown, if it was.
    takeText(pageId)
      .then((raw) => {
        if (cancelled) return;
        // The day's note: open ready to type, at its end.
        const typeAtEnd = takeEditAtEnd(pageId);
        applyContent(raw);
        // An empty page (e.g. the first page of a new book): ready to type right away.
        const ed = editorRef.current;
        if (typeAtEnd) focusEnd.current = true;
        if (ed && !ed.isDestroyed && (ed.isEmpty || typeAtEnd) && !editingRef.current) {
          callbacks.current.onEditingChange?.(true);
        } else if (ed && !ed.isDestroyed && ed.isEditable && (ed.isEmpty || typeAtEnd)) {
          ed.commands.focus("end");
          focusEnd.current = false;
        }
        jumpToMatch();
      })
      .catch((e) => {
        if (!cancelled) callbacks.current.onError(`Seite konnte nicht geladen werden: ${errText(e)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [editor, pageId, applyContent, jumpToMatch]);

  useEffect(() => {
    if (editor && !editor.isDestroyed && !loading.current) {
      editor.setEditable(!effectiveReadOnly, false);
    }
  }, [editor, effectiveReadOnly]);

  // Switching to edit mode puts the cursor into the page, ready to type.
  const wasEditing = useRef(editing);
  useEffect(() => {
    const started = editing && !wasEditing.current;
    wasEditing.current = editing;
    if (started && editor && !editor.isDestroyed && editor.isEditable && !loading.current) {
      editor.commands.focus(editor.isEmpty || focusEnd.current ? "end" : null);
      focusEnd.current = false;
    }
  }, [editor, editing, effectiveReadOnly]);

  /** Leaves edit mode after writing pending edits. */
  async function finishEditing() {
    try {
      await guardedFlush();
    } catch (e) {
      // The conflict dialog (or the error message) is up; stay in edit mode.
      if (!(e instanceof UnresolvedConflictError)) callbacks.current.onSaveError(errText(e));
      return;
    }
    callbacks.current.onEditingChange?.(false);
  }
  const finishRef = useRef(finishEditing);
  finishRef.current = finishEditing;

  // Ctrl+E switches between reading and editing; Ctrl +/-/0 and Ctrl+wheel zoom the text.
  const { zoomBy, setZoom } = pageView;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !paneActiveRef.current) return;
      const k = e.key.toLowerCase();
      if (k === "e" && callbacks.current.onEditingChange) {
        e.preventDefault();
        if (editingRef.current) void finishRef.current();
        else callbacks.current.onEditingChange(true);
      } else if (k === "+" || k === "=") {
        e.preventDefault();
        zoomBy(1);
      } else if (k === "-") {
        e.preventDefault();
        zoomBy(-1);
      } else if (k === "0") {
        e.preventDefault();
        setZoom(1);
      } else if (k === "f" || k === "h") {
        // Search in this page (the search over all books is Ctrl+K).
        e.preventDefault();
        setFind((f) => ({ open: true, replace: k === "h" ? true : (f?.replace ?? false), token: (f?.token ?? 0) + 1 }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomBy, setZoom]);
  function unlock() {
    unlockedRef.current = true;
    setUnlocked(true);
  }

  // The file may change outside the app (Notepad, sync, ...).
  // "Notiz" while the day's note is open here already: read it again (the new heading) and type at its end.
  useEffect(() => {
    const onRequest = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== pageId || loading.current || conflictRef.current) return;
      if (!takeEditAtEnd(pageId)) return;
      readPage(pageId).then(
        (raw) => {
          const ed = editorRef.current;
          if (!ed || ed.isDestroyed) return;
          applyContent(raw);
          focusEnd.current = true;
          if (!editingRef.current) callbacks.current.onEditingChange?.(true);
          else {
            ed.commands.focus("end");
            focusEnd.current = false;
          }
        },
        (err) => callbacks.current.onError(`Seite konnte nicht geladen werden: ${errText(err)}`),
      );
    };
    window.addEventListener(EDIT_AT_END, onRequest);
    return () => window.removeEventListener(EDIT_AT_END, onRequest);
  }, [pageId, applyContent]);

  useShelfChanged((ids) => {
    if (!ids.some((id) => id === pageId || pageId.startsWith(`${id}/`))) return;
    void (async () => {
      if (loading.current || conflictRef.current) return;
      let raw: string;
      try {
        raw = await readPage(pageId);
      } catch (e) {
        if (isNotFound(e)) {
          // External deletion wins: never write the page back.
          discard();
          callbacks.current.onPageGone();
        }
        return;
      }
      const text = normalize(raw);
      // Our own save (finished or still running) echoed by the watcher.
      if (text === lastDisk.current || text === inFlight.current) return;
      // Someone only added timeline entries (an incident): take them over without
      // disturbing the edits and the cursor here.
      const added = lastDisk.current !== null ? timelineAdditions(lastDisk.current, text) : null;
      // …or entries at the top of a server's logbook.
      const logged = !added && lastDisk.current !== null ? logAdditions(lastDisk.current, text) : null;
      const ed = editorRef.current;
      if ((added || logged) && ed && !ed.isDestroyed && (hasPending() || !readOnlyRef.current)) {
        lastDisk.current = text;
        if (added) insertTimelineEntries(ed, added);
        else if (logged) insertLogEntries(ed, logged);
        return;
      }
      if (hasPending()) {
        setPaused(true);
        setConflict(true);
      } else {
        applyContent(text);
      }
    })();
  });

  function keepMine() {
    setConflict(false);
    setPaused(false);
    flush().catch(() => {});
  }

  async function loadOther() {
    setConflict(false);
    discard();
    setPaused(false);
    try {
      applyContent(await readPage(pageId));
    } catch (e) {
      if (isNotFound(e)) callbacks.current.onPageGone();
      else callbacks.current.onError(`Seite konnte nicht geladen werden: ${errText(e)}`);
    }
  }

  // Never write past an open conflict: the user decides first (also on close).
  const guardedFlush = useCallback(() => (conflictRef.current ? Promise.reject(new UnresolvedConflictError()) : flush()), [flush]);

  const reload = useCallback(async () => {
    if (loading.current || conflictRef.current || hasPending()) return;
    try {
      const text = normalize(await readPage(pageId));
      if (text !== lastDisk.current && !hasPending()) applyContent(text);
    } catch {
      // the watcher reports a deleted page
    }
  }, [pageId, applyContent, hasPending]);

  useImperativeHandle(
    ref,
    () => ({
      flush: guardedFlush,
      discard,
      showHistory: (versionId?: string) => setShowHistory(versionId ?? true),
      reload,
      get editor() {
        return editorRef.current;
      },
    }),
    [guardedFlush, discard, reload],
  );

  function insertReference(target: LinkTarget) {
    const at = picker;
    setPicker(null);
    const ed = editorRef.current;
    if (!at || !ed || ed.isDestroyed || readOnlyRef.current) return;
    const href = target.href;
    if (at.from < at.to) {
      ed.chain().focus().setTextSelection(at).setLink({ href }).run();
      return;
    }
    const text = target.label.split(" › ").pop() || target.label;
    ed.chain()
      .focus()
      .insertContentAt(at.from, { type: "text", text, marks: [{ type: "link", attrs: { href } }] })
      // Typing on after the reference must not extend the link.
      .unsetMark("link")
      .run();
  }

  async function pickFile() {
    try {
      const chosen = await open({ title: "Datei einfügen" });
      if (typeof chosen !== "string") return;
      const src = await importFile(bookId, chosen);
      const name = chosen.split(/[\\/]/).pop() ?? src;
      editorRef.current?.chain().focus().insertContent(fileContent(src, name)).unsetMark("link").run();
    } catch (e) {
      callbacks.current.onError(`Datei konnte nicht eingefügt werden: ${errText(e)}`);
    }
  }

  async function pickImage() {
    try {
      const chosen = await open({ filters: [{ name: "Bilder", extensions: IMAGE_EXTENSIONS }] });
      if (typeof chosen !== "string") return;
      const src = await importImage(bookId, chosen);
      editorRef.current?.chain().focus().insertContent({ type: "image", attrs: { src } }).run();
    } catch (e) {
      callbacks.current.onError(`Bild konnte nicht eingefügt werden: ${errText(e)}`);
    }
  }

  /** Saves pending edits, puts the version back and shows it like a fresh load. */
  async function restoreVersionNow(versionId: string) {
    await guardedFlush();
    const text = await restoreVersion(pageId, versionId);
    applyContent(text);
    setShowHistory(false);
  }

  slashActions.current = {
    insertImage: () => void pickImage(),
    insertFile: () => void pickFile(),
    insertReference: () => {
      const ed = editorRef.current;
      if (!ed) return;
      const { from, to } = ed.state.selection;
      setPicker({ from, to });
    },
    insertTask: () => {
      const ed = editorRef.current;
      if (ed) setTaskAt(ed.state.selection.from);
    },
  };

  /**
   * The picked name becomes a task: in a checkbox already, that line is written anew; else the
   * mention gives way to a new checkbox after its block (an empty paragraph is replaced).
   */
  function mentionToTask(line: string) {
    const m = mentionTask;
    setMentionTask(null);
    const ed = editorRef.current;
    if (!m || !ed || ed.isDestroyed || readOnlyRef.current) return;
    const size = ed.state.doc.content.size;
    const stillThere = m.to <= size && ed.state.doc.textBetween(m.from, m.to) === `@${m.name} `;
    const item = stillThere ? taskItemAt(ed, m.from) : null;
    if (item) {
      ed.chain()
        .focus()
        .command(({ tr }) => {
          tr.replaceWith(item.from, item.to, ed.state.schema.text(line));
          return true;
        })
        .run();
      return;
    }
    if (!stillThere) {
      // The page changed meanwhile (reloaded): the task goes where the cursor is now.
      insertTaskAt(ed.state.selection.from, line);
      return;
    }
    ed.chain().deleteRange({ from: m.from, to: m.to }).run();
    insertTaskAt(Math.min(m.from, ed.state.doc.content.size), line);
  }

  /** The task from the form, as an open checkbox where the "/" was (after the block it was in). */
  function insertTask(line: string) {
    const at = taskAt;
    setTaskAt(null);
    if (at !== null) insertTaskAt(at, line);
  }

  function insertTaskAt(at: number | null, line: string) {
    const ed = editorRef.current;
    if (at === null || !ed || ed.isDestroyed || readOnlyRef.current) return;
    const task = {
      type: "taskList",
      content: [{ type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph", content: [{ type: "text", text: line }] }] }],
    };
    try {
      // The page may have changed meanwhile (reloaded): stay inside it.
      const $at = ed.state.doc.resolve(Math.min(at, ed.state.doc.content.size));
      if ($at.depth === 0) {
        ed.chain().focus().insertContentAt($at.pos, task).run();
        return;
      }
      // Not inside a list, table or heading: next to the top-level block. The empty
      // paragraph the "/" left is replaced.
      const block = $at.node(1);
      const range = block.type.name === "paragraph" && block.content.size === 0 ? { from: $at.before(1), to: $at.after(1) } : $at.after(1);
      ed.chain().focus().insertContentAt(range, task).run();
    } catch (e) {
      callbacks.current.onError(`Aufgabe konnte nicht eingefügt werden: ${errText(e)} – „${line}“`);
    }
  }

  // The spellcheck setting changed: redraw the page attributes.
  useEffect(
    () =>
      onSpellcheckChange(() => {
        const ed = editorRef.current;
        if (ed && !ed.isDestroyed) ed.view.updateState(ed.view.state);
      }),
    [],
  );

  // Ctrl+wheel zooms; a native listener, since React's wheel events cannot cancel scrolling.
  const deskRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = deskRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.deltaY === 0) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  // Passwords and keys in a shared shelf: everybody with access could read them.
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const dismissedSecrets = useRef(new Set<string>());
  useEffect(() => {
    if (!editor || !warnSecrets) {
      setSecrets([]);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (editor.isDestroyed || !editor.isEditable) return;
        setSecrets(findSecrets(editor.getText({ blockSeparator: "\n" })).filter((s) => !dismissedSecrets.current.has(s.masked)));
      }, 600);
    };
    editor.on("update", check);
    return () => {
      if (timer) clearTimeout(timer);
      editor.off("update", check);
    };
  }, [editor, warnSecrets]);

  const setFrontMatter = (fm: string) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed || loading.current) return;
    frontMatter.current = fm;
    setFmState(fm);
    schedule(fm + serializeEditor(ed));
  };

  const canSwitch = !!onEditingChange;
  const reading = canSwitch && !editing;

  return (
    <div className={reading ? "paper-editor reading" : "paper-editor"}>
      {editor && !reading && (
        <Toolbar
          editor={editor}
          disabled={effectiveReadOnly}
          onInsertImage={() => void pickImage()}
          onInsertFile={() => void pickFile()}
          onInsertReference={() => {
            const { from, to } = editor.state.selection;
            setPicker({ from, to });
          }}
          onShowHistory={() => setShowHistory(true)}
        />
      )}
      {showHistory !== false && (
        <HistoryDialog
          pageId={pageId}
          initial={showHistory === true ? null : showHistory}
          onRestore={restoreVersionNow}
          onClose={() => setShowHistory(false)}
        />
      )}
      {secrets.length > 0 && !reading && (
        <div className="paper-secret" role="alert">
          <ShieldAlert size={17} />
          <span>
            Das sieht nach {secrets.length === 1 ? "einem Passwort oder Schlüssel" : "Passwörtern oder Schlüsseln"} aus (
            {secrets.map((s) => s.masked).join(", ")}). Im Team-Ordner kann das jeder mit Zugriff lesen; Zugangsdaten gehören in den
            Passwort-Manager.
          </span>
          <button
            type="button"
            onClick={() => {
              for (const s of secrets) dismissedSecrets.current.add(s.masked);
              setSecrets([]);
            }}
          >
            Ist kein Geheimnis
          </button>
        </div>
      )}
      {locked && editing && (
        <div className="paper-locked" role="status">
          <span>
            Diese Seite enthält Inhalte (HTML, Kommentare oder Fußnoten), die der Editor nicht verlustfrei speichern kann. Bearbeiten würde
            sie verändern.
          </span>
          <button type="button" onClick={unlock}>
            Trotzdem bearbeiten
          </button>
        </div>
      )}
      <div className="paper-area">
        <div className="paper-bg" ref={deskRef}>
          {editor && find?.open && (
            <FindBar
              editor={editor}
              replace={find.replace}
              canReplace={!effectiveReadOnly}
              focusToken={find.token}
              onToggleReplace={() => setFind((f) => f && { ...f, replace: !f.replace })}
              onClose={() => setFind(null)}
            />
          )}
          <div
            className="paper"
            style={{ ["--page-zoom" as string]: pageView.zoom }}
            onClick={(e) => {
              // Clicking the empty part of the page puts the cursor at the end.
              if (e.target === e.currentTarget && editor?.isEditable) editor.commands.focus("end");
            }}
          >
            {editor && header?.({ frontMatter: fmState, setFrontMatter, editable: !effectiveReadOnly, editor, reload })}
            <EditorContent editor={editor} />
            <QuickComment editor={editor} pageId={pageId} onError={(m) => callbacks.current.onError(m)} />
            <LastEdit pageId={pageId} onClick={() => setShowHistory(true)} />
          </div>
          {pageView.zoom !== 1 && (
            <button type="button" className="zoom-badge" title="Schriftgröße zurücksetzen (Strg+0)" onClick={() => pageView.setZoom(1)}>
              {Math.round(pageView.zoom * 100)} %
            </button>
          )}
        </div>
        {editor && panel?.(editor)}
      </div>
      {slash && <SlashMenu state={slash} keys={slashKeys} />}
      {taskAt !== null && (
        <TaskDialog
          heading="Aufgabe einfügen"
          submitLabel="Einfügen"
          me={userName}
          people={people}
          onSubmit={(line) => insertTask(line)}
          onCancel={() => {
            setTaskAt(null);
            editorRef.current?.commands.focus();
          }}
        />
      )}
      {mentionTask && (
        <TaskDialog
          heading={`Aufgabe für ${mentionTask.name}`}
          submitLabel="Als Aufgabe einfügen"
          cancelLabel="Nur erwähnen"
          me={userName}
          people={people}
          who={mentionTask.name}
          text={mentionTask.text}
          onSubmit={(line) => mentionToTask(line)}
          onCancel={() => {
            setMentionTask(null);
            editorRef.current?.commands.focus();
          }}
        />
      )}
      {picker && (
        <LinkPicker
          fromPageId={pageId}
          onPick={insertReference}
          onClose={() => {
            setPicker(null);
            editorRef.current?.commands.focus();
          }}
        />
      )}
      {conflict && <ConflictDialog onKeepMine={keepMine} onLoadOther={() => void loadOther()} />}
    </div>
  );
}

/** The paragraph of the checkbox at `pos` (its content range), if it is in one. */
function taskItemAt(ed: Editor, pos: number): { from: number; to: number } | null {
  const $pos = ed.state.doc.resolve(pos);
  // Only the checkbox's own line: its first paragraph, not a point or paragraph below it.
  const d = $pos.depth - 1;
  if (d < 1 || $pos.node(d).type.name !== "taskItem" || $pos.index(d) !== 0 || $pos.parent.type.name !== "paragraph") return null;
  const start = $pos.start($pos.depth);
  return { from: start, to: start + $pos.parent.content.size };
}

/** Where a picked name may become a task: a paragraph (also in a list), not a heading or table. */
function taskMayGoAt(ed: Editor, pos: number): boolean {
  const $pos = ed.state.doc.resolve(pos);
  if ($pos.parent.type.name !== "paragraph") return false;
  for (let d = $pos.depth; d > 0; d--) if (/table|codeBlock|blockquote/i.test($pos.node(d).type.name)) return false;
  // Not in an incident's timeline or a logbook: names there are records, not tasks.
  let heading = "";
  ed.state.doc.forEach((node, offset) => {
    if (offset < $pos.before(1) && node.type.name === "heading") heading = node.textContent.trim().toLowerCase();
  });
  return heading !== "zeitlinie" && heading !== "logbuch";
}

/** In a checkbox already: its text without the mention just picked (the task's text). */
function taskTextAround(ed: Editor | null, from: number, to: number): string {
  if (!ed || ed.isDestroyed) return "";
  const item = taskItemAt(ed, from);
  if (!item) return "";
  const doc = ed.state.doc;
  return (doc.textBetween(item.from, from) + doc.textBetween(Math.min(to, item.to), item.to)).replace(/\s+/g, " ").trim();
}
