//! Page locks, so two people do not edit the same page at once.

use super::*;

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
