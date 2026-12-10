//! Images, files, PDFs, stamps, exports and printing.

use super::*;

/// Decodes a `%XX`-encoded header value (the frontend uses `encodeURIComponent`).
fn percent_decode(value: &str) -> Option<String> {
    let mut out = Vec::with_capacity(value.len());
    let mut bytes = value.bytes();
    while let Some(b) = bytes.next() {
        if b == b'%' {
            let hex = [bytes.next()?, bytes.next()?];
            out.push(u8::from_str_radix(std::str::from_utf8(&hex).ok()?, 16).ok()?);
        } else {
            out.push(b);
        }
    }
    String::from_utf8(out).ok()
}

/// The raw bytes of an upload plus the decoded values of the `names` headers.
pub(super) fn raw_upload<'a, const N: usize>(
    body: &'a InvokeBody,
    headers: &HeaderMap,
    names: [&str; N],
) -> Result<(&'a [u8], [String; N]), String> {
    let InvokeBody::Raw(bytes) = body else {
        return Err("expected raw bytes".to_string());
    };
    let values = names.map(|name| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(percent_decode)
            .ok_or_else(|| format!("missing or invalid header: {name}"))
    });
    if let Some(Err(e)) = values.iter().find(|v| v.is_err()) {
        return Err(e.clone());
    }
    Ok((bytes, values.map(Result::unwrap_or_default)))
}

/// Bytes arrive as the raw IPC body (no JSON number array); book id and file
/// name in the `x-book-id` / `x-file-name` headers.
#[tauri::command]
pub async fn save_image(
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<String, String> {
    let (bytes, [book_id, file_name]) =
        raw_upload(request.body(), request.headers(), ["x-book-id", "x-file-name"])?;
    let prefix = images_prefix(&book_id);
    mark_own(&state, &prefix);
    marked(
        &state,
        &prefix,
        s(shelf::ops::save_image(
            &root_of(&state)?,
            &book_id,
            &file_name,
            bytes,
        )),
    )
}

#[tauri::command]
pub async fn import_image(
    state: State<'_, AppState>,
    book_id: String,
    src_path: String,
) -> Result<String, String> {
    let prefix = images_prefix(&book_id);
    mark_own(&state, &prefix);
    marked(
        &state,
        &prefix,
        s(shelf::ops::import_image(
            &root_of(&state)?,
            &book_id,
            Path::new(&src_path),
        )),
    )
}

/// Marks both media folders of a book: which one a file lands in depends on its type.
fn mark_media(state: &AppState, book_id: &str) {
    mark_own(state, &images_prefix(book_id));
    mark_own(state, &format!("{book_id}/dateien"));
}

/// Like `save_image`, for any file type (raw bytes, `x-book-id` / `x-file-name` headers).
#[tauri::command]
pub async fn save_file(state: State<'_, AppState>, request: Request<'_>) -> Result<String, String> {
    let (bytes, [book_id, file_name]) =
        raw_upload(request.body(), request.headers(), ["x-book-id", "x-file-name"])?;
    mark_media(&state, &book_id);
    let result = s(shelf::ops::save_file(&root_of(&state)?, &book_id, &file_name, bytes));
    mark_media(&state, &book_id);
    result
}

/// Writes an exported Word file to the path the user picked in the save dialog
/// (raw bytes, `x-path` header). Only `.docx` files: this is not a general file writer.
#[tauri::command]
pub async fn save_export(request: Request<'_>) -> Result<(), String> {
    let (bytes, [path]) = raw_upload(request.body(), request.headers(), ["x-path"])?;
    write_export(Path::new(&path), bytes)
}

pub(super) fn write_export(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let allowed = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("docx") || e.eq_ignore_ascii_case("pdf"));
    if !allowed || !path.is_absolute() {
        return Err(format!("Kein gültiger Speicherort: {}", path.display()));
    }
    s(shelf::fsutil::atomic_write(path, bytes))
}

/// Where a print file goes: `<temp>/Folio Druck/<name>.pdf`, the name made safe.
pub(super) fn print_target(temp: &Path, name: &str) -> PathBuf {
    let stem = name.strip_suffix(".pdf").unwrap_or(name);
    temp.join("Folio Druck").join(format!("{}.pdf", shelf::names::sanitize_name(stem)))
}

/// A file dropped onto an Akte (raw body, headers `x-book-id`, `x-file-name`): it waits
/// in the Akte folder to be filed. Returns its name there.
#[tauri::command]
pub async fn akte_import(state: State<'_, AppState>, request: Request<'_>) -> Result<String, String> {
    let (bytes, [book_id, name]) = raw_upload(request.body(), request.headers(), ["x-book-id", "x-file-name"])?;
    mark_own(&state, &book_id);
    s(shelf::akte::import_loose(&root_of(&state)?, &book_id, &name, bytes))
}

/// The Eingangsstempel of a PDF page, if it has one.
#[tauri::command]
pub async fn stamp_info(state: State<'_, AppState>, page_id: String) -> Result<crate::stamp::StampState, String> {
    s(crate::stamp::info(&root_of(&state)?, &page_id))
}

/// The PDF as it was before it was stamped (to draw the stamp on again).
#[tauri::command]
pub async fn stamp_original(state: State<'_, AppState>, page_id: String) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(s(crate::stamp::original(&root_of(&state)?, &page_id))?))
}

/// The stamped PDF (raw body) for a page (`x-page-id`), the stamp as JSON in `x-stamp`,
/// the fingerprint of the file it replaces in `x-base`. Returns the new fingerprint.
#[tauri::command]
pub async fn save_stamped(state: State<'_, AppState>, request: Request<'_>) -> Result<String, String> {
    let (bytes, [page_id, stamp, base]) = raw_upload(request.body(), request.headers(), ["x-page-id", "x-stamp", "x-base"])?;
    let stamp: crate::stamp::Stamp = serde_json::from_str(&stamp).map_err(|e| e.to_string())?;
    mark_own(&state, &book_of(&state, &page_id));
    let result = s(crate::stamp::save(&root_of(&state)?, &page_id, bytes, stamp.clone(), &base));
    if result.is_ok() {
        log(&state, "Eingangsstempel gesetzt", &page_id, &stamp.date);
    }
    result
}

/// Takes the stamp off a PDF page (the original goes back); `base`: the file's fingerprint as seen.
#[tauri::command]
pub async fn remove_stamp(state: State<'_, AppState>, page_id: String, base: String) -> Result<String, String> {
    mark_own(&state, &book_of(&state, &page_id));
    let result = s(crate::stamp::remove(&root_of(&state)?, &page_id, &base));
    if result.is_ok() {
        log(&state, "Eingangsstempel entfernt", &page_id, "");
    }
    result
}

/// Writes a merged Akte into the temp folder and opens it in the PDF program
/// (where it is printed); returns its path.
#[tauri::command]
pub async fn save_print(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let (bytes, [name]) = raw_upload(request.body(), request.headers(), ["x-file-name"])?;
    let path = print_target(&std::env::temp_dir(), &name);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    s(shelf::fsutil::atomic_write(&path, bytes))?;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Reads a Word file the user picked for importing. Only `.docx`: this is not a
/// general file reader.
#[tauri::command]
pub async fn read_word_file(path: String) -> Result<tauri::ipc::Response, String> {
    let path = PathBuf::from(path);
    let is_docx = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("docx"));
    if !is_docx || !path.is_absolute() {
        return Err(format!("Keine Word-Datei: {}", path.display()));
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Copies a file the user picked into the book; returns the page destination.
#[tauri::command]
pub async fn import_file(
    state: State<'_, AppState>,
    book_id: String,
    src_path: String,
) -> Result<String, String> {
    mark_media(&state, &book_id);
    let result = s(shelf::ops::import_file(&root_of(&state)?, &book_id, Path::new(&src_path)));
    mark_media(&state, &book_id);
    result
}

/// Opens a file of the book (`../dateien/x`, `../bilder/x`) with the default Windows program.
#[tauri::command]
pub async fn open_attachment(
    app: AppHandle,
    state: State<'_, AppState>,
    book_id: String,
    dest: String,
    allow_program: Option<bool>,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = s(shelf::ops::attachment_path(&root_of(&state)?, &book_id, &dest))?;
    if shelf::ops::is_program(&path) && allow_program != Some(true) {
        return Err("Diese Datei ist ein Programm und wurde ohne Rückfrage nicht gestartet.".into());
    }
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn import_pdf(
    app: AppHandle,
    state: State<'_, AppState>,
    chapter_id: String,
    src: String,
) -> Result<Page, String> {
    mark_own(&state, &book_of(&state, &chapter_id));
    let result = marked(
        &state,
        &book_of(&state, &chapter_id),
        with_links(&app, &state, |root| shelf::ops::import_pdf(
            root,
            &chapter_id,
            Path::new(&src),
        )),
    );
    indexed(&state, &[&book_of(&state, &chapter_id)], result)
}

/// Like `save_image`: raw bytes, `x-chapter-id` / `x-file-name` headers.
#[tauri::command]
pub async fn import_pdf_bytes(
    app: AppHandle,
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<Page, String> {
    let (bytes, [chapter_id, file_name]) =
        raw_upload(request.body(), request.headers(), ["x-chapter-id", "x-file-name"])?;
    mark_own(&state, &book_of(&state, &chapter_id));
    let result = marked(
        &state,
        &book_of(&state, &chapter_id),
        with_links(&app, &state, |root| shelf::ops::import_pdf_bytes(
            root,
            &chapter_id,
            &file_name,
            bytes,
        )),
    );
    indexed(&state, &[&book_of(&state, &chapter_id)], result)
}

/// Puts files the user picked into a chapter (any kind; PDFs become PDF pages).
#[tauri::command]
pub async fn import_files(
    app: AppHandle,
    state: State<'_, AppState>,
    chapter_id: String,
    paths: Vec<String>,
) -> Result<Vec<Page>, String> {
    // Added at the end of the chapter: nobody's page is renamed, so no lock matters.
    mark_own(&state, &book_of(&state, &chapter_id));
    let mut pages = Vec::new();
    for path in &paths {
        let page = with_links(&app, &state, |root| shelf::ops::import_into_chapter(root, &chapter_id, Path::new(path)))?;
        note_change(&state, &page.id, "neu");
        pages.push(page);
    }
    mark_own(&state, &book_of(&state, &chapter_id));
    indexed(&state, &[&book_of(&state, &chapter_id)], Ok(pages))
}

/// Puts a dropped file into a chapter (raw bytes, `x-chapter-id` and `x-file-name` headers).
#[tauri::command]
pub async fn import_file_bytes(
    app: AppHandle,
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<Page, String> {
    let (bytes, [chapter_id, file_name]) =
        raw_upload(request.body(), request.headers(), ["x-chapter-id", "x-file-name"])?;
    mark_own(&state, &book_of(&state, &chapter_id));
    let result = marked(
        &state,
        &book_of(&state, &chapter_id),
        with_links(&app, &state, |root| shelf::ops::import_bytes_into_chapter(root, &chapter_id, &file_name, bytes)),
    );
    if let Ok(page) = &result {
        note_change(&state, &page.id, "neu");
    }
    indexed(&state, &[&book_of(&state, &chapter_id)], result)
}

/// Opens a shelf directory or the parent of a shelf file in the file manager.
#[tauri::command]
pub async fn reveal_shelf_item(app: AppHandle, state: State<'_, AppState>, id: String, select: bool) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let root = root_of(&state)?;
    let path = s(shelf::fsutil::resolve(&root, &id))?;
    let real_root = std::fs::canonicalize(&root).map_err(|e| e.to_string())?;
    let real_path = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
    if !real_path.starts_with(&real_root) {
        return Err("Der Pfad liegt außerhalb des Regals.".into());
    }
    if select {
        app.opener().reveal_item_in_dir(&path).map_err(|e| e.to_string())
    } else {
        app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
    }
}

/// Opens a file of a chapter with its program.
#[tauri::command]
pub async fn open_page_file(app: AppHandle, state: State<'_, AppState>, page_id: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = s(shelf::fsutil::resolve(&root_of(&state)?, &page_id))?;
    if !path.is_file() {
        return Err(format!("Die Datei gibt es nicht mehr: {page_id}"));
    }
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// Size and absolute path of a chapter file (for its card).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    path: String,
    size: u64,
}

#[tauri::command]
pub async fn page_file_info(state: State<'_, AppState>, page_id: String) -> Result<FileInfo, String> {
    let path = s(shelf::fsutil::resolve(&root_of(&state)?, &page_id))?;
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    Ok(FileInfo { path: path.to_string_lossy().into_owned(), size: meta.len() })
}

/// Where a book's attachment (`../dateien/x.log`, `../bilder/y.png`) lies and how big it is,
/// for its preview.
#[tauri::command]
pub async fn attachment_info(state: State<'_, AppState>, book_id: String, dest: String) -> Result<FileInfo, String> {
    let path = s(shelf::ops::attachment_path(&root_of(&state)?, &book_id, &dest))?;
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    Ok(FileInfo { path: path.to_string_lossy().into_owned(), size: meta.len() })
}
