//! The introduction book "Willkommen bei Folio": every page shows what it explains.
//! The pages live in `src-tauri/guide/` and are built into the program.
//!
//! Next to it the "Beispiel-Handbuch" (`src-tauri/beispiel/`): a small IT handbook
//! where links, tasks, tables, code, diagrams, an image and attachments work together.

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

pub const SAMPLE_TITLE: &str = "Beispiel-Handbuch";
/// The page the sample book starts on (also bookmarked).
pub const SAMPLE_START: &str = "01 Start/01 Willkommen im Beispiel-Handbuch.md";

/// (chapter folder, file, content) of every page and file of the sample book, in order.
/// Files that are no Markdown (`.txt`) stand in the chapter like pages.
pub const SAMPLE_PAGES: &[(&str, &str, &str)] = &[
    ("01 Start", "01 Willkommen im Beispiel-Handbuch.md", include_str!("../../beispiel/01 Start/01 Willkommen im Beispiel-Handbuch.md")),
    ("01 Start", "02 Ansprechpartner.md", include_str!("../../beispiel/01 Start/02 Ansprechpartner.md")),
    ("02 Netzwerk", "01 Netzwerkplan.md", include_str!("../../beispiel/02 Netzwerk/01 Netzwerkplan.md")),
    ("02 Netzwerk", "02 VPN einrichten.md", include_str!("../../beispiel/02 Netzwerk/02 VPN einrichten.md")),
    ("02 Netzwerk", "03 Router-Konfiguration.txt", include_str!("../../beispiel/02 Netzwerk/03 Router-Konfiguration.txt")),
    ("03 Server", "01 Fileserver FS01.md", include_str!("../../beispiel/03 Server/01 Fileserver FS01.md")),
    ("03 Server", "02 Datensicherung.md", include_str!("../../beispiel/03 Server/02 Datensicherung.md")),
    ("04 Störungen", "01 Runbook VPN-Ausfall.md", include_str!("../../beispiel/04 Störungen/01 Runbook VPN-Ausfall.md")),
    ("04 Störungen", "02 Offene Punkte.md", include_str!("../../beispiel/04 Störungen/02 Offene Punkte.md")),
    ("05 Zum Ausprobieren", "01 Übungen.md", include_str!("../../beispiel/05 Zum Ausprobieren/01 Übungen.md")),
    ("05 Zum Ausprobieren", "02 Vorlage Serverwartung.md", include_str!("../../beispiel/05 Zum Ausprobieren/02 Vorlage Serverwartung.md")),
];

/// (path in the book, bytes) of the media the sample pages use.
const SAMPLE_MEDIA: &[(&str, &[u8])] = &[
    ("bilder/serverraum.png", include_bytes!("../../beispiel/bilder/serverraum.png")),
    ("dateien/fs01-ereignisse.log", include_bytes!("../../beispiel/dateien/fs01-ereignisse.log")),
];

/// What a built-in book looks like and holds.
struct Builtin {
    title: &'static str,
    subtitle: &'static str,
    color: &'static str,
    icon: &'static str,
    favorite: bool,
    start: &'static str,
    pages: &'static [(&'static str, &'static str, &'static str)],
    media: &'static [(&'static str, &'static [u8])],
}

const GUIDE: Builtin = Builtin {
    title: TITLE,
    subtitle: "Alles, was Folio kann – zum Ausprobieren",
    color: "#24555e",
    icon: "lightbulb",
    favorite: true,
    start: START_PAGE,
    pages: PAGES,
    media: &[],
};

const SAMPLE: Builtin = Builtin {
    title: SAMPLE_TITLE,
    subtitle: "Ein kleines IT-Handbuch: Verweise, Aufgaben und mehr zum Anfassen",
    color: "#6b4f8a",
    icon: "flask-conical",
    favorite: false,
    start: SAMPLE_START,
    pages: SAMPLE_PAGES,
    media: SAMPLE_MEDIA,
};

/// Marks a shelf that Folio has set up (so a deleted guide does not come back).
const PREPARED: &str = ".buchapp/eingerichtet";

/// Sets a shelf up the first time Folio opens it: the folder, and — when it holds no books
/// yet — the standard Regal with the introduction book and the sample book in it. Once per
/// shelf; returns the guide when it was made.
pub fn prepare_shelf(root: &Path) -> Result<Option<BookSummary>> {
    fs::create_dir_all(root)?;
    let marker = root.join(PREPARED);
    if marker.exists() {
        return Ok(None);
    }
    let empty = super::scan::scan_shelf(root)?.is_empty();
    let guide = if empty {
        let book = create_guide(root)?;
        let guide = super::ops::set_regal(root, &book.id, Some(super::ops::DEFAULT_REGAL))?;
        // The sample is a nice-to-have: a shelf without it still works.
        if let Ok(sample) = create_sample(root) {
            let _ = super::ops::set_regal(root, &sample.id, Some(super::ops::DEFAULT_REGAL));
        }
        Some(guide)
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
    write_builtin(root, &GUIDE)
}

/// Writes the sample book "Beispiel-Handbuch" as a new book (a new folder if the name
/// is taken) and returns it.
pub fn create_sample(root: &Path) -> Result<BookSummary> {
    write_builtin(root, &SAMPLE)
}

fn write_builtin(root: &Path, b: &Builtin) -> Result<BookSummary> {
    let folder = unique_name(root, b.title, "");
    let dir = root.join(&folder);
    fs::create_dir(&dir)?;
    let write_all = || -> Result<()> {
        let mut meta = Map::new();
        meta.insert("titel".into(), Value::String(b.title.into()));
        meta.insert("farbe".into(), Value::String(b.color.into()));
        meta.insert("untertitel".into(), Value::String(b.subtitle.into()));
        meta.insert("symbol".into(), Value::String(b.icon.into()));
        if b.favorite {
            meta.insert("favorit".into(), Value::Bool(true));
        }
        meta.insert("lesezeichen".into(), Value::Array(vec![Value::String(b.start.into())]));
        let mut json = serde_json::to_string_pretty(&meta).unwrap_or_default();
        json.push('\n');
        atomic_write(&dir.join("buch.json"), json.as_bytes())?;
        for (chapter, page, text) in b.pages {
            let chapter_dir = dir.join(chapter);
            fs::create_dir_all(&chapter_dir)?;
            // Built-in files use CRLF on Windows checkouts; pages are stored with LF.
            atomic_write(&chapter_dir.join(page), text.replace("\r\n", "\n").as_bytes())?;
        }
        for (path, bytes) in b.media {
            let target = dir.join(path);
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            atomic_write(&target, bytes)?;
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
        // … and the sample book next to it
        let sample = root.join(super::super::ops::DEFAULT_REGAL).join(SAMPLE_TITLE);
        assert!(sample.join("buch.json").is_file());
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

    #[test]
    fn creates_the_sample_book_with_its_files_and_media() {
        let tmp = TempDir::new().unwrap();
        let book = create_sample(tmp.path()).unwrap();
        assert_eq!(book.title, SAMPLE_TITLE);
        assert_eq!(book.icon.as_deref(), Some("flask-conical"));
        assert!(!book.favorite);
        let full = load_book(tmp.path(), &book.id).unwrap();
        assert_eq!(full.bookmarks, vec![format!("{}/{SAMPLE_START}", book.id)]);
        assert_eq!(full.chapters.len(), 5);
        assert_eq!(full.chapters[0].pages[0].title, "Willkommen im Beispiel-Handbuch");
        let all: Vec<_> = full.chapters.iter().flat_map(|c| c.pages.iter()).collect();
        assert_eq!(all.len(), SAMPLE_PAGES.len());
        // The router configuration stands in its chapter as a file.
        assert!(all.iter().any(|p| p.kind == crate::shelf::PageKind::File && p.id.ends_with("Router-Konfiguration.txt")));
        for (path, bytes) in SAMPLE_MEDIA {
            assert_eq!(fs::read(tmp.path().join(&book.id).join(path)).unwrap(), *bytes);
        }
        // The Runbook is found as one, for the system VPN.
        let runbooks = crate::shelf::runbook::list(tmp.path());
        assert!(runbooks.iter().any(|r| r.systems == vec!["VPN".to_string()] && r.owner == "Mia"), "{runbooks:?}");
        // A second one goes into its own folder.
        assert_ne!(create_sample(tmp.path()).unwrap().id, book.id);
    }

    #[test]
    fn every_link_in_the_sample_book_reaches_a_page_or_file_of_it() {
        let tmp = TempDir::new().unwrap();
        let book = create_sample(tmp.path()).unwrap();
        let pages: Vec<String> = markdown_pages(tmp.path()).into_iter().map(|(id, _)| id).collect();
        let mut checked = 0;
        for (chapter, page, text) in SAMPLE_PAGES {
            if !page.ends_with(".md") {
                continue;
            }
            let id = format!("{}/{chapter}/{page}", book.id);
            for dest in regex_lite_links(text) {
                if let Some(media) = dest.strip_prefix("../")
                    && (media.starts_with("bilder/") || media.starts_with("dateien/"))
                {
                    assert!(tmp.path().join(&book.id).join(media).is_file(), "{id}: {dest} missing");
                    checked += 1;
                    continue;
                }
                let target = resolve(&id, &dest).unwrap_or_default();
                assert!(pages.contains(&target), "{id}: link {dest} -> {target} not found");
                checked += 1;
            }
        }
        assert!(checked > 25, "only {checked} links checked");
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
