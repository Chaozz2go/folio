//! Regale (shelves that group books).

use super::*;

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
