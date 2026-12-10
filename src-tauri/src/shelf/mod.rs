//! Shelf model: bookshelf -> books -> chapters -> pages, all plain files.

pub mod akte;
pub mod fsutil;
pub mod guide;
pub mod hefte;
pub mod incident;
pub mod logbook;
pub mod links;
pub mod names;
pub mod ops;
pub mod regal;
pub mod review;
pub mod runbook;
pub mod scan;

use serde::{Serialize, Serializer};

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BookSummary {
    pub id: String,
    pub title: String,
    pub color: String,
    /// Absolute path of the cover image, if any.
    pub cover: Option<String>,
    pub chapter_count: usize,
    pub page_count: usize,
    /// The shelf ("Regal") the book stands on; `None` = unsorted.
    pub regal: Option<String>,
    /// The book lies in a Regal folder (`regal` is that folder); else `regal` is the
    /// older mark in `buch.json`.
    pub regal_folder: bool,
    /// Second line on the cover, e.g. "Systeme, Dienste und Anleitungen".
    pub subtitle: Option<String>,
    /// Name of the symbol on the cover (e.g. "terminal"); `None` = default.
    pub icon: Option<String>,
    /// When a page of the book last changed (ms since 1970), if it has pages.
    pub modified: Option<u64>,
    /// Marked as a favorite ("favorit" in buch.json).
    pub favorite: bool,
    /// Part of the backups (`"sicherung": false` in buch.json takes it out).
    pub backup: bool,
    /// Locked against changes by mistake (`"gesperrt": true` in buch.json); unlocked on request.
    pub locked: bool,
    /// A special kind of book ("art" in buch.json), e.g. "incident".
    pub kind: Option<String>,
    /// Incident books: how many incidents are not solved yet.
    pub open_incidents: Option<usize>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub summary: BookSummary,
    pub chapters: Vec<Chapter>,
    /// Ids of the pages with a bookmark ("lesezeichen" in buch.json), existing ones only.
    pub bookmarks: Vec<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Chapter {
    /// Relative id, e.g. "Book/01 Einstieg".
    pub id: String,
    pub title: String,
    pub pages: Vec<Page>,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum PageKind {
    Markdown,
    Pdf,
    /// An e-book (EPUB), read in Folio's own reader.
    Epub,
    /// Any other file kept in the chapter (Excel, ZIP, pictures …), opened with its program.
    File,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    /// Relative id, e.g. "Book/01 Einstieg/01 Installation.md".
    pub id: String,
    pub title: String,
    pub kind: PageKind,
    /// When the file last changed (ms since 1970); `None` if unknown.
    pub modified: Option<u64>,
}

#[derive(Debug, thiserror::Error)]
pub enum ShelfError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("not found: {0}")]
    NotFound(String),
    /// Shown to the user as it is (German sentences; technical ones say what was wrong).
    #[error("{0}")]
    Invalid(String),
}

impl Serialize for ShelfError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub type Result<T> = std::result::Result<T, ShelfError>;

