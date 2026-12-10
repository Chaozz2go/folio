/** "file": any other file kept in the chapter, opened with its program. */
export type PageKind = "markdown" | "pdf" | "epub" | "file";

export interface BookSummary {
  id: string;
  title: string;
  color: string;
  /** Absolute path of the cover image, if any. */
  cover: string | null;
  chapterCount: number;
  pageCount: number;
  /** The shelf ("Regal") the book stands on; null = unsorted. */
  regal: string | null;
  /** The book lies in a Regal folder (`regal` is that folder); else `regal` is an older mark. */
  regalFolder?: boolean;
  /** Second line on the cover. */
  subtitle?: string | null;
  /** Symbol on the cover (see `BOOK_ICONS`); null = default. */
  icon?: string | null;
  /** When a page last changed (ms since 1970); null without pages. */
  modified?: number | null;
  /** Marked as a favorite (stored in buch.json). */
  favorite?: boolean;
  /** Part of the backups (false: `"sicherung": false` in buch.json). Missing counts as true. */
  backup?: boolean;
  /** Locked against changes by mistake (`"gesperrt": true` in buch.json). */
  locked?: boolean;
  /** A special kind of book, e.g. "incident". */
  kind?: string | null;
  /** Incident books: how many incidents are not solved yet. */
  openIncidents?: number | null;
}

/** A remark on a passage of a page (or an answer to one). */
export interface Comment {
  id: string;
  parent?: string | null;
  /** The passage it is about; empty: the whole page. */
  quote: string;
  text: string;
  user: string;
  /** ms since 1970 */
  at: number;
  resolved: boolean;
  resolvedBy?: string | null;
  /** In a PDF: the marked place (a passage or a drawn area). */
  area?: { page: number; rects: [number, number, number, number][] } | null;
}

/** A page someone else changed in the team's shelf. */
export interface TeamChange {
  pageId: string;
  bookId: string;
  pageTitle: string;
  user: string;
  /** ms since 1970 */
  at: number;
  /** "neu" or "geändert" */
  kind: string;
}

/** An open task of "Meine Aufgaben". */
/** Where someone mentions the user (`@Name`): a page's text (also its timeline) or a comment. */
export interface MyMention {
  area: Area;
  pageId: string;
  bookId: string;
  bookTitle: string;
  pageTitle: string;
  /** Line in the page; 0 for a comment. */
  line: number;
  /** The line or comment as plain text. */
  text: string;
  /** The comment's id, when it is in a comment. */
  comment: string | null;
  /** Who wrote the comment ("" for the page's text). */
  by: string;
  /** When the comment was written (ms; 0 for text). */
  at: number;
  /** A line of text that leaves the page when it is done (not a comment or timeline). */
  removable?: boolean;
}

export interface MyTask {
  area: Area;
  pageId: string;
  bookId: string;
  bookTitle: string;
  pageTitle: string;
  /** Line of the checkbox in the file. */
  line: number;
  text: string;
  /** `DD.MM.YYYY`, or empty. */
  due: string;
  /** The task names the user (else: a dated task in the own books). */
  mine: boolean;
}

/** The own shelf or the team's shared one. */
export type Area = "privat" | "team";

export interface TeamInfo {
  userName: string;
  loginName: string;
  teamPath: string | null;
  teamReachable: boolean;
  area: Area;
  /** The team area is open, but the share is read-only for this user. */
  readOnly?: boolean;
  /** A newer Folio already used the team folder. */
  newerVersion?: string | null;
  /** The own shelf (also while the team area is open). */
  ownShelf?: string | null;
  /** The setup assistant opens at the start (new installation, not yet gone through). */
  showSetup?: boolean;
  /** The team folder named in team.txt next to the program. */
  presetTeam?: string | null;
  /** The own backup folder, when the user chose one. */
  backupPath?: string | null;
}

/** One kind of document of a document list. */
export interface DocType {
  nr: string;
  name: string;
}

/** A document list (a page with `art: dokumentliste`) and its kinds, in order. */
export interface DocList {
  pageId: string;
  title: string;
  types: DocType[];
}

/** A file in an Akte that is not filed yet. */
export interface Loose {
  /** Relative to the Akte folder (`scan.pdf`, `01 Akte/foo.pdf`). */
  name: string;
  path: string;
  size: number;
  /** Changed in the last seconds: probably still being copied. */
  settling: boolean;
  /** PDF or image: can be printed. */
  printable: boolean;
  /** The kind whose "Nr" the file name starts with. */
  suggested: string | null;
}

/** A filed document of an Akte. */
export interface Filed {
  pageId: string;
  name: string;
  docType: string;
  /** Its kind is on the list. */
  known: boolean;
  printable: boolean;
  path: string;
}

export interface AkteView {
  list: DocList | null;
  loose: Loose[];
  filed: Filed[];
  /** Why the documents may not be in list order right now. */
  note?: string | null;
}

/** What turning the older Regal marks into folders did. */
export interface MigrateResult {
  /** [old id, new id] of every book moved. */
  moved: [string, string][];
  /** [id, why] of every book left where it was. */
  skipped: [string, string][];
}

/** A page marked as runbook (`art: runbook`). */
export interface Runbook {
  pageId: string;
  title: string;
  systems: string[];
  owner: string;
  /** When it last worked in an incident (`YYYY-MM-DD`), or empty. */
  checked: string;
  /** The incident it worked in (its number), or empty. */
  checkedIn: string;
  /** How many incidents of this shelf concern one of its systems. */
  uses: number;
}

/** The backup folder of the open shelf and how its backups look. */
export interface BackupInfo {
  dir: string;
  /** The user chose the folder (else: next to the shelf). */
  custom: boolean;
  /** The folder is there (a chosen folder on a removed drive is not). */
  reachable: boolean;
  /** When the newest backup was made (Unix ms). */
  last: number | null;
  count: number;
  /** The team shelf is open: its backups always go next to it. */
  team: boolean;
  /** Hours between automatic backups (0 = none, 24 = daily, 168 = weekly). */
  everyHours?: number;
  /** Who made the newest backup (when Folio noted it). */
  lastBy?: string | null;
  /** How many backups are kept. */
  keep?: number;
  /** Books kept out of the backups, with their size. */
  notBackedUp?: { title: string; bytes: number }[];
  /** The start page of the Lesekopie beside the backups, once there is one. */
  lesekopie?: string | null;
}

/** What a Lesekopie (Notfall-Export) holds. */
/** Notes taken over from a folder (Obsidian, Joplin, Markdown). */
export interface ImportReport {
  bookId: string;
  source: "Obsidian" | "Joplin" | "Markdown";
  chapters: number;
  pages: number;
  /** Pictures and attachments copied into the book. */
  files: number;
  /** Links and attachments that point to nothing in the folder (the first few). */
  missing: string[];
}

export interface Lesekopie {
  books: number;
  pages: number;
  /** Its start page (`index.html`). */
  index: string;
}

/** Someone edits a page. */
export interface LockInfo {
  pageId: string;
  user: string;
  session: string;
  /** Since when (ms since 1970). */
  since: number;
  beat: number;
}

export interface FollowUp {
  text: string;
  owner: string;
  /** `DD.MM.YYYY` as written, or empty. */
  due: string;
}

export interface Incident {
  pageId: string;
  number: string;
  title: string;
  /** The phase: untersuchen, behoben, beobachten, nachbereitung or abgeschlossen. */
  status: string;
  priority: string;
  systems: string;
  start: string;
  /** When it was fixed (`YYYY-MM-DD HH:MM`), or empty. */
  resolved: string;
  lead: string;
  tech: string;
  comms: string;
  /** Open follow-up tasks. */
  followUps: FollowUp[];
  modified?: number | null;
}

export interface Page {
  id: string;
  title: string;
  kind: PageKind;
  /** When the file last changed (ms since 1970). */
  modified?: number | null;
}

export interface Chapter {
  id: string;
  title: string;
  pages: Page[];
}

export interface Book {
  summary: BookSummary;
  chapters: Chapter[];
  /** Ids of the pages with a bookmark (stored in buch.json). */
  bookmarks?: string[];
}

export interface SearchHit {
  pageId: string;
  bookId: string;
  bookTitle: string;
  chapterTitle: string;
  pageTitle: string;
  snippet: string;
  /** Char offsets [start, end) into `snippet`. */
  ranges: [number, number][];
  /** Every word was found as typed (false: some only similar, or missing). */
  exact: boolean;
  /** The query's words as found on the page (typed or similar), in query order. */
  words: string[];
}

export type LinkKind = "book" | "chapter" | "page";

/** Something a reference can point to (for the link picker). */
export interface LinkTarget {
  kind: LinkKind;
  id: string;
  /** "Buch › Kapitel › Seite". */
  label: string;
  /** Relative Markdown destination to write, e.g. `../../Buch/01%20K/02%20S.md`. */
  href: string;
}

/** Where a reference leads; `pageId` is the page to open (first page for books/chapters). */
export interface ResolvedLink {
  kind: LinkKind;
  bookId: string;
  pageId: string | null;
}

/** A page that references the open page, its chapter or its book. */
export interface Backlink {
  pageId: string;
  bookId: string;
  label: string;
}

/** An earlier version of a page. */
export interface Version {
  id: string;
  /** Unix time in milliseconds. */
  time: number;
  /** Who had written this text (unknown for versions from before 0.10). */
  author?: string;
}

/** The last change of a page made in Folio. */
export interface Edit {
  name: string;
  /** Unix time in milliseconds. */
  time: number;
}

/** An entry of the log (Einstellungen → Protokoll): who did what, and when. */
export interface ActivityEntry {
  at: number;
  user: string;
  /** "angelegt", "geändert", "gelöscht", "verschoben" … */
  action: string;
  /** The page, chapter or book (its id at that time). */
  target: string;
  detail?: string;
}

/** An entry in the shelf's Papierkorb. */
export interface DeletedEntry {
  token: string;
  /** The id it had. */
  id: string;
  title: string;
  /** 1 book, 2 chapter, 3 page. */
  level: number;
  /** Where it was, e.g. "Rust › Kapitel 1". */
  place: string;
  deletedMs: number;
  by: string;
}

/** An entry of a server's logbook (see the overview). */
export interface LogEntry {
  bookId: string;
  pageId: string;
  server: string;
  /** dd.mm.yyyy HH:MM */
  time: string;
  /** yyyy-mm-dd HH:MM */
  at: string;
  user: string;
  /** Wartung, Änderung, Störung, Notiz (the label) or null. */
  kind: string | null;
  text: string;
  attachments: boolean;
}

export interface ServerLog {
  bookId: string;
  pageId: string;
  title: string;
  count: number;
  last: LogEntry | null;
}

export interface LogbookOverview {
  books: { id: string; title: string }[];
  servers: ServerLog[];
  recent: LogEntry[];
  /** The open tasks of every server's "Wartung", by server. */
  maintenance: Maintenance[];
}

/** An open task in a server's "Wartung". */
export interface Maintenance {
  bookId: string;
  pageId: string;
  server: string;
  /** Its line in the file (0-based). */
  line: number;
  /** As written, without "- [ ] ". */
  text: string;
}

/** A task the user ticked off ("Erledigt" in Meine Aufgaben). */
export interface DoneTask {
  area: Area;
  id: string;
  bookId: string;
  pageId: string;
  bookTitle: string;
  pageTitle: string;
  text: string;
  /** The line as it was, open. */
  line: string;
  at: number;
  before: string | null;
  /** The line went from the page (a task for someone); else it stayed, ticked. */
  removed: boolean;
  /** Recurring: its next turn is open already. */
  recurring: boolean;
  /** When (ms). */
  done: number;
}

/** A page with a Prüfdatum ("pruefen_bis" in its front matter). */
export interface ReviewPage {
  area: Area;
  pageId: string;
  bookId: string;
  bookTitle: string;
  pageTitle: string;
  /** `YYYY-MM-DD`. */
  due: string;
  /** Months between two checks. */
  months: number;
  /** Who looks after the page, or empty. */
  owner: string;
  /** Last checked (`YYYY-MM-DD`), or empty. */
  checked: string;
  checkedBy: string;
  /** It names the user as responsible, or nobody. */
  mine: boolean;
}

/** A Schlagwort (`#vpn`) and on how many pages it stands. */
export interface TagCount {
  tag: string;
  pages: number;
}
