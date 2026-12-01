//! Tauri commands: thin async wrappers around `shelf` and `settings`.

use crate::search::{self, SearchHit, SearchIndex};
use crate::settings;
use crate::shelf::{self, Book, BookSummary, Chapter, Page};
use crate::watcher::ShelfWatcher;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::HeaderMap;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
pub struct AppState {
    pub root: Mutex<Option<PathBuf>>,
    pub watcher: Mutex<Option<ShelfWatcher>>,
    pub index: Mutex<SearchIndex>,
}

#[derive(Serialize, Clone)]
struct ShelfChanged {
    ids: Vec<String>,
}

/// Called for every debounced batch of external changes.
fn on_shelf_changed(app: &AppHandle, ids: Vec<String>) {
    reindex(&app.state::<AppState>(), &ids);
    let _ = app.emit("shelf-changed", ShelfChanged { ids });
}

/// (Re)starts the watcher for `root`; dropping the previous one stops it.
pub fn restart_watcher(app: &AppHandle, root: PathBuf) {
    let handle = app.clone();
    let watcher = ShelfWatcher::start(root.clone(), move |ids| on_shelf_changed(&handle, ids))
        .map_err(|e| eprintln!("Dateiüberwachung für {} nicht gestartet: {e}", root.display()))
        .ok();
    if let Ok(mut slot) = app.state::<AppState>().watcher.lock() {
        *slot = watcher;
    }
}

/// Re-reads `ids` (book, chapter or page ids) into the search index.
fn reindex(state: &AppState, ids: &[String]) {
    let Some(root) = state.root.lock().ok().and_then(|r| r.clone()) else {
        return;
    };
    if let Ok(mut index) = state.index.lock() {
        index.update(&root, ids);
    }
}

/// Re-indexes `ids` after an operation and passes `result` through.
fn indexed<T>(
    state: &AppState,
    ids: &[&str],
    result: Result<T, String>,
) -> Result<T, String> {
    let ids: Vec<String> = ids.iter().map(|s| s.to_string()).collect();
    reindex(state, &ids);
    result
}

/// Runs a structural operation, then repairs the references to whatever it
/// renamed (see `shelf::links`). Rewritten pages are announced like outside
/// changes: the watcher would treat them as the app's own writes and stay
/// silent, and an open page must reload instead of saving the old link back.
fn with_links<T>(
    app: &AppHandle,
    state: &AppState,
    op: impl FnOnce(&Path) -> shelf::Result<T>,
) -> Result<T, String> {
    let root = root_of(state)?;
    let (result, log) = shelf::fsutil::track_renames(|| op(&root));
    crate::history::after_renames(&root, &log);
    shelf::ops::bookmarks_after_renames(&root, &log);
    let rewritten = shelf::links::after_renames(&root, &log);
    if !rewritten.is_empty() {
        reindex(state, &rewritten);
        let _ = app.emit("shelf-changed", ShelfChanged { ids: rewritten });
    }
    s(result)
}

/// Builds a fresh index for `root` without holding the lock while reading.
pub fn rebuild_index(state: &AppState, root: &Path) {
    let mut fresh = SearchIndex::default();
    if fresh.rebuild(root).is_ok() {
        if let Ok(mut index) = state.index.lock() {
            *index = fresh;
        }
    }
}

/// Tells the watcher that the app itself is about to change `prefix`.
fn mark_own(state: &AppState, prefix: &str) {
    if let Ok(slot) = state.watcher.lock() {
        if let Some(w) = slot.as_ref() {
            w.mark_own_write(prefix);
        }
    }
}

/// Marks `prefix` again after the work finished (the TTL counts from the last
/// mark, so long-running operations stay covered) and passes `result` through.
fn marked<T>(
    state: &AppState,
    prefix: &str,
    result: Result<T, String>,
) -> Result<T, String> {
    mark_own(state, prefix);
    result
}

/// What an image save marks as the app's own write: only the book's `bilder/`
/// folder (and, via the watcher's ancestor rule, the book folder event itself) —
/// never the pages, so an outside edit of a page right after a paste is still seen.
pub(crate) fn images_prefix(book_id: &str) -> String {
    format!("{book_id}/bilder")
}

fn book_of(id: &str) -> &str {
    id.split('/').next().unwrap_or(id)
}

fn root_of(state: &AppState) -> Result<PathBuf, String> {
    state
        .root
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or_else(|| "Kein Regal-Ordner gewählt".to_string())
}

fn s<T>(r: shelf::Result<T>) -> Result<T, String> {
    r.map_err(|e| e.to_string())
}

/// Lets the webview load files below `path` via the asset protocol.
pub fn allow_asset_scope(app: &AppHandle, path: &Path) {
    if let Err(e) = app.asset_protocol_scope().allow_directory(path, true) {
        eprintln!("Asset-Zugriff für {} nicht freigegeben: {e}", path.display());
    }
}

#[tauri::command]
pub async fn get_shelf_path(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let root = state.root.lock().map_err(|e| e.to_string())?;
    Ok(root.as_ref().map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn set_shelf_path(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let path = PathBuf::from(path);
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    settings::save_shelf(&settings_location(&app)?, &path).map_err(|e| e.to_string())?;
    open_shelf(&app, &state, path);
    Ok(())
}

/// Where the settings live: next to the exe in portable mode, else the app config folder.
pub fn settings_location(app: &AppHandle) -> Result<settings::Location, String> {
    let program = std::env::current_exe()
        .ok()
        .map(|exe| settings::program_file(exe, std::env::var_os("APPIMAGE")));
    if let Some(dir) = program.as_deref().and_then(settings::portable_dir) {
        return Ok(settings::Location { dir, portable: true });
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(settings::Location { dir, portable: false })
}

/// Makes `path` the current shelf: asset access, search index and watcher.
pub fn open_shelf(app: &AppHandle, state: &AppState, path: PathBuf) {
    allow_asset_scope(app, &path);
    if let Ok(mut root) = state.root.lock() {
        *root = Some(path.clone());
    }
    rebuild_index(state, &path);
    // Deleted entries left from last time (the app closed during "Rückgängig").
    shelf::ops::finish_all_deleted(&path);
    // Today's backup, in the background so the app opens right away.
    let shelf = path.clone();
    std::thread::spawn(move || {
        if let Err(e) = crate::backup::daily(&shelf, &now_stamp()) {
            eprintln!("Sicherung von {} fehlgeschlagen: {e}", shelf.display());
        }
    });
    restart_watcher(app, path);
}

/// Local time as `YYYY-MM-DD HH-MM-SS` (for backup names).
fn now_stamp() -> String {
    chrono::Local::now().format("%Y-%m-%d %H-%M-%S").to_string()
}

/// Backs the shelf up now; returns the zip's path.
#[tauri::command]
pub async fn backup_now(state: State<'_, AppState>) -> Result<String, String> {
    let zip = crate::backup::create(&root_of(&state)?, &now_stamp()).map_err(|e| e.to_string())?;
    Ok(zip.to_string_lossy().into_owned())
}

/// Opens the backup folder in the file manager.
#[tauri::command]
pub async fn open_backups(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = crate::backup::backup_dir(&root_of(&state)?).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn scan_shelf(state: State<'_, AppState>) -> Result<Vec<BookSummary>, String> {
    s(shelf::scan::scan_shelf(&root_of(&state)?))
}

#[tauri::command]
pub async fn load_book(state: State<'_, AppState>, book_id: String) -> Result<Book, String> {
    s(shelf::scan::load_book(&root_of(&state)?, &book_id))
}

#[tauri::command]
pub async fn create_book(
    state: State<'_, AppState>,
    title: String,
    regal: Option<String>,
) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let mut book = s(shelf::ops::create_book(&root, &title))?;
    mark_own(&state, &book.id);
    if regal.is_some() {
        book = s(shelf::ops::set_regal(&root, &book.id, regal.as_deref()))?;
    }
    let id = book.id.clone();
    indexed(&state, &[&id], Ok(book))
}

#[tauri::command]
pub async fn update_book(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    title: Option<String>,
    color: Option<String>,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    let result = with_links(&app, &state, |root| shelf::ops::update_book(
        root,
        &book_id,
        title.as_deref(),
        color.as_deref(),
    ));
    mark_own(&state, &book_id);
    match result {
        Ok(book) => {
            mark_own(&state, &book.id);
            let id = book.id.clone();
            indexed(&state, &[&book_id, &id], Ok(book))
        }
        Err(e) => indexed(&state, &[&book_id], Err(e)),
    }
}

#[tauri::command]
pub async fn set_cover(
    state: State<'_, AppState>,
    book_id: String,
    src: String,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    marked(
        &state,
        &book_id,
        s(shelf::ops::set_cover(
            &root_of(&state)?,
            &book_id,
            Path::new(&src),
        )),
    )
}

#[tauri::command]
pub async fn remove_cover(
    state: State<'_, AppState>,
    book_id: String,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    marked(
        &state,
        &book_id,
        s(shelf::ops::remove_cover(&root_of(&state)?, &book_id)),
    )
}

#[tauri::command]
pub async fn create_chapter(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    title: String,
) -> Result<Chapter, String> {
    mark_own(&state, &book_id);
    let result = marked(
        &state,
        &book_id,
        with_links(&app, &state, |root| shelf::ops::create_chapter(
            root,
            &book_id,
            &title,
        )),
    );
    indexed(&state, &[&book_id], result)
}

#[tauri::command]
pub async fn create_page(
    app: AppHandle,
    state: State<'_, AppState>,
    chapter_id: String,
    title: String,
    after: Option<String>,
    content: String,
) -> Result<Page, String> {
    mark_own(&state, book_of(&chapter_id));
    let result = marked(
        &state,
        book_of(&chapter_id),
        with_links(&app, &state, |root| shelf::ops::create_page(
            root,
            &chapter_id,
            &title,
            after.as_deref(),
            &content,
        )),
    );
    indexed(&state, &[book_of(&chapter_id)], result)
}

#[tauri::command]
pub async fn rename_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    title: String,
) -> Result<String, String> {
    mark_own(&state, book_of(&id));
    let result = marked(
        &state,
        book_of(&id),
        with_links(&app, &state, |root| shelf::ops::rename_entry(root, &id, &title)),
    );
    let new_id = result.as_deref().unwrap_or(&id).to_string();
    indexed(&state, &[&id, &new_id], result)
}

#[tauri::command]
pub async fn reorder_chapters(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    ordered: Vec<String>,
) -> Result<Book, String> {
    mark_own(&state, &book_id);
    let result = marked(
        &state,
        &book_id,
        with_links(&app, &state, |root| shelf::ops::reorder_chapters(
            root,
            &book_id,
            &ordered,
        )),
    );
    indexed(&state, &[&book_id], result)
}

#[tauri::command]
pub async fn move_page(
    app: AppHandle,
    state: State<'_, AppState>,
    page_id: String,
    target_chapter_id: String,
    index: usize,
) -> Result<Book, String> {
    mark_own(&state, book_of(&page_id));
    let result = marked(
        &state,
        book_of(&page_id),
        with_links(&app, &state, |root| shelf::ops::move_page(
            root,
            &page_id,
            &target_chapter_id,
            index,
        )),
    );
    indexed(&state, &[book_of(&page_id)], result)
}

/// A new note in the book "Eingang"; returns the page id.
#[tauri::command]
pub async fn quick_note(app: AppHandle, state: State<'_, AppState>, title: String) -> Result<String, String> {
    mark_own(&state, shelf::ops::INBOX);
    let id = with_links(&app, &state, |root| shelf::ops::quick_note(root, &title))?;
    let book = book_of(&id).to_string();
    mark_own(&state, &book);
    indexed(&state, &[&book], Ok(id))
}

/// Moves a page into a chapter of another book; returns its new id.
#[tauri::command]
pub async fn move_page_to_book(
    app: AppHandle,
    state: State<'_, AppState>,
    page_id: String,
    target_chapter_id: String,
) -> Result<String, String> {
    let from = book_of(&page_id).to_string();
    let to = book_of(&target_chapter_id).to_string();
    mark_own(&state, &from);
    mark_own(&state, &to);
    let result = with_links(&app, &state, |root| {
        shelf::ops::move_page_to_book(root, &page_id, &target_chapter_id)
    });
    mark_own(&state, &from);
    mark_own(&state, &to);
    indexed(&state, &[&from, &to], result)
}

/// Deletes so that "Rückgängig" can bring it back; returns the token for that.
#[tauri::command]
pub async fn delete_entry(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<String, String> {
    mark_own(&state, book_of(&id));
    let result = marked(
        &state,
        book_of(&id),
        with_links(&app, &state, |root| shelf::ops::delete_entry_undoable(root, &id)),
    );
    indexed(&state, &[&id], result)
}

/// Brings a just deleted entry back; returns its id.
#[tauri::command]
pub async fn restore_deleted(app: AppHandle, state: State<'_, AppState>, token: String) -> Result<String, String> {
    let result = with_links(&app, &state, |root| shelf::ops::restore_deleted(root, &token))?;
    let book = book_of(&result).to_string();
    mark_own(&state, &book);
    indexed(&state, &[&book], Ok(result))
}

/// The undo time is over: the deleted entry goes to the trash.
#[tauri::command]
pub async fn finish_deleted(state: State<'_, AppState>, token: String) -> Result<(), String> {
    s(shelf::ops::finish_deleted(&root_of(&state)?, &token))
}

#[tauri::command]
pub async fn read_page(state: State<'_, AppState>, page_id: String) -> Result<String, String> {
    s(shelf::ops::read_page(&root_of(&state)?, &page_id))
}

#[tauri::command]
pub async fn write_page(
    state: State<'_, AppState>,
    page_id: String,
    content: String,
) -> Result<(), String> {
    write_page_in(&state, &page_id, &content)
}

/// Page saves are deliberately not marked as own writes: the suppression is by
/// path and time, so it would also swallow an external edit made right after an
/// autosave. The editor recognizes the echo of its own save by content instead.
fn write_page_in(state: &AppState, page_id: &str, content: &str) -> Result<(), String> {
    let root = root_of(state)?;
    // The history is a safety net: a failure there must not block saving.
    if let Err(e) = crate::history::before_write(&root, page_id, content, crate::history::now_ms()) {
        eprintln!("Version von {page_id} nicht gesichert: {e}");
    }
    let result = s(shelf::ops::write_page(&root, page_id, content));
    indexed(state, &[page_id], result)
}

/// Names of the page templates.
#[tauri::command]
pub async fn list_templates(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    s(crate::templates::list(&root_of(&state)?))
}

#[tauri::command]
pub async fn read_template(state: State<'_, AppState>, name: String) -> Result<String, String> {
    s(crate::templates::read(&root_of(&state)?, &name))
}

#[tauri::command]
pub async fn save_template(
    state: State<'_, AppState>,
    name: String,
    content: String,
) -> Result<(), String> {
    s(crate::templates::save(&root_of(&state)?, &name, &content))
}

#[tauri::command]
pub async fn delete_template(state: State<'_, AppState>, name: String) -> Result<(), String> {
    s(crate::templates::delete(&root_of(&state)?, &name))
}

/// Earlier versions of a page, newest first.
#[tauri::command]
pub async fn list_versions(
    state: State<'_, AppState>,
    page_id: String,
) -> Result<Vec<crate::history::Version>, String> {
    s(crate::history::list(&root_of(&state)?, &page_id))
}

#[tauri::command]
pub async fn read_version(
    state: State<'_, AppState>,
    page_id: String,
    version_id: String,
) -> Result<String, String> {
    s(crate::history::read(&root_of(&state)?, &page_id, &version_id))
}

/// Puts a version back (keeping the current text as a version) and returns its text.
#[tauri::command]
pub async fn restore_version(
    state: State<'_, AppState>,
    page_id: String,
    version_id: String,
) -> Result<String, String> {
    let root = root_of(&state)?;
    let result = s(crate::history::restore(&root, &page_id, &version_id, crate::history::now_ms()));
    indexed(&state, &[&page_id], result)
}

/// Decodes a `%XX`-encoded header value (the frontend uses `encodeURIComponent`).
fn percent_decode(value: &str) -> Option<String> {
    let mut out = Vec::with_capacity(value.len());
    let mut bytes = value.bytes();
    while let Some(b) = bytes.next() {
        if b == b'%' {
            let hex = [bytes.next()?, bytes.next()?];
            out.push(u8::from_str_radix(std::str::from_utf8(&hex).ok()?, 16).ok()?);
        } else {
            out.push(b);
        }
    }
    String::from_utf8(out).ok()
}

/// The raw bytes of an upload plus the decoded values of the `names` headers.
fn raw_upload<'a, const N: usize>(
    body: &'a InvokeBody,
    headers: &HeaderMap,
    names: [&str; N],
) -> Result<(&'a [u8], [String; N]), String> {
    let InvokeBody::Raw(bytes) = body else {
        return Err("expected raw bytes".to_string());
    };
    let values = names.map(|name| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(percent_decode)
            .ok_or_else(|| format!("missing or invalid header: {name}"))
    });
    if let Some(Err(e)) = values.iter().find(|v| v.is_err()) {
        return Err(e.clone());
    }
    Ok((bytes, values.map(Result::unwrap_or_default)))
}

/// Bytes arrive as the raw IPC body (no JSON number array); book id and file
/// name in the `x-book-id` / `x-file-name` headers.
#[tauri::command]
pub async fn save_image(
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<String, String> {
    let (bytes, [book_id, file_name]) =
        raw_upload(request.body(), request.headers(), ["x-book-id", "x-file-name"])?;
    let prefix = images_prefix(&book_id);
    mark_own(&state, &prefix);
    marked(
        &state,
        &prefix,
        s(shelf::ops::save_image(
            &root_of(&state)?,
            &book_id,
            &file_name,
            bytes,
        )),
    )
}

#[tauri::command]
pub async fn import_image(
    state: State<'_, AppState>,
    book_id: String,
    src_path: String,
) -> Result<String, String> {
    let prefix = images_prefix(&book_id);
    mark_own(&state, &prefix);
    marked(
        &state,
        &prefix,
        s(shelf::ops::import_image(
            &root_of(&state)?,
            &book_id,
            Path::new(&src_path),
        )),
    )
}

/// Marks both media folders of a book: which one a file lands in depends on its type.
fn mark_media(state: &AppState, book_id: &str) {
    mark_own(state, &images_prefix(book_id));
    mark_own(state, &format!("{book_id}/dateien"));
}

/// Like `save_image`, for any file type (raw bytes, `x-book-id` / `x-file-name` headers).
#[tauri::command]
pub async fn save_file(state: State<'_, AppState>, request: Request<'_>) -> Result<String, String> {
    let (bytes, [book_id, file_name]) =
        raw_upload(request.body(), request.headers(), ["x-book-id", "x-file-name"])?;
    mark_media(&state, &book_id);
    let result = s(shelf::ops::save_file(&root_of(&state)?, &book_id, &file_name, bytes));
    mark_media(&state, &book_id);
    result
}

/// Writes an exported Word file to the path the user picked in the save dialog
/// (raw bytes, `x-path` header). Only `.docx` files: this is not a general file writer.
#[tauri::command]
pub async fn save_export(request: Request<'_>) -> Result<(), String> {
    let (bytes, [path]) = raw_upload(request.body(), request.headers(), ["x-path"])?;
    write_export(Path::new(&path), bytes)
}

fn write_export(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let is_docx = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("docx"));
    if !is_docx || !path.is_absolute() {
        return Err(format!("Kein gültiger Speicherort für Word: {}", path.display()));
    }
    s(shelf::fsutil::atomic_write(path, bytes))
}

/// Copies a file the user picked into the book; returns the page destination.
#[tauri::command]
pub async fn import_file(
    state: State<'_, AppState>,
    book_id: String,
    src_path: String,
) -> Result<String, String> {
    mark_media(&state, &book_id);
    let result = s(shelf::ops::import_file(&root_of(&state)?, &book_id, Path::new(&src_path)));
    mark_media(&state, &book_id);
    result
}

/// Opens a file of the book (`../dateien/x`, `../bilder/x`) with the default Windows program.
#[tauri::command]
pub async fn open_attachment(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    dest: String,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = s(shelf::ops::attachment_path(&root_of(&state)?, &book_id, &dest))?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn import_pdf(
    app: AppHandle,
    state: State<'_, AppState>,
    chapter_id: String,
    src: String,
) -> Result<Page, String> {
    mark_own(&state, book_of(&chapter_id));
    let result = marked(
        &state,
        book_of(&chapter_id),
        with_links(&app, &state, |root| shelf::ops::import_pdf(
            root,
            &chapter_id,
            Path::new(&src),
        )),
    );
    indexed(&state, &[book_of(&chapter_id)], result)
}

/// Like `save_image`: raw bytes, `x-chapter-id` / `x-file-name` headers.
#[tauri::command]
pub async fn import_pdf_bytes(
    app: AppHandle,
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<Page, String> {
    let (bytes, [chapter_id, file_name]) =
        raw_upload(request.body(), request.headers(), ["x-chapter-id", "x-file-name"])?;
    mark_own(&state, book_of(&chapter_id));
    let result = marked(
        &state,
        book_of(&chapter_id),
        with_links(&app, &state, |root| shelf::ops::import_pdf_bytes(
            root,
            &chapter_id,
            &file_name,
            bytes,
        )),
    );
    indexed(&state, &[book_of(&chapter_id)], result)
}

/// Puts the introduction book "Willkommen bei Folio" on the shelf.
#[tauri::command]
pub async fn create_guide_book(state: State<'_, AppState>) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let book = s(shelf::guide::create_guide(&root))?;
    mark_own(&state, &book.id);
    let id = book.id.clone();
    indexed(&state, &[&id], Ok(book))
}

#[tauri::command]
pub async fn set_favorite(
    state: State<'_, AppState>,
    book_id: String,
    on: bool,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    marked(&state, &book_id, s(shelf::ops::set_favorite(&root_of(&state)?, &book_id, on)))
}

#[tauri::command]
pub async fn set_bookmark(
    state: State<'_, AppState>,
    page_id: String,
    on: bool,
) -> Result<Vec<String>, String> {
    let book = book_of(&page_id).to_string();
    mark_own(&state, &book);
    marked(&state, &book, s(shelf::ops::set_bookmark(&root_of(&state)?, &page_id, on)))
}

#[tauri::command]
pub async fn set_book_style(
    state: State<'_, AppState>,
    book_id: String,
    subtitle: Option<String>,
    icon: Option<String>,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    marked(
        &state,
        &book_id,
        s(shelf::ops::set_book_style(&root_of(&state)?, &book_id, subtitle.as_deref(), icon.as_deref())),
    )
}

#[tauri::command]
pub async fn set_regal(
    state: State<'_, AppState>,
    book_id: String,
    regal: Option<String>,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    marked(&state, &book_id, s(shelf::ops::set_regal(&root_of(&state)?, &book_id, regal.as_deref())))
}

#[tauri::command]
pub async fn rename_regal(
    state: State<'_, AppState>,
    old: String,
    new: String,
) -> Result<Vec<BookSummary>, String> {
    let root = root_of(&state)?;
    // Mark every book first: the watcher must not report our own buch.json writes.
    for b in s(shelf::scan::scan_shelf(&root))? {
        mark_own(&state, &b.id);
    }
    s(shelf::ops::rename_regal(&root, &old, &new))
}

#[tauri::command]
pub async fn link_targets(state: State<'_, AppState>) -> Result<Vec<shelf::links::LinkTarget>, String> {
    Ok(shelf::links::link_targets(&root_of(&state)?))
}

#[tauri::command]
pub async fn resolve_link(
    state: State<'_, AppState>,
    page_id: String,
    href: String,
) -> Result<Option<shelf::links::ResolvedLink>, String> {
    Ok(shelf::links::resolve_link(&root_of(&state)?, &page_id, &href))
}

#[tauri::command]
pub async fn backlinks(
    state: State<'_, AppState>,
    page_id: String,
) -> Result<Vec<shelf::links::Backlink>, String> {
    Ok(shelf::links::backlinks(&root_of(&state)?, &page_id))
}

#[tauri::command]
pub async fn search(
    state: State<'_, AppState>,
    q: String,
    limit: Option<usize>,
) -> Result<Vec<SearchHit>, String> {
    let index = state.index.lock().map_err(|e| e.to_string())?;
    Ok(index.query(&q, limit.unwrap_or(50)))
}

#[tauri::command]
pub async fn store_pdf_text(
    state: State<'_, AppState>,
    page_id: String,
    text: String,
) -> Result<(), String> {
    store_pdf_text_in(&state, &page_id, &text)
}

/// Writes only below `.buchapp/`, which the watcher ignores anyway; marking the
/// book would hide external changes to it.
fn store_pdf_text_in(state: &AppState, page_id: &str, text: &str) -> Result<(), String> {
    let result = s(search::store_pdf_text(&root_of(state)?, page_id, text));
    indexed(state, &[page_id], result)
}

#[tauri::command]
pub async fn pdfs_missing_text(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Ok(search::pdfs_missing_text(&root_of(&state)?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    /// State with a live watcher on a temp shelf; batches arrive on the receiver.
    fn state_with_watcher(root: &Path) -> (AppState, mpsc::Receiver<Vec<String>>) {
        let (tx, rx) = mpsc::channel();
        let watcher = ShelfWatcher::start(root.to_path_buf(), move |ids| {
            let _ = tx.send(ids);
        })
        .unwrap();
        let state = AppState::default();
        *state.root.lock().unwrap() = Some(root.to_path_buf());
        *state.watcher.lock().unwrap() = Some(watcher);
        (state, rx)
    }

    fn reported(rx: &mpsc::Receiver<Vec<String>>, id: &str) -> bool {
        let end = Instant::now() + Duration::from_secs(3);
        while let Some(left) = end.checked_duration_since(Instant::now()) {
            match rx.recv_timeout(left) {
                Ok(ids) if ids.iter().any(|i| i == id) => return true,
                Ok(_) => {}
                Err(_) => return false,
            }
        }
        false
    }

    #[test]
    fn export_writes_only_docx_files() {
        let tmp = tempfile::TempDir::new().unwrap();
        let ok = tmp.path().join("Buch.docx");
        write_export(&ok, b"PK").unwrap();
        assert_eq!(std::fs::read(&ok).unwrap(), b"PK");
        assert!(write_export(&tmp.path().join("x.exe"), b"MZ").is_err());
        assert!(write_export(Path::new("relativ.docx"), b"PK").is_err());
        assert!(!tmp.path().join("x.exe").exists());
    }

    #[test]
    fn saving_keeps_the_previous_text_as_a_version() {
        let tmp = tempfile::TempDir::new().unwrap();
        let page = "B/01 K/01 p.md";
        std::fs::create_dir_all(tmp.path().join("B/01 K")).unwrap();
        std::fs::write(tmp.path().join(page), "alt").unwrap();
        let state = AppState::default();
        *state.root.lock().unwrap() = Some(tmp.path().to_path_buf());
        write_page_in(&state, page, "neu").unwrap();
        let versions = crate::history::list(tmp.path(), page).unwrap();
        assert_eq!(versions.len(), 1);
        assert_eq!(crate::history::read(tmp.path(), page, &versions[0].id).unwrap(), "alt");
    }

    /// Page saves are not suppressed: an external edit right after an autosave
    /// must reach the editor (which ignores the echo of its own save itself).
    #[test]
    fn write_page_does_not_suppress_watcher_events() {
        let tmp = tempfile::TempDir::new().unwrap();
        let page = "B/01 K/01 p.md";
        std::fs::create_dir_all(tmp.path().join("B/01 K")).unwrap();
        std::fs::write(tmp.path().join(page), "alt").unwrap();
        let (state, rx) = state_with_watcher(tmp.path());
        write_page_in(&state, page, "neu").unwrap();
        std::fs::write(tmp.path().join(page), "fremd").unwrap();
        assert!(reported(&rx, page));
    }

    fn headers(pairs: &[(&'static str, &'static str)]) -> tauri::http::HeaderMap {
        let mut map = tauri::http::HeaderMap::new();
        for (k, v) in pairs {
            map.insert(*k, tauri::http::HeaderValue::from_static(v));
        }
        map
    }

    #[test]
    fn raw_upload_reads_bytes_and_decoded_headers() {
        let body = InvokeBody::Raw(vec![1, 2, 3]);
        let h = headers(&[
            ("x-book-id", "Mein%20Buch%20(2)"),
            ("x-file-name", "Bildschirmfoto%20%C3%A4%2F1.png"),
        ]);
        let (bytes, values) = raw_upload(&body, &h, ["x-book-id", "x-file-name"]).unwrap();
        assert_eq!(bytes, [1, 2, 3]);
        assert_eq!(values, ["Mein Buch (2)", "Bildschirmfoto ä/1.png"]);
    }

    #[test]
    fn raw_upload_rejects_json_bodies_and_bad_headers() {
        let raw = InvokeBody::Raw(vec![1]);
        let json = InvokeBody::Json(serde_json::json!({ "bytes": [1] }));
        let ok = headers(&[("x-book-id", "B")]);
        assert!(raw_upload(&json, &ok, ["x-book-id"]).is_err());
        assert!(raw_upload(&raw, &ok, ["x-file-name"]).is_err());
        for bad in ["%", "%G1", "%C3"] {
            let h = headers(&[("x-book-id", bad)]);
            assert!(raw_upload(&raw, &h, ["x-book-id"]).is_err(), "{bad}");
        }
    }

    #[test]
    fn store_pdf_text_does_not_suppress_book_events() {
        let tmp = tempfile::TempDir::new().unwrap();
        let pdf = "B/01 K/01 a.pdf";
        std::fs::create_dir_all(tmp.path().join("B/01 K")).unwrap();
        std::fs::write(tmp.path().join(pdf), "%PDF").unwrap();
        let (state, rx) = state_with_watcher(tmp.path());
        store_pdf_text_in(&state, pdf, "Text").unwrap();
        std::fs::write(tmp.path().join("B/01 K/02 b.md"), "x").unwrap();
        assert!(reported(&rx, "B/01 K/02 b.md"));
    }
}
