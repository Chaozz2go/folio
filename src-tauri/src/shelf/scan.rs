//! Reads the shelf folder structure into the model types.

use std::fs;
use std::path::Path;

use serde::Deserialize;

use super::fsutil::resolve;
use super::names::{color_for, split_prefix};
use super::{Book, BookSummary, Chapter, Page, PageKind, Result, ShelfError};

pub(super) const COVER_NAMES: [&str; 4] = ["cover.jpg", "cover.jpeg", "cover.png", "cover.webp"];
const IMAGES_DIR: &str = "bilder";
const FILES_DIR: &str = "dateien";

#[derive(Deserialize, Default)]
struct BuchJson {
    titel: Option<String>,
    farbe: Option<String>,
    regal: Option<String>,
    untertitel: Option<String>,
    symbol: Option<String>,
    favorit: Option<bool>,
    /// `false`: kept out of the backups.
    sicherung: Option<bool>,
    /// `true`: locked against changes by mistake.
    gesperrt: Option<bool>,
    art: Option<String>,
    /// Page paths relative to the book, e.g. "01 Einstieg/02 Installation.md".
    lesezeichen: Option<Vec<String>>,
}

pub fn scan_shelf(root: &Path) -> Result<Vec<BookSummary>> {
    if !root.is_dir() {
        return Err(std::io::Error::from(std::io::ErrorKind::NotFound).into());
    }
    let mut books = Vec::new();
    for (id, dir) in super::regal::book_dirs(root) {
        // One unreadable book must not hide the whole shelf.
        let Ok(book) = read_book(&dir, &id) else { continue };
        books.push(book.summary);
    }
    books.sort_by_key(|b| b.title.to_lowercase());
    Ok(books)
}

pub fn load_book(root: &Path, book_id: &str) -> Result<Book> {
    if super::regal::level(root, book_id) != Some(super::regal::Level::Book) {
        return Err(ShelfError::Invalid(format!("book id: {book_id}")));
    }
    let dir = resolve(root, book_id)?;
    if !dir.is_dir() {
        return Err(ShelfError::NotFound(book_id.to_string()));
    }
    read_book(&dir, book_id)
}

fn is_hidden(name: &str) -> bool {
    name.starts_with('.')
}

fn read_book(dir: &Path, name: &str) -> Result<Book> {
    let meta: BuchJson = fs::read_to_string(dir.join("buch.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let chapters = read_chapters(dir, name)?;
    let folder = name.rsplit('/').next().unwrap_or(name);
    let in_regal = super::regal::regal_of(name);
    let summary = BookSummary {
        id: name.to_string(),
        title: meta.titel.unwrap_or_else(|| folder.to_string()),
        color: meta.farbe.unwrap_or_else(|| color_for(folder).to_string()),
        cover: find_cover(dir),
        chapter_count: chapters.len(),
        page_count: chapters.iter().map(|c| c.pages.len()).sum(),
        regal: in_regal
            .map(str::to_string)
            .or_else(|| meta.regal.map(|r| r.trim().to_string()).filter(|r| !r.is_empty())),
        regal_folder: in_regal.is_some(),
        subtitle: meta.untertitel.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        icon: meta.symbol.filter(|s| valid_icon(s)),
        modified: chapters.iter().flat_map(|c| &c.pages).filter_map(|p| p.modified).max(),
        favorite: meta.favorit.unwrap_or(false),
        backup: meta.sicherung.unwrap_or(true),
        locked: meta.gesperrt.unwrap_or(false),
        open_incidents: (meta.art.as_deref() == Some(super::incident::KIND)).then(|| super::incident::count_open(dir, name, &chapters)),
        kind: meta.art.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
    };
    let bookmarks = meta
        .lesezeichen
        .unwrap_or_default()
        .into_iter()
        .map(|rel| format!("{name}/{rel}"))
        .filter(|id| chapters.iter().any(|c| c.pages.iter().any(|p| &p.id == id)))
        .collect();
    Ok(Book { summary, chapters, bookmarks })
}

/// Symbol names are short lowercase words like `terminal` or `book-open`.
pub(super) fn valid_icon(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 32
        && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Modification time of a file in ms since 1970.
pub(super) fn modified_ms(path: &Path) -> Option<u64> {
    let t = fs::metadata(path).ok()?.modified().ok()?;
    Some(t.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64)
}

fn find_cover(dir: &Path) -> Option<String> {
    COVER_NAMES
        .iter()
        .map(|n| dir.join(n))
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
}

/// Sort key: prefixed entries first (by number), then unprefixed; ties by name.
fn sort_key(display_source: &str) -> (bool, u32, String) {
    let (prefix, rest) = split_prefix(display_source);
    (prefix.is_none(), prefix.unwrap_or(0), rest.to_lowercase())
}

/// Names of the chapter folders of a book, in display order.
pub(super) fn chapter_names(book_dir: &Path) -> Result<Vec<String>> {
    let mut found = Vec::new();
    for entry in fs::read_dir(book_dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_hidden(&name) || name == IMAGES_DIR || name == FILES_DIR || name == super::hefte::COVERS || !entry.file_type()?.is_dir() {
            continue;
        }
        found.push(name);
    }
    found.sort_by_key(|name| sort_key(name));
    Ok(found)
}

/// File names of the pages of a chapter, in display order.
pub(super) fn page_names(chapter_dir: &Path) -> Result<Vec<String>> {
    Ok(list_pages(chapter_dir)?.into_iter().map(|(_, name, _)| name).collect())
}

fn read_chapters(book_dir: &Path, book_id: &str) -> Result<Vec<Chapter>> {
    chapter_names(book_dir)?
        .into_iter()
        .map(|name| {
            let id = format!("{book_id}/{name}");
            let pages = read_pages(&book_dir.join(&name), &id)?;
            Ok(Chapter { title: split_prefix(&name).1.to_string(), id, pages })
        })
        .collect()
}

fn read_pages(chapter_dir: &Path, chapter_id: &str) -> Result<Vec<Page>> {
    Ok(list_pages(chapter_dir)?
        .into_iter()
        .map(|(stem, name, kind)| Page {
            modified: modified_ms(&chapter_dir.join(&name)),
            id: format!("{chapter_id}/{name}"),
            title: split_prefix(&stem).1.to_string(),
            kind,
        })
        .collect())
}

/// Files that belong to programs, not to the user: Office lock files, Windows
/// thumbnails, half-written files of Folio itself.
fn is_junk(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.starts_with("~$")
        || lower == "thumbs.db"
        || lower == "desktop.ini"
        || lower.ends_with(".buchapp-tmp")
        || lower.ends_with(".part")
        || lower.ends_with(".crdownload")
}

/// (stem, file name, kind) of every page of a chapter, in display order.
fn list_pages(chapter_dir: &Path) -> Result<Vec<(String, String, PageKind)>> {
    let mut found = Vec::new();
    for entry in fs::read_dir(chapter_dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_hidden(&name) || !entry.file_type()?.is_file() || is_junk(&name) {
            continue;
        }
        let (stem, ext) = name.rsplit_once('.').filter(|(s, _)| !s.is_empty()).unwrap_or((name.as_str(), ""));
        let kind = match ext.to_lowercase().as_str() {
            "md" => PageKind::Markdown,
            "pdf" => PageKind::Pdf,
            "epub" => PageKind::Epub,
            // Other files only when Folio numbered them (put in through Folio): what
            // someone copied in by hand is never listed, renumbered or renamed.
            _ if split_prefix(stem).0.is_some() => PageKind::File,
            _ => continue,
        };
        found.push((stem.to_string(), name.clone(), kind));
    }
    found.sort_by_key(|(stem, _, _)| sort_key(stem));
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn touch(root: &Path, rel: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, "").unwrap();
    }

    #[test]
    fn scan_reads_buch_json_and_falls_back() {
        let tmp = TempDir::new().unwrap();
        fs::create_dir_all(tmp.path().join("A")).unwrap();
        fs::write(
            tmp.path().join("A/buch.json"),
            r##"{"titel":"Rust: Basics","farbe":"#123456"}"##,
        )
        .unwrap();
        fs::create_dir_all(tmp.path().join("B")).unwrap();
        fs::create_dir_all(tmp.path().join("C")).unwrap();
        fs::write(tmp.path().join("C/buch.json"), "not json").unwrap();

        let books = scan_shelf(tmp.path()).unwrap();
        let a = books.iter().find(|b| b.id == "A").unwrap();
        assert_eq!(a.title, "Rust: Basics");
        assert_eq!(a.color, "#123456");
        let b = books.iter().find(|b| b.id == "B").unwrap();
        assert_eq!(b.title, "B");
        assert_eq!(b.color, color_for("B"));
        let c = books.iter().find(|b| b.id == "C").unwrap();
        assert_eq!(c.title, "C");
        let titles: Vec<_> = books.iter().map(|b| b.title.as_str()).collect();
        assert_eq!(titles, ["B", "C", "Rust: Basics"]);
    }

    #[test]
    fn scan_reads_subtitle_icon_and_last_change() {
        let tmp = TempDir::new().unwrap();
        touch(tmp.path(), "A/01 K/01 x.md");
        fs::write(
            tmp.path().join("A/buch.json"),
            r#"{"untertitel":"  Systeme und Dienste ","symbol":"terminal"}"#,
        )
        .unwrap();
        touch(tmp.path(), "B/leer.txt");
        fs::write(tmp.path().join("B/buch.json"), r#"{"untertitel":" ","symbol":"../böse"}"#).unwrap();

        let books = scan_shelf(tmp.path()).unwrap();
        let a = books.iter().find(|b| b.id == "A").unwrap();
        assert_eq!(a.subtitle.as_deref(), Some("Systeme und Dienste"));
        assert_eq!(a.icon.as_deref(), Some("terminal"));
        assert!(a.modified.is_some_and(|m| m > 0));
        let b = books.iter().find(|b| b.id == "B").unwrap();
        assert_eq!(b.subtitle, None);
        assert_eq!(b.icon, None);
        assert_eq!(b.modified, None);
    }

    #[test]
    fn scan_finds_cover_and_counts() {
        let tmp = TempDir::new().unwrap();
        touch(tmp.path(), "Buch/cover.png");
        touch(tmp.path(), "Buch/01 A/01 x.md");
        touch(tmp.path(), "Buch/01 A/02 y.md");
        touch(tmp.path(), "Buch/02 B/z.pdf");
        fs::create_dir_all(tmp.path().join(".buchapp")).unwrap();

        let books = scan_shelf(tmp.path()).unwrap();
        assert_eq!(books.len(), 1);
        let b = &books[0];
        let expected = tmp.path().join("Buch").join("cover.png");
        assert_eq!(b.cover.as_deref(), Some(expected.to_string_lossy().as_ref()));
        assert_eq!((b.chapter_count, b.page_count), (2, 3));
    }

    #[test]
    fn load_book_orders_and_ignores_unknown() {
        let tmp = TempDir::new().unwrap();
        touch(tmp.path(), "Buch/02 B/02 y.md");
        touch(tmp.path(), "Buch/02 B/01 x.pdf");
        touch(tmp.path(), "Buch/02 B/Notizen.md");
        touch(tmp.path(), "Buch/02 B/bild.png");
        fs::create_dir_all(tmp.path().join("Buch/01 A")).unwrap();
        fs::create_dir_all(tmp.path().join("Buch/bilder")).unwrap();
        fs::create_dir_all(tmp.path().join("Buch/.buchapp")).unwrap();
        touch(tmp.path(), "Buch/readme.txt");

        let book = load_book(tmp.path(), "Buch").unwrap();
        let titles: Vec<_> = book.chapters.iter().map(|c| c.title.as_str()).collect();
        assert_eq!(titles, ["A", "B"]);
        let pages: Vec<_> =
            book.chapters[1].pages.iter().map(|p| (p.title.as_str(), p.kind)).collect();
        assert_eq!(
            pages,
            [("x", PageKind::Pdf), ("y", PageKind::Markdown), ("Notizen", PageKind::Markdown)]
        );
    }

    #[test]
    fn epubs_are_pages_of_their_own_kind() {
        let tmp = TempDir::new().unwrap();
        touch(tmp.path(), "Buch/01 A/01 Roman.epub");
        touch(tmp.path(), "Buch/01 A/Handbuch.EPUB");
        let book = load_book(tmp.path(), "Buch").unwrap();
        let pages: Vec<_> = book.chapters[0].pages.iter().map(|p| (p.title.as_str(), p.kind)).collect();
        assert_eq!(pages, [("Roman", PageKind::Epub), ("Handbuch", PageKind::Epub)]);
    }

    #[test]
    fn ids_use_forward_slashes() {
        let tmp = TempDir::new().unwrap();
        touch(tmp.path(), "Book/02 B/01 x.pdf");
        let book = load_book(tmp.path(), "Book").unwrap();
        assert_eq!(book.chapters[0].id, "Book/02 B");
        assert_eq!(book.chapters[0].pages[0].id, "Book/02 B/01 x.pdf");
    }

    #[test]
    fn leftover_renumber_temp_entries_stay_visible() {
        let tmp = TempDir::new().unwrap();
        touch(tmp.path(), "Buch/01 A/01 x.md");
        touch(tmp.path(), "Buch/01 A/__buchapp_tmp_deadbeef_1.md");
        touch(tmp.path(), "Buch/__buchapp_tmp_deadbeef_0/01 y.pdf");
        let book = load_book(tmp.path(), "Buch").unwrap();
        let chapters: Vec<_> = book.chapters.iter().map(|c| c.title.as_str()).collect();
        assert_eq!(chapters, ["A", "__buchapp_tmp_deadbeef_0"]);
        let pages: Vec<_> = book.chapters[0].pages.iter().map(|p| p.title.as_str()).collect();
        assert_eq!(pages, ["x", "__buchapp_tmp_deadbeef_1"]);
        assert_eq!(book.chapters[1].pages.len(), 1);
    }

    #[test]
    fn load_book_rejects_bad_ids() {
        let tmp = TempDir::new().unwrap();
        assert!(matches!(load_book(tmp.path(), "nope"), Err(ShelfError::NotFound(_))));
        assert!(matches!(load_book(tmp.path(), "../x"), Err(ShelfError::Invalid(_))));
    }
}
