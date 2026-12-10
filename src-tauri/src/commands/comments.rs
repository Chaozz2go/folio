//! Comments on pages.

use super::*;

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
