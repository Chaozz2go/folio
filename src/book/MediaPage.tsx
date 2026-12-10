import type { ReactNode } from "react";
import type { Page } from "../api/types";
import type { PdfArea } from "../comments/pdfAreas";
import { EpubView } from "../epub/EpubView";
import { FileView } from "../files/FileView";
import { PdfView } from "../pdf/PdfView";
import type { FlipDir } from "./useFlip";

/** A page that is not Markdown: a PDF, an e-book or any other file, with the page panel beside it. */
export function MediaPage({
  page,
  panel,
  shelf,
  active,
  paged,
  stamp,
  mayChange,
  onMark,
  onOpenComment,
  onTurn,
  onConverted,
  onError,
}: {
  page: Page;
  /** The page details (outline, comments …) beside the page, if open. */
  panel: ReactNode;
  shelf: string | undefined;
  /** This half is in front (two books side by side). */
  active: boolean;
  /** Full screen: a PDF shows one page at a time. */
  paged: boolean;
  /** An Akte's PDFs can be stamped. */
  stamp: { userName: string } | undefined;
  mayChange: () => Promise<boolean>;
  onMark: (mark: { quote: string; area: PdfArea }) => void;
  onOpenComment: (id: string) => void;
  /** Scrolled on past the end (or the top): the next (previous) page. */
  onTurn: (dir: FlipDir) => void;
  onConverted: (newPageId: string) => void;
  onError: (message: string) => void;
}) {
  // Keyed by kind: a PDF after an e-book is a new view, as each kind had its own place before.
  if (page.kind === "file") {
    return (
      <div className="pdf-area" key="file">
        <FileView key={page.id} pageId={page.id} title={page.title} modified={page.modified} onError={onError} />
        {panel}
      </div>
    );
  }
  if (page.kind === "epub") {
    return (
      <div className="pdf-area" key="epub">
        <EpubView
          key={page.id}
          pageId={page.id}
          title={page.title}
          shelf={shelf}
          active={active}
          onPastEnd={() => onTurn("next")}
          onBeforeStart={() => onTurn("prev")}
          onError={onError}
        />
        {panel}
      </div>
    );
  }
  if (page.kind === "pdf") {
    return (
      <div className="pdf-area" key="pdf">
        <PdfView
          key={page.id}
          pageId={page.id}
          title={page.title}
          paged={paged}
          shelf={shelf}
          stamp={stamp}
          mayChange={mayChange}
          onMark={onMark}
          onOpenComment={onOpenComment}
          onPastEnd={() => onTurn("next")}
          onBeforeStart={() => onTurn("prev")}
          onError={onError}
          onConverted={onConverted}
        />
        {panel}
      </div>
    );
  }
  return null;
}
