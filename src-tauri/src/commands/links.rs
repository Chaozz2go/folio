//! Links between pages, backlinks, search and PDF text for the index.

use super::*;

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

/// Every Schlagwort (`#vpn`) of the open shelf and on how many pages it stands.
#[tauri::command]
pub async fn list_tags(state: State<'_, AppState>) -> Result<Vec<search::TagCount>, String> {
    let index = state.index.lock().map_err(|e| e.to_string())?;
    Ok(index.tags())
}

#[tauri::command]
pub async fn store_pdf_text(
    state: State<'_, AppState>,
    page_id: String,
    text: String,
    ocr: Option<bool>,
) -> Result<(), String> {
    store_pdf_text_in(&state, &page_id, &text, ocr.unwrap_or(false))
}

/// Writes only below `.buchapp/`, which the watcher ignores anyway; marking the
/// book would hide external changes to it.
pub(super) fn store_pdf_text_in(state: &AppState, page_id: &str, text: &str, ocr: bool) -> Result<(), String> {
    let result = s(search::store_pdf_text(&root_of(state)?, page_id, text, ocr));
    indexed(state, &[page_id], result)
}

#[tauri::command]
pub async fn pdfs_missing_text(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Ok(search::pdfs_missing_text(&root_of(&state)?))
}
