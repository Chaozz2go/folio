import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { attachmentName, isProgram } from "../files/programs";
import type { StampInfo } from "../akte/stamp";
import { renewed } from "../tasks/recur";
import { maintenanceLabel } from "../logbook/maintenance";
import type {
  DeletedEntry,
  LogbookOverview,
  Area,
  DoneTask,
  Incident,
  LockInfo,
  MyTask,
  MyMention,
  ActivityEntry,
  Comment,
  TeamChange,
  TeamInfo,
  Backlink,
  Book,
  BookSummary,
  Chapter,
  LinkTarget,
  Page,
  ResolvedLink,
  SearchHit,
  TagCount,
  Version,
  Edit,
  BackupInfo,
  ImportReport,
  Lesekopie,
  Runbook,
  ReviewPage,
  DocList,
  AkteView,
  MigrateResult,
} from "./types";

export const scanShelf = () => invoke<BookSummary[]>("scan_shelf");
/** Zips the shelf now; returns the zip's path. */
export const backupNow = () => invoke<string>("backup_now");
export const backupInfo = () => invoke<BackupInfo>("backup_info");
/** Writes a Lesekopie (plain HTML pages, for reading without Folio) of the open shelf into `folder`. */
/** A folder of Markdown notes (Obsidian vault, Joplin export, …) as a new book. */
export const importNotes = (path: string, title = "", regal: string | null = null) =>
  invoke<ImportReport>("import_notes", { path, title, regal });
export const exportLesekopie = (folder: string) => invoke<Lesekopie>("export_lesekopie", { folder });
/** Opens a Lesekopie's start page in the browser. */
export const openLesekopie = (path: string) => invoke<void>("open_lesekopie", { path });
/** Sets the own backup folder; null puts the backups next to the shelf again. */
export const setBackupPath = (path: string | null) => invoke<void>("set_backup_path", { path });
/** Opens the backup folder in the file manager. */
export const openBackups = () => invoke<void>("open_backups");
/** If the folder (or the open shelf) is Folio's program folder: the subfolder to take instead. */
export const shelfFolderSuggestion = (path: string | null) => invoke<string | null>("shelf_folder_suggestion", { path });
/** The setup assistant was gone through, or (`off`) is not wanted at the start any more. */
export const finishSetup = (off: boolean) => invoke<void>("finish_setup", { off });
export const setBackupSchedule = (everyHours: number, keep: number) => invoke<void>("set_backup_schedule", { everyHours, keep });
/** Puts a backup (zip) back into the open shelf; returns the backup made of the state before. */
export const restoreBackup = (path: string) => invoke<string>("restore_backup", { path });
/** Everybody's log entries of the last `days` days, newest first. */
export const activityLog = (days: number) => invoke<ActivityEntry[]>("activity_log", { days });
export const loadBook = (bookId: string) => invoke<Book>("load_book", { bookId });

export const createBook = (title: string, regal: string | null = null) => invoke<BookSummary>("create_book", { title, regal });
/** The Regale of the open shelf (folders, also empty ones). */
export const listRegale = () => invoke<string[]>("list_regale");
/** Removes an empty Regal folder. */
export const removeRegal = (name: string) => invoke<void>("remove_regal", { name });
/** Turns the older Regal marks into folders: which books moved where, which stayed (and why). */
export const migrateRegale = () => invoke<MigrateResult>("migrate_regale");
/** Puts every book still without a Regal folder into one (its older mark's, else "Allgemein"). */
export const shelveLoose = () => invoke<MigrateResult>("shelve_loose");
/** Moves a book into the Regal folder `regal` (or out of it); returns it under its new id. */
export const setRegal = (bookId: string, regal: string | null) => invoke<BookSummary>("set_regal", { bookId, regal });
export const createRegal = (name: string) => invoke<void>("create_regal", { name });
export const renameRegal = (old: string, newName: string) => invoke<BookSummary[]>("rename_regal", { old, new: newName });
export const updateBook = (bookId: string, title: string | null, color: string | null) =>
  invoke<BookSummary>("update_book", { bookId, title, color });
/** A new, empty note in the book "Eingang" (created on first use); returns the page id. */
/** Notes always go to the own books: `area` says where the page is. */
/** The day's note page (`title`), with a heading for `time` at its end; made if needed. */
export const quickNote = (title: string, time: string) => invoke<{ pageId: string; area: Area }>("quick_note", { title, time });
/** Moves a page to the end of a chapter in another book (pictures are copied); returns the new id. */
export const movePageToBook = (pageId: string, targetChapterId: string) => invoke<string>("move_page_to_book", { pageId, targetChapterId });
/** Puts the introduction book "Willkommen bei Folio" on the shelf (a new copy each time). */
export const createGuideBook = () => invoke<BookSummary>("create_guide_book");
/** Puts the sample book "Beispiel-Handbuch" on the shelf (a new copy each time). */
export const createSampleBook = () => invoke<BookSummary>("create_sample_book");
/** Takes a book out of the backups (false) or puts it back in. */
/** Locks a book against changes by mistake, or takes the lock off. */
export const setBookLocked = (bookId: string, on: boolean) => invoke<BookSummary>("set_book_locked", { bookId, on });
/** How many files of an Akte are not filed yet. */
export const akteLooseCount = (bookId: string) => invoke<number>("akte_loose_count", { bookId });
export const setBookBackup = (bookId: string, on: boolean) => invoke<BookSummary>("set_book_backup", { bookId, on });
export const setFavorite = (bookId: string, on: boolean) => invoke<BookSummary>("set_favorite", { bookId, on });
/** Returns the bookmarks of the page's book afterwards. */
export const setBookmark = (pageId: string, on: boolean) => invoke<string[]>("set_bookmark", { pageId, on });
/** Subtitle and symbol on the cover; blank or null removes them. */
export const setBookStyle = (bookId: string, subtitle: string | null, icon: string | null) =>
  invoke<BookSummary>("set_book_style", { bookId, subtitle, icon });
export const setCover = (bookId: string, src: string) => invoke<BookSummary>("set_cover", { bookId, src });
export const removeCover = (bookId: string) => invoke<BookSummary>("remove_cover", { bookId });

export const createChapter = (bookId: string, title: string) => invoke<Chapter>("create_chapter", { bookId, title });
export const createPage = (chapterId: string, title: string, after: string | null, content: string) =>
  invoke<Page>("create_page", { chapterId, title, after, content });
export const renameEntry = (id: string, title: string) => invoke<string>("rename_entry", { id, title });
export const reorderChapters = (bookId: string, ordered: string[]) => invoke<Book>("reorder_chapters", { bookId, ordered });
export const movePage = (pageId: string, targetChapterId: string, index: number) =>
  invoke<Book>("move_page", { pageId, targetChapterId, index });
/** Deletes a book, chapter or page; returns a token to take it back (see `restoreDeleted`). */
export const deleteEntry = (id: string) => invoke<string>("delete_entry", { id });
/** Brings a just deleted entry back to its place; returns its id. */
export const restoreDeleted = (token: string) => invoke<string>("restore_deleted", { token });
/** The undo time is over: the deleted entry goes to the trash. */
/** What is in the shelf's Papierkorb (kept 30 days), newest first. */
export const listDeleted = () => invoke<DeletedEntry[]>("list_deleted");
/** Deletes one entry from the Papierkorb for good. */
export const purgeDeleted = (token: string) => invoke<void>("purge_deleted", { token });
/** Empties the Papierkorb. */
export const emptyDeleted = () => invoke<void>("empty_deleted");

export const readPage = (pageId: string) => invoke<string>("read_page", { pageId });
export const writePage = (pageId: string, content: string) => invoke<void>("write_page", { pageId, content });
/** Byte uploads go as the raw IPC body; their string arguments as URI-encoded headers. */
const upload = <T>(cmd: string, bytes: Uint8Array, headers: Record<string, string>) =>
  invoke<T>(cmd, bytes, {
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, encodeURIComponent(v)])),
  });

export const saveImage = (bookId: string, fileName: string, bytes: Uint8Array) =>
  upload<string>("save_image", bytes, { "x-book-id": bookId, "x-file-name": fileName });
/** Copies an image file chosen by the user into the book's `bilder/`; returns the relative src. */
export const importImage = (bookId: string, srcPath: string) => invoke<string>("import_image", { bookId, srcPath });
/** Stores any file in the book (images in `bilder/`, the rest in `dateien/`); returns its src. */
export const saveFile = (bookId: string, fileName: string, bytes: Uint8Array) =>
  upload<string>("save_file", bytes, { "x-book-id": bookId, "x-file-name": fileName });
/** A file dropped onto an Akte: it waits in the Akte folder to be filed; returns its name there. */
export const akteImport = (bookId: string, fileName: string, bytes: Uint8Array) =>
  upload<string>("akte_import", bytes, { "x-book-id": bookId, "x-file-name": fileName });
/** Writes a merged Akte into the temp folder ("Folio Druck") and opens it in the PDF program; returns its path. */
export const printPdf = (fileName: string, bytes: Uint8Array) => upload<string>("save_print", bytes, { "x-file-name": fileName });
/** Writes an exported Word file or PDF to `path` (chosen in the save dialog; must end in .docx or .pdf). */
export const saveExport = (path: string, bytes: Uint8Array) => upload<void>("save_export", bytes, { "x-path": path });
/** Copies a file chosen by the user into the book; returns the relative src. */
export const importFile = (bookId: string, srcPath: string) => invoke<string>("import_file", { bookId, srcPath });
/** Opens `../dateien/x` or `../bilder/x` of the book with the default program. */
/** Where a book's attachment lies and how big it is (for its preview). */
export const attachmentInfo = (bookId: string, dest: string) => invoke<{ path: string; size: number }>("attachment_info", { bookId, dest });
/**
 * Opens a book's attachment with its Windows program. A program itself (setup.exe, a script,
 * a shortcut …) only after a yes, since anybody with access to a team folder can put one there.
 */
export async function openAttachment(bookId: string, dest: string): Promise<void> {
  const name = attachmentName(dest);
  if (isProgram(name)) {
    const yes = await ask(
      `„${name}“ ist ein Programm. Wenn du es öffnest, wird es auf deinem Computer ausgeführt.\n\nStarte es nur, wenn du weißt, von wem es stammt.`,
      { title: "Programm starten?", kind: "warning", okLabel: "Trotzdem starten", cancelLabel: "Abbrechen" },
    );
    if (!yes) return;
    return invoke<void>("open_attachment", { bookId, dest, allowProgram: true });
  }
  return invoke<void>("open_attachment", { bookId, dest });
}
export const importPdf = (chapterId: string, src: string) => invoke<Page>("import_pdf", { chapterId, src });
/** Imports a PDF that has no filesystem path (e.g. dropped from the file manager). */
export const importPdfBytes = (chapterId: string, fileName: string, bytes: Uint8Array) =>
  upload<Page>("import_pdf_bytes", bytes, { "x-chapter-id": chapterId, "x-file-name": fileName });

/** Puts files the user picked into a chapter (any kind; PDFs become PDF pages). */
export const importFiles = (chapterId: string, paths: string[]) => invoke<Page[]>("import_files", { chapterId, paths });
/** Puts a dropped file into a chapter. */
export const importFileBytes = (chapterId: string, fileName: string, bytes: Uint8Array) =>
  upload<Page>("import_file_bytes", bytes, { "x-chapter-id": chapterId, "x-file-name": fileName });
/** Opens a file of a chapter with its program. */
export const openPageFile = (pageId: string) => invoke<void>("open_page_file", { pageId });
export const pageFileInfo = (pageId: string) => invoke<{ path: string; size: number }>("page_file_info", { pageId });

export const search = (q: string, limit = 50) => invoke<SearchHit[]>("search", { q, limit });
/** Every Schlagwort (`#vpn`) of the open shelf, most used first. */
export const listTags = () => invoke<TagCount[]>("list_tags");
/** Everything a reference can point to, with the destinations to write on the page `fromPageId`. */
export const linkTargets = (fromPageId: string) => invoke<LinkTarget[]>("link_targets", { fromPage: fromPageId });
export const resolveLink = (pageId: string, href: string) => invoke<ResolvedLink | null>("resolve_link", { pageId, href });
export const backlinks = (pageId: string) => invoke<Backlink[]>("backlinks", { pageId });
/** Stores the text of a PDF, EPUB or picture for search; `ocr`: scanned pages were recognised (not again). */
export const storePdfText = (pageId: string, text: string, ocr = false) => invoke<void>("store_pdf_text", { pageId, text, ocr });
export const pdfsMissingText = () => invoke<string[]>("pdfs_missing_text");

export const getShelfPath = () => invoke<string | null>("get_shelf_path");
export const setShelfPath = (path: string) => invoke<void>("set_shelf_path", { path });

/** URL usable in img, iframe or pdf.js for an absolute file path. */
export const fileUrl = (absPath: string): string => convertFileSrc(absPath);

const join = (root: string, rel: string) => `${root.replace(/[\\/]+$/, "")}/${rel}`;
export const pageAbsPath = (root: string, id: string): string => join(root, id);
export const bookAbsPath = (root: string, bookId: string): string => join(root, bookId);

/** Earlier versions of a page, newest first. */
export const listDocLists = () => invoke<DocList[]>("list_doc_lists");
/** A new Akte, in the Regal `regal`, sorted by the document list on page `list`. */
export const createAkte = (title: string, regal: string | null, list: string | null) =>
  invoke<BookSummary>("create_akte", { title, regal, list });
/** Puts an example document list into the book "Vorgaben"; returns its page id. */
export const createExampleList = () => invoke<string>("create_example_list");
/** Marks a page as document list (`on`), or makes it an ordinary page again. */
export const setDocList = (pageId: string, on: boolean) => invoke<void>("set_doc_list", { pageId, on });
/** What an Akte holds (sorted by its document list first). */
export const akteView = (bookId: string) => invoke<AkteView>("akte_view", { bookId });
/** Files `name` (relative to the Akte folder) as a document of the kind `docType`; returns its page id. */
export const akteAssign = (bookId: string, name: string, docType: string) => invoke<string>("akte_assign", { bookId, name, docType });
/** Puts a filed document back among the files to file. */
export const akteUnassign = (pageId: string) => invoke<void>("akte_unassign", { pageId });
/** Sets (or with null forgets) the document list of an Akte. */
export const setAkteList = (bookId: string, list: string | null) => invoke<void>("set_akte_list", { bookId, list });
/** How many Akten the folder `bookId` would give (0: none). */
export const akteAdoptable = (bookId: string) => invoke<number>("akte_adoptable", { bookId });
/** Makes the folder a Regal and its subfolders with files Akten; returns their ids. */
export const akteAdopt = (folder: string, list: string | null) => invoke<string[]>("akte_adopt", { folder, list });
export const listRunbooks = () => invoke<Runbook[]>("list_runbooks");
/** Makes a page a runbook (`on`), or an ordinary page again; `systems` for a new one. */
export const setRunbook = (pageId: string, on: boolean, systems?: string) =>
  invoke<void>("set_runbook", { pageId, on, systems: systems ?? null });
/** Notes in a runbook that it worked in the incident `incident` (its number) today. */
export const markRunbookChecked = (pageId: string, incident: string) => invoke<void>("mark_runbook_checked", { pageId, incident });
export const lastEdit = (pageId: string) => invoke<Edit | null>("last_edit", { pageId });
export const listVersions = (pageId: string) => invoke<Version[]>("list_versions", { pageId });
export const readVersion = (pageId: string, versionId: string) => invoke<string>("read_version", { pageId, versionId });
/** Puts a version back (the current text is kept as a version) and returns its text. */
export const restoreVersion = (pageId: string, versionId: string) => invoke<string>("restore_version", { pageId, versionId });

export const listTemplates = () => invoke<string[]>("list_templates");
export const readTemplate = (name: string) => invoke<string>("read_template", { name });
export const saveTemplate = (name: string, content: string) => invoke<void>("save_template", { name, content });
export const deleteTemplate = (name: string) => invoke<void>("delete_template", { name });
export const renameTemplate = (old: string, newName: string) => invoke<void>("rename_template", { old, new: newName });

// --- Team area and edit locks ---
export const teamInfo = () => invoke<TeamInfo>("team_info");
/** Stores the name others see; returns the name in use (the login name when blank). */
export const setUserName = (name: string) => invoke<string>("set_user_name", { name });
export const setTeamPath = (path: string | null) => invoke<void>("set_team_path", { path });
/** Opens the own shelf or the team's; returns its folder. */
export const switchArea = (area: Area) => invoke<string>("switch_area", { area });
/** null: the page is ours to edit; else who edits it right now. */
export const lockPage = (pageId: string) => invoke<LockInfo | null>("lock_page", { pageId });
/** Lifts someone else's lock (they left the page open) and takes it; like `lockPage`. */
export const breakLock = (pageId: string) => invoke<LockInfo | null>("break_lock", { pageId });
/** false: the lock was lost (someone took it over). */
export const refreshLock = (pageId: string) => invoke<boolean>("refresh_lock", { pageId });
export const unlockPage = (pageId: string) => invoke<void>("unlock_page", { pageId });
/** Pages other people edit right now. */
export const pageLocks = () => invoke<LockInfo[]>("page_locks");
export const scanArea = (area: Area) => invoke<BookSummary[]>("scan_area", { area });
export const loadBookIn = (area: Area, bookId: string) => invoke<Book>("load_book_in", { area, bookId });
export const moveBookToArea = (bookId: string, area: Area) => invoke<string>("move_book_to_area", { bookId, area });
export const movePageToArea = (pageId: string, area: Area, targetChapterId: string) =>
  invoke<string>("move_page_to_area", { pageId, area, targetChapterId });

// --- Incident books ---
export const createIncidentBook = (title: string, regal: string | null = null) =>
  invoke<BookSummary>("create_incident_book", { title, regal });
export const createIncident = (bookId: string, title: string, priority: string, systems: string) =>
  invoke<string>("create_incident", { bookId, title, priority, systems });
export const listIncidents = (bookId: string) => invoke<Incident[]>("list_incidents", { bookId });
/** Adds an entry with time and name to the timeline on disk. */
/** `at`: when it happened (an entry written later), else now. */
export const appendTimeline = (pageId: string, text: string, kind: string | null = null, important = false, at: Date | null = null) =>
  invoke<void>("append_timeline", { pageId, text, kind, important, at: at ? at.getTime() : null });
/** The tasks (`- [ ] …`) of the checklist for `priority` in the book's "Vorgaben". */
export const incidentChecklist = (bookId: string, priority: string) => invoke<string[]>("incident_checklist", { bookId, priority });

/** The bytes of a Word file the user picked (`.docx` only). */
export const readWordFile = (path: string) => invoke<ArrayBuffer>("read_word_file", { path });

// --- Meine Aufgaben ---
export const myTasks = () => invoke<MyTask[]>("my_tasks");
/** Where someone mentions the user (`@Name`) in text, timelines and open comments, both areas. */
export const myMentions = () => invoke<MyMention[]>("my_mentions");
/**
 * Ticks a task off; a recurring one ("… jeden Montag bis …") comes back below with its next date.
 * A server's maintenance (in its "Wartung") takes the next date in place and goes into its logbook.
 */
export const completeTask = (t: Pick<MyTask, "area" | "pageId" | "line" | "text">) =>
  invoke<void>("complete_task", {
    area: t.area,
    pageId: t.pageId,
    line: t.line,
    text: t.text,
    next: renewed(t.text),
    entry: maintenanceLabel(t.text) || t.text,
  });
/** A task in no particular book: at the end of the page "Aufgaben" (Eingang, or the team's book "Aufgaben"). */
export const addTask = (area: Area, line: string) => invoke<string>("add_task", { area, line });
/** A line that mentions the user is done: it leaves the page. */
export const finishMention = (m: Pick<MyMention, "area" | "pageId" | "line" | "text">) =>
  invoke<void>("finish_mention", { area: m.area, pageId: m.pageId, line: m.line, text: m.text });
/** Names of everybody who uses the team folder (for `@` and roles). */
export const teamMembers = () => invoke<string[]>("team_members");
/** Pages the others changed in the team's shelf within the last `days` days. */
export const teamChanges = (days = 7) => invoke<TeamChange[]>("team_changes", { days });

// --- Kommentare ---
export const listComments = (pageId: string) => invoke<Comment[]>("list_comments", { pageId });
export const addComment = (pageId: string, quote: string, text: string, parent: string | null = null, area: Comment["area"] = null) =>
  invoke<Comment>("add_comment", { pageId, quote, text, parent, area });
export const resolveComment = (pageId: string, id: string, resolved: boolean) =>
  invoke<Comment>("resolve_comment", { pageId, id, resolved });
export const deleteComment = (pageId: string, id: string) => invoke<void>("delete_comment", { pageId, id });
/** Open comments per page of a book: [pageId, count]. */
export const commentCounts = (bookId: string) => invoke<[string, number][]>("comment_counts", { bookId });

/** Whether closing keeps Folio running in the notification area. */
export const trayEnabled = () => invoke<boolean>("tray_enabled");
/** Switches running on in the notification area on or off. */
export const setTray = (on: boolean) => invoke<void>("set_tray", { on });
/** Asked when the window closes: true = it is only hidden (Folio keeps running). */
export const closeToTray = () => invoke<boolean>("close_to_tray");
/** "Beenden" from the tray is called off (saving needed an answer first). */
export const cancelQuit = () => invoke<void>("cancel_quit");
/** Whether Folio runs as the portable version (next to its exe). */
export const isPortable = () => invoke<boolean>("is_portable");

/** A new server logbook (a chapter "Server", a page per server). */
/** A new Hefte book (magazines as PDFs, kept out of the backups). */
export const createHefte = (title: string, regal: string | null = null) => invoke<BookSummary>("create_hefte", { title, regal });
/** Puts an issue into its year's chapter of a Hefte book. */
export const importHeft = (bookId: string, path: string) => invoke<Page>("import_heft", { bookId, path });
export const importHeftBytes = (bookId: string, fileName: string, bytes: Uint8Array) =>
  upload<Page>("import_heft_bytes", bytes, { "x-book-id": bookId, "x-file-name": fileName });
/** The issues' cover pictures (null: missing or older than the issue). */
export const heftCovers = (bookId: string) => invoke<{ pageId: string; cover: string | null }[]>("heft_covers", { bookId });
/** Stores an issue's cover picture (JPEG); returns its path. */
export const saveHeftCover = (pageId: string, bytes: Uint8Array) => upload<string>("save_heft_cover", bytes, { "x-page-id": pageId });
export const createLogbook = (title: string, regal: string | null = null) => invoke<BookSummary>("create_logbook", { title, regal });
/** A page for a server in a logbook; returns its id. */
export const addServer = (bookId: string, name: string) => invoke<string>("add_server", { bookId, name });
/** Puts an entry at the top of a server's logbook (straight into the file). `kind` is the label. */
export const appendLog = (pageId: string, text: string, kind: string | null, at: Date | null = null) =>
  invoke<void>("append_log", { pageId, text, kind, at: at ? at.getTime() : null });
/** All server logbooks of the open shelf: each server with its last entry, and the newest entries. */
/** `since` ("yyyy-mm-dd HH:MM"): every entry from then on, else the newest hundred. */
/** Puts a recurring task into a server's "Wartung" (straight into the file). */
export const planMaintenance = (pageId: string, task: string) => invoke<void>("plan_maintenance", { pageId, task });
export const logbookOverview = (since: string | null = null) => invoke<LogbookOverview>("logbook_overview", { since });

/** What the user ticked off, in both areas, newest first. */
export const doneTasks = () => invoke<DoneTask[]>("done_tasks");
/** A task ticked off by mistake: back into its page. */
export const reopenDone = (area: Area, id: string) => invoke<void>("reopen_done", { area, id });
/** Takes one (or, with nulls, every) done task off the list; the pages stay. */
export const forgetDone = (area: Area | null, id: string | null) => invoke<void>("forget_done", { area, id });
/** A task for someone ticked off right in the page (it went): into "Erledigt". */
export const noteDoneLine = (pageId: string, line: string, before: string | null) =>
  invoke<void>("note_done_line", { pageId, line, before });
/** The books in a backup (a zip). */
export const listBackupBooks = (path: string) => invoke<{ id: string; title: string }[]>("list_backup_books", { path });
/** Opens one book of a backup as a copy beside the current one; the rest of the shelf stays. */
export const openBackupBook = (path: string, bookId: string) => invoke<BookSummary>("open_backup_book", { path, bookId });

/** The Eingangsstempel of a PDF page, if it has one. */
export const stampInfo = (pageId: string) => invoke<{ stamp: StampInfo | null; current: string }>("stamp_info", { pageId });
/** The PDF as it was before it was stamped. */
export const stampOriginal = (pageId: string) => invoke<ArrayBuffer>("stamp_original", { pageId });
/**
 * Writes the stamped PDF over the file with the fingerprint `base` (the untouched one is
 * kept by Folio; a file changed in between is not overwritten). Returns the new fingerprint.
 */
export const saveStamped = (pageId: string, bytes: Uint8Array, stamp: StampInfo, base: string) =>
  upload<string>("save_stamped", bytes, { "x-page-id": pageId, "x-stamp": JSON.stringify(stamp), "x-base": base });
/** Takes the stamp off the file with the fingerprint `base` (the original goes back). Returns the new fingerprint. */
export const removeStamp = (pageId: string, base: string) => invoke<string>("remove_stamp", { pageId, base });

/** Every page with a Prüfdatum, from the own books and the team's. */
export const reviewPages = () => invoke<ReviewPage[]>("review_pages");
/** Gives a page of the open shelf a check every `months` (`null`: none any more). */
export const setReview = (pageId: string, months: number | null, owner: string) => invoke<void>("set_review", { pageId, months, owner });
/** Notes that the user checked the page today; the next check moves on by its rhythm. */
export const markReviewed = (area: Area, pageId: string) => invoke<void>("mark_reviewed", { area, pageId });
