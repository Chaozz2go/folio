//! Regale as folders: a folder directly in the shelf folder holding books.
//! Ids are `Book` or `Regal/Book`, followed by `/NN Chapter` and `/NN Page.ext`.

use std::fs;
use std::path::{Path, PathBuf};

use super::names::split_prefix;

/// Marks a folder as a Regal (written by Folio when it creates one).
pub const REGAL_FILE: &str = "regal.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Regal,
    Book,
    Chapter,
    Page,
}

fn subdirs(dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(rd) = fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<(String, PathBuf)> = rd
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
        .filter(|(n, _)| !n.starts_with('.'))
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// A folder that is a book: it has a `buch.json` or numbered chapter folders.
/// Whether a folder is a book: it has a `buch.json` or numbered chapters ("01 …").
pub fn looks_like_book(dir: &Path) -> bool {
    dir.join("buch.json").is_file() || subdirs(dir).iter().any(|(n, _)| split_prefix(n).0.is_some())
}

/// Whether the folder `name` directly in the shelf folder is a Regal: it carries a
/// `regal.json`, or (made in the Explorer) it is no book itself but holds books.
pub fn is_regal(root: &Path, name: &str) -> bool {
    if name.is_empty() || name.starts_with('.') || name.contains('/') {
        return false;
    }
    let dir = root.join(name);
    if !dir.is_dir() {
        return false;
    }
    if dir.join(REGAL_FILE).is_file() {
        return true;
    }
    // Only books Folio made (with their buch.json) turn an Explorer folder into a Regal:
    // a book made elsewhere may well have plain folders holding numbered ones.
    !looks_like_book(&dir) && subdirs(&dir).iter().any(|(_, p)| p.join("buch.json").is_file())
}

/// Writes the `regal.json` of a Regal made in the Explorer, so it stays a Regal
/// even when its last book leaves.
pub fn ensure_marker(root: &Path, name: &str) {
    let marker = root.join(name).join(REGAL_FILE);
    if root.join(name).is_dir() && !marker.exists() {
        let _ = fs::write(marker, "{}\n");
    }
}

/// 1 for a book, 2 for a chapter, 3 for a page (the levels the shelf operations use).
pub fn level_no(root: &Path, id: &str) -> Option<usize> {
    match level(root, id)? {
        Level::Regal => None,
        Level::Book => Some(1),
        Level::Chapter => Some(2),
        Level::Page => Some(3),
    }
}

/// The Regale of the shelf, by name.
pub fn regale(root: &Path) -> Vec<String> {
    let mut names: Vec<String> = subdirs(root).into_iter().map(|(n, _)| n).filter(|n| is_regal(root, n)).collect();
    names.sort_by_key(|n| n.to_lowercase());
    names
}

/// Every book of the shelf as (id, folder): on top and inside Regale.
pub fn book_dirs(root: &Path) -> Vec<(String, PathBuf)> {
    let mut out = Vec::new();
    for (name, path) in subdirs(root) {
        if is_regal(root, &name) {
            out.extend(subdirs(&path).into_iter().map(|(b, p)| (format!("{name}/{b}"), p)));
        } else {
            out.push((name, path));
        }
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// What an id names, judged by its parts and whether the first part is a Regal.
pub fn level(root: &Path, id: &str) -> Option<Level> {
    let parts = id.split('/').count();
    let first = id.split('/').next().unwrap_or_default();
    let below = parts.checked_sub(usize::from(is_regal(root, first)))?;
    match below {
        0 => Some(Level::Regal),
        1 => Some(Level::Book),
        2 => Some(Level::Chapter),
        3 => Some(Level::Page),
        _ => None,
    }
}

/// The book of a book, chapter or page id; `None` for a Regal or a bad id.
pub fn book_of(root: &Path, id: &str) -> Option<String> {
    match level(root, id)? {
        Level::Regal => None,
        Level::Book => Some(id.to_string()),
        Level::Chapter => Some(book_of_chapter(id).to_string()),
        Level::Page => Some(book_of_page(id).to_string()),
    }
}

/// Everything but the last `n` parts of an id.
fn drop_last(id: &str, n: usize) -> &str {
    let mut end = id.len();
    for _ in 0..n {
        end = id[..end].rfind('/').unwrap_or(0);
    }
    &id[..end]
}

/// The book of a page id (`[Regal/]Book/NN Chapter/NN Page`).
pub fn book_of_page(page_id: &str) -> &str {
    drop_last(page_id, 2)
}

/// The book of a chapter id (`[Regal/]Book/NN Chapter`).
pub fn book_of_chapter(chapter_id: &str) -> &str {
    drop_last(chapter_id, 1)
}

/// The Regal of a book id, if it stands in one.
pub fn regal_of(book_id: &str) -> Option<&str> {
    book_id.split_once('/').map(|(r, _)| r)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make(root: &Path, rel: &str) {
        let p = root.join(rel);
        if rel.ends_with('/') {
            fs::create_dir_all(p).unwrap();
        } else {
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, "{}").unwrap();
        }
    }

    fn shelf() -> tempfile::TempDir {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        make(r, "2025/regal.json");
        make(r, "2025/Max/buch.json");
        make(r, "2025/Max/01 Akte/");
        make(r, "2026/Anna/buch.json");
        make(r, "IT/01 K/");
        make(r, "Neu/");
        make(r, ".buchapp/verlauf/");
        tmp
    }

    #[test]
    fn recognizes_marked_and_hand_made_regale() {
        let tmp = shelf();
        let r = tmp.path();
        assert!(is_regal(r, "2025"));
        assert!(is_regal(r, "2026"), "made in the Explorer, books inside");
        assert!(!is_regal(r, "IT"));
        assert!(!is_regal(r, "Neu"));
        assert!(!is_regal(r, ".buchapp"));
        assert_eq!(regale(r), ["2025", "2026"]);
    }

    #[test]
    fn lists_books_on_top_and_in_regale() {
        let tmp = shelf();
        let ids: Vec<String> = book_dirs(tmp.path()).into_iter().map(|(id, _)| id).collect();
        assert_eq!(ids, ["2025/Max", "2026/Anna", "IT", "Neu"]);
    }

    #[test]
    fn splits_ids_by_level() {
        let tmp = shelf();
        let r = tmp.path();
        assert_eq!(level(r, "2025"), Some(Level::Regal));
        assert_eq!(level(r, "2025/Max"), Some(Level::Book));
        assert_eq!(level(r, "2025/Max/01 Akte"), Some(Level::Chapter));
        assert_eq!(level(r, "2025/Max/01 Akte/01 A.pdf"), Some(Level::Page));
        assert_eq!(level(r, "IT/01 K/01 S.md"), Some(Level::Page));
        assert_eq!(level(r, "IT"), Some(Level::Book));
        assert_eq!(level(r, "IT/01 K/01 S.md/x"), None);
        assert_eq!(book_of(r, "2025/Max/01 Akte/01 A.pdf").as_deref(), Some("2025/Max"));
        assert_eq!(book_of(r, "IT/01 K").as_deref(), Some("IT"));
        assert_eq!(book_of(r, "2025"), None);
        assert_eq!(book_of_page("2025/Max/01 Akte/01 A.pdf"), "2025/Max");
        assert_eq!(book_of_page("IT/01 K/01 S.md"), "IT");
        assert_eq!(book_of_chapter("IT/01 K"), "IT");
        assert_eq!(book_of_chapter("2025/Max/01 Akte"), "2025/Max");
        assert_eq!(regal_of("2025/Max"), Some("2025"));
        assert_eq!(regal_of("IT"), None);
    }

    #[test]
    fn only_folio_books_make_an_explorer_folder_a_regal() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        // a book made outside Folio: no buch.json, a plain subfolder holding numbered ones
        make(r, "Projekt/Unterlagen/01 Teil/");
        assert!(!is_regal(r, "Projekt"));
        make(r, "2027/Anna/buch.json");
        assert!(is_regal(r, "2027"));
    }
}
