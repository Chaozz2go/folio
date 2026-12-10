import { fileIcon } from "../files/fileKinds";
import { useState } from "react";
import {
  Bookmark,
  BookOpenText,
  Check,
  Expand,
  FileText,
  FileType,
  FolderOpen,
  History,
  Loader,
  Maximize2,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Share,
  X,
} from "lucide-react";
import type { Page } from "../api/types";
import { dayAndTime } from "../ui/time";

interface Props {
  tabs: Page[];
  activeId: string | null;
  onOpen(pageId: string): void;
  /** Without it the tab cannot be closed (the open page; books are closed in the app's tab bar). */
  onClose?(tab: Page): void;
  /** Unsaved edits on the open page. */
  dirty: boolean;
  /** When the open page was last saved (ms), if known. */
  savedAt: number | null;
  /** The open page can be edited (Markdown). */
  editable: boolean;
  editing: boolean;
  /** A sidebar operation runs: no switching to edit mode now. */
  busy: boolean;
  onEdit(): void;
  /** Saves, then leaves edit mode. */
  onDone(): void;
  onShowVersions(): void;
  onExport(): void;
  bookmarked: boolean;
  onToggleBookmark?(): void;
  panelOpen: boolean;
  onTogglePanel(): void;
  focusMode: boolean;
  /** The book is read in full screen. */
  fullscreen?: boolean;
  onToggleFullscreen?(): void;
  onToggleFocus(): void;
  /** Shows the open page's file in the Explorer. */
  onReveal?(): void;
}

/** Open pages as tabs, and on the right: save state, edit switch, history, export, more. */
export function TabBar(p: Props) {
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <div className="tabbar">
      <nav className="folio-tabs" aria-label="Geöffnete Seiten">
        {p.tabs.map((tab) => (
          <div key={tab.id} className={tab.id === p.activeId ? "folio-tab active" : "folio-tab"}>
            <button
              type="button"
              aria-current={tab.id === p.activeId ? "page" : undefined}
              title={tab.title}
              onClick={() => p.onOpen(tab.id)}
            >
              {tab.kind === "pdf" ? (
                <FileType size={15} strokeWidth={1.6} />
              ) : tab.kind === "epub" ? (
                <BookOpenText size={15} strokeWidth={1.6} />
              ) : tab.kind === "file" ? (
                <TabFileIcon id={tab.id} />
              ) : (
                <FileText size={15} strokeWidth={1.6} />
              )}
              <span>{tab.title}</span>
            </button>
            {p.onClose && (
              <button
                type="button"
                className="tab-close"
                aria-label={`Tab ${tab.title} schließen`}
                disabled={tab.id === p.activeId && p.tabs.length === 1}
                onClick={() => p.onClose?.(tab)}
              >
                <X size={13} />
              </button>
            )}
          </div>
        ))}
      </nav>
      <div className="page-status">
        <span className="save-state" role="status">
          {p.dirty ? (
            <>
              <Loader size={14} className="spin" /> Speichert…
            </>
          ) : (
            <>
              <Check size={14} /> Lokal gespeichert
              {p.savedAt && <span className="save-time">{dayAndTime(p.savedAt)}</span>}
            </>
          )}
        </span>
        {p.editable &&
          (p.editing ? (
            <button type="button" className="mode-btn on" title="Bearbeiten beenden und nur lesen (Strg+E)" onClick={p.onDone}>
              <Check size={15} /> Fertig
            </button>
          ) : (
            <button type="button" className="mode-btn" title="Seite bearbeiten (Strg+E)" disabled={p.busy} onClick={p.onEdit}>
              <Pencil size={14} /> Bearbeiten
            </button>
          ))}
        {p.editable && (
          <button type="button" className="icon-btn" aria-label="Verlauf" title="Frühere Fassungen" onClick={p.onShowVersions}>
            <History size={17} />
          </button>
        )}
        {p.onToggleFullscreen && (
          <button
            type="button"
            className="icon-btn"
            aria-label={p.fullscreen ? "Vollbild beenden" : "Vollbild"}
            title={p.fullscreen ? "Vollbild beenden (F11)" : "Vollbild: nur die Seite (F11)"}
            onClick={p.onToggleFullscreen}
          >
            <Expand size={17} />
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Exportieren" title="Als PDF oder Word exportieren" onClick={p.onExport}>
          <Share size={17} />
        </button>
        <span className="more-wrap">
          <button
            type="button"
            className="icon-btn"
            aria-label="Weitere Aktionen"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((o) => !o)}
          >
            <MoreHorizontal size={18} />
          </button>
          {moreOpen && (
            <>
              <div className="menu-backdrop" onMouseDown={() => setMoreOpen(false)} />
              <div className="pop-menu" role="menu" onClick={() => setMoreOpen(false)}>
                {p.onToggleBookmark && (
                  <button type="button" role="menuitem" onClick={p.onToggleBookmark}>
                    <Bookmark size={15} />
                    {p.bookmarked ? "Lesezeichen entfernen" : "Lesezeichen setzen"}
                  </button>
                )}
                <button type="button" role="menuitem" disabled={p.focusMode} onClick={p.onTogglePanel}>
                  <PanelRight size={15} />
                  {p.panelOpen ? "Seitenleiste ausblenden" : "Seitenleiste einblenden"}
                </button>
                <button type="button" role="menuitem" onClick={p.onToggleFocus}>
                  <Maximize2 size={15} />
                  {p.focusMode ? "Fokusmodus beenden" : "Fokusmodus"}
                </button>

                {p.onReveal && (
                  <button type="button" role="menuitem" onClick={p.onReveal}>
                    <FolderOpen size={15} />
                    Im Explorer zeigen
                  </button>
                )}
              </div>
            </>
          )}
        </span>
      </div>
    </div>
  );
}

function TabFileIcon({ id }: { id: string }) {
  const Icon = fileIcon(id);
  return <Icon size={15} strokeWidth={1.6} />;
}
