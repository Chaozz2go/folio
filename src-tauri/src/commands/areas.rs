//! Reading and moving books and pages between the personal and the team area.

use super::*;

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
    if let Some(l) = locks::held_inside(&other, &[&target_chapter_id], &me_of(&state), locks::shelf_now(&other)) {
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
