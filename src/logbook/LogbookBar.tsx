import { appendLog } from "../api/shelf";
import type { PageHeaderContext } from "../book/PaperEditor";
import { EntryComposer } from "../incident/EntryComposer";
import { LOG_KINDS, insertLogEntries, logLine } from "./logbook";
import "../incident/incident.css";

interface Props {
  ctx: PageHeaderContext;
  pageId: string;
  bookId: string;
  /** The shelf's folder (a begun entry is kept per shelf and server). */
  shelf?: string;
  /** The server (the page's title). */
  server: string;
  userName: string;
  onError(message: string): void;
}

/** Above a server's page in a logbook: write an entry (kind, text, screenshots, files). */
export function LogbookBar({ ctx, pageId, bookId, shelf = "", server, userName, onError }: Props) {
  const submit = async (text: string, kind: string | null, _important: boolean, now: Date) => {
    if (ctx.editable) {
      if (!insertLogEntries(ctx.editor, [logLine(userName, text, now, kind)])) {
        throw new Error("Der Editor konnte den Eintrag nicht übernehmen.");
      }
      return;
    }
    // Reading (or someone else edits): straight into the file; an open editor elsewhere takes it over.
    await appendLog(pageId, text, LOG_KINDS.find((k) => k.id === kind)?.label ?? null, now);
    await ctx.reload();
  };
  return (
    <div className="incident-bar logbook-bar">
      <EntryComposer
        bookId={bookId}
        draftKey={`${shelf}|log:${pageId}`}
        kinds={LOG_KINDS}
        label={`Neuer Eintrag im Logbuch von ${server}`}
        placeholder="Was wurde gemacht? Enter trägt es mit Datum, Uhrzeit und Namen oben ins Logbuch ein. Strg+V fügt einen Screenshot an, Dateien per Büroklammer oder hineinziehen."
        submit={submit}
        onError={onError}
      />
    </div>
  );
}
