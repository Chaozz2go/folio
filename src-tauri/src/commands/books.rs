//! Books, chapters and pages: create, rename, move, delete, and book settings.

use super::*;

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

/// A folder of Markdown notes (Obsidian, Joplin, …) as a new book; returns what came over.
#[tauri::command]
pub async fn import_notes(
    state: State<'_, AppState>,
    path: String,
    title: String,
    regal: Option<String>,
) -> Result<crate::notes_import::ImportReport, String> {
    let root = root_of(&state)?;
    let src = std::path::PathBuf::from(&path);
    if !src.is_dir() {
        return Err("Bitte einen Ordner wählen.".into());
    }
    let title = if title.trim().is_empty() {
        src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "Notizen".into())
    } else {
        title
    };
    let book = s(shelf::ops::create_book(&root, &title))?;
    mark_own(&state, &book.id);
    let book = into_regal(&state, &root, book, regal.as_deref())?;
    let id = book.id.clone();
    let report = match crate::notes_import::import_folder(&root, &id, &src) {
        Ok(r) => r,
        Err(e) => {
            // Nothing half-imported stays on the shelf.
            let _ = std::fs::remove_dir_all(root.join(&id));
            return Err(e.to_string());
        }
    };
    log(&state, "angelegt", &id, "");
    indexed(&state, &[&id], Ok(report))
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
pub(super) fn deletes_a_page(root: &Path, id: &str) -> bool {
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

/// Puts the sample book "Beispiel-Handbuch" on the shelf.
#[tauri::command]
pub async fn create_sample_book(state: State<'_, AppState>) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let book = s(shelf::guide::create_sample(&root))?;
    mark_own(&state, &book.id);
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
