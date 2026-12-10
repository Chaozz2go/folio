//! Akten (document folders) and document lists.

use super::*;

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
    let note = match locks::held_inside(&root, &[&book_id], &me_of(&state), locks::shelf_now(&root)) {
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
