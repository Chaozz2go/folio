//! The introduction book "Willkommen bei Folio": every page shows what it explains.
//! The pages live in `src-tauri/guide/` and are built into the program.

use std::fs;
use std::path::Path;

use serde_json::{Map, Value};

use super::fsutil::atomic_write;
use super::names::unique_name;
use super::scan::load_book;
use super::{BookSummary, Result};

pub const TITLE: &str = "Willkommen bei Folio";
/// The page every guide starts on (also bookmarked).
pub const START_PAGE: &str = "01 Erste Schritte/01 Startseite.md";

/// (chapter folder, page file, Markdown) of every page, in order.
pub const PAGES: &[(&str, &str, &str)] = &[
    ("01 Erste Schritte", "01 Startseite.md", include_str!("../../guide/01 Erste Schritte/01 Startseite.md")),
    ("01 Erste Schritte", "02 Lesen und Bearbeiten.md", include_str!("../../guide/01 Erste Schritte/02 Lesen und Bearbeiten.md")),
    ("01 Erste Schritte", "03 Bücher, Kapitel und Seiten.md", include_str!("../../guide/01 Erste Schritte/03 Bücher, Kapitel und Seiten.md")),
    ("01 Erste Schritte", "04 Navigation und Startseite.md", include_str!("../../guide/01 Erste Schritte/04 Navigation und Startseite.md")),
    ("02 Schreiben", "01 Text gestalten.md", include_str!("../../guide/02 Schreiben/01 Text gestalten.md")),
    ("02 Schreiben", "02 Hinweisboxen.md", include_str!("../../guide/02 Schreiben/02 Hinweisboxen.md")),
    ("02 Schreiben", "03 Code.md", include_str!("../../guide/02 Schreiben/03 Code.md")),
    ("02 Schreiben", "04 Diagramme.md", include_str!("../../guide/02 Schreiben/04 Diagramme.md")),
    ("02 Schreiben", "05 Verweise und Backlinks.md", include_str!("../../guide/02 Schreiben/05 Verweise und Backlinks.md")),
    ("02 Schreiben", "06 Bilder, Musik und Dateien.md", include_str!("../../guide/02 Schreiben/06 Bilder, Musik und Dateien.md")),
    ("03 Finden und Ordnen", "01 Suche.md", include_str!("../../guide/03 Finden und Ordnen/01 Suche.md")),
    ("03 Finden und Ordnen", "02 Favoriten, Lesezeichen und Regale.md", include_str!("../../guide/03 Finden und Ordnen/02 Favoriten, Lesezeichen und Regale.md")),
    ("03 Finden und Ordnen", "03 Vorlagen.md", include_str!("../../guide/03 Finden und Ordnen/03 Vorlagen.md")),
    ("03 Finden und Ordnen", "04 Meine Aufgaben.md", include_str!("../../guide/03 Finden und Ordnen/04 Meine Aufgaben.md")),
    ("03 Finden und Ordnen", "05 Hefte und E-Books.md", include_str!("../../guide/03 Finden und Ordnen/05 Hefte und E-Books.md")),
    ("04 Sicherheit und Export", "01 Verlauf und Backups.md", include_str!("../../guide/04 Sicherheit und Export/01 Verlauf und Backups.md")),
    ("04 Sicherheit und Export", "02 Export als PDF und Word.md", include_str!("../../guide/04 Sicherheit und Export/02 Export als PDF und Word.md")),
    ("04 Sicherheit und Export", "03 Deine Daten.md", include_str!("../../guide/04 Sicherheit und Export/03 Deine Daten.md")),
    ("05 Zusammenarbeit", "01 Team-Ordner.md", include_str!("../../guide/05 Zusammenarbeit/01 Team-Ordner.md")),
    ("05 Zusammenarbeit", "02 Incident-Buch.md", include_str!("../../guide/05 Zusammenarbeit/02 Incident-Buch.md")),
    ("05 Zusammenarbeit", "03 Kommentare und Neuigkeiten.md", include_str!("../../guide/05 Zusammenarbeit/03 Kommentare und Neuigkeiten.md")),
    ("05 Zusammenarbeit", "04 Akten.md", include_str!("../../guide/05 Zusammenarbeit/04 Akten.md")),
    ("05 Zusammenarbeit", "05 Incidents-Übersicht.md", include_str!("../../guide/05 Zusammenarbeit/05 Incidents-Übersicht.md")),
    ("05 Zusammenarbeit", "06 Team-Übersicht.md", include_str!("../../guide/05 Zusammenarbeit/06 Team-Übersicht.md")),
    ("05 Zusammenarbeit", "07 Server-Logbuch.md", include_str!("../../guide/05 Zusammenarbeit/07 Server-Logbuch.md")),
];

/// Marks a shelf that Folio has set up (so a deleted guide does not come back).
const PREPARED: &str = ".buchapp/eingerichtet";

/// Sets a shelf up the first time Folio opens it: the folder, and — when it holds no books
/// yet — the standard Regal with the introduction book in it. Once per shelf; returns the
/// guide when it was made.
pub fn prepare_shelf(root: &Path) -> Result<Option<BookSummary>> {
    fs::create_dir_all(root)?;
    let marker = root.join(PREPARED);
    if marker.exists() {
        return Ok(None);
    }
    let empty = super::scan::scan_shelf(root)?.is_empty();
    let guide = if empty {
        let book = create_guide(root)?;
        Some(super::ops::set_regal(root, &book.id, Some(super::ops::DEFAULT_REGAL))?)
    } else {
        None
    };
    if let Some(dir) = marker.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(&marker, "")?;
    Ok(guide)
}

/// Writes the guide as a new book (a new folder if the name is taken) and
/// returns it. Links inside the guide are relative, so a renamed folder is fine.
pub fn create_guide(root: &Path) -> Result<BookSummary> {
    let folder = unique_name(root, TITLE, "");
    let dir = root.join(&folder);
    fs::create_dir(&dir)?;
    let write_all = || -> Result<()> {
        let mut meta = Map::new();
        meta.insert("titel".into(), Value::String(TITLE.into()));
        meta.insert("farbe".into(), Value::String("#24555e".into()));
        meta.insert("untertitel".into(), Value::String("Alles, was Folio kann – zum Ausprobieren".into()));
        meta.insert("symbol".into(), Value::String("lightbulb".into()));
        meta.insert("favorit".into(), Value::Bool(true));
        meta.insert("lesezeichen".into(), Value::Array(vec![Value::String(START_PAGE.into())]));
        let mut json = serde_json::to_string_pretty(&meta).unwrap_or_default();
        json.push('\n');
        atomic_write(&dir.join("buch.json"), json.as_bytes())?;
        for (chapter, page, text) in PAGES {
            let chapter_dir = dir.join(chapter);
            fs::create_dir_all(&chapter_dir)?;
            // Built-in files use CRLF on Windows checkouts; pages are stored with LF.
            atomic_write(&chapter_dir.join(page), text.replace("\r\n", "\n").as_bytes())?;
        }
        Ok(())
    };
    if let Err(e) = write_all() {
        let _ = fs::remove_dir_all(&dir);
        return Err(e);
    }
    Ok(load_book(root, &folder)?.summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shelf::links::{markdown_pages, resolve};
    use tempfile::TempDir;

    #[test]
    fn a_new_shelf_gets_the_standard_regal_with_the_guide_once() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().join("Bücherregal");
        let guide = prepare_shelf(&root).unwrap().expect("a fresh shelf gets the guide");
        assert_eq!(guide.id, format!("{}/{TITLE}", super::super::ops::DEFAULT_REGAL));
        assert!(root.join(super::super::ops::DEFAULT_REGAL).join(super::super::regal::REGAL_FILE).is_file());
        assert!(root.join(&guide.id).join("buch.json").is_file());
        // once only: deleted later, it does not come back
        fs::remove_dir_all(root.join(&guide.id)).unwrap();
        assert!(prepare_shelf(&root).unwrap().is_none());
        assert!(!root.join(&guide.id).exists());
        // a shelf that has books already gets nothing
        let full = tmp.path().join("Voll");
        fs::create_dir_all(full.join("Handbuch")).unwrap();
        fs::write(full.join("Handbuch/buch.json"), "{}").unwrap();
        assert!(prepare_shelf(&full).unwrap().is_none());
        assert!(!full.join(super::super::ops::DEFAULT_REGAL).exists());
    }

    #[test]
    fn creates_the_guide_with_cover_favorite_and_bookmark() {
        let tmp = TempDir::new().unwrap();
        let book = create_guide(tmp.path()).unwrap();
        assert_eq!(book.title, TITLE);
        assert_eq!(book.icon.as_deref(), Some("lightbulb"));
        assert!(book.favorite);
        assert_eq!(book.page_count, PAGES.len());
        let full = load_book(tmp.path(), &book.id).unwrap();
        assert_eq!(full.bookmarks, vec![format!("{}/{START_PAGE}", book.id)]);
        assert_eq!(full.chapters[0].pages[0].title, "Startseite");
        // A second guide goes into its own folder.
        let again = create_guide(tmp.path()).unwrap();
        assert_ne!(again.id, book.id);
        assert_eq!(again.title, TITLE);
    }

    #[test]
    fn every_link_in_the_guide_reaches_a_page_of_it() {
        let tmp = TempDir::new().unwrap();
        let book = create_guide(tmp.path()).unwrap();
        let pages: Vec<String> = markdown_pages(tmp.path()).into_iter().map(|(id, _)| id).collect();
        let link = regex_lite_links;
        let mut checked = 0;
        for (chapter, page, text) in PAGES {
            let id = format!("{}/{chapter}/{page}", book.id);
            for dest in link(text) {
                if dest.starts_with("http") {
                    continue;
                }
                let target = resolve(&id, &dest).unwrap_or_default();
                assert!(pages.contains(&target), "{id}: link {dest} -> {target} not found");
                checked += 1;
            }
        }
        assert!(checked > 15, "only {checked} links checked");
    }

    /// Destinations of `[text](dest)` links (enough for the guide's own text).
    fn regex_lite_links(md: &str) -> Vec<String> {
        let mut out = Vec::new();
        let mut rest = md;
        while let Some(i) = rest.find("](") {
            rest = &rest[i + 2..];
            if let Some(end) = rest.find(')') {
                out.push(rest[..end].to_string());
                rest = &rest[end..];
            }
        }
        out
    }
}
