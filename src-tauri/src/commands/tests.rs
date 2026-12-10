//! Tests for the commands that need more than one module: watcher, reindexing, lock scope.

use super::*;
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// State with a live watcher on a temp shelf; batches arrive on the receiver.
fn state_with_watcher(root: &Path) -> (AppState, mpsc::Receiver<Vec<String>>) {
    let (tx, rx) = mpsc::channel();
    let watcher = ShelfWatcher::start(root.to_path_buf(), move |ids| {
        let _ = tx.send(ids);
    })
    .unwrap();
    let state = AppState::default();
    *state.root.lock().unwrap() = Some(root.to_path_buf());
    *state.watcher.lock().unwrap() = Some(watcher);
    (state, rx)
}

fn reported(rx: &mpsc::Receiver<Vec<String>>, id: &str) -> bool {
    let end = Instant::now() + Duration::from_secs(3);
    while let Some(left) = end.checked_duration_since(Instant::now()) {
        match rx.recv_timeout(left) {
            Ok(ids) if ids.iter().any(|i| i == id) => return true,
            Ok(_) => {}
            Err(_) => return false,
        }
    }
    false
}

#[test]
fn export_writes_only_docx_files() {
    let tmp = tempfile::TempDir::new().unwrap();
    let ok = tmp.path().join("Buch.docx");
    write_export(&ok, b"PK").unwrap();
    assert_eq!(std::fs::read(&ok).unwrap(), b"PK");
    assert!(write_export(&tmp.path().join("x.exe"), b"MZ").is_err());
    assert!(write_export(Path::new("relativ.docx"), b"PK").is_err());
    assert!(!tmp.path().join("x.exe").exists());
}

#[test]
fn saving_keeps_the_previous_text_as_a_version() {
    let tmp = tempfile::TempDir::new().unwrap();
    let page = "B/01 K/01 p.md";
    std::fs::create_dir_all(tmp.path().join("B/01 K")).unwrap();
    std::fs::write(tmp.path().join(page), "alt").unwrap();
    let state = AppState::default();
    *state.root.lock().unwrap() = Some(tmp.path().to_path_buf());
    write_page_in(&state, page, "neu").unwrap();
    let versions = crate::history::list(tmp.path(), page).unwrap();
    assert_eq!(versions.len(), 1);
    assert_eq!(crate::history::read(tmp.path(), page, &versions[0].id).unwrap(), "alt");
}

/// Page saves are not suppressed: an external edit right after an autosave
/// must reach the editor (which ignores the echo of its own save itself).
#[test]
fn write_page_does_not_suppress_watcher_events() {
    let tmp = tempfile::TempDir::new().unwrap();
    let page = "B/01 K/01 p.md";
    std::fs::create_dir_all(tmp.path().join("B/01 K")).unwrap();
    std::fs::write(tmp.path().join(page), "alt").unwrap();
    let (state, rx) = state_with_watcher(tmp.path());
    write_page_in(&state, page, "neu").unwrap();
    std::fs::write(tmp.path().join(page), "fremd").unwrap();
    assert!(reported(&rx, page));
}

fn headers(pairs: &[(&'static str, &'static str)]) -> tauri::http::HeaderMap {
    let mut map = tauri::http::HeaderMap::new();
    for (k, v) in pairs {
        map.insert(*k, tauri::http::HeaderValue::from_static(v));
    }
    map
}

#[test]
fn raw_upload_reads_bytes_and_decoded_headers() {
    let body = InvokeBody::Raw(vec![1, 2, 3]);
    let h = headers(&[
        ("x-book-id", "Mein%20Buch%20(2)"),
        ("x-file-name", "Bildschirmfoto%20%C3%A4%2F1.png"),
    ]);
    let (bytes, values) = raw_upload(&body, &h, ["x-book-id", "x-file-name"]).unwrap();
    assert_eq!(bytes, [1, 2, 3]);
    assert_eq!(values, ["Mein Buch (2)", "Bildschirmfoto ä/1.png"]);
}

#[test]
fn raw_upload_rejects_json_bodies_and_bad_headers() {
    let raw = InvokeBody::Raw(vec![1]);
    let json = InvokeBody::Json(serde_json::json!({ "bytes": [1] }));
    let ok = headers(&[("x-book-id", "B")]);
    assert!(raw_upload(&json, &ok, ["x-book-id"]).is_err());
    assert!(raw_upload(&raw, &ok, ["x-file-name"]).is_err());
    for bad in ["%", "%G1", "%C3"] {
        let h = headers(&[("x-book-id", bad)]);
        assert!(raw_upload(&raw, &h, ["x-book-id"]).is_err(), "{bad}");
    }
}

#[test]
fn store_pdf_text_does_not_suppress_book_events() {
    let tmp = tempfile::TempDir::new().unwrap();
    let pdf = "B/01 K/01 a.pdf";
    std::fs::create_dir_all(tmp.path().join("B/01 K")).unwrap();
    std::fs::write(tmp.path().join(pdf), "%PDF").unwrap();
    let (state, rx) = state_with_watcher(tmp.path());
    store_pdf_text_in(&state, pdf, "Text", false).unwrap();
    std::fs::write(tmp.path().join("B/01 K/02 b.md"), "x").unwrap();
    assert!(reported(&rx, "B/01 K/02 b.md"));
}

mod lock_scope_tests {
    use super::super::*;

    #[test]
    fn nothing_reaches_the_shelf_while_a_backup_is_put_back() {
        let state = AppState::default();
        *state.root.lock().unwrap() = Some(PathBuf::from("/regal"));
        assert!(root_of(&state).is_ok());
        state.restoring.store(true, std::sync::atomic::Ordering::SeqCst);
        assert_eq!(root_of(&state).unwrap_err(), RESTORING);
    }

    #[test]
    fn a_backup_folder_inside_the_shelf_is_refused() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("Regal");
        std::fs::create_dir_all(&root).unwrap();
        assert!(backup_folder_allowed(&root, &root.join("Sicherungen")).is_err());
        assert!(backup_folder_allowed(&root, tmp.path()).is_err());
        assert!(backup_folder_allowed(&root, &tmp.path().join("Regal Sicherungen")).is_ok());
    }

    #[test]
    fn only_pages_behind_a_change_are_renamed() {
        let at = "B/01 K/03 Mitte.md";
        assert!(renamed_by_change_at(at, at));
        assert!(renamed_by_change_at(at, "B/01 K/04 Danach.md"));
        assert!(renamed_by_change_at(at, "B/01 K/12 Spaeter.md"));
        assert!(!renamed_by_change_at(at, "B/01 K/02 Davor.md"));
        assert!(!renamed_by_change_at(at, "B/02 L/09 Anderes Kapitel.md"));
        assert!(!renamed_by_change_at(at, "C/01 K/09 Anderes Buch.md"));
        assert!(renamed_by_change_at("2025/B/01 K/03 Mitte.md", "2025/B/01 K/04 Danach.md"));
        assert!(!renamed_by_change_at("2025/B/01 K/03 Mitte.md", "B/01 K/04 Danach.md"));
        assert_eq!(title_of(at), "Mitte");
    }

    #[test]
    fn deleting_a_chapter_in_a_regal_is_a_chapter_change() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        std::fs::create_dir_all(r.join("2025/B/01 K")).unwrap();
        std::fs::write(r.join("2025/regal.json"), "{}").unwrap();
        std::fs::write(r.join("2025/B/01 K/01 S.md"), "x").unwrap();
        assert!(!deletes_a_page(r, "2025/B/01 K"));
        assert!(deletes_a_page(r, "2025/B/01 K/01 S.md"));
        assert!(deletes_a_page(r, "B/01 K/01 S.md") || !r.join("B").exists());
    }

    #[test]
    fn print_files_go_into_folio_druck_with_a_safe_name() {
        let tmp = tempfile::tempdir().unwrap();
        let p = print_target(tmp.path(), "Mustermann, Max: 123/456 2026-12-02 15-04.pdf");
        assert_eq!(p.parent().unwrap(), tmp.path().join("Folio Druck"));
        let name = p.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.ends_with(".pdf") && !name.contains('/') && !name.contains(':'), "{name}");
        let pdf = tmp.path().join("x.pdf");
        assert!(write_export(&pdf, b"%PDF").is_ok(), "Speichern unter… als PDF");
        assert!(write_export(&tmp.path().join("x.exe"), b"x").is_err());
    }
}
