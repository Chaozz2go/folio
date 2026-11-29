//! Tauri commands: thin async wrappers around `shelf` and `settings`.

use crate::settings::{self, Settings};
use crate::shelf::{self, Book, BookSummary, Chapter, Page};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use crate::watcher::ShelfWatcher;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
pub struct AppState {
    pub root: Mutex<Option<PathBuf>>,
    pub watcher: Mutex<Option<ShelfWatcher>>,
}

#[derive(Serialize, Clone)]
struct ShelfChanged {
    ids: Vec<String>,
}

/// Called for every debounced batch of external changes.
fn on_shelf_changed(app: &AppHandle, ids: Vec<String>) {
    // Task 5: also update the search index for `ids` here.
    let _ = app.emit("shelf-changed", ShelfChanged { ids });
}

/// (Re)starts the watcher for `root`; dropping the previous one stops it.
pub fn restart_watcher(app: &AppHandle, root: PathBuf) {
    let handle = app.clone();
    let watcher = ShelfWatcher::start(root, move |ids| on_shelf_changed(&handle, ids)).ok();
    if let Ok(mut slot) = app.state::<AppState>().watcher.lock() {
        *slot = watcher;
    }
}

/// Tells the watcher that the app itself is about to change `prefix`.
fn mark_own(state: &State<'_, AppState>, prefix: &str) {
    if let Ok(slot) = state.watcher.lock() {
        if let Some(w) = slot.as_ref() {
            w.mark_own_write(prefix);
        }
    }
}

/// Marks `prefix` again after the work finished (the TTL counts from the last
/// mark, so long-running operations stay covered) and passes `result` through.
fn marked<T>(state: &State<'_, AppState>, prefix: &str, result: Result<T, String>) -> Result<T, String> {
    mark_own(state, prefix);
    result
}

fn book_of(id: &str) -> &str {
    id.split('/').next().unwrap_or(id)
}

fn root_of(state: &State<'_, AppState>) -> Result<PathBuf, String> {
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
    let _ = app.asset_protocol_scope().allow_directory(path, true);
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
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    settings::save(&dir, &Settings { shelf_path: Some(path.clone()) })
        .map_err(|e| e.to_string())?;
    allow_asset_scope(&app, &path);
    *state.root.lock().map_err(|e| e.to_string())? = Some(path.clone());
    restart_watcher(&app, path);
    Ok(())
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
pub async fn create_book(state: State<'_, AppState>, title: String) -> Result<BookSummary, String> {
    let book = s(shelf::ops::create_book(&root_of(&state)?, &title))?;
    mark_own(&state, &book.id);
    Ok(book)
}

#[tauri::command]
pub async fn update_book(
    state: State<'_, AppState>,
    book_id: String,
    title: Option<String>,
    color: Option<String>,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    let result = s(shelf::ops::update_book(
        &root_of(&state)?,
        &book_id,
        title.as_deref(),
        color.as_deref(),
    ));
    mark_own(&state, &book_id);
    let book = result?;
    mark_own(&state, &book.id);
    Ok(book)
}

#[tauri::command]
pub async fn set_cover(
    state: State<'_, AppState>,
    book_id: String,
    src: String,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    marked(&state, &book_id, s(shelf::ops::set_cover(&root_of(&state)?, &book_id, Path::new(&src))))
}

#[tauri::command]
pub async fn remove_cover(
    state: State<'_, AppState>,
    book_id: String,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    marked(&state, &book_id, s(shelf::ops::remove_cover(&root_of(&state)?, &book_id)))
}

#[tauri::command]
pub async fn create_chapter(
    state: State<'_, AppState>,
    book_id: String,
    title: String,
) -> Result<Chapter, String> {
    mark_own(&state, &book_id);
    marked(&state, &book_id, s(shelf::ops::create_chapter(&root_of(&state)?, &book_id, &title)))
}

#[tauri::command]
pub async fn create_page(
    state: State<'_, AppState>,
    chapter_id: String,
    title: String,
    after: Option<String>,
    content: String,
) -> Result<Page, String> {
    mark_own(&state, book_of(&chapter_id));
    marked(
        &state,
        book_of(&chapter_id),
        s(shelf::ops::create_page(
            &root_of(&state)?,
            &chapter_id,
            &title,
            after.as_deref(),
            &content,
        )),
    )
}

#[tauri::command]
pub async fn rename_entry(
    state: State<'_, AppState>,
    id: String,
    title: String,
) -> Result<String, String> {
    mark_own(&state, book_of(&id));
    marked(&state, book_of(&id), s(shelf::ops::rename_entry(&root_of(&state)?, &id, &title)))
}

#[tauri::command]
pub async fn reorder_chapters(
    state: State<'_, AppState>,
    book_id: String,
    ordered: Vec<String>,
) -> Result<Book, String> {
    mark_own(&state, &book_id);
    marked(&state, &book_id, s(shelf::ops::reorder_chapters(&root_of(&state)?, &book_id, &ordered)))
}

#[tauri::command]
pub async fn move_page(
    state: State<'_, AppState>,
    page_id: String,
    target_chapter_id: String,
    index: usize,
) -> Result<Book, String> {
    mark_own(&state, book_of(&page_id));
    marked(&state, book_of(&page_id), s(shelf::ops::move_page(&root_of(&state)?, &page_id, &target_chapter_id, index)))
}

#[tauri::command]
pub async fn delete_entry(state: State<'_, AppState>, id: String) -> Result<(), String> {
    mark_own(&state, book_of(&id));
    marked(&state, book_of(&id), s(shelf::ops::delete_entry(&root_of(&state)?, &id)))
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
    mark_own(&state, &page_id);
    marked(&state, &page_id, s(shelf::ops::write_page(&root_of(&state)?, &page_id, &content)))
}

#[tauri::command]
pub async fn save_image(
    state: State<'_, AppState>,
    book_id: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    mark_own(&state, &book_id);
    marked(&state, &book_id, s(shelf::ops::save_image(&root_of(&state)?, &book_id, &file_name, &bytes)))
}

#[tauri::command]
pub async fn import_pdf(
    state: State<'_, AppState>,
    chapter_id: String,
    src: String,
) -> Result<Page, String> {
    mark_own(&state, book_of(&chapter_id));
    marked(&state, book_of(&chapter_id), s(shelf::ops::import_pdf(&root_of(&state)?, &chapter_id, Path::new(&src))))
}
