import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { Ref } from "react";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { open } from "@tauri-apps/plugin-dialog";
import { bookAbsPath, fileUrl, importImage, readPage, saveImage, writePage } from "../api/shelf";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor, splitFrontMatter } from "../editor/markdown";
import { useApp } from "../state/AppState";
import { useAutosave } from "./useAutosave";
import { Toolbar } from "./Toolbar";

export interface PaperEditorHandle {
  /** Writes pending edits now. */
  flush(): Promise<void>;
  /** The TipTap editor (for tests and integrations). */
  readonly editor: Editor | null;
}

interface Props {
  pageId: string;
  bookId: string;
  onDirtyChange(dirty: boolean): void;
  ref?: Ref<PaperEditorHandle>;
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp"];
const IMAGES_PREFIX = "../bilder/";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Maps a stored src (`../bilder/<file>`) to a URL the webview can load. */
export function resolveImageUrl(shelfPath: string | null, bookId: string, relSrc: string): string {
  if (!shelfPath || !relSrc.startsWith(IMAGES_PREFIX)) return relSrc;
  let file = relSrc.slice(IMAGES_PREFIX.length);
  try {
    file = decodeURIComponent(file);
  } catch {
    // keep the raw name
  }
  return fileUrl(`${bookAbsPath(shelfPath, bookId)}/bilder/${file}`);
}

const imageFiles = (list: FileList | null | undefined): File[] =>
  Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));

/** A white sheet on a gray desk that edits one Markdown page and saves it automatically. */
export function PaperEditor({ pageId, bookId, onDirtyChange, ref }: Props) {
  const { shelfPath } = useApp();
  const [error, setError] = useState<string | null>(null);
  const frontMatter = useRef("");
  // true until the page content is in the editor: nothing may be saved before.
  const loading = useRef(true);
  const editorRef = useRef<Editor | null>(null);

  const save = useCallback(
    async (md: string) => {
      try {
        await writePage(pageId, md);
      } catch (e) {
        setError(`Speichern fehlgeschlagen: ${errText(e)}`);
        throw e;
      }
    },
    [pageId],
  );
  const { schedule, flush, dirty } = useAutosave(save);

  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyRef.current(dirty);
  }, [dirty]);

  /** Stores image files in the book and inserts them (at `pos`, or at the cursor). */
  const insertImages = useCallback(
    async (files: File[], pos?: number) => {
      try {
        for (const file of files) {
          const ext = file.type.split("/")[1] || "png";
          const name = file.name || `bild.${ext}`;
          const src = await saveImage(bookId, name, new Uint8Array(await file.arrayBuffer()));
          const ed = editorRef.current;
          if (!ed || ed.isDestroyed) return;
          const node = { type: "image", attrs: { src } };
          if (pos === undefined) ed.chain().focus().insertContent(node).run();
          else ed.chain().focus().insertContentAt(pos, node).run();
        }
      } catch (e) {
        setError(`Bild konnte nicht gespeichert werden: ${errText(e)}`);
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
          const files = imageFiles(event.clipboardData?.files);
          if (files.length === 0) return false;
          event.preventDefault();
          void insertImagesRef.current(files);
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const files = imageFiles(event.dataTransfer?.files);
          if (files.length === 0) return false;
          event.preventDefault();
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void insertImagesRef.current(files, at?.pos);
          return true;
        },
      },
      onUpdate: ({ editor: ed, transaction }) => {
        if (loading.current || !transaction.docChanged) return;
        schedule(frontMatter.current + serializeEditor(ed));
      },
    },
    [extensions],
  );
  editorRef.current = editor;

  useEffect(() => {
    if (!editor) return;
    let cancelled = false;
    loading.current = true;
    readPage(pageId)
      .then((raw) => {
        if (cancelled || editor.isDestroyed) return;
        const { frontMatter: fm, body } = splitFrontMatter(raw.replace(/\r\n/g, "\n"));
        frontMatter.current = fm;
        // Neither an update (→ save) nor an undo step: loading is not an edit.
        editor
          .chain()
          .setMeta("addToHistory", false)
          .setContent(parseMarkdown(body), { emitUpdate: false })
          .run();
        loading.current = false;
        editor.setEditable(true, false);
      })
      .catch((e) => {
        if (!cancelled) setError(`Seite konnte nicht geladen werden: ${errText(e)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [editor, pageId]);

  useImperativeHandle(
    ref,
    () => ({
      flush,
      get editor() {
        return editorRef.current;
      },
    }),
    [flush],
  );

  async function pickImage() {
    try {
      const chosen = await open({ filters: [{ name: "Bilder", extensions: IMAGE_EXTENSIONS }] });
      if (typeof chosen !== "string") return;
      const src = await importImage(bookId, chosen);
      editorRef.current?.chain().focus().insertContent({ type: "image", attrs: { src } }).run();
    } catch (e) {
      setError(`Bild konnte nicht eingefügt werden: ${errText(e)}`);
    }
  }

  return (
    <div className="paper-editor">
      {editor && <Toolbar editor={editor} onInsertImage={() => void pickImage()} />}
      {error && (
        <div className="book-error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Meldung schließen" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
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
    </div>
  );
}
