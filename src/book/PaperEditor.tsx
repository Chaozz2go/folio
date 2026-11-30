import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { Ref } from "react";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  bookAbsPath,
  fileUrl,
  importFile,
  importImage,
  readPage,
  restoreVersion,
  saveFile,
  writePage,
} from "../api/shelf";
import { mediaKind } from "../editor/media";
import { findInDoc, takeJump } from "../search/jump";
import { createExtensions } from "../editor/extensions";
import {
  hasLossyContent,
  parseMarkdown,
  serializeEditor,
  splitFrontMatter,
} from "../editor/markdown";
import { useApp, useShelfChanged } from "../state/AppState";
import { useAutosave } from "./useAutosave";
import { Toolbar } from "./Toolbar";
import { ConflictDialog, UnresolvedConflictError } from "./ConflictDialog";
import { LinkPicker } from "./LinkPicker";
import { HistoryDialog } from "./HistoryDialog";
import { Outline } from "./Outline";
import type { LinkTarget } from "../api/types";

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
  /** Ctrl+click on a link: `href` exactly as stored in the Markdown. */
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
  ref,
}: Props) {
  const { shelfPath } = useApp();
  const [conflict, setConflictState] = useState(false);
  const conflictRef = useRef(false);
  const setConflict = (value: boolean) => {
    conflictRef.current = value;
    setConflictState(value);
  };
  /** Where the picked reference goes: replaces `from..to` (a selection becomes the link text). */
  const [picker, setPicker] = useState<{ from: number; to: number } | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const openPickerRef = useRef(setPicker);
  openPickerRef.current = setPicker;

  const callbacks = useRef({ onSaveError, onError, onPageGone, onFollowLink });
  callbacks.current = { onSaveError, onError, onPageGone, onFollowLink };
  /** The page has content the editor would change on save (see `hasLossyContent`)... */
  const [lossy, setLossy] = useState(false);
  /** ...unless the user chose to edit it anyway, for this page view. */
  const [unlocked, setUnlocked] = useState(false);
  const unlockedRef = useRef(false);
  const locked = lossy && !unlocked;
  const effectiveReadOnly = readOnly || locked;
  const readOnlyRef = useRef(effectiveReadOnly);
  readOnlyRef.current = effectiveReadOnly;
  const frontMatter = useRef("");
  /** What the file is known to contain (normalized): last loaded or saved. */
  const lastDisk = useRef<string | null>(null);
  /** Content of the save in progress: the file may already hold it before the save resolves. */
  const inFlight = useRef<string | null>(null);
  // true until the page content is in the editor: nothing may be saved before.
  const loading = useRef(true);
  const editorRef = useRef<Editor | null>(null);

  const save = useCallback(
    async (md: string) => {
      inFlight.current = md;
      try {
        await writePage(pageId, md);
        lastDisk.current = md;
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
          (pos === undefined ? chain.insertContent(node) : chain.insertContentAt(pos, node))
            .unsetMark("link")
            .run();
        }
      } catch (e) {
        callbacks.current.onError(`Datei konnte nicht gespeichert werden: ${errText(e)}`);
      }
    },
    [bookId],
  );
  const insertImagesRef = useRef(insertImages);
  insertImagesRef.current = insertImages;

  const extensions = useMemo(
    () => createExtensions({ resolveImage: (src) => resolveImageUrl(shelfPath, bookId, src) }),
    [shelfPath, bookId],
  );

  const editor = useEditor(
    {
      extensions,
      editable: false,
      editorProps: {
        attributes: { class: "page-body paper-content" },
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
          click: (_view, event) => {
            if (!(event.ctrlKey || event.metaKey)) return false;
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
  const applyContent = useCallback(
    (raw: string) => {
      const ed = editorRef.current;
      if (!ed || ed.isDestroyed) return;
      const text = normalize(raw);
      const { frontMatter: fm, body } = splitFrontMatter(text);
      frontMatter.current = fm;
      lastDisk.current = text;
      const isLossy = hasLossyContent(body);
      setLossy(isLossy);
      // Applies before the next render, so this load already honors the lock.
      if (isLossy && !unlockedRef.current) readOnlyRef.current = true;
      ed.chain()
        .setMeta("addToHistory", false)
        .setContent(parseMarkdown(body), { emitUpdate: false })
        .run();
      loading.current = false;
      ed.setEditable(!readOnlyRef.current, false);
    },
    [],
  );

  /** Opened from the search: select the match and scroll it to the middle. */
  const jumpToMatch = useCallback(() => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed || loading.current) return;
    const terms = takeJump(pageId);
    const match = terms && findInDoc(ed.state.doc, terms);
    if (!match) return;
    // We scroll ourselves (to the middle); TipTap's scroll would only nudge it to the edge.
    ed.chain().setTextSelection(match).focus(null, { scrollIntoView: false }).run();
    setTimeout(() => {
      if (ed.isDestroyed) return;
      const { node } = ed.view.domAtPos(match.from);
      const el = node instanceof Element ? node : node.parentElement;
      el?.scrollIntoView?.({ block: "center" });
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
    readPage(pageId)
      .then((raw) => {
        if (cancelled) return;
        applyContent(raw);
        // An empty page (e.g. the first page of a new book): ready to type right away.
        const ed = editorRef.current;
        if (ed && !ed.isDestroyed && ed.isEditable && ed.isEmpty) ed.commands.focus("end");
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
  function unlock() {
    unlockedRef.current = true;
    setUnlocked(true);
  }

  // The file may change outside the app (Notepad, sync, ...).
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
  const guardedFlush = useCallback(
    () => (conflictRef.current ? Promise.reject(new UnresolvedConflictError()) : flush()),
    [flush],
  );

  useImperativeHandle(
    ref,
    () => ({
      flush: guardedFlush,
      discard,
      get editor() {
        return editorRef.current;
      },
    }),
    [guardedFlush, discard],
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

  return (
    <div className="paper-editor">
      {editor && (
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
      {showHistory && (
        <HistoryDialog
          pageId={pageId}
          onRestore={restoreVersionNow}
          onClose={() => setShowHistory(false)}
        />
      )}
      {locked && (
        <div className="paper-locked" role="status">
          <span>
            Diese Seite enthält Inhalte (HTML, Kommentare oder Fußnoten), die der Editor nicht
            verlustfrei speichern kann. Bearbeiten würde sie verändern.
          </span>
          <button type="button" onClick={unlock}>
            Trotzdem bearbeiten
          </button>
        </div>
      )}
      <div className="paper-area">
        <div className="paper-bg">
          <div
            className="paper"
            onClick={(e) => {
              // Clicking the empty part of the sheet puts the cursor at the end.
              if (e.target === e.currentTarget) editor?.commands.focus("end");
            }}
          >
            <EditorContent editor={editor} />
          </div>
        </div>
        {editor && <Outline editor={editor} />}
      </div>
      {picker && (
        <LinkPicker
          onPick={insertReference}
          onClose={() => {
            setPicker(null);
            editorRef.current?.commands.focus();
          }}
        />
      )}
      {conflict && (
        <ConflictDialog onKeepMine={keepMine} onLoadOther={() => void loadOther()} />
      )}
    </div>
  );
}
