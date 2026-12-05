import type { PdfArea } from "../comments/pdfAreas";
import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { Bookmark, History, MessageSquare } from "lucide-react";
import { CommentsPanel } from "../comments/CommentsPanel";
import { listVersions } from "../api/shelf";
import type { Page, Version } from "../api/types";
import { useShelfChanged } from "../state/AppState";
import { Backlinks } from "./Backlinks";
import { Outline } from "./Outline";
import { dayAndTime } from "../ui/time";

export type PanelTab = "outline" | "backlinks" | "versions" | "comments";

interface Props {
  pageId: string;
  /** The page's editor (Markdown pages); PDFs have no outline. */
  editor?: Editor | null;
  tab: PanelTab;
  onTab(tab: PanelTab): void;
  onOpen(bookId: string, pageId: string): void;
  /** Opens the dialog to read and restore a version. */
  onShowVersion(versionId: string): void;
  /** Pages of this book with a bookmark. */
  bookmarks?: Page[];
  onOpenBookmark?(pageId: string): void;
  /** For comments: who writes them, which one to show, and what happened. */
  userName?: string;
  /** Names offered after `@` in comments. */
  people?: string[];
  activeComment?: string | null;
  /** A place just marked in the PDF, to comment on. */
  pendingMark?: { quote: string; area: PdfArea; n: number } | null;
  openComments?: number;
  onCommentsChanged?(): void;
  onError?(message: string): void;
}

function Versions({ pageId, onShow }: { pageId: string; onShow(id: string): void }) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const load = () => {
    let cancelled = false;
    listVersions(pageId).then(
      (v) => !cancelled && setVersions(v),
      () => !cancelled && setVersions([]),
    );
    return () => {
      cancelled = true;
    };
  };
  useEffect(load, [pageId]);
  useShelfChanged((ids) => {
    if (ids.some((id) => id === pageId || pageId.startsWith(`${id}/`))) load();
  });
  if (!versions) return null;
  if (versions.length === 0) {
    return (
      <p className="panel-empty">
        Noch keine früheren Fassungen. Folio hebt beim Speichern höchstens alle 10 Minuten eine auf, 30 Tage lang.
      </p>
    );
  }
  return (
    <ul className="panel-versions">
      {versions.map((v) => (
        <li key={v.id}>
          <button type="button" onClick={() => onShow(v.id)}>
            <History size={15} strokeWidth={1.6} />
            <span>{dayAndTime(v.time)}</span>
            {v.author && <span className="panel-version-author">{v.author}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Words of a text: runs of letters or digits (code and punctuation alone do not count). */
export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu)?.length ?? 0;
}

function WordCount({ editor }: { editor: Editor }) {
  const words = useEditorState({
    editor,
    selector: ({ editor: e }) => countWords(e.state.doc.textBetween(0, e.state.doc.content.size, " ", " ")),
  });
  // About 200 words a minute when reading attentively.
  const minutes = Math.max(1, Math.round(words / 200));
  return (
    <p className="panel-stats">
      {words === 1 ? "1 Wort" : `${words.toLocaleString("de-DE")} Wörter`} · ca. {minutes} Min. Lesezeit
    </p>
  );
}

/** Right side of the page: outline, backlinks and earlier versions. */
export function PagePanel({
  pageId,
  editor,
  tab,
  onTab,
  onOpen,
  onShowVersion,
  bookmarks = [],
  onOpenBookmark,
  userName = "",
  people = [],
  activeComment = null,
  pendingMark = null,
  openComments = 0,
  onCommentsChanged,
  onError = () => {},
}: Props) {
  const tabs: [PanelTab, string][] = [
    ["outline", "Gliederung"],
    ["backlinks", "Backlinks"],
    ["versions", "Versionen"],
  ];
  return (
    <aside className="page-panel" aria-label="Seitenleiste">
      <div className="panel-tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTab(id)}>
            {label}
          </button>
        ))}
        <button
          type="button"
          role="tab"
          className="panel-tab-comments"
          aria-label="Kommentare"
          title="Kommentare"
          aria-selected={tab === "comments"}
          onClick={() => onTab("comments")}
        >
          <MessageSquare size={15} strokeWidth={1.7} />
          {openComments > 0 && <span>{openComments}</span>}
        </button>
      </div>
      <div className="panel-body" role="tabpanel">
        {tab === "outline" && (
          <>
            {editor ? <Outline editor={editor} /> : <p className="panel-empty">PDFs und Dateien haben keine Gliederung.</p>}
            {editor && <WordCount editor={editor} />}
            <div className="panel-sep" />
            <Backlinks pageId={pageId} onOpen={onOpen} />
            {bookmarks.length > 0 && (
              <>
                <div className="panel-sep" />
                <nav className="panel-links" aria-label="Lesezeichen">
                  <h3>Lesezeichen</h3>
                  {bookmarks.map((p) => (
                    <button key={p.id} type="button" onClick={() => onOpenBookmark?.(p.id)}>
                      <Bookmark size={15} strokeWidth={1.6} />
                      <span>{p.title}</span>
                    </button>
                  ))}
                </nav>
              </>
            )}
          </>
        )}
        {tab === "backlinks" && <Backlinks pageId={pageId} onOpen={onOpen} bare />}
        {tab === "versions" && <Versions pageId={pageId} onShow={onShowVersion} />}
        {tab === "comments" && (
          <CommentsPanel
            pageId={pageId}
            editor={editor ?? null}
            userName={userName}
            people={people}
            active={activeComment}
            pendingMark={pendingMark}
            onChanged={onCommentsChanged}
            onError={onError}
          />
        )}
      </div>
    </aside>
  );
}
