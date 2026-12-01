import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Bookmark, History } from "lucide-react";
import { listVersions } from "../api/shelf";
import type { Page, Version } from "../api/types";
import { useShelfChanged } from "../state/AppState";
import { Backlinks } from "./Backlinks";
import { Outline } from "./Outline";

export type PanelTab = "outline" | "backlinks" | "versions";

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
}

const when = (ms: number) => {
  const d = new Date(ms);
  const today = new Date();
  const time = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `Heute, ${time}`;
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (d.toDateString() === yesterday.toDateString()) return `Gestern, ${time}`;
  return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}, ${time}`;
};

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
            <span>{when(v.time)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Right side of the page: outline, backlinks and earlier versions. */
export function PagePanel({ pageId, editor, tab, onTab, onOpen, onShowVersion, bookmarks = [], onOpenBookmark }: Props) {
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
      </div>
      <div className="panel-body" role="tabpanel">
        {tab === "outline" && (
          <>
            {editor ? <Outline editor={editor} embedded /> : <p className="panel-empty">PDF-Seiten haben keine Gliederung.</p>}
            <div className="panel-sep" />
            <Backlinks pageId={pageId} onOpen={onOpen} variant="panel" />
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
        {tab === "backlinks" && <Backlinks pageId={pageId} onOpen={onOpen} variant="panel" bare />}
        {tab === "versions" && <Versions pageId={pageId} onShow={onShowVersion} />}
      </div>
    </aside>
  );
}
