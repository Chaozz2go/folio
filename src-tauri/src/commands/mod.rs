//! Tauri commands: thin async wrappers around `shelf` and `settings`.
//!
//! Split by topic into the submodules below; the shared state (`AppState`) and the
//! helpers they all use live here. Every command is re-exported, so `commands::name`
//! keeps working in `lib.rs`.

use crate::search::{self, SearchHit, SearchIndex};
use crate::locks::{self, LockInfo, Me};
use crate::settings::{self, Area};
use crate::shelf::{self, Book, BookSummary, Chapter, Page};
use crate::watcher::ShelfWatcher;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::HeaderMap;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State};

mod akte;
mod areas;
mod backup;
mod books;
mod comments;
mod files;
mod journals;
mod links;
mod page_locks;
mod pages;
mod regale;
mod setup;
mod tasks;
mod team;
mod tray;
#[cfg(test)]
mod tests;

pub use akte::*;
pub use areas::*;
pub use backup::*;
pub use books::*;
pub use comments::*;
pub use files::*;
pub use journals::*;
pub use links::*;
pub use page_locks::*;
pub use pages::*;
pub use regale::*;
pub use setup::*;
pub use tasks::*;
pub use team::*;
pub use tray::*;

pub struct AppState {
    pub root: Mutex<Option<PathBuf>>,
    pub watcher: Mutex<Option<ShelfWatcher>>,
    pub index: Mutex<SearchIndex>,
    /// Which shelf is open: the own one or the team's.
    pub area: Mutex<Area>,
    /// This program start (for edit locks).
    pub me: Mutex<Me>,
    /// When this program last noted a change per page ("Was ist neu?").
    pub noted: Mutex<std::collections::HashMap<String, u64>>,
    /// When this program last logged an edit per page (Protokoll).
    pub logged: Mutex<std::collections::HashMap<String, u64>>,
    /// A backup is being put back: nothing else reads or writes the shelf meanwhile.
    pub restoring: std::sync::atomic::AtomicBool,
    /// An automatic backup is being made (the next check waits for it).
    pub backing_up: std::sync::atomic::AtomicBool,
    /// The setup assistant opens at the start (see [`settings::setup_wanted`]).
    pub show_setup: std::sync::atomic::AtomicBool,
    /// Closing keeps Folio in the notification area (see [`settings::tray_on`]).
    pub tray: std::sync::atomic::AtomicBool,
    /// "Beenden" was chosen: closing really ends Folio.
    pub quitting: std::sync::atomic::AtomicBool,
}

impl Default for AppState {
    fn default() -> Self {
        AppState {
            root: Mutex::default(),
            watcher: Mutex::default(),
            index: Mutex::default(),
            area: Mutex::new(Area::Privat),
            noted: Mutex::default(),
            logged: Mutex::default(),
            restoring: Default::default(),
            backing_up: Default::default(),
            show_setup: Default::default(),
            tray: Default::default(),
            quitting: Default::default(),
            me: Mutex::new(Me {
                session: format!("{}{}", shelf::fsutil::temp_token(), shelf::fsutil::temp_token()),
                user: settings::login_name(),
            }),
        }
    }
}

pub fn me_of(state: &AppState) -> Me {
    state.me.lock().map(|m| m.clone()).unwrap_or_else(|e| e.into_inner().clone())
}

fn area_of(state: &AppState) -> Area {
    state.area.lock().map(|a| *a).unwrap_or(Area::Privat)
}

/// The part of the shelf a structural change renames: a page's chapter (its pages
/// are renumbered), a chapter's book, a book itself.
fn scope(root: &Path, id: &str) -> String {
    match shelf::regal::level(root, id) {
        Some(shelf::regal::Level::Page) => id.rsplit_once('/').map_or(id, |(c, _)| c).to_string(),
        _ => shelf::regal::book_of(root, id).unwrap_or_else(|| id.to_string()),
    }
}

/// "Seite" from "B/01 K/02 Seite.md".
fn title_of(page_id: &str) -> String {
    let name = page_id.rsplit('/').next().unwrap_or(page_id);
    let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
    shelf::names::split_prefix(stem).1.to_string()
}

/// The order number of a page ("B/01 K/03 Seite.md" → 3).
fn page_number(page_id: &str) -> Option<u32> {
    shelf::names::split_prefix(page_id.rsplit('/').next().unwrap_or(page_id)).0
}

/// Whether removing or inserting at `page_id` renumbers `other`: the page itself and
/// every page after it in the same chapter get a new name.
pub(crate) fn renamed_by_change_at(page_id: &str, other: &str) -> bool {
    let chapter = page_id.rsplit_once('/').map_or(page_id, |(c, _)| c);
    if other == page_id {
        return true;
    }
    let in_chapter = other.strip_prefix(chapter).and_then(|r| r.strip_prefix('/')).is_some_and(|name| !name.contains('/'));
    if !in_chapter {
        return false;
    }
    match (page_number(page_id), page_number(other)) {
        (Some(a), Some(b)) => b > a,
        _ => true,
    }
}

/// Like `guard`, but only for the pages a change at `page_id` renames (see above).
fn guard_after(state: &AppState, page_id: &str) -> Result<(), String> {
    let root = root_of(state)?;
    let me = me_of(state);
    match locks::others(&root, &me, locks::shelf_now(&root)).into_iter().find(|l| renamed_by_change_at(page_id, &l.page_id)) {
        Some(l) => Err(format!(
            "{} bearbeitet gerade „{}“. Das geht erst, wenn die Seite fertig ist.",
            l.user,
            title_of(&l.page_id)
        )),
        None => Ok(()),
    }
}

const RESTORING: &str = "Gerade wird eine Sicherung eingespielt. Bitte einen Moment warten.";

/// Notes in the log (Einstellungen → Protokoll) what the user did; edits once in a while.
fn log(state: &AppState, action: &str, target: &str, detail: &str) {
    let Ok(root) = root_of(state) else { return };
    let entry = crate::activity::Entry {
        at: locks::now_ms(),
        user: me_of(state).user,
        action: action.into(),
        target: target.into(),
        detail: detail.into(),
    };
    let computer = crate::changes::computer_name();
    if action == "geändert" {
        if let Ok(mut recent) = state.logged.lock() {
            let _ = crate::activity::record(&root, &computer, &entry, Some(&mut recent));
        }
    } else {
        let _ = crate::activity::record(&root, &computer, &entry, None);
    }
}

/// Notes for "Was ist neu?" that this user changed a page of the team's shelf.
fn note_change(state: &AppState, page_id: &str, kind: &str) {
    log(state, if kind == "neu" { "angelegt" } else { kind }, page_id, "");
    if area_of(state) != Area::Team {
        return;
    }
    let Ok(root) = root_of(state) else { return };
    let user = me_of(state).user;
    if let Ok(mut noted) = state.noted.lock() {
        let _ = crate::changes::record(&root, &user, &crate::changes::computer_name(), page_id, kind, locks::now_ms(), &mut noted);
    }
}

/// Refuses a change while someone else edits a page inside `prefixes`: the change
/// would rename the page under their hands.
fn guard(state: &AppState, prefixes: &[&str]) -> Result<(), String> {
    let root = root_of(state)?;
    match locks::held_inside(&root, prefixes, &me_of(state), locks::shelf_now(&root)) {
        Some(l) => Err(format!(
            "{} bearbeitet gerade „{}“. Das geht erst, wenn die Seite fertig ist.",
            l.user,
            title_of(&l.page_id)
        )),
        None => Ok(()),
    }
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
    // A shared shelf usually lies on a network drive: compare it regularly as well.
    let poll = area_of(&app.state::<AppState>()) == Area::Team;
    let watcher = ShelfWatcher::start_with(root.clone(), move |ids| on_shelf_changed(&handle, ids), poll)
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
    crate::comments::after_renames(&root, &log);
    crate::stamp::after_renames(&root, &log);
    shelf::ops::bookmarks_after_renames(&root, &log);
    shelf::akte::lists_after_renames(&root, &log);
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
    if fresh.rebuild(root).is_ok()
        && let Ok(mut index) = state.index.lock() {
            *index = fresh;
        }
}

/// Tells the watcher that the app itself is about to change `prefix`.
fn mark_own(state: &AppState, prefix: &str) {
    if let Ok(slot) = state.watcher.lock()
        && let Some(w) = slot.as_ref() {
            w.mark_own_write(prefix);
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

/// The book of a book, chapter or page id (books may stand in a Regal folder).
fn book_of(state: &AppState, id: &str) -> String {
    root_of(state)
        .ok()
        .and_then(|root| shelf::regal::book_of(&root, id))
        .unwrap_or_else(|| id.split('/').next().unwrap_or(id).to_string())
}

fn root_of(state: &AppState) -> Result<PathBuf, String> {
    if state.restoring.load(std::sync::atomic::Ordering::SeqCst) {
        return Err(RESTORING.to_string());
    }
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
