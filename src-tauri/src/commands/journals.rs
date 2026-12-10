//! Special books: incidents, server logbooks, Hefte and runbooks.

use super::*;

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
pub(super) fn into_regal(state: &AppState, root: &Path, book: BookSummary, regal: Option<&str>) -> Result<BookSummary, String> {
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

/// Puts a recurring task into a server's "Wartung" (straight into the file, as `append_log`).
#[tauri::command]
pub async fn plan_maintenance(state: State<'_, AppState>, page_id: String, task: String) -> Result<(), String> {
    if task.trim().is_empty() || task.contains(['\n', '\r']) {
        return Err("Bitte die Aufgabe in einer Zeile angeben.".into());
    }
    let root = root_of(&state)?;
    let old = s(shelf::ops::read_page(&root, &page_id))?.replace("\r\n", "\n");
    let new = shelf::logbook::add_plan_task(&old, &task);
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

/// A page with a Prüfdatum and the area it is in.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AreaReview {
    area: Area,
    #[serde(flatten)]
    page: shelf::review::ReviewPage,
    /// It names the user as responsible, or nobody.
    mine: bool,
}

/// Every page with a Prüfdatum, from the own books and the team's (soonest first per area).
#[tauri::command]
pub async fn review_pages(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<AreaReview>, String> {
    let user = me_of(&state).user;
    let mut out = Vec::new();
    for area in [Area::Privat, Area::Team] {
        let Ok(root) = area_path(&app, area) else { continue };
        // A team folder that cannot be read does not hide the own pages.
        let Ok(pages) = shelf::review::list(&root) else { continue };
        out.extend(pages.into_iter().map(|page| AreaReview { area, mine: shelf::review::is_mine(&page.owner, &user), page }));
    }
    Ok(out)
}

/// Gives a page of the open shelf a check every `months` (or, with `None`, none any more).
#[tauri::command]
pub async fn set_review(state: State<'_, AppState>, page_id: String, months: Option<u32>, owner: Option<String>) -> Result<(), String> {
    let root = root_of(&state)?;
    let old = s(shelf::ops::read_page(&root, &page_id))?;
    let today = chrono::Local::now().date_naive();
    let new = shelf::review::set(&old, months, owner.as_deref().unwrap_or(""), today);
    write_page_in(&state, &page_id, &new)
}

/// Notes that the user checked a page today (in whichever area it is).
#[tauri::command]
pub async fn mark_reviewed(app: AppHandle, state: State<'_, AppState>, area: Area, page_id: String) -> Result<(), String> {
    let root = area_path(&app, area)?;
    let me = me_of(&state);
    if let Some(l) = locks::holder(&root, &page_id, &me, locks::shelf_now(&root)) {
        return Err(format!("{} bearbeitet die Seite gerade; bitte gleich noch einmal.", l.user));
    }
    let old = s(shelf::ops::read_page(&root, &page_id))?;
    let new = shelf::review::mark_checked(&old, &me.user, chrono::Local::now().date_naive());
    let _ = crate::history::before_write(&root, &page_id, &new, crate::history::now_ms(), &me.user);
    s(shelf::ops::write_page(&root, &page_id, &new))?;
    if area == area_of(&state) {
        note_change(&state, &page_id, "geändert");
        reindex(&state, &[page_id]);
    }
    Ok(())
}
