//! Tasks and mentions across areas, and the list of done tasks.

use super::*;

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
#[allow(clippy::too_many_arguments)]
pub async fn complete_task(
    app: AppHandle,
    state: State<'_, AppState>,
    area: Area,
    page_id: String,
    line: usize,
    text: String,
    next: Option<String>,
    entry: Option<String>,
) -> Result<(), String> {
    let root = area_path(&app, area)?;
    if let Some(l) = locks::holder(&root, &page_id, &me_of(&state), locks::shelf_now(&root)) {
        return Err(format!("{} bearbeitet die Seite gerade; bitte gleich noch einmal.", l.user));
    }
    let old = s(shelf::ops::read_page(&root, &page_id))?;
    // A server's maintenance: the next turn takes the line's place and the logbook notes it.
    let maintenance = entry.as_deref().map(str::trim).filter(|e| !e.is_empty()).filter(|_| crate::tasks::in_logbook(&root, &page_id)).and_then(|e| {
        let now = chrono::Local::now().format("%d.%m.%Y %H:%M").to_string();
        let log = shelf::logbook::log_line(&me_of(&state).user, e, Some("Wartung"), &now);
        shelf::logbook::maintenance_done(&old, line, &text, next.as_deref(), &log)
    });
    let new = match maintenance {
        Some(new) => new,
        None => s(crate::tasks::complete(&old, line, &text, next.as_deref(), crate::tasks::in_incident_book(&root, &page_id)))?,
    };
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
    if let Some(l) = locks::holder(&root, &done.page_id, &me_of(&state), locks::shelf_now(&root)) {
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
    if let Some(l) = locks::holder(&root, &page_id, &me_of(&state), locks::shelf_now(&root)) {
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
    if let Some(l) = locks::holder(&root, &page_id, &me_of(&state), locks::shelf_now(&root)) {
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
