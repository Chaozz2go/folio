//! Page content, templates and versions.

use super::*;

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
pub(super) fn write_page_in(state: &AppState, page_id: &str, content: &str) -> Result<(), String> {
    let root = root_of(state)?;
    if let Some(l) = locks::holder(&root, page_id, &me_of(state), locks::shelf_now(&root)) {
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
