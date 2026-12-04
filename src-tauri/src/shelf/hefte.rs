//! The "Hefte" book: magazines as PDF pages, one chapter per year ("2025"), newest year first;
//! the issues of a year in their order. Kept out of the backups from the start.

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use super::fsutil::atomic_write;
use super::names::sanitize_name;
use super::ops::{create_book, create_chapter, insert_entry, reorder_chapters, set_book_style, set_meta_key};
use super::scan::load_book;
use super::{BookSummary, Page, PageKind, Result, ShelfError};

/// `"art"` of a Hefte book in its buch.json.
pub const KIND: &str = "hefte";
/// The chapter of issues whose file name names no year.
pub const NO_YEAR: &str = "Ohne Jahr";
/// Folder (in the book) with the cover pictures, `<page title>.jpg`. No leading dot: the asset
/// protocol does not serve dot folders on Linux; it is never a chapter (see `chapter_names`).
pub const COVERS: &str = "titelbilder";

/// Year and issue from a file name: `ct.25.03` → (2025, 3), `c't 2025-03` → (2025, 3),
/// `Make 4-2023` → (2023, 4). A year is 1980–2099.
pub fn issue_of(stem: &str) -> (Option<u16>, Option<u16>) {
    // Runs of digits with where they start and end.
    let mut runs: Vec<(usize, usize, &str)> = Vec::new();
    let bytes = stem.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            runs.push((start, i, &stem[start..i]));
        } else {
            i += 1;
        }
    }
    let num = |s: &str| s.parse::<u16>().ok();
    let issue_ok = |n: u16| (1..=53).contains(&n);
    // A four-digit year; the issue is the number right after it, else right before it.
    if let Some(k) = runs.iter().position(|(_, _, d)| d.len() == 4 && num(d).is_some_and(|y| (1980..=2099).contains(&y))) {
        let year = num(runs[k].2);
        let after = runs.get(k + 1).and_then(|r| num(r.2)).filter(|n| issue_ok(*n));
        let before = k.checked_sub(1).and_then(|j| num(runs[j].2)).filter(|n| issue_ok(*n));
        return (year, after.or(before));
    }
    // heise style: two digits, a dot, dash or underscore, two digits ("25.03").
    for w in runs.windows(2) {
        let (a, b) = (w[0], w[1]);
        let joined = b.0 == a.1 + 1 && matches!(bytes[a.1], b'.' | b'_' | b'-');
        if joined
            && a.2.len() == 2
            && (1..=2).contains(&b.2.len())
            && let (Some(y), Some(n)) = (num(a.2), num(b.2))
            && issue_ok(n)
        {
            return (Some(if y >= 80 { 1900 + y } else { 2000 + y }), Some(n));
        }
    }
    (None, None)
}

/// A new Hefte book: no pages yet, kept out of the backups.
pub fn create_hefte(root: &Path, title: &str) -> Result<BookSummary> {
    let book = create_book(root, title)?;
    set_meta_key(root, &book.id, "art", Value::String(KIND.into()))?;
    set_meta_key(root, &book.id, "farbe", Value::String("#7a2e3a".into()))?;
    set_meta_key(root, &book.id, "sicherung", Value::Bool(false))?;
    let _ = set_book_style(root, &book.id, Some("Zeitschriften und PDF-Hefte"), Some("newspaper"));
    // The empty "Kapitel 1 / Seite 1" of a new book goes: chapters come with the issues.
    for chapter in load_book(root, &book.id)?.chapters {
        let _ = fs::remove_dir_all(root.join(&chapter.id));
    }
    super::ops::summary(root, &book.id)
}

/// The file types a Hefte book takes.
pub fn takes(file_name: &str) -> bool {
    let lower = file_name.to_lowercase();
    lower.ends_with(".pdf") || lower.ends_with(".epub")
}

fn chapter_rank(title: &str) -> (u8, i32) {
    match title.parse::<u16>() {
        Ok(y) if (1980..=2099).contains(&y) => (0, -i32::from(y)),
        _ if title == NO_YEAR => (2, 0),
        _ => (1, 0),
    }
}

fn page_rank(title: &str) -> (u16, String) {
    (issue_of(title).1.unwrap_or(u16::MAX), title.to_lowercase())
}

/// Puts an issue (`file_name`, written by `write`) into its year's chapter, at its place.
pub fn add_heft(
    root: &Path,
    book_id: &str,
    file_name: &str,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<Page> {
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    let Some((stem, ext)) = leaf.rsplit_once('.').filter(|(s, _)| !s.trim().is_empty()) else {
        return Err(ShelfError::Invalid(format!("„{leaf}“ ist keine PDF- oder EPUB-Datei.")));
    };
    if !takes(leaf) {
        return Err(ShelfError::Invalid(format!("„{leaf}“ ist keine PDF- oder EPUB-Datei.")));
    }
    // The whole name is the title: a leading year ("2025 03 c't") is no order number here.
    let title = sanitize_name(stem.trim());
    if title.trim_matches(['-', '_', '.', ' ']).is_empty() {
        return Err(ShelfError::Invalid(format!("„{leaf}“ hat keinen brauchbaren Namen.")));
    }
    // One issue at a time: two at once could each make the same year's chapter.
    static ADDING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _one = ADDING.lock().unwrap_or_else(|e| e.into_inner());
    let book = load_book(root, book_id)?;
    if book.chapters.iter().flat_map(|c| &c.pages).any(|p| p.title.eq_ignore_ascii_case(&title)) {
        return Err(ShelfError::Invalid(format!("„{title}“ ist schon im Buch.")));
    }
    let chapter_title = issue_of(&title).0.map_or_else(|| NO_YEAR.to_string(), |y| y.to_string());
    let book = match book.chapters.iter().any(|c| c.title == chapter_title) {
        true => book,
        false => {
            create_chapter(root, book_id, &chapter_title)?;
            let fresh = load_book(root, book_id)?;
            let mut ids: Vec<(usize, &str, &str)> =
                fresh.chapters.iter().enumerate().map(|(i, c)| (i, c.id.as_str(), c.title.as_str())).collect();
            ids.sort_by_key(|(i, _, t)| (chapter_rank(t), *i));
            let wanted: Vec<String> = ids.iter().map(|(_, id, _)| id.to_string()).collect();
            if wanted.iter().ne(fresh.chapters.iter().map(|c| &c.id)) {
                reorder_chapters(root, book_id, &wanted)?
            } else {
                fresh
            }
        }
    };
    let chapter = book
        .chapters
        .iter()
        .find(|c| c.title == chapter_title)
        .ok_or_else(|| ShelfError::Invalid(format!("Kapitel „{chapter_title}“ fehlt.")))?;
    let mine = page_rank(&title);
    let index = chapter.pages.iter().position(|p| page_rank(&p.title) > mine).unwrap_or(usize::MAX);
    let kind = super::ops::kind_of(ext);
    insert_entry(root, &chapter.id, &title, Some(&title), ext, kind, index, write)
}

/// A page's cover picture, if there is one at least as new as the file.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeftCover {
    pub page_id: String,
    pub cover: Option<String>,
}

fn cover_path(root: &Path, book_id: &str, title: &str) -> std::path::PathBuf {
    root.join(book_id).join(COVERS).join(format!("{title}.jpg"))
}

/// The covers of all issues of the book (missing or outdated ones as `None`).
pub fn covers(root: &Path, book_id: &str) -> Result<Vec<HeftCover>> {
    let book = load_book(root, book_id)?;
    let changed = |p: &Path| fs::metadata(p).and_then(|m| m.modified()).ok();
    Ok(book
        .chapters
        .iter()
        .flat_map(|c| &c.pages)
        .filter(|p| p.kind != PageKind::Markdown)
        .map(|p| {
            let path = cover_path(root, book_id, &p.title);
            let fresh = match (changed(&path), changed(&root.join(&p.id))) {
                (Some(cover), Some(file)) => cover >= file,
                _ => false,
            };
            HeftCover { page_id: p.id.clone(), cover: fresh.then(|| path.to_string_lossy().into_owned()) }
        })
        .collect())
}

/// Stores the cover picture (JPEG) of an issue; returns its path.
pub fn save_cover(root: &Path, page_id: &str, bytes: &[u8]) -> Result<String> {
    let book_id = super::regal::book_of_page(page_id);
    let book = load_book(root, book_id)?;
    let page = book
        .chapters
        .iter()
        .flat_map(|c| &c.pages)
        .find(|p| p.id == page_id)
        .ok_or_else(|| ShelfError::NotFound(page_id.to_string()))?;
    let path = cover_path(root, book_id, &page.title);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    atomic_write(&path, bytes)?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn add(root: &Path, book: &str, name: &str) -> Result<Page> {
        add_heft(root, book, name, |p| fs::write(p, "%PDF"))
    }

    fn layout(root: &Path, book: &str) -> Vec<(String, Vec<String>)> {
        load_book(root, book)
            .unwrap()
            .chapters
            .into_iter()
            .map(|c| (c.title, c.pages.into_iter().map(|p| p.title).collect()))
            .collect()
    }

    #[test]
    fn year_and_issue_from_file_names() {
        assert_eq!(issue_of("ct.25.03"), (Some(2025), Some(3)));
        assert_eq!(issue_of("ct_24_26"), (Some(2024), Some(26)));
        assert_eq!(issue_of("c't 2025-03"), (Some(2025), Some(3)));
        assert_eq!(issue_of("iX_2024_05"), (Some(2024), Some(5)));
        assert_eq!(issue_of("Make 4-2023"), (Some(2023), Some(4)));
        assert_eq!(issue_of("c't Jahresrückblick 2025"), (Some(2025), None));
        assert_eq!(issue_of("Sonderheft Linux"), (None, None));
        assert_eq!(issue_of("ct 1234 Seiten"), (None, None));
        assert_eq!(issue_of("ct.99.05"), (Some(1999), Some(5)));
        assert_eq!(issue_of("2025 03 c't"), (Some(2025), Some(3)));
    }

    #[test]
    fn a_new_hefte_book_is_empty_and_kept_out_of_backups() {
        let tmp = TempDir::new().unwrap();
        let book = create_hefte(tmp.path(), "Hefte").unwrap();
        assert_eq!(book.kind.as_deref(), Some(KIND));
        assert!(!book.backup);
        assert_eq!(book.chapter_count, 0);
    }

    #[test]
    fn issues_go_into_their_year_in_order() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_hefte(root, "Hefte").unwrap();
        for f in ["ct.25.03.pdf", "ct.24.26.pdf", "ct.25.01.pdf", "Sonderheft.pdf", "ct.26.01.pdf", "ct.25.12.pdf", "iX 2025-02.pdf"] {
            add(root, "Hefte", f).unwrap();
        }
        assert_eq!(
            layout(root, "Hefte"),
            vec![
                ("2026".to_string(), vec!["ct.26.01".to_string()]),
                ("2025".to_string(), vec!["ct.25.01".into(), "iX 2025-02".into(), "ct.25.03".into(), "ct.25.12".into()]),
                ("2024".to_string(), vec!["ct.24.26".to_string()]),
                (NO_YEAR.to_string(), vec!["Sonderheft".to_string()]),
            ]
        );
    }

    #[test]
    fn a_leading_year_stays_in_the_title() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_hefte(root, "Hefte").unwrap();
        add(root, "Hefte", "2025 03 c't.pdf").unwrap();
        add(root, "Hefte", "2025 Jahresrückblick.pdf").unwrap();
        assert_eq!(
            layout(root, "Hefte"),
            vec![("2025".to_string(), vec!["2025 03 c't".to_string(), "2025 Jahresrückblick".to_string()])]
        );
    }

    #[test]
    fn the_same_issue_twice_and_other_files_are_refused() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_hefte(root, "Hefte").unwrap();
        add(root, "Hefte", "ct.25.03.pdf").unwrap();
        let twice = add(root, "Hefte", "CT.25.03.PDF").unwrap_err().to_string();
        assert!(twice.contains("schon im Buch"), "{twice}");
        let other = add(root, "Hefte", "notizen.txt").unwrap_err().to_string();
        assert!(other.contains("keine PDF"), "{other}");
        assert_eq!(layout(root, "Hefte").len(), 1);
    }

    #[test]
    fn epub_issues_are_taken_too() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_hefte(root, "Hefte").unwrap();
        let page = add(root, "Hefte", "Make 2025-04.epub").unwrap();
        assert_eq!(page.kind, PageKind::Epub);
        assert!(page.id.starts_with("Hefte/01 2025/"), "{}", page.id);
        assert!(page.id.ends_with(".epub"));
    }

    #[test]
    fn covers_count_only_when_newer_than_the_issue() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_hefte(root, "Hefte").unwrap();
        let page = add(root, "Hefte", "ct.25.03.pdf").unwrap();
        assert_eq!(covers(root, "Hefte").unwrap(), vec![HeftCover { page_id: page.id.clone(), cover: None }]);
        let path = save_cover(root, &page.id, b"jpg").unwrap();
        assert!(path.ends_with("ct.25.03.jpg"));
        assert!(root.join("Hefte/titelbilder/ct.25.03.jpg").is_file());
        assert_eq!(covers(root, "Hefte").unwrap()[0].cover.as_deref(), Some(path.as_str()));
        // The issue was replaced later: the picture is old.
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(root.join(&page.id), "%PDF neu").unwrap();
        assert_eq!(covers(root, "Hefte").unwrap()[0].cover, None);
        // The cover folder is no chapter.
        assert_eq!(layout(root, "Hefte").len(), 1);
    }
}
