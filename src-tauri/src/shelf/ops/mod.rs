//! Mutating shelf operations. Every id is validated by `fsutil::resolve`;
//! every folder an operation touches is renumbered, all others are left alone.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value};

use super::fsutil::{self, atomic_write, renumber, resolve, to_trash};
use super::regal;
use super::names::{PALETTE, sanitize_name, split_prefix, unique_image_name, unique_name};
use super::scan::{COVER_NAMES, chapter_names, load_book, page_names, scan_shelf};
use super::{Book, BookSummary, Chapter, Page, PageKind, Result, ShelfError};

mod books;
mod entries;
mod files;
mod regale;
mod tasks;
mod transfer;
mod trash;
#[cfg(test)]
mod tests;

pub use books::*;
pub use entries::*;
pub use files::*;
pub use regale::*;
pub use tasks::*;
pub use transfer::*;
pub use trash::*;

const IMAGES_DIR: &str = "bilder";
/// Everything that is not an image (music, videos, archives, documents …).
const FILES_DIR: &str = "dateien";
const IMAGE_EXTENSIONS: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];

fn is_image_name(name: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(_, ext)| IMAGE_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
}
const PLACEHOLDER_PREFIX: &str = "00 ";

fn invalid(what: &str, id: &str) -> ShelfError {
    ShelfError::Invalid(format!("{what}: {id}"))
}

/// Resolves an id of level `depth` (1 book, 2 chapter, 3 page; a book may stand
/// in a Regal, `Regal/Buch/…`) that must already exist.
fn existing(root: &Path, id: &str, depth: usize) -> Result<PathBuf> {
    if regal::level_no(root, id) != Some(depth) {
        return Err(invalid("id", id));
    }
    let path = resolve(root, id)?;
    if !path.exists() {
        return Err(ShelfError::NotFound(id.to_string()));
    }
    // Only real books, chapters and pages are addressable; everything else
    // (bilder/, buch.json, unknown files and folders) is never touched.
    let book = match depth {
        1 => id,
        2 => regal::book_of_chapter(id),
        _ => regal::book_of_page(id),
    };
    let book_dir = root.join(book);
    let rest: Vec<&str> = id[book.len()..].split('/').filter(|s| !s.is_empty()).collect();
    let is_entry = match depth {
        1 => path.is_dir(),
        2 => chapter_names(&book_dir)?.iter().any(|n| n == rest[0]),
        _ => {
            chapter_names(&book_dir)?.iter().any(|n| n == rest[0])
                && page_names(&book_dir.join(rest[0]))?.iter().any(|n| n == rest[1])
        }
    };
    if !is_entry {
        return Err(invalid("not a book, chapter or page", id));
    }
    Ok(path)
}

/// True if `folder` is `base` or `base (n)`, i.e. what `unique_name` yields.
fn is_name_or_uniquified(folder: &str, base: &str) -> bool {
    folder.strip_prefix(base).is_some_and(|rest| {
        rest.is_empty()
            || rest
                .strip_prefix(" (")
                .and_then(|r| r.strip_suffix(')'))
                .is_some_and(|n| !n.is_empty() && n.bytes().all(|c| c.is_ascii_digit()))
    })
}

/// Sends every existing cover image of a book to the trash.
fn trash_covers(dir: &Path) -> Result<()> {
    for name in COVER_NAMES {
        let path = dir.join(name);
        if path.is_file() {
            to_trash(&path)?;
        }
    }
    Ok(())
}

fn existing_dir(root: &Path, id: &str, depth: usize) -> Result<PathBuf> {
    let path = existing(root, id, depth)?;
    if !path.is_dir() {
        return Err(invalid("not a folder", id));
    }
    Ok(path)
}

fn existing_markdown(root: &Path, page_id: &str) -> Result<PathBuf> {
    let path = existing(root, page_id, 3)?;
    let is_md = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("md"));
    if !path.is_file() || !is_md {
        return Err(invalid("not a markdown page", page_id));
    }
    Ok(path)
}

fn file_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

fn parent_id(id: &str) -> &str {
    id.rsplit_once('/').map_or("", |(parent, _)| parent)
}

/// ".md" for "a.md", "" for names without a dot.
fn dotted_ext(name: &str) -> String {
    name.rsplit_once('.').map(|(_, e)| format!(".{e}")).unwrap_or_default()
}

pub(crate) fn summary(root: &Path, book_id: &str) -> Result<BookSummary> {
    Ok(load_book(root, book_id)?.summary)
}

/// Inserts `placeholder` (already present in `dir`) at `index` among `existing`
/// names and renumbers the folder. Returns the placeholder's final name.
fn insert_and_renumber(
    dir: &Path,
    mut ordered: Vec<String>,
    index: usize,
    placeholder: &str,
) -> Result<String> {
    let index = index.min(ordered.len());
    ordered.insert(index, placeholder.to_string());
    Ok(renumber(dir, &ordered)?.swap_remove(index))
}

fn buch_json_bytes(meta: &Map<String, Value>) -> Result<Vec<u8>> {
    let mut text = serde_json::to_string_pretty(meta)
        .map_err(|e| ShelfError::Invalid(format!("buch.json: {e}")))?;
    text.push('\n');
    Ok(text.into_bytes())
}

fn clean_title(title: &str) -> String {
    let t = title.trim();
    if t.is_empty() { "Unbenannt".to_string() } else { t.to_string() }
}
