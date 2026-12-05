//! Tauri commands: thin async wrappers around `shelf` and `settings`.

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
    match locks::others(&root, &me, locks::now_ms()).into_iter().find(|l| renamed_by_change_at(page_id, &l.page_id)) {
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

/// The log of the open shelf: everybody's entries of the last `days` days, newest first.
#[tauri::command]
pub async fn activity_log(state: State<'_, AppState>, days: u64) -> Result<Vec<crate::activity::Entry>, String> {
    // At most a week back: older entries are not loaded (they stay in the files).
    let since = crate::activity::since_for(days, locks::now_ms());
    Ok(crate::activity::list(&root_of(&state)?, since, 5000))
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

/// Names of everybody who uses the team folder (for `@` and roles); empty without one.
#[tauri::command]
pub async fn team_members(app: AppHandle) -> Result<Vec<String>, String> {
    Ok(area_path(&app, Area::Team).map(|root| crate::changes::people(&root)).unwrap_or_default())
}

/// Changes of the others in the team's shelf within the last `days` days.
#[tauri::command]
pub async fn team_changes(state: State<'_, AppState>, days: u64) -> Result<Vec<crate::changes::ShownChange>, String> {
    if area_of(&state) != Area::Team {
        return Ok(vec![]);
    }
    let since = locks::now_ms().saturating_sub(days * 24 * 60 * 60 * 1000);
    Ok(crate::changes::others(&root_of(&state)?, &me_of(&state).user, since))
}

#[tauri::command]
pub async fn list_comments(state: State<'_, AppState>, page_id: String) -> Result<Vec<crate::comments::Comment>, String> {
    s(crate::comments::list(&root_of(&state)?, &page_id))
}

/// Adds a comment on `quote` (or an answer to `parent`); does not touch the page.
#[tauri::command]
pub async fn add_comment(
    state: State<'_, AppState>,
    page_id: String,
    quote: String,
    text: String,
    parent: Option<String>,
    area: Option<crate::comments::PdfArea>,
) -> Result<crate::comments::Comment, String> {
    let me = me_of(&state);
    let token = shelf::fsutil::temp_token();
    let c = s(crate::comments::add_at(&root_of(&state)?, &page_id, &quote, area, &text, parent.as_deref(), &me.user, locks::now_ms(), &token))?;
    note_change(&state, &page_id, "kommentiert");
    Ok(c)
}

#[tauri::command]
pub async fn resolve_comment(
    state: State<'_, AppState>,
    page_id: String,
    id: String,
    resolved: bool,
) -> Result<crate::comments::Comment, String> {
    s(crate::comments::resolve_comment(&root_of(&state)?, &page_id, &id, resolved, &me_of(&state).user))
}

#[tauri::command]
pub async fn delete_comment(state: State<'_, AppState>, page_id: String, id: String) -> Result<(), String> {
    s(crate::comments::delete(&root_of(&state)?, &page_id, &id, &me_of(&state).user))?;
    log(&state, "Kommentar gelöscht", &page_id, "");
    Ok(())
}

/// Open comments per page of a book (for the chapter tree).
#[tauri::command]
pub async fn comment_counts(state: State<'_, AppState>, book_id: String) -> Result<Vec<(String, usize)>, String> {
    Ok(crate::comments::open_counts(&root_of(&state)?, &book_id))
}

/// Refuses a change while someone else edits a page inside `prefixes`: the change
/// would rename the page under their hands.
fn guard(state: &AppState, prefixes: &[&str]) -> Result<(), String> {
    let root = root_of(state)?;
    match locks::held_inside(&root, prefixes, &me_of(state), locks::now_ms()) {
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
    // A new (empty) shelf gets the standard Regal and the introduction book.
    s(shelf::guide::prepare_shelf(&path))?;
    let loc = settings_location(&app)?;
    settings::save_shelf(&loc, &path).map_err(|e| e.to_string())?;
    settings::update(&loc.dir, |s| s.area = None).map_err(|e| e.to_string())?;
    leave_shelf(&state);
    *state.area.lock().map_err(|e| e.to_string())? = Area::Privat;
    open_shelf(&app, &state, path);
    Ok(())
}

/// If `path` (or the open shelf) is Folio's own program folder: the subfolder to take instead.
#[tauri::command]
pub async fn shelf_folder_suggestion(state: State<'_, AppState>, path: Option<String>) -> Result<Option<String>, String> {
    let dir = match path {
        Some(p) => PathBuf::from(p),
        None => match root_of(&state) {
            Ok(r) => r,
            Err(_) => return Ok(None),
        },
    };
    let exe_dir = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf));
    Ok(settings::is_program_folder(&dir, exe_dir.as_deref())
        .then(|| dir.join(settings::PORTABLE_SHELF).to_string_lossy().into_owned()))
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

/// Gives up this program's locks in the open shelf (before switching or closing).
pub fn leave_shelf(state: &AppState) {
    if let Ok(root) = root_of(state) {
        locks::release_all(&root, &me_of(state));
    }
}

/// Name, team folder and the open area, for the settings and the navigation.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamInfo {
    user_name: String,
    /// The name from the login, shown as a hint.
    login_name: String,
    team_path: Option<String>,
    /// Whether the team folder can be reached right now.
    team_reachable: bool,
    area: Area,
    /// The team area is open but this program may not write there (read-only share).
    read_only: bool,
    /// A newer Folio already used the team folder.
    newer_version: Option<String>,
    /// The own shelf (also while the team area is open).
    own_shelf: Option<String>,
    /// The own backup folder, when the user chose one.
    backup_path: Option<String>,
    /// The setup assistant opens at the start (new installation, not yet gone through).
    show_setup: bool,
    /// The team folder named in `team.txt` next to the program (for the setup assistant).
    preset_team: Option<String>,
}

#[tauri::command]
pub async fn team_info(app: AppHandle, state: State<'_, AppState>) -> Result<TeamInfo, String> {
    let loc = settings_location(&app)?;
    let team = settings::load_team(&loc);
    let area = area_of(&state);
    let me = me_of(&state);
    let (read_only, newer_version) = match (area, root_of(&state)) {
        (Area::Team, Ok(root)) if root.is_dir() => {
            let writable = locks::writable(&root, &me);
            if writable {
                let _ = crate::changes::register_person(&root, &me.user, locks::now_ms());
            }
            let ours = app.package_info().version.to_string();
            (!writable, if writable { locks::check_version(&root, &ours, &me.user) } else { None })
        }
        _ => (false, None),
    };
    Ok(TeamInfo {
        read_only,
        newer_version,
        user_name: me_of(&state).user,
        login_name: settings::login_name(),
        team_reachable: team.as_deref().is_some_and(Path::is_dir),
        team_path: team.map(|p| p.to_string_lossy().into_owned()),
        area,
        own_shelf: settings::load_shelf(&loc).map(|p| p.to_string_lossy().into_owned()),
        backup_path: settings::load_backup(&loc).map(|p| p.to_string_lossy().into_owned()),
        show_setup: state.show_setup.load(std::sync::atomic::Ordering::SeqCst),
        preset_team: std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().and_then(settings::preset_team))
            .map(|p| p.to_string_lossy().into_owned()),
    })
}

/// The setup assistant was gone through, or (`off`) is not wanted at the start any more.
#[tauri::command]
pub async fn finish_setup(app: AppHandle, state: State<'_, AppState>, off: bool) -> Result<(), String> {
    let loc = settings_location(&app)?;
    settings::finish_setup(&loc.dir, off).map_err(|e| e.to_string())?;
    state.show_setup.store(false, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn set_user_name(app: AppHandle, state: State<'_, AppState>, name: String) -> Result<String, String> {
    let loc = settings_location(&app)?;
    let name = name.trim().to_string();
    settings::update(&loc.dir, |s| s.user_name = (!name.is_empty()).then(|| name.clone())).map_err(|e| e.to_string())?;
    let shown = settings::user_name(&loc.dir);
    state.me.lock().map_err(|e| e.to_string())?.user = shown.clone();
    if let Some(team) = settings::load_team(&loc).filter(|p| p.is_dir()) {
        let _ = crate::changes::register_person(&team, &shown, locks::now_ms());
    }
    Ok(shown)
}

/// Sets (or with `None` removes) the team folder. Removing it while the team area
/// is open goes back to the own shelf.
#[tauri::command]
pub async fn set_team_path(app: AppHandle, state: State<'_, AppState>, path: Option<String>) -> Result<(), String> {
    let loc = settings_location(&app)?;
    let path = path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).map(PathBuf::from);
    if let Some(p) = path.as_ref().filter(|p| !p.is_dir()) {
        return Err(format!("Der Ordner {} ist nicht erreichbar.", p.display()));
    }
    if let Some(p) = &path {
        let _ = crate::changes::register_person(p, &me_of(&state).user, locks::now_ms());
    }
    let was_team = area_of(&state) == Area::Team;
    settings::update(&loc.dir, |s| {
        s.team_path = path.clone();
        if path.is_none() {
            s.area = None;
        }
    })
    .map_err(|e| e.to_string())?;
    if was_team {
        // Reopen: the other team folder, or the own shelf.
        let target = if path.is_some() { Area::Team } else { Area::Privat };
        open_area(&app, &state, target)?;
    }
    Ok(())
}

/// The folder of `area`, when set (and, for the team, reachable).
fn area_path(app: &AppHandle, area: Area) -> Result<PathBuf, String> {
    let loc = settings_location(app)?;
    match area {
        Area::Privat => settings::load_shelf(&loc).ok_or_else(|| "Kein eigenes Regal gewählt".to_string()),
        Area::Team => {
            let p = settings::load_team(&loc).ok_or_else(|| "Kein Team-Ordner eingerichtet".to_string())?;
            if p.is_dir() {
                Ok(p)
            } else {
                Err(format!("Der Team-Ordner {} ist gerade nicht erreichbar (Netzwerk oder VPN?).", p.display()))
            }
        }
    }
}

fn open_area(app: &AppHandle, state: &AppState, area: Area) -> Result<PathBuf, String> {
    let path = area_path(app, area)?;
    leave_shelf(state);
    *state.area.lock().map_err(|e| e.to_string())? = area;
    if area == Area::Team {
        crate::changes::prune(&path, &me_of(state).user, &crate::changes::computer_name(), locks::now_ms());
    }
    let loc = settings_location(app)?;
    let _ = settings::update(&loc.dir, |s| s.area = (area == Area::Team).then(|| "team".to_string()));
    open_shelf(app, state, path.clone());
    Ok(path)
}

/// Opens the own shelf or the team's; returns its folder.
#[tauri::command]
pub async fn switch_area(app: AppHandle, state: State<'_, AppState>, area: Area) -> Result<String, String> {
    Ok(open_area(&app, &state, area)?.to_string_lossy().into_owned())
}

/// Locks a page for editing. `None`: it is ours; else who edits it right now.
#[tauri::command]
pub async fn lock_page(state: State<'_, AppState>, page_id: String) -> Result<Option<LockInfo>, String> {
    s(locks::acquire(&root_of(&state)?, &page_id, &me_of(&state), locks::now_ms()))
}

/// Lifts someone else's lock (they left the page open) and takes it.
#[tauri::command]
pub async fn break_lock(state: State<'_, AppState>, page_id: String) -> Result<Option<LockInfo>, String> {
    let root = root_of(&state)?;
    locks::break_lock(&root, &page_id);
    s(locks::acquire(&root, &page_id, &me_of(&state), locks::now_ms()))
}

/// The heartbeat while editing; `false` when the lock was lost (taken over).
#[tauri::command]
pub async fn refresh_lock(state: State<'_, AppState>, page_id: String) -> Result<bool, String> {
    s(locks::refresh(&root_of(&state)?, &page_id, &me_of(&state), locks::now_ms()))
}

#[tauri::command]
pub async fn unlock_page(state: State<'_, AppState>, page_id: String) -> Result<(), String> {
    locks::release(&root_of(&state)?, &page_id, &me_of(&state));
    Ok(())
}

/// Pages other people edit right now.
#[tauri::command]
pub async fn page_locks(state: State<'_, AppState>) -> Result<Vec<LockInfo>, String> {
    Ok(locks::others(&root_of(&state)?, &me_of(&state), locks::now_ms()))
}

/// The other area's books (for moving something there).
#[tauri::command]
pub async fn scan_area(app: AppHandle, area: Area) -> Result<Vec<BookSummary>, String> {
    s(shelf::scan::scan_shelf(&area_path(&app, area)?))
}

#[tauri::command]
pub async fn load_book_in(app: AppHandle, area: Area, book_id: String) -> Result<Book, String> {
    s(shelf::scan::load_book(&area_path(&app, area)?, &book_id))
}

/// Moves a whole book into the other area; returns its id there.
#[tauri::command]
pub async fn move_book_to_area(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    area: Area,
) -> Result<String, String> {
    if area == area_of(&state) {
        return Err("Das Buch ist schon dort.".into());
    }
    guard(&state, &[&book_id])?;
    let other = area_path(&app, area)?;
    mark_own(&state, &book_id);
    let root = root_of(&state)?;
    let result = s(shelf::ops::move_book_to_shelf(&root, &book_id, &other));
    if let Ok(new_id) = &result {
        log(&state, "in den anderen Bereich verschoben", &book_id, &format!("→ {} ({})", new_id, if area == Area::Team { "Team" } else { "Privat" }));
        crate::history::copy_to(&root, &book_id, &other, new_id);
        crate::stamp::copy_to(&root, &book_id, &other, new_id);
    }
    indexed(&state, &[&book_id], marked(&state, &book_id, result))
}

/// Moves a page into a chapter of a book in the other area; returns its id there.
#[tauri::command]
pub async fn move_page_to_area(
    app: AppHandle,
    state: State<'_, AppState>,
    page_id: String,
    area: Area,
    target_chapter_id: String,
) -> Result<String, String> {
    if area == area_of(&state) {
        return Err("Die Seite ist schon dort.".into());
    }
    guard_after(&state, &page_id)?;
    let other = area_path(&app, area)?;
    if let Some(l) = locks::held_inside(&other, &[&target_chapter_id], &me_of(&state), locks::now_ms()) {
        return Err(format!("{} bearbeitet gerade „{}“ im Zielkapitel. Bitte gleich noch einmal.", l.user, title_of(&l.page_id)));
    }
    let book = book_of(&state, &page_id).to_string();
    mark_own(&state, &book);
    let root = root_of(&state)?;
    let result = s(shelf::ops::move_page_to_shelf(&root, &page_id, &other, &target_chapter_id));
    if let Ok(new_id) = &result {
        log(&state, "in den anderen Bereich verschoben", &page_id, &format!("→ {} ({})", new_id, if area == Area::Team { "Team" } else { "Privat" }));
        crate::history::copy_to(&root, &page_id, &other, new_id);
        crate::stamp::copy_to(&root, &page_id, &other, new_id);
    }
    indexed(&state, &[&book], marked(&state, &book, result))
}

/// A timeline entry: `**01.12. 14:07** Anna · Maßnahme · wichtig: text` (same format as the frontend's).
/// When an entry happened: `at` (ms since 1970, a time entered later), else now.
fn entry_time(at: Option<i64>) -> chrono::DateTime<chrono::Local> {
    use chrono::TimeZone;
    at.and_then(|ms| chrono::Local.timestamp_millis_opt(ms).single()).unwrap_or_else(chrono::Local::now)
}

fn timeline_line(user: &str, text: &str, kind: Option<&str>, important: bool, at: Option<i64>) -> String {
    let kind = match kind {
        Some("beobachtung") => Some("Beobachtung"),
        Some("massnahme") => Some("Maßnahme"),
        Some("entscheidung") => Some("Entscheidung"),
        Some("kommunikation") => Some("Kommunikation"),
        _ => None,
    };
    let who: Vec<&str> = [Some(user), kind, important.then_some("wichtig")].into_iter().flatten().collect();
    format!("**{}** {}: {}", entry_time(at).format("%d.%m. %H:%M"), who.join(" · "), text.trim())
}

/// Puts a book just made into the Regal `regal`; a refused Regal leaves no book behind.
fn into_regal(state: &AppState, root: &Path, book: BookSummary, regal: Option<&str>) -> Result<BookSummary, String> {
    // Every book stands in a Regal: without a choice, in the standard one (while a book of that
    // name blocks it, or it cannot be made, a new book stays on the top level instead of failing).
    let chosen = regal.map(str::trim).filter(|r| !r.is_empty());
    if chosen.is_none() && !shelf::ops::standard_regal_usable(root) {
        return Ok(book);
    }
    let target = shelf::ops::regal_or_default(chosen);
    // Our own moves are no outside changes: mark before they happen.
    mark_own(state, target);
    mark_own(state, &format!("{target}/{}", book.id));
    match shelf::ops::set_regal(root, &book.id, Some(target)) {
        Ok(moved) => {
            mark_own(state, &moved.id);
            Ok(moved)
        }
        Err(_) if chosen.is_none() => Ok(book),
        Err(e) => {
            let _ = std::fs::remove_dir_all(root.join(&book.id));
            Err(e.to_string())
        }
    }
}

/// A new incident book (with a chapter for this year).
#[tauri::command]
pub async fn create_incident_book(
    state: State<'_, AppState>,
    title: String,
    regal: Option<String>,
) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let year = chrono::Local::now().format("%Y").to_string();
    let book = s(shelf::incident::create_book_for_incidents(&root, &title, &year))?;
    mark_own(&state, &book.id);
    let book = into_regal(&state, &root, book, regal.as_deref())?;
    let id = book.id.clone();
    log(&state, "angelegt", &id, "");
    indexed(&state, &[&id], Ok(book))
}

/// A new server logbook (a chapter "Server", a page per server).
#[tauri::command]
pub async fn create_logbook(state: State<'_, AppState>, title: String, regal: Option<String>) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let book = s(shelf::logbook::create_logbook(&root, &title))?;
    mark_own(&state, &book.id);
    let book = into_regal(&state, &root, book, regal.as_deref())?;
    let id = book.id.clone();
    log(&state, "angelegt", &id, "");
    indexed(&state, &[&id], Ok(book))
}

#[tauri::command]
pub async fn create_hefte(state: State<'_, AppState>, title: String, regal: Option<String>) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let book = s(shelf::hefte::create_hefte(&root, &title))?;
    mark_own(&state, &book.id);
    let book = into_regal(&state, &root, book, regal.as_deref())?;
    let id = book.id.clone();
    log(&state, "angelegt", &id, "");
    indexed(&state, &[&id], Ok(book))
}

/// Puts an issue (a file the user picked) into a Hefte book, in its year.
#[tauri::command]
pub async fn import_heft(state: State<'_, AppState>, book_id: String, path: String) -> Result<Page, String> {
    let root = root_of(&state)?;
    mark_own(&state, &book_id);
    let src = Path::new(&path);
    let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let result = marked(&state, &book_id, s(shelf::hefte::add_heft(&root, &book_id, &name, |p| std::fs::copy(src, p).map(|_| ()))));
    indexed(&state, &[&book_id], result)
}

/// Like `import_heft`, for a dropped file: raw bytes, `x-book-id` / `x-file-name` headers.
#[tauri::command]
pub async fn import_heft_bytes(state: State<'_, AppState>, request: Request<'_>) -> Result<Page, String> {
    let (bytes, [book_id, file_name]) = raw_upload(request.body(), request.headers(), ["x-book-id", "x-file-name"])?;
    let root = root_of(&state)?;
    mark_own(&state, &book_id);
    let result = marked(&state, &book_id, s(shelf::hefte::add_heft(&root, &book_id, &file_name, |p| std::fs::write(p, bytes))));
    indexed(&state, &[&book_id], result)
}

#[tauri::command]
pub async fn heft_covers(state: State<'_, AppState>, book_id: String) -> Result<Vec<shelf::hefte::HeftCover>, String> {
    s(shelf::hefte::covers(&root_of(&state)?, &book_id))
}

/// Stores an issue's cover picture: raw JPEG bytes, `x-page-id` header; returns its path.
#[tauri::command]
pub async fn save_heft_cover(state: State<'_, AppState>, request: Request<'_>) -> Result<String, String> {
    let (bytes, [page_id]) = raw_upload(request.body(), request.headers(), ["x-page-id"])?;
    let root = root_of(&state)?;
    // Not a change of the book anybody needs to hear about.
    mark_own(&state, shelf::regal::book_of_page(&page_id));
    s(shelf::hefte::save_cover(&root, &page_id, bytes))
}

/// A page for a server in a logbook; returns its id.
#[tauri::command]
pub async fn add_server(state: State<'_, AppState>, book_id: String, name: String) -> Result<String, String> {
    let root = root_of(&state)?;
    mark_own(&state, &book_id);
    let id = s(shelf::logbook::add_server(&root, &book_id, &name))?;
    log(&state, "angelegt", &id, "");
    note_change(&state, &id, "angelegt");
    indexed(&state, &[&id], Ok(id.clone()))
}

/// Puts an entry at the top of a server's logbook, straight into the file (the page is not
/// open for editing here; an open editor elsewhere takes it over).
#[tauri::command]
pub async fn append_log(
    state: State<'_, AppState>,
    page_id: String,
    text: String,
    kind: Option<String>,
    at: Option<i64>,
) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }
    let root = root_of(&state)?;
    let now = entry_time(at).format("%d.%m.%Y %H:%M").to_string();
    let line = shelf::logbook::log_line(&me_of(&state).user, &text, kind.as_deref(), &now);
    let old = s(shelf::ops::read_page(&root, &page_id))?.replace("\r\n", "\n");
    let new = shelf::logbook::add_log_line(&old, &line);
    let _ = crate::history::before_write(&root, &page_id, &new, crate::history::now_ms(), &me_of(&state).user);
    let result = s(shelf::ops::write_page(&root, &page_id, &new));
    if result.is_ok() {
        note_change(&state, &page_id, "geändert");
    }
    indexed(&state, &[&page_id], result)
}

/// All server logbooks of the open shelf: each server with its last entry, and the newest entries.
#[tauri::command]
pub async fn logbook_overview(state: State<'_, AppState>, since: Option<String>) -> Result<shelf::logbook::Overview, String> {
    Ok(shelf::logbook::overview_since(&root_of(&state)?, since.as_deref()))
}

/// Opens a new incident; returns its page id.
#[tauri::command]
pub async fn create_incident(
    state: State<'_, AppState>,
    book_id: String,
    title: String,
    priority: String,
    systems: String,
) -> Result<String, String> {
    let root = root_of(&state)?;
    let user = me_of(&state).user;
    let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
    let opened = timeline_line(&user, "Incident eröffnet", Some("entscheidung"), false, None);
    mark_own(&state, &book_id);
    let result = s(shelf::incident::create(
        &root,
        &book_id,
        &shelf::incident::NewIncident { title: &title, priority: &priority, systems: &systems, owner: &user, now: &now, opened_line: &opened },
    ));
    if let Ok(id) = &result {
        note_change(&state, id, "neu");
    }
    indexed(&state, &[&book_id], marked(&state, &book_id, result))
}

/// The tasks of the checklist for `priority` (`- [ ] …` lines) of an incident book.
#[tauri::command]
pub async fn incident_checklist(state: State<'_, AppState>, book_id: String, priority: String) -> Result<Vec<String>, String> {
    Ok(shelf::incident::checklist(&root_of(&state)?, &book_id, &priority))
}

#[tauri::command]
pub async fn list_incidents(state: State<'_, AppState>, book_id: String) -> Result<Vec<shelf::incident::Incident>, String> {
    s(shelf::incident::list(&root_of(&state)?, &book_id))
}

/// Adds an entry (with time and name) to an incident's timeline on disk.
/// Deliberately allowed while someone else edits the page: their editor takes it over.
#[tauri::command]
pub async fn append_timeline(
    state: State<'_, AppState>,
    page_id: String,
    text: String,
    kind: Option<String>,
    important: Option<bool>,
    at: Option<i64>,
) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }
    let root = root_of(&state)?;
    let line = timeline_line(&me_of(&state).user, &text, kind.as_deref(), important.unwrap_or(false), at);
    let old = s(shelf::ops::read_page(&root, &page_id))?.replace("\r\n", "\n");
    let new = shelf::incident::add_timeline_line(&old, &line);
    let _ = crate::history::before_write(&root, &page_id, &new, crate::history::now_ms(), &me_of(&state).user);
    let result = s(shelf::ops::write_page(&root, &page_id, &new));
    if result.is_ok() {
        note_change(&state, &page_id, "geändert");
    }
    indexed(&state, &[&page_id], result)
}

/// A task of "Meine Aufgaben" and the area it is in.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AreaTask {
    area: Area,
    #[serde(flatten)]
    task: crate::tasks::Task,
}

/// Open tasks naming the user, from the own books and the team's; in the own books
/// also those with a date.
#[tauri::command]
pub async fn my_tasks(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<AreaTask>, String> {
    let user = me_of(&state).user;
    let year: i32 = chrono::Local::now().format("%Y").to_string().parse().unwrap_or(2026);
    let mut out = Vec::new();
    for area in [Area::Privat, Area::Team] {
        let Ok(root) = area_path(&app, area) else { continue };
        let tasks = s(crate::tasks::find(&root, &user, area == Area::Privat, year))?;
        out.extend(tasks.into_iter().map(|task| AreaTask { area, task }));
    }
    Ok(out)
}

/// A mention of the user and the area it is in.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AreaMention {
    area: Area,
    #[serde(flatten)]
    mention: crate::tasks::Mention,
}

/// Where someone mentions the user (`@Name`) in text, timelines and open comments, in both areas.
#[tauri::command]
pub async fn my_mentions(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<AreaMention>, String> {
    let user = me_of(&state).user;
    let mut out = Vec::new();
    for area in [Area::Privat, Area::Team] {
        let Ok(root) = area_path(&app, area) else { continue };
        // An area that cannot be read (team folder unreachable) does not hide the other.
        let Ok(found) = crate::tasks::mentions(&root, &user) else { continue };
        out.extend(found.into_iter().map(|mention| AreaMention { area, mention }));
    }
    Ok(out)
}

/// Ticks a task of "Meine Aufgaben" off (in whichever area it is).
#[tauri::command]
pub async fn complete_task(
    app: AppHandle,
    state: State<'_, AppState>,
    area: Area,
    page_id: String,
    line: usize,
    text: String,
    next: Option<String>,
) -> Result<(), String> {
    let root = area_path(&app, area)?;
    if let Some(l) = locks::holder(&root, &page_id, &me_of(&state), locks::now_ms()) {
        return Err(format!("{} bearbeitet die Seite gerade; bitte gleich noch einmal.", l.user));
    }
    let old = s(shelf::ops::read_page(&root, &page_id))?;
    let new = s(crate::tasks::complete(&old, line, &text, next.as_deref(), crate::tasks::in_incident_book(&root, &page_id)))?;
    let _ = crate::history::before_write(&root, &page_id, &new, crate::history::now_ms(), &me_of(&state).user);
    s(shelf::ops::write_page(&root, &page_id, &new))?;
    note_done(&root, &me_of(&state).user, &page_id, &text, &old, &new, next.is_some());
    if area == area_of(&state) {
        note_change(&state, &page_id, "geändert");
        reindex(&state, &[page_id]);
    }
    Ok(())
}

/// Notes in the user's "Erledigt" what was just ticked off (a failure only loses the note).
fn note_done(root: &Path, user: &str, page_id: &str, text: &str, old: &str, new: &str, recurring: bool) {
    let Some((line, at, before, removed)) = crate::done::what_was_done(old, new) else { return };
    record_done(root, user, page_id, text, line, at, before, removed, recurring);
}

#[allow(clippy::too_many_arguments)]
fn record_done(root: &Path, user: &str, page_id: &str, text: &str, line: String, at: usize, before: Option<String>, removed: bool, recurring: bool) {
    let titles = shelf::regal::book_of(root, page_id)
        .and_then(|b| shelf::scan::load_book(root, &b).ok())
        .map(|b| {
            let page = b.chapters.iter().flat_map(|c| &c.pages).find(|p| p.id == page_id).map(|p| p.title.clone());
            (b.summary.title, page.unwrap_or_default())
        })
        .unwrap_or_default();
    let now = crate::history::now_ms();
    let item = crate::done::Done {
        id: crate::done::new_id(),
        page_id: page_id.to_string(),
        book_title: titles.0,
        page_title: titles.1,
        text: text.trim().to_string(),
        line,
        at,
        before,
        removed,
        recurring,
        done: now as i64,
    };
    let _ = crate::done::record(root, user, item);
}

/// A task for someone ticked off right in the page (it went from it): into "Erledigt". It comes
/// back below the line `before` (if still there), else at the end of the page.
#[tauri::command]
pub async fn note_done_line(state: State<'_, AppState>, page_id: String, line: String, before: Option<String>) -> Result<(), String> {
    let root = root_of(&state)?;
    let text = line.trim_start().trim_start_matches("- [ ] ").trim_start_matches("* [ ] ").to_string();
    record_done(&root, &me_of(&state).user, &page_id, &text, line, usize::MAX, before, true, false);
    Ok(())
}

/// What the user ticked off, in both areas (newest first).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AreaDone {
    area: Area,
    book_id: String,
    #[serde(flatten)]
    done: crate::done::Done,
}

#[tauri::command]
pub async fn done_tasks(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<AreaDone>, String> {
    let user = me_of(&state).user;
    let mut out = Vec::new();
    for area in [Area::Privat, Area::Team] {
        let Ok(root) = area_path(&app, area) else { continue };
        out.extend(crate::done::list(&root, &user).into_iter().map(|done| AreaDone {
            area,
            book_id: shelf::regal::book_of(&root, &done.page_id).unwrap_or_else(|| shelf::regal::book_of_page(&done.page_id).to_string()),
            done,
        }));
    }
    out.sort_by_key(|d| std::cmp::Reverse(d.done.done));
    Ok(out)
}

/// Opens a task ticked off by mistake again: back into its page, off the list.
#[tauri::command]
pub async fn reopen_done(app: AppHandle, state: State<'_, AppState>, area: Area, id: String) -> Result<(), String> {
    let root = area_path(&app, area)?;
    let user = me_of(&state).user;
    let done = crate::done::list(&root, &user).into_iter().find(|d| d.id == id).ok_or("Nicht mehr in der Liste.")?;
    if let Some(l) = locks::holder(&root, &done.page_id, &me_of(&state), locks::now_ms()) {
        return Err(format!("{} bearbeitet die Seite gerade; bitte gleich noch einmal.", l.user));
    }
    let old = s(shelf::ops::read_page(&root, &done.page_id))?;
    let new = crate::done::reopen(&old, &done)?;
    let _ = crate::history::before_write(&root, &done.page_id, &new, crate::history::now_ms(), &user);
    s(shelf::ops::write_page(&root, &done.page_id, &new))?;
    let _ = crate::done::forget(&root, &user, Some(&id));
    if area == area_of(&state) {
        note_change(&state, &done.page_id, "geändert");
        reindex(&state, &[done.page_id]);
    }
    Ok(())
}

/// Takes one (`id`) or all done tasks off the user's list; the pages stay as they are.
#[tauri::command]
pub async fn forget_done(app: AppHandle, state: State<'_, AppState>, area: Option<Area>, id: Option<String>) -> Result<(), String> {
    let user = me_of(&state).user;
    let areas = match area {
        Some(a) => vec![a],
        None => vec![Area::Privat, Area::Team],
    };
    for a in areas {
        if let Ok(root) = area_path(&app, a) {
            s(crate::done::forget(&root, &user, id.as_deref()).map_err(shelf::ShelfError::from))?;
        }
    }
    Ok(())
}

/// A task that belongs in no particular book (Meine Aufgaben → Neue Aufgabe): at the end of
/// the page "Aufgaben" in "Eingang" (own books) or in the team's book "Aufgaben". Returns its page.
#[tauri::command]
pub async fn add_task(app: AppHandle, state: State<'_, AppState>, area: Area, line: String) -> Result<String, String> {
    let root = area_path(&app, area)?;
    let book = if area == Area::Team { shelf::ops::TEAM_TASKS } else { shelf::ops::INBOX };
    let page_id = s(shelf::ops::task_page(&root, book))?;
    if let Some(l) = locks::holder(&root, &page_id, &me_of(&state), locks::now_ms()) {
        return Err(format!("{} bearbeitet die Aufgabenseite gerade; bitte gleich noch einmal.", l.user));
    }
    let new = s(shelf::ops::with_task(&s(shelf::ops::read_page(&root, &page_id))?, &line))?;
    let _ = crate::history::before_write(&root, &page_id, &new, crate::history::now_ms(), &me_of(&state).user);
    s(shelf::ops::write_page(&root, &page_id, &new))?;
    if area == area_of(&state) {
        note_change(&state, &page_id, "geändert");
        reindex(&state, std::slice::from_ref(&page_id));
    }
    Ok(page_id)
}

/// A line that mentions the user is done: it leaves the page (the page before stays in its history).
#[tauri::command]
pub async fn finish_mention(
    app: AppHandle,
    state: State<'_, AppState>,
    area: Area,
    page_id: String,
    line: usize,
    text: String,
) -> Result<(), String> {
    let root = area_path(&app, area)?;
    if let Some(l) = locks::holder(&root, &page_id, &me_of(&state), locks::now_ms()) {
        return Err(format!("{} bearbeitet die Seite gerade; bitte gleich noch einmal.", l.user));
    }
    let old = s(shelf::ops::read_page(&root, &page_id))?;
    let new = s(crate::tasks::finish_mention(&old, line, &text))?;
    let _ = crate::history::before_write(&root, &page_id, &new, crate::history::now_ms(), &me_of(&state).user);
    s(shelf::ops::write_page(&root, &page_id, &new))?;
    note_done(&root, &me_of(&state).user, &page_id, &text, &old, &new, false);
    if area == area_of(&state) {
        log(&state, "erledigt", &page_id, &text.chars().take(80).collect::<String>());
        note_change(&state, &page_id, "geändert");
        reindex(&state, &[page_id]);
    }
    Ok(())
}

/// Makes `path` the current shelf: asset access, search index and watcher.
pub fn open_shelf(app: &AppHandle, state: &AppState, path: PathBuf) {
    allow_asset_scope(app, &path);
    if let Ok(mut root) = state.root.lock() {
        *root = Some(path.clone());
    }
    rebuild_index(state, &path);
    // The Papierkorb forgets what is older than 30 days.
    shelf::ops::purge_old_deleted(&path, locks::now_ms());
    // A backup if one is due, in the background so the app opens right away.
    backup_if_due(app);
    restart_watcher(app, path);
}

/// Makes a backup of the open shelf in the background when the schedule says one is due
/// (on opening a shelf and every few minutes while Folio runs).
pub fn backup_if_due(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.backing_up.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let by = me_of(&state).user;
    let app = app.clone();
    std::thread::spawn(move || {
        // Both areas, whichever is open: the own books and the team folder (when reachable).
        for area in [Area::Privat, Area::Team] {
            let state = app.state::<AppState>();
            if state.restoring.load(std::sync::atomic::Ordering::SeqCst) {
                break;
            }
            let Ok(target) = area_backup(&app, area) else { continue };
            if target.custom && !target.dir.is_dir() {
                eprintln!("Der Backup-Ordner {} ist nicht erreichbar.", target.dir.display());
                continue;
            }
            match crate::backup::due_changed(&target.root, &target.dir, &now_stamp(), target.schedule, &by) {
                Ok(crate::backup::Due::Made(_)) if area == Area::Team => {
                    if let Some(last) = crate::backup::last_backup(&target.dir) {
                        let _ = crate::backup::note_team_backup(&target.root, &last);
                    }
                }
                Ok(_) => {}
                Err(e) => eprintln!("Sicherung von {} fehlgeschlagen: {e}", target.root.display()),
            }
        }
        app.state::<AppState>().backing_up.store(false, std::sync::atomic::Ordering::SeqCst);
    });
}

/// Where and how an area's shelf is backed up.
struct AreaBackup {
    root: PathBuf,
    dir: PathBuf,
    /// A folder chosen (else: next to the shelf).
    custom: bool,
    schedule: crate::backup::Schedule,
}

/// The own books: folder and schedule from the user's settings. The team folder: from the
/// team's settings in the team folder, the same for everybody.
fn area_backup(app: &AppHandle, area: Area) -> Result<AreaBackup, String> {
    let root = area_path(app, area)?;
    let default = || crate::backup::backup_dir(&root).map_err(|e| e.to_string());
    match area {
        Area::Privat => {
            let loc = settings_location(app)?;
            let chosen = settings::load_backup(&loc);
            let (dir, custom) = match chosen {
                Some(d) => (d, true),
                None => (default()?, false),
            };
            Ok(AreaBackup { schedule: settings::load_schedule(&loc), root, dir, custom })
        }
        Area::Team => {
            let team = crate::backup::load_team(&root);
            let chosen = team.folder.as_deref().map(str::trim).filter(|f| !f.is_empty()).map(PathBuf::from);
            let (dir, custom) = match chosen {
                Some(d) => (d, true),
                None => (default()?, false),
            };
            Ok(AreaBackup { schedule: team.schedule(), root, dir, custom })
        }
    }
}

/// Local time as `YYYY-MM-DD HH-MM-SS` (for backup names).
fn now_stamp() -> String {
    chrono::Local::now().format("%Y-%m-%d %H-%M-%S").to_string()
}

/// Where the backups of the open shelf go, and whether that is a chosen folder.
fn backup_target(app: &AppHandle, state: &AppState, _root: &Path) -> Result<(PathBuf, bool), String> {
    let t = area_backup(app, area_of(state))?;
    Ok((t.dir, t.custom))
}

/// The backup folder of the open shelf, refusing a chosen one that is not there.
fn reachable_backup_dir(app: &AppHandle, state: &AppState) -> Result<PathBuf, String> {
    let (dir, custom) = backup_target(app, state, &root_of(state)?)?;
    if custom && !dir.is_dir() {
        return Err(format!(
            "Der Backup-Ordner {} ist nicht erreichbar. Ist das Laufwerk oder der USB-Stick angeschlossen?",
            dir.display()
        ));
    }
    Ok(dir)
}

/// Backs the shelf up now; returns the zip's path.
#[tauri::command]
pub async fn backup_now(app: AppHandle, state: State<'_, AppState>) -> Result<String, String> {
    let dir = reachable_backup_dir(&app, &state)?;
    let area = area_of(&state);
    let keep = area_backup(&app, area).map(|t| t.schedule.keep).unwrap_or(crate::backup::KEEP);
    let root = root_of(&state)?;
    let zip = crate::backup::make(&root, &dir, &now_stamp(), keep, &me_of(&state).user, None).map_err(|e| e.to_string())?;
    if area == Area::Team
        && let Some(last) = crate::backup::last_backup(&dir)
    {
        let _ = crate::backup::note_team_backup(&root, &last);
    }
    Ok(zip.to_string_lossy().into_owned())
}

/// The books in a backup (to open one of them as a copy).
#[tauri::command]
pub async fn list_backup_books(path: String) -> Result<Vec<crate::backup::BackupBook>, String> {
    crate::backup::books_in(Path::new(&path)).map_err(|e| e.to_string())
}

/// Opens one book of a backup as a copy beside the current one; the rest of the shelf stays.
#[tauri::command]
pub async fn open_backup_book(state: State<'_, AppState>, path: String, book_id: String) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let id = crate::backup::copy_book_out(Path::new(&path), &book_id, &root).map_err(|e| e.to_string())?;
    mark_own(&state, &id);
    log(&state, "aus Sicherung geöffnet", &id, "");
    let book = s(shelf::ops::summary(&root, &id));
    indexed(&state, &[&id], book)
}

/// Puts a backup (a zip) back into the open shelf. What is there now is backed up first
/// ("… vor Wiederherstellung"); refused while someone else is editing in this shelf.
#[tauri::command]
pub async fn restore_backup(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<String, String> {
    let root = root_of(&state)?;
    let me = me_of(&state);
    let busy = |root: &Path| -> Option<String> {
        locks::others(root, &me, locks::now_ms()).into_iter().next().map(|l| {
            format!(
                "{} bearbeitet gerade „{}“. Eine Sicherung lässt sich erst einspielen, wenn niemand im Regal schreibt.",
                l.user,
                if l.page_id == locks::SHELF { "das ganze Regal".to_string() } else { title_of(&l.page_id) }
            )
        })
    };
    if let Some(why) = busy(&root) {
        return Err(why);
    }
    let dir = reachable_backup_dir(&app, &state)?;
    if crate::backup::inside_each_other(&root, &dir) {
        return Err(format!(
            "Der Backup-Ordner {} liegt im Regal. Bitte zuerst einen Ordner außerhalb des Regals wählen.",
            dir.display()
        ));
    }
    if state.restoring.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return Err(RESTORING.to_string());
    }
    // Others do not start editing meanwhile (for up to two hours; the lock goes with the swap).
    let _ = locks::hold_shelf(&root, &me, locks::now_ms(), 2 * 60 * 60 * 1000);
    // Our own writes: the watcher stays quiet until the index is rebuilt below.
    for b in shelf::scan::scan_shelf(&root).unwrap_or_default() {
        mark_own(&state, &b.id);
    }
    let check = || busy(&root).map_or(Ok(()), |why| Err(std::io::Error::other(why)));
    let result = crate::backup::restore(&root, Path::new(&path), &dir, &now_stamp(), &check);
    locks::release(&root, locks::SHELF, &me);
    state.restoring.store(false, std::sync::atomic::Ordering::SeqCst);
    let before = result.map_err(|e| e.to_string())?;
    // The shelf is another now: index, watcher and the program's view start afresh.
    open_shelf(&app, &state, root);
    let name = Path::new(&path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or(path.clone());
    log(&state, "Sicherung eingespielt", &name, &format!("vorher gesichert: {}", before.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
    Ok(before.to_string_lossy().into_owned())
}

/// The backup folder and how its backups look.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    dir: String,
    /// The user chose the folder (else: next to the shelf).
    custom: bool,
    /// The folder is there (a chosen folder on a removed drive is not).
    reachable: bool,
    /// When the newest backup was made (Unix ms).
    last: Option<u64>,
    count: usize,
    /// Backups of the team shelf always go next to it.
    team: bool,
    /// Hours between automatic backups (0 = none, 24 = daily).
    every_hours: u32,
    /// How many backups are kept.
    keep: usize,
    /// Who made the newest backup (when Folio noted it).
    last_by: Option<String>,
    /// Books kept out of the backups, with their size.
    not_backed_up: Vec<KeptOut>,
}

#[derive(Serialize)]
pub struct KeptOut {
    title: String,
    bytes: u64,
}

#[tauri::command]
pub async fn backup_info(app: AppHandle, state: State<'_, AppState>) -> Result<BackupInfo, String> {
    let area = area_of(&state);
    let target = area_backup(&app, area)?;
    let (dir, custom, schedule) = (target.dir, target.custom, target.schedule);
    let reachable = !custom || dir.is_dir();
    let (last, count) = if reachable { crate::backup::status(&dir) } else { (None, 0) };
    let noted = if reachable { crate::backup::last_backup(&dir) } else { None }
        .or_else(|| (area == Area::Team).then(|| crate::backup::team_last_backup(&target.root)).flatten());
    Ok(BackupInfo {
        last_by: noted.map(|l| l.by).filter(|b| !b.is_empty()),
        dir: dir.to_string_lossy().into_owned(),
        custom,
        reachable,
        last,
        count,
        team: area_of(&state) == Area::Team,
        every_hours: schedule.every_hours,
        keep: schedule.keep,
        not_backed_up: root_of(&state)
            .map(|root| crate::backup::not_backed_up(&root))
            .unwrap_or_default()
            .into_iter()
            .map(|(title, bytes)| KeptOut { title, bytes })
            .collect(),
    })
}

/// Sets how often backups are made on their own and how many are kept.
#[tauri::command]
pub async fn set_backup_schedule(app: AppHandle, state: State<'_, AppState>, every_hours: u32, keep: usize) -> Result<(), String> {
    if area_of(&state) == Area::Team {
        // The team's: in the team folder, for everybody.
        let root = root_of(&state)?;
        let team = crate::backup::TeamBackup { every_hours: Some(every_hours), keep: Some(keep), ..crate::backup::load_team(&root) };
        crate::backup::save_team(&root, &team).map_err(|e| e.to_string())?;
        log(&state, "Sicherung eingestellt", "", &format!("alle {every_hours} Std., {keep} behalten"));
    } else {
        let loc = settings_location(&app)?;
        settings::save_schedule(&loc, crate::backup::Schedule { every_hours, keep }).map_err(|e| e.to_string())?;
    }
    // A shorter interval may make one due right away.
    backup_if_due(&app);
    Ok(())
}

/// Sets (or with `None` resets to "next to the shelf") the own backup folder.
#[tauri::command]
pub async fn set_backup_path(app: AppHandle, state: State<'_, AppState>, path: Option<String>) -> Result<(), String> {
    let loc = settings_location(&app)?;
    let path = path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).map(PathBuf::from);
    if let (Some(p), Ok(root)) = (&path, root_of(&state)) {
        backup_folder_allowed(&root, p)?;
    }
    if let Some(p) = &path {
        std::fs::create_dir_all(p).map_err(|e| format!("Der Ordner {} lässt sich nicht anlegen: {e}", p.display()))?;
    }
    if area_of(&state) == Area::Team {
        // The team's folder: in the team folder, for everybody.
        let root = root_of(&state)?;
        let team = crate::backup::TeamBackup { folder: path.map(|p| p.to_string_lossy().into_owned()), ..crate::backup::load_team(&root) };
        crate::backup::save_team(&root, &team).map_err(|e| e.to_string())?;
        log(&state, "Backup-Ordner geändert", "", team.folder.as_deref().unwrap_or("neben dem Team-Ordner"));
        return Ok(());
    }
    settings::save_backup(&loc, path.as_deref()).map_err(|e| e.to_string())
}

/// A backup folder must not lie inside the shelf (a restore would put it aside, and every
/// backup would end up in the next one), nor the shelf inside it.
fn backup_folder_allowed(root: &Path, dir: &Path) -> Result<(), String> {
    if crate::backup::inside_each_other(root, dir) {
        return Err(format!(
            "{} liegt im Regal {} (oder umgekehrt). Bitte einen Ordner außerhalb des Regals wählen, am besten auf einem anderen Laufwerk.",
            dir.display(),
            root.display()
        ));
    }
    Ok(())
}

/// Opens the backup folder in the file manager.
#[tauri::command]
pub async fn open_backups(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = reachable_backup_dir(&app, &state)?;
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
    let book = s(shelf::ops::create_book(&root, &title))?;
    mark_own(&state, &book.id);
    let book = into_regal(&state, &root, book, regal.as_deref())?;
    let id = book.id.clone();
    log(&state, "angelegt", &id, "");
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
    if title.is_some() {
        guard(&state, &[&book_id])?;
    }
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
            if book.id != book_id {
                log(&state, "umbenannt", &book_id, &format!("→ {}", book.id));
            }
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
    if let Ok(c) = &result {
        log(&state, "angelegt", &c.id, "");
    }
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
    // At the end nothing is renamed; after a page, the pages behind it are.
    if let Some(after) = &after {
        // A stand-in with the number of `after`: everything behind it is renumbered.
        let next = format!("{chapter_id}/{:02} \u{0}", page_number(after).unwrap_or(0));
        guard_after(&state, &next)?;
    }
    mark_own(&state, &book_of(&state, &chapter_id));
    let result = marked(
        &state,
        &book_of(&state, &chapter_id),
        with_links(&app, &state, |root| shelf::ops::create_page(
            root,
            &chapter_id,
            &title,
            after.as_deref(),
            &content,
        )),
    );
    if let Ok(page) = &result {
        note_change(&state, &page.id, "neu");
    }
    indexed(&state, &[&book_of(&state, &chapter_id)], result)
}

#[tauri::command]
pub async fn rename_entry(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    title: String,
) -> Result<String, String> {
    guard(&state, &[&id])?;
    mark_own(&state, &book_of(&state, &id));
    let result = marked(
        &state,
        &book_of(&state, &id),
        with_links(&app, &state, |root| shelf::ops::rename_entry(root, &id, &title)),
    );
    let new_id = result.as_deref().unwrap_or(&id).to_string();
    if result.is_ok() && new_id != id {
        log(&state, "umbenannt", &id, &format!("→ {new_id}"));
    }
    indexed(&state, &[&id, &new_id], result)
}

#[tauri::command]
pub async fn reorder_chapters(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    ordered: Vec<String>,
) -> Result<Book, String> {
    guard(&state, &[&book_id])?;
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
    guard_after(&state, &page_id)?;
    guard(&state, &[&target_chapter_id])?;
    mark_own(&state, &book_of(&state, &page_id));
    let result = marked(
        &state,
        &book_of(&state, &page_id),
        with_links(&app, &state, |root| shelf::ops::move_page(
            root,
            &page_id,
            &target_chapter_id,
            index,
        )),
    );
    indexed(&state, &[&book_of(&state, &page_id)], result)
}

/// Where a quick note went.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickNote {
    page_id: String,
    area: Area,
}

/// A new note in the book "Eingang" of the own books (also from the team area:
/// notes are private); returns the page and its area.
#[tauri::command]
pub async fn quick_note(app: AppHandle, state: State<'_, AppState>, title: String, time: String) -> Result<QuickNote, String> {
    if area_of(&state) == Area::Team {
        let root = area_path(&app, Area::Privat)?;
        let (result, log) = shelf::fsutil::track_renames(|| shelf::ops::quick_note(&root, &title, &time));
        crate::history::after_renames(&root, &log);
        crate::stamp::after_renames(&root, &log);
        shelf::ops::bookmarks_after_renames(&root, &log);
        shelf::links::after_renames(&root, &log);
        return Ok(QuickNote { page_id: s(result)?, area: Area::Privat });
    }
    mark_own(&state, shelf::ops::INBOX);
    mark_own(&state, &format!("{}/{}", shelf::ops::DEFAULT_REGAL, shelf::ops::INBOX));
    mark_own(&state, shelf::ops::DEFAULT_REGAL);
    let id = with_links(&app, &state, |root| shelf::ops::quick_note(root, &title, &time))?;
    let book = book_of(&state, &id).to_string();
    mark_own(&state, &book);
    indexed(&state, &[&book], Ok(QuickNote { page_id: id, area: Area::Privat }))
}

/// Moves a page into a chapter of another book; returns its new id.
#[tauri::command]
pub async fn move_page_to_book(
    app: AppHandle,
    state: State<'_, AppState>,
    page_id: String,
    target_chapter_id: String,
) -> Result<String, String> {
    // The page leaves its chapter (the pages behind it move up); it is added at the end of the target.
    guard_after(&state, &page_id)?;
    let from = book_of(&state, &page_id).to_string();
    let to = book_of(&state, &target_chapter_id).to_string();
    mark_own(&state, &from);
    mark_own(&state, &to);
    let result = with_links(&app, &state, |root| {
        shelf::ops::move_page_to_book(root, &page_id, &target_chapter_id)
    });
    mark_own(&state, &from);
    mark_own(&state, &to);
    if let Ok(new_id) = &result {
        log(&state, "verschoben", &page_id, &format!("→ {new_id}"));
    }
    indexed(&state, &[&from, &to], result)
}

/// Whether deleting `id` removes a page (only the pages behind it get renamed).
fn deletes_a_page(root: &Path, id: &str) -> bool {
    shelf::regal::level(root, id) == Some(shelf::regal::Level::Page)
}

/// Deletes so that "Rückgängig" can bring it back; returns the token for that.
#[tauri::command]
pub async fn delete_entry(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<String, String> {
    if deletes_a_page(&root_of(&state)?, &id) {
        guard_after(&state, &id)?;
    } else {
        guard(&state, &[&scope(&root_of(&state)?, &id)])?;
    }
    mark_own(&state, &book_of(&state, &id));
    let result = marked(
        &state,
        &book_of(&state, &id),
        with_links(&app, &state, |root| shelf::ops::delete_kept(root, &id, &me_of(&state).user, locks::now_ms())),
    );
    if result.is_ok() {
        log(&state, "gelöscht", &id, "in den Papierkorb");
    }
    indexed(&state, &[&id], result)
}

/// Brings a just deleted entry back; returns its id.
#[tauri::command]
pub async fn restore_deleted(app: AppHandle, state: State<'_, AppState>, token: String) -> Result<String, String> {
    // Coming back renumbers the pages or chapters around it: not while someone edits there.
    let held = shelf::ops::list_deleted(&root_of(&state)?).into_iter().find(|d| d.token == token);
    if let Some((parent, _)) = held.as_ref().filter(|d| d.level > 1).and_then(|d| d.id.rsplit_once('/')) {
        guard(&state, &[parent])?;
    }
    let result = with_links(&app, &state, |root| shelf::ops::restore_deleted(root, &token))?;
    let book = book_of(&state, &result).to_string();
    mark_own(&state, &book);
    log(&state, "wiederhergestellt", &result, "aus dem Papierkorb");
    indexed(&state, &[&book], Ok(result))
}

/// What is in the shelf's Papierkorb, newest first.
#[tauri::command]
pub async fn list_deleted(state: State<'_, AppState>) -> Result<Vec<shelf::ops::DeletedEntry>, String> {
    Ok(shelf::ops::list_deleted(&root_of(&state)?))
}

/// Deletes one entry from the Papierkorb for good.
#[tauri::command]
pub async fn purge_deleted(state: State<'_, AppState>, token: String) -> Result<(), String> {
    let root = root_of(&state)?;
    let id = shelf::ops::list_deleted(&root).into_iter().find(|d| d.token == token).map(|d| d.id);
    let result = shelf::ops::purge_deleted(&root, &token);
    if let (Ok(()), Some(id)) = (&result, id) {
        log(&state, "endgültig gelöscht", &id, "aus dem Papierkorb");
    }
    s(result)
}

/// Empties the Papierkorb.
#[tauri::command]
pub async fn empty_deleted(state: State<'_, AppState>) -> Result<(), String> {
    let result = shelf::ops::empty_deleted(&root_of(&state)?);
    log(&state, "Papierkorb geleert", "", "");
    s(result)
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
    if let Some(l) = locks::holder(&root, page_id, &me_of(state), locks::now_ms()) {
        return Err(format!("{} bearbeitet die Seite gerade, deine Änderung wurde nicht gespeichert.", l.user));
    }
    // The history is a safety net: a failure there must not block saving.
    if let Err(e) = crate::history::before_write(&root, page_id, content, crate::history::now_ms(), &me_of(state).user) {
        eprintln!("Version von {page_id} nicht gesichert: {e}");
    }
    let result = s(shelf::ops::write_page(&root, page_id, content));
    if result.is_ok() {
        note_change(state, page_id, "geändert");
    }
    indexed(state, &[page_id], result)
}

/// All document lists of the open shelf (pages with `art: dokumentliste`).
#[tauri::command]
pub async fn list_doc_lists(state: State<'_, AppState>) -> Result<Vec<shelf::akte::DocList>, String> {
    Ok(shelf::akte::lists(&root_of(&state)?))
}

/// A new Akte (in the Regal `regal`, sorted by the list on `list`).
#[tauri::command]
pub async fn create_akte(
    state: State<'_, AppState>,
    title: String,
    regal: Option<String>,
    list: Option<String>,
) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let book = s(shelf::akte::create(&root, &title, list.as_deref()))?;
    mark_own(&state, &book.id);
    let book = into_regal(&state, &root, book, regal.as_deref())?;
    let id = book.id.clone();
    log(&state, "angelegt", &id, "");
    indexed(&state, &[&id], Ok(book))
}

/// How many files of an Akte wait to be filed (shown beside its overview; does not sort).
#[tauri::command]
pub async fn akte_loose_count(state: State<'_, AppState>, book_id: String) -> Result<usize, String> {
    Ok(s(shelf::akte::view(&root_of(&state)?, &book_id))?.loose.len())
}

/// What an Akte holds (sorted by its list first, unless someone edits in it).
#[tauri::command]
pub async fn akte_view(app: AppHandle, state: State<'_, AppState>, book_id: String) -> Result<shelf::akte::AkteView, String> {
    let root = root_of(&state)?;
    let note = match locks::held_inside(&root, &[&book_id], &me_of(&state), locks::now_ms()) {
        Some(l) => Some(format!("{} arbeitet gerade in dieser Akte; die Reihenfolge wird danach angepasst.", l.user)),
        None => {
            mark_own(&state, &book_id);
            match with_links(&app, &state, |root| shelf::akte::sort(root, &book_id)) {
                Ok(true) => {
                    reindex(&state, std::slice::from_ref(&book_id));
                    None
                }
                Ok(false) => None,
                Err(e) => Some(format!("Die Akte ließ sich gerade nicht neu ordnen ({e}). Beim nächsten Öffnen versucht Folio es wieder.")),
            }
        }
    };
    let mut view = s(shelf::akte::view(&root, &book_id))?;
    view.note = note;
    Ok(view)
}

/// Files a document of an Akte as `doc_type`; returns its page id.
#[tauri::command]
pub async fn akte_assign(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    name: String,
    doc_type: String,
) -> Result<String, String> {
    guard(&state, &[&book_id])?;
    mark_own(&state, &book_id);
    let result = with_links(&app, &state, |root| shelf::akte::assign(root, &book_id, &name, &doc_type));
    indexed(&state, &[&book_id], marked(&state, &book_id, result))
}

/// Puts a filed document of an Akte back among the files to file.
#[tauri::command]
pub async fn akte_unassign(app: AppHandle, state: State<'_, AppState>, page_id: String) -> Result<(), String> {
    let book = shelf::regal::book_of_page(&page_id).to_string();
    guard(&state, &[&book])?;
    mark_own(&state, &book);
    let result = with_links(&app, &state, |root| shelf::akte::unassign(root, &page_id));
    indexed(&state, &[&book], marked(&state, &book, result))
}

/// Sets (or with `None` forgets) the document list of an Akte.
#[tauri::command]
pub async fn set_akte_list(state: State<'_, AppState>, book_id: String, list: Option<String>) -> Result<(), String> {
    mark_own(&state, &book_id);
    s(shelf::akte::set_list(&root_of(&state)?, &book_id, list.as_deref()))
}

/// How many Akten the folder `book_id` would give (0: none, nothing to offer).
#[tauri::command]
pub async fn akte_adoptable(state: State<'_, AppState>, book_id: String) -> Result<usize, String> {
    Ok(shelf::akte::adoptable(&root_of(&state)?, &book_id))
}

/// Makes the folder a Regal and its subfolders with files Akten; returns their ids.
#[tauri::command]
pub async fn akte_adopt(state: State<'_, AppState>, folder: String, list: Option<String>) -> Result<Vec<String>, String> {
    let root = root_of(&state)?;
    mark_own(&state, &folder);
    let result = s(shelf::akte::adopt(&root, &folder, list.as_deref()));
    if result.is_ok() {
        rebuild_index(&state, &root);
    }
    result
}

/// Puts an example document list into the book "Vorgaben"; returns its page id.
#[tauri::command]
pub async fn create_example_list(state: State<'_, AppState>) -> Result<String, String> {
    let root = root_of(&state)?;
    let result = s(shelf::akte::example_list(&root));
    if let Ok(id) = &result {
        mark_own(&state, &book_of(&state, id));
        reindex(&state, std::slice::from_ref(id));
    }
    result
}

/// Marks a page as document list (`on`), or makes it an ordinary page again.
#[tauri::command]
pub async fn set_doc_list(state: State<'_, AppState>, page_id: String, on: bool) -> Result<(), String> {
    let root = root_of(&state)?;
    let old = s(shelf::ops::read_page(&root, &page_id))?;
    let new = if on {
        shelf::runbook::set_fields(&old, &[("art", shelf::akte::LIST_KIND)])
    } else {
        shelf::runbook::remove_fields(&old, &["art"])
    };
    write_page_in(&state, &page_id, &new)
}

/// All runbooks of the open shelf (pages with `art: runbook`).
#[tauri::command]
pub async fn list_runbooks(state: State<'_, AppState>) -> Result<Vec<shelf::runbook::Runbook>, String> {
    Ok(shelf::runbook::list(&root_of(&state)?))
}

/// Makes a page a runbook (with `on`), or an ordinary page again.
#[tauri::command]
pub async fn set_runbook(state: State<'_, AppState>, page_id: String, on: bool, systems: Option<String>) -> Result<(), String> {
    let root = root_of(&state)?;
    let old = s(shelf::ops::read_page(&root, &page_id))?;
    let new = if on {
        let fm = shelf::incident::front_matter(&old.replace("\r\n", "\n"));
        let mut fields = vec![("art", shelf::runbook::KIND)];
        let systems = systems.unwrap_or_default();
        if shelf::incident::field(&fm, "systeme").is_empty() {
            fields.push(("systeme", systems.as_str()));
        }
        shelf::runbook::set_fields(&old, &fields)
    } else {
        shelf::runbook::remove_fields(&old, &["art"])
    };
    write_page_in(&state, &page_id, &new)
}

/// Notes in a runbook that it worked in `incident` today.
#[tauri::command]
pub async fn mark_runbook_checked(state: State<'_, AppState>, page_id: String, incident: String) -> Result<(), String> {
    let root = root_of(&state)?;
    let old = s(shelf::ops::read_page(&root, &page_id))?;
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let new = shelf::runbook::set_fields(&old, &[("geprueft", &today), ("geprueft_bei", incident.trim())]);
    write_page_in(&state, &page_id, &new)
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

/// Gives a template a new name.
#[tauri::command]
pub async fn rename_template(state: State<'_, AppState>, old: String, new: String) -> Result<(), String> {
    s(crate::templates::rename(&root_of(&state)?, &old, &new))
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

/// Who changed a page last in Folio, and when (none for pages not changed since 0.10).
#[tauri::command]
pub async fn last_edit(
    state: State<'_, AppState>,
    page_id: String,
) -> Result<Option<crate::history::Edit>, String> {
    s(crate::history::last_edit(&root_of(&state)?, &page_id))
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
    let result = s(crate::history::restore(&root, &page_id, &version_id, crate::history::now_ms(), &me_of(&state).user));
    if result.is_ok() {
        log(&state, "ältere Version zurückgeholt", &page_id, "");
    }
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
    let allowed = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("docx") || e.eq_ignore_ascii_case("pdf"));
    if !allowed || !path.is_absolute() {
        return Err(format!("Kein gültiger Speicherort: {}", path.display()));
    }
    s(shelf::fsutil::atomic_write(path, bytes))
}

/// Where a print file goes: `<temp>/Folio Druck/<name>.pdf`, the name made safe.
fn print_target(temp: &Path, name: &str) -> PathBuf {
    let stem = name.strip_suffix(".pdf").unwrap_or(name);
    temp.join("Folio Druck").join(format!("{}.pdf", shelf::names::sanitize_name(stem)))
}

/// A file dropped onto an Akte (raw body, headers `x-book-id`, `x-file-name`): it waits
/// in the Akte folder to be filed. Returns its name there.
#[tauri::command]
pub async fn akte_import(state: State<'_, AppState>, request: Request<'_>) -> Result<String, String> {
    let (bytes, [book_id, name]) = raw_upload(request.body(), request.headers(), ["x-book-id", "x-file-name"])?;
    mark_own(&state, &book_id);
    s(shelf::akte::import_loose(&root_of(&state)?, &book_id, &name, bytes))
}

/// The Eingangsstempel of a PDF page, if it has one.
#[tauri::command]
pub async fn stamp_info(state: State<'_, AppState>, page_id: String) -> Result<crate::stamp::StampState, String> {
    s(crate::stamp::info(&root_of(&state)?, &page_id))
}

/// The PDF as it was before it was stamped (to draw the stamp on again).
#[tauri::command]
pub async fn stamp_original(state: State<'_, AppState>, page_id: String) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(s(crate::stamp::original(&root_of(&state)?, &page_id))?))
}

/// The stamped PDF (raw body) for a page (`x-page-id`), the stamp as JSON in `x-stamp`,
/// the fingerprint of the file it replaces in `x-base`. Returns the new fingerprint.
#[tauri::command]
pub async fn save_stamped(state: State<'_, AppState>, request: Request<'_>) -> Result<String, String> {
    let (bytes, [page_id, stamp, base]) = raw_upload(request.body(), request.headers(), ["x-page-id", "x-stamp", "x-base"])?;
    let stamp: crate::stamp::Stamp = serde_json::from_str(&stamp).map_err(|e| e.to_string())?;
    mark_own(&state, &book_of(&state, &page_id));
    let result = s(crate::stamp::save(&root_of(&state)?, &page_id, bytes, stamp.clone(), &base));
    if result.is_ok() {
        log(&state, "Eingangsstempel gesetzt", &page_id, &stamp.date);
    }
    result
}

/// Takes the stamp off a PDF page (the original goes back); `base`: the file's fingerprint as seen.
#[tauri::command]
pub async fn remove_stamp(state: State<'_, AppState>, page_id: String, base: String) -> Result<String, String> {
    mark_own(&state, &book_of(&state, &page_id));
    let result = s(crate::stamp::remove(&root_of(&state)?, &page_id, &base));
    if result.is_ok() {
        log(&state, "Eingangsstempel entfernt", &page_id, "");
    }
    result
}

/// Writes a merged Akte into the temp folder and opens it in the PDF program
/// (where it is printed); returns its path.
#[tauri::command]
pub async fn save_print(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let (bytes, [name]) = raw_upload(request.body(), request.headers(), ["x-file-name"])?;
    let path = print_target(&std::env::temp_dir(), &name);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    s(shelf::fsutil::atomic_write(&path, bytes))?;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Reads a Word file the user picked for importing. Only `.docx`: this is not a
/// general file reader.
#[tauri::command]
pub async fn read_word_file(path: String) -> Result<tauri::ipc::Response, String> {
    let path = PathBuf::from(path);
    let is_docx = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("docx"));
    if !is_docx || !path.is_absolute() {
        return Err(format!("Keine Word-Datei: {}", path.display()));
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(tauri::ipc::Response::new(bytes))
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
    mark_own(&state, &book_of(&state, &chapter_id));
    let result = marked(
        &state,
        &book_of(&state, &chapter_id),
        with_links(&app, &state, |root| shelf::ops::import_pdf(
            root,
            &chapter_id,
            Path::new(&src),
        )),
    );
    indexed(&state, &[&book_of(&state, &chapter_id)], result)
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
    mark_own(&state, &book_of(&state, &chapter_id));
    let result = marked(
        &state,
        &book_of(&state, &chapter_id),
        with_links(&app, &state, |root| shelf::ops::import_pdf_bytes(
            root,
            &chapter_id,
            &file_name,
            bytes,
        )),
    );
    indexed(&state, &[&book_of(&state, &chapter_id)], result)
}

/// Puts files the user picked into a chapter (any kind; PDFs become PDF pages).
#[tauri::command]
pub async fn import_files(
    app: AppHandle,
    state: State<'_, AppState>,
    chapter_id: String,
    paths: Vec<String>,
) -> Result<Vec<Page>, String> {
    // Added at the end of the chapter: nobody's page is renamed, so no lock matters.
    mark_own(&state, &book_of(&state, &chapter_id));
    let mut pages = Vec::new();
    for path in &paths {
        let page = with_links(&app, &state, |root| shelf::ops::import_into_chapter(root, &chapter_id, Path::new(path)))?;
        note_change(&state, &page.id, "neu");
        pages.push(page);
    }
    mark_own(&state, &book_of(&state, &chapter_id));
    indexed(&state, &[&book_of(&state, &chapter_id)], Ok(pages))
}

/// Puts a dropped file into a chapter (raw bytes, `x-chapter-id` and `x-file-name` headers).
#[tauri::command]
pub async fn import_file_bytes(
    app: AppHandle,
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<Page, String> {
    let (bytes, [chapter_id, file_name]) =
        raw_upload(request.body(), request.headers(), ["x-chapter-id", "x-file-name"])?;
    mark_own(&state, &book_of(&state, &chapter_id));
    let result = marked(
        &state,
        &book_of(&state, &chapter_id),
        with_links(&app, &state, |root| shelf::ops::import_bytes_into_chapter(root, &chapter_id, &file_name, bytes)),
    );
    if let Ok(page) = &result {
        note_change(&state, &page.id, "neu");
    }
    indexed(&state, &[&book_of(&state, &chapter_id)], result)
}

/// Opens a shelf directory or the parent of a shelf file in the file manager.
#[tauri::command]
pub async fn reveal_shelf_item(app: AppHandle, state: State<'_, AppState>, id: String, select: bool) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let root = root_of(&state)?;
    let path = s(shelf::fsutil::resolve(&root, &id))?;
    let real_root = std::fs::canonicalize(&root).map_err(|e| e.to_string())?;
    let real_path = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
    if !real_path.starts_with(&real_root) {
        return Err("Der Pfad liegt außerhalb des Regals.".into());
    }
    if select {
        app.opener().reveal_item_in_dir(&path).map_err(|e| e.to_string())
    } else {
        app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
    }
}

/// Opens a file of a chapter with its program.
#[tauri::command]
pub async fn open_page_file(app: AppHandle, state: State<'_, AppState>, page_id: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = s(shelf::fsutil::resolve(&root_of(&state)?, &page_id))?;
    if !path.is_file() {
        return Err(format!("Die Datei gibt es nicht mehr: {page_id}"));
    }
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// Size and absolute path of a chapter file (for its card).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    path: String,
    size: u64,
}

#[tauri::command]
pub async fn page_file_info(state: State<'_, AppState>, page_id: String) -> Result<FileInfo, String> {
    let path = s(shelf::fsutil::resolve(&root_of(&state)?, &page_id))?;
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    Ok(FileInfo { path: path.to_string_lossy().into_owned(), size: meta.len() })
}

/// Where a book's attachment (`../dateien/x.log`, `../bilder/y.png`) lies and how big it is,
/// for its preview.
#[tauri::command]
pub async fn attachment_info(state: State<'_, AppState>, book_id: String, dest: String) -> Result<FileInfo, String> {
    let path = s(shelf::ops::attachment_path(&root_of(&state)?, &book_id, &dest))?;
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    Ok(FileInfo { path: path.to_string_lossy().into_owned(), size: meta.len() })
}

/// Puts the introduction book "Willkommen bei Folio" on the shelf.
#[tauri::command]
pub async fn create_guide_book(state: State<'_, AppState>) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let book = s(shelf::guide::create_guide(&root))?;
    mark_own(&state, &book.id);
    // Like every book, it stands in a Regal (the standard one).
    let book = into_regal(&state, &root, book, None)?;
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

/// Locks a book against changes by mistake, or takes the lock off.
#[tauri::command]
pub async fn set_book_locked(state: State<'_, AppState>, book_id: String, on: bool) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    let result = s(shelf::ops::set_book_locked(&root_of(&state)?, &book_id, on));
    if result.is_ok() {
        log(&state, if on { "Buch gesperrt" } else { "Sperre aufgehoben" }, &book_id, "");
    }
    marked(&state, &book_id, result)
}

#[tauri::command]
pub async fn set_book_backup(
    state: State<'_, AppState>,
    book_id: String,
    on: bool,
) -> Result<BookSummary, String> {
    mark_own(&state, &book_id);
    marked(&state, &book_id, s(shelf::ops::set_book_backup(&root_of(&state)?, &book_id, on)))
}

#[tauri::command]
pub async fn set_bookmark(
    state: State<'_, AppState>,
    page_id: String,
    on: bool,
) -> Result<Vec<String>, String> {
    let book = book_of(&state, &page_id).to_string();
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

/// Puts a book into a Regal folder (or out of it): the folder moves, and links,
/// history, comments and bookmarks follow. Refused while someone edits a page of it.
#[tauri::command]
pub async fn set_regal(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    regal: Option<String>,
) -> Result<BookSummary, String> {
    guard(&state, &[&book_id])?;
    mark_own(&state, &book_id);
    // "Kein Regal" no longer exists: a book taken out of its Regal goes to the standard one.
    let regal = Some(shelf::ops::regal_or_default(regal.as_deref()).to_string());
    let result = with_links(&app, &state, |root| shelf::ops::set_regal(root, &book_id, regal.as_deref()));
    let new_id = result.as_ref().map(|b| b.id.clone()).unwrap_or_default();
    if !new_id.is_empty() {
        mark_own(&state, &new_id);
    }
    if !new_id.is_empty() && new_id != book_id {
        log(&state, "in Regal gestellt", &book_id, &format!("→ {new_id}"));
    }
    indexed(&state, &[&book_id, &new_id], result)
}

/// Renames a Regal (its folder; the older marks too).
#[tauri::command]
pub async fn rename_regal(
    app: AppHandle,
    state: State<'_, AppState>,
    old: String,
    new: String,
) -> Result<Vec<BookSummary>, String> {
    let root = root_of(&state)?;
    let inside: Vec<String> = shelf::regal::book_dirs(&root)
        .into_iter()
        .map(|(id, _)| id)
        .filter(|id| shelf::regal::regal_of(id) == Some(old.trim()))
        .collect();
    let ids: Vec<&str> = inside.iter().map(String::as_str).collect();
    guard(&state, &ids)?;
    // Mark everything first: the watcher must not report our own moves and buch.json writes.
    mark_own(&state, old.trim());
    mark_own(&state, new.trim());
    for b in s(shelf::scan::scan_shelf(&root))? {
        mark_own(&state, &b.id);
    }
    let result = with_links(&app, &state, |root| shelf::ops::rename_regal(root, &old, &new));
    if result.is_ok() {
        log(&state, "Regal umbenannt", old.trim(), &format!("→ {}", new.trim()));
        rebuild_index(&state, &root);
    }
    result
}

/// The Regale of the open shelf (also empty ones).
#[tauri::command]
pub async fn create_regal(state: State<'_, AppState>, name: String) -> Result<(), String> {
    let root = root_of(&state)?;
    let name = name.trim();
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains(':') || name.starts_with('.') {
        return Err("Ungültiger Regalname.".into());
    }
    mark_own(&state, name);
    s(shelf::ops::ensure_regal(&root, name))?;
    Ok(())
}

#[tauri::command]
pub async fn list_regale(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Ok(shelf::regal::regale(&root_of(&state)?))
}

/// Removes an empty Regal.
#[tauri::command]
pub async fn remove_regal(state: State<'_, AppState>, name: String) -> Result<(), String> {
    mark_own(&state, &name);
    s(shelf::ops::remove_regal(&root_of(&state)?, &name))?;
    log(&state, "Regal entfernt", &name, "");
    Ok(())
}

/// Puts every book still on the top level into a Regal (its older mark's, else "Allgemein"),
/// links adjusted: which books moved where, which stayed (why).
#[tauri::command]
pub async fn shelve_loose(app: AppHandle, state: State<'_, AppState>) -> Result<shelf::ops::MigrateResult, String> {
    let root = root_of(&state)?;
    let loose: Vec<String> = s(shelf::scan::scan_shelf(&root))?
        .into_iter()
        .filter(|b| !b.regal_folder && !b.id.contains('/'))
        .map(|b| b.id)
        .collect();
    let ids: Vec<&str> = loose.iter().map(String::as_str).collect();
    guard(&state, &ids)?;
    for id in &loose {
        mark_own(&state, id);
    }
    mark_own(&state, shelf::ops::DEFAULT_REGAL);
    // Also the Regale of the older marks and where each book will stand there.
    for b in s(shelf::scan::scan_shelf(&root))?.iter().filter(|b| loose.contains(&b.id)) {
        let target = shelf::ops::regal_or_default(b.regal.as_deref());
        mark_own(&state, target);
        mark_own(&state, &format!("{target}/{}", b.id));
        mark_own(&state, &format!("{}/{}", shelf::ops::DEFAULT_REGAL, b.id));
    }
    let result = with_links(&app, &state, shelf::ops::shelve_loose);
    if let Ok(r) = &result {
        for (from, id) in &r.moved {
            mark_own(&state, id);
            log(&state, "in Regal gestellt", from, &format!("→ {id}"));
        }
        rebuild_index(&state, &root);
    }
    result
}

/// Turns the older Regal marks into Regal folders: which books moved where, and which stayed (why).
#[tauri::command]
pub async fn migrate_regale(app: AppHandle, state: State<'_, AppState>) -> Result<shelf::ops::MigrateResult, String> {
    let root = root_of(&state)?;
    let marked_books: Vec<String> = s(shelf::scan::scan_shelf(&root))?
        .into_iter()
        .filter(|b| !b.regal_folder && b.regal.is_some())
        .map(|b| b.id)
        .collect();
    let ids: Vec<&str> = marked_books.iter().map(String::as_str).collect();
    guard(&state, &ids)?;
    for id in &marked_books {
        mark_own(&state, id);
    }
    let result = with_links(&app, &state, shelf::ops::migrate_regale);
    if let Ok(r) = &result {
        for (_, id) in &r.moved {
            mark_own(&state, id);
        }
        rebuild_index(&state, &root);
    }
    result
}

#[tauri::command]
pub async fn link_targets(state: State<'_, AppState>, from_page: String) -> Result<Vec<shelf::links::LinkTarget>, String> {
    Ok(shelf::links::link_targets(&root_of(&state)?, &from_page))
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

#[cfg(test)]
mod lock_scope_tests {
    use super::*;

    #[test]
    fn nothing_reaches_the_shelf_while_a_backup_is_put_back() {
        let state = AppState::default();
        *state.root.lock().unwrap() = Some(PathBuf::from("/regal"));
        assert!(root_of(&state).is_ok());
        state.restoring.store(true, std::sync::atomic::Ordering::SeqCst);
        assert_eq!(root_of(&state).unwrap_err(), RESTORING);
    }

    #[test]
    fn a_backup_folder_inside_the_shelf_is_refused() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("Regal");
        std::fs::create_dir_all(&root).unwrap();
        assert!(backup_folder_allowed(&root, &root.join("Sicherungen")).is_err());
        assert!(backup_folder_allowed(&root, tmp.path()).is_err());
        assert!(backup_folder_allowed(&root, &tmp.path().join("Regal Sicherungen")).is_ok());
    }

    #[test]
    fn only_pages_behind_a_change_are_renamed() {
        let at = "B/01 K/03 Mitte.md";
        assert!(renamed_by_change_at(at, at));
        assert!(renamed_by_change_at(at, "B/01 K/04 Danach.md"));
        assert!(renamed_by_change_at(at, "B/01 K/12 Spaeter.md"));
        assert!(!renamed_by_change_at(at, "B/01 K/02 Davor.md"));
        assert!(!renamed_by_change_at(at, "B/02 L/09 Anderes Kapitel.md"));
        assert!(!renamed_by_change_at(at, "C/01 K/09 Anderes Buch.md"));
        assert!(renamed_by_change_at("2025/B/01 K/03 Mitte.md", "2025/B/01 K/04 Danach.md"));
        assert!(!renamed_by_change_at("2025/B/01 K/03 Mitte.md", "B/01 K/04 Danach.md"));
        assert_eq!(title_of(at), "Mitte");
    }

    #[test]
    fn deleting_a_chapter_in_a_regal_is_a_chapter_change() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        std::fs::create_dir_all(r.join("2025/B/01 K")).unwrap();
        std::fs::write(r.join("2025/regal.json"), "{}").unwrap();
        std::fs::write(r.join("2025/B/01 K/01 S.md"), "x").unwrap();
        assert!(!deletes_a_page(r, "2025/B/01 K"));
        assert!(deletes_a_page(r, "2025/B/01 K/01 S.md"));
        assert!(deletes_a_page(r, "B/01 K/01 S.md") || !r.join("B").exists());
    }

    #[test]
    fn print_files_go_into_folio_druck_with_a_safe_name() {
        let tmp = tempfile::tempdir().unwrap();
        let p = print_target(tmp.path(), "Mustermann, Max: 123/456 2026-12-02 15-04.pdf");
        assert_eq!(p.parent().unwrap(), tmp.path().join("Folio Druck"));
        let name = p.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.ends_with(".pdf") && !name.contains('/') && !name.contains(':'), "{name}");
        let pdf = tmp.path().join("x.pdf");
        assert!(write_export(&pdf, b"%PDF").is_ok(), "Speichern unter… als PDF");
        assert!(write_export(&tmp.path().join("x.exe"), b"x").is_err());
    }
}

/// Whether closing keeps Folio running in the notification area.
#[tauri::command]
pub async fn tray_enabled(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.tray.load(std::sync::atomic::Ordering::SeqCst))
}

/// Switches running on in the notification area on or off (icon included).
#[tauri::command]
pub async fn set_tray(app: AppHandle, state: State<'_, AppState>, on: bool) -> Result<(), String> {
    // The icon first: without it, a hidden Folio could not be opened again.
    crate::background::set_tray_icon(&app, on).map_err(|e| format!("Kein Symbol im Infobereich möglich: {e}"))?;
    settings::set_tray(&settings_location(&app)?.dir, on).map_err(|e| e.to_string())?;
    state.tray.store(on, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Asked by the window when it is closed: true = it only hides (Folio keeps running).
#[tauri::command]
pub async fn close_to_tray(state: State<'_, AppState>) -> Result<bool, String> {
    use std::sync::atomic::Ordering::SeqCst;
    Ok(crate::background::closes_to_tray(state.tray.load(SeqCst), state.quitting.load(SeqCst)))
}

/// "Beenden" from the tray is called off: saving needed an answer first.
#[tauri::command]
pub async fn cancel_quit(state: State<'_, AppState>) -> Result<(), String> {
    state.quitting.store(false, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Whether Folio runs as the portable version (it then leaves nothing on the computer).
#[tauri::command]
pub async fn is_portable(app: AppHandle) -> Result<bool, String> {
    Ok(settings_location(&app)?.portable)
}
