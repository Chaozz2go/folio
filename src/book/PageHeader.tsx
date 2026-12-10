import type { LockInfo, Page, Runbook } from "../api/types";
import { IncidentBar, type SystemEntry } from "../incident/IncidentBar";
import { LogbookBar } from "../logbook/LogbookBar";
import { RunbookBar } from "../runbook/RunbookBar";
import { ReviewBar } from "../review/ReviewBar";
import type { PageHeaderContext } from "./PaperEditor";

/**
 * The bar above a Markdown page, by the kind of book: an incident's status and timeline,
 * a server's logbook, or (any other book) the Prüfdatum and the fields of a runbook.
 */
export function PageHeader({
  ctx,
  kind,
  page,
  bookId,
  shelf,
  systems,
  runbooks,
  people,
  userName,
  editedByOther,
  readOnlyArea,
  onOpenRunbook,
  onOpenPage,
  onCreateRunbook,
  onReviewEdit,
  onReviewChecked,
  onError,
}: {
  ctx: PageHeaderContext;
  kind: "incident" | "logbook" | "other";
  page: Page;
  bookId: string;
  shelf: string;
  /** Incident books: the systems (with their runbooks) from "Vorgaben / Systeme". */
  systems: SystemEntry[];
  runbooks: Runbook[];
  people: string[];
  userName: string;
  /** Someone else edits the page. */
  editedByOther: LockInfo | undefined;
  readOnlyArea: boolean;
  onOpenRunbook: (href: string) => void;
  onOpenPage: (id: string) => void;
  onCreateRunbook: (system: string) => void;
  /** The page's Prüfdatum: change it, or note it was checked today. */
  onReviewEdit?: () => void;
  onReviewChecked?: () => void;
  onError: (message: string) => void;
}) {
  if (kind === "incident") {
    return (
      <IncidentBar
        ctx={ctx}
        pageId={page.id}
        shelf={shelf}
        bookId={bookId}
        title={page.title}
        systems={systems}
        onOpenRunbook={onOpenRunbook}
        runbooks={runbooks}
        onOpenPage={onOpenPage}
        onCreateRunbook={onCreateRunbook}
        userName={userName}
        blockedBy={editedByOther?.user}
        readOnly={readOnlyArea}
        people={people}
        onError={onError}
      />
    );
  }
  if (kind === "logbook") {
    return (
      <LogbookBar
        ctx={ctx}
        pageId={page.id}
        shelf={shelf}
        bookId={bookId}
        server={page.title}
        userName={userName}
        people={people}
        onError={onError}
      />
    );
  }
  return (
    <>
      {onReviewEdit && onReviewChecked && (
        <ReviewBar
          frontMatter={ctx.frontMatter}
          readOnly={readOnlyArea || !!editedByOther}
          onEdit={onReviewEdit}
          onChecked={onReviewChecked}
        />
      )}
      <RunbookBar
        ctx={ctx}
        info={runbooks.find((r) => r.pageId === page.id)}
        people={people}
        knownSystems={[...new Set(runbooks.flatMap((r) => r.systems))]}
        readOnly={readOnlyArea || !!editedByOther}
      />
    </>
  );
}
