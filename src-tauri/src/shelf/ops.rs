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

pub fn create_book(root: &Path, title: &str) -> Result<BookSummary> {
    let color = PALETTE[scan_shelf(root)?.len() % PALETTE.len()];
    let folder = unique_name(root, &sanitize_name(title), "");
    let dir = root.join(&folder);
    fs::create_dir(&dir)?;

    let mut meta = Map::new();
    meta.insert("titel".into(), Value::String(clean_title(title)));
    meta.insert("farbe".into(), Value::String(color.to_string()));
    if let Err(e) = atomic_write(&dir.join("buch.json"), &buch_json_bytes(&meta)?) {
        let _ = fs::remove_dir(&dir);
        return Err(e);
    }
    // Start with something to write on. If this fails the book still exists and
    // works; the user can add a chapter by hand.
    if let Ok(chapter) = create_chapter(root, &folder, "Kapitel 1") {
        let _ = create_page(root, &chapter.id, "Seite 1", None, "");
    }
    summary(root, &folder)
}

/// Removes one key of buch.json (others kept).
pub(crate) fn remove_meta_key(root: &Path, book_id: &str, key: &str) -> Result<()> {
    let dir = existing_dir(root, book_id, 1)?;
    let mut meta = read_meta(&dir)?;
    if meta.remove(key).is_some() {
        atomic_write(&dir.join("buch.json"), &buch_json_bytes(&meta)?)?;
    }
    Ok(())
}

/// Sets one key of buch.json (others kept).
pub(crate) fn set_meta_key(root: &Path, book_id: &str, key: &str, value: Value) -> Result<()> {
    let dir = existing_dir(root, book_id, 1)?;
    let mut meta = read_meta(&dir)?;
    meta.insert(key.into(), value);
    atomic_write(&dir.join("buch.json"), &buch_json_bytes(&meta)?)
}

/// The keys of an existing buch.json (unknown ones included); never one we cannot read.
fn read_meta(dir: &Path) -> Result<Map<String, Value>> {
    let json_path = dir.join("buch.json");
    if !json_path.exists() {
        return Ok(Map::new());
    }
    fs::read_to_string(&json_path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .ok_or_else(|| {
            ShelfError::Invalid(
                "buch.json ist beschädigt und wurde nicht verändert. Bitte die Datei reparieren oder löschen."
                    .into(),
            )
        })
}

/// The folder of the Regal `name`, made (with its `regal.json`) when missing.
/// A book of that name outside any Regal is in the way: refused.
pub(crate) fn ensure_regal(root: &Path, name: &str) -> Result<PathBuf> {
    let dir = root.join(name);
    // Windows and macOS ignore letter case: "programmieren" is the Regal "Programmieren".
    if let Some(existing) = regal::regale(root).into_iter().find(|r| r.to_lowercase() == name.to_lowercase()) {
        return Ok(root.join(existing));
    }
    if dir.exists() && !regal::is_regal(root, name) {
        return Err(ShelfError::Invalid(format!(
            "Es gibt schon ein Buch „{name}“ ohne Regal. Ein Regal kann nicht genauso heißen."
        )));
    }
    fs::create_dir_all(&dir)?;
    regal::ensure_marker(root, name);
    Ok(dir)
}

/// A Regal name as a folder name; blank means none.
fn regal_name(name: Option<&str>) -> Option<String> {
    name.map(str::trim).filter(|r| !r.is_empty()).map(sanitize_name)
}

/// Puts the book into the Regal folder `regal` (blank or `None`: out of any Regal).
/// Its folder moves; a book of the same name there makes it `Name (2)`. An older
/// `regal` mark in buch.json goes. Returns the book under its new id.
pub fn set_regal(root: &Path, book_id: &str, regal: Option<&str>) -> Result<BookSummary> {
    let new_id = move_to_regal(root, book_id, regal)?;
    summary(root, &new_id)
}

/// Moves a book's folder into the Regal `regal` (none: the top level) and returns its new id.
/// Once the folder moved, that counts: tidying up afterwards (the older mark) is best effort.
fn move_to_regal(root: &Path, book_id: &str, regal: Option<&str>) -> Result<String> {
    let dir = existing_dir(root, book_id, 1)?;
    let current = regal::regal_of(book_id);
    let wanted = regal_name(regal);
    let made_now = wanted.as_deref().is_some_and(|r| !root.join(r).exists());
    let target_dir = match &wanted {
        Some(r) => ensure_regal(root, r)?,
        None => root.to_path_buf(),
    };
    // The Regal as it is spelled on disk.
    let wanted = wanted.map(|r| target_dir.file_name().map_or(r, |n| n.to_string_lossy().into_owned()));
    let new_id = if wanted.as_deref() == current {
        book_id.to_string()
    } else {
        if let Some(c) = current {
            regal::ensure_marker(root, c);
        }
        let folder = book_id.rsplit('/').next().unwrap_or(book_id);
        let new_folder = unique_name(&target_dir, folder, "");
        if let Err(e) = fsutil::rename(&dir, &target_dir.join(&new_folder)) {
            // Nothing moved: leave no empty Regal made just for it.
            if made_now {
                let _ = fs::remove_dir_all(&target_dir);
            }
            return Err(e.into());
        }
        match &wanted {
            Some(r) => format!("{r}/{new_folder}"),
            None => new_folder,
        }
    };
    // The older mark goes once the book stands where it belongs.
    let new_dir = root.join(&new_id);
    if let Ok(mut meta) = read_meta(&new_dir)
        && meta.remove("regal").is_some()
    {
        let _ = buch_json_bytes(&meta).and_then(|b| atomic_write(&new_dir.join("buch.json"), &b));
    }
    Ok(new_id)
}

/// The Regal every book without one of its own stands in.
pub const DEFAULT_REGAL: &str = "Allgemein";

/// `regal`, or the standard Regal when none (or only blanks) is given.
pub fn regal_or_default(regal: Option<&str>) -> &str {
    regal.map(str::trim).filter(|r| !r.is_empty()).unwrap_or(DEFAULT_REGAL)
}

/// Whether new books can go into the standard Regal: not while a book of that name stands
/// on the top level (a Regal cannot be called like a book). Then they stay on the top level.
pub fn standard_regal_usable(root: &Path) -> bool {
    let taken = fs::read_dir(root).into_iter().flatten().flatten().any(|e| {
        e.file_name().to_string_lossy().to_lowercase() == DEFAULT_REGAL.to_lowercase() && e.path().is_dir()
    });
    !taken || regal::regale(root).iter().any(|r| r.to_lowercase() == DEFAULT_REGAL.to_lowercase())
}

/// A new book in the standard Regal, or on the top level while that cannot be used.
pub fn create_book_standard(root: &Path, title: &str) -> Result<BookSummary> {
    if standard_regal_usable(root) {
        create_book_in(root, title, Some(DEFAULT_REGAL))
    } else {
        create_book(root, title)
    }
}

/// Puts every book still on the top level into a Regal: its older mark's, else the standard one.
/// Folders that are no books (no `buch.json`, no chapters) stay. The books without a mark go
/// first, so a marked book finds its Regal's name free. Links are the caller's business
/// (`with_links`). Says what moved and what had to stay (why).
pub fn shelve_loose(root: &Path) -> Result<MigrateResult> {
    let mut result = MigrateResult::default();
    let usable = standard_regal_usable(root);
    let same = |a: &str, b: &str| a.to_lowercase() == b.to_lowercase();
    let mut loose: Vec<BookSummary> = scan_shelf(root)?.into_iter().filter(|b| !b.regal_folder && !b.id.contains('/')).collect();
    // Unmarked ones first: they make room for the Regale the marked ones want.
    loose.sort_by_key(|b| b.regal.is_some());
    for book in loose {
        if !regal::looks_like_book(&root.join(&book.id)) {
            result.skipped.push((book.id.clone(), format!("„{}“ ist kein Folio-Buch (kein buch.json, keine Kapitel) und bleibt, wo es ist.", book.id)));
            continue;
        }
        let to_default = |result: &mut MigrateResult| {
            if !usable {
                let why = if same(&book.id, DEFAULT_REGAL) {
                    format!("Dieses Buch heißt wie das Standard-Regal „{DEFAULT_REGAL}“. Bitte umbenennen, dann lassen sich die Bücher einordnen.")
                } else {
                    format!("Es gibt ein Buch „{DEFAULT_REGAL}“, und ein Regal kann nicht genauso heißen. Bitte das Buch umbenennen, dann noch einmal.")
                };
                result.skipped.push((book.id.clone(), why));
                return;
            }
            match move_to_regal(root, &book.id, Some(DEFAULT_REGAL)) {
                Ok(id) => result.moved.push((book.id.clone(), id)),
                Err(e) => result.skipped.push((book.id.clone(), e.to_string())),
            }
        };
        match book.regal.as_deref().map(str::trim).filter(|r| !r.is_empty()) {
            // Its older mark; when that Regal cannot be made (a book has that name), the standard one.
            Some(mark) => match move_to_regal(root, &book.id, Some(mark)) {
                Ok(id) => result.moved.push((book.id.clone(), id)),
                Err(_) => to_default(&mut result),
            },
            None => to_default(&mut result),
        }
    }
    Ok(result)
}

/// A new book, standing in the Regal `regal` (if given). Refused Regal names leave no
/// book behind.
pub fn create_book_in(root: &Path, title: &str, regal: Option<&str>) -> Result<BookSummary> {
    let book = create_book(root, title)?;
    if regal_name(regal).is_none() {
        return Ok(book);
    }
    set_regal(root, &book.id, regal).inspect_err(|_| {
        let _ = fs::remove_dir_all(root.join(&book.id));
    })
}

/// Renames a Regal: its folder, and the older marks of books not yet in a folder.
/// Returns the changed books.
pub fn rename_regal(root: &Path, old: &str, new: &str) -> Result<Vec<BookSummary>> {
    let old = old.trim();
    let new = regal_name(Some(new)).ok_or_else(|| invalid("regal", new))?;
    let mut changed = Vec::new();
    if regal::is_regal(root, old) && old != new {
        let target = root.join(&new);
        let same_but_case = old.to_lowercase() == new.to_lowercase();
        if target.exists() && !same_but_case {
            return Err(ShelfError::Invalid(if regal::is_regal(root, &new) {
                format!("Es gibt schon ein Regal „{new}“.")
            } else {
                format!("Es gibt schon ein Buch „{new}“ ohne Regal. Ein Regal kann nicht genauso heißen.")
            }));
        }
        regal::ensure_marker(root, old);
        fsutil::rename(&root.join(old), &target)?;
        changed.extend(scan_shelf(root)?.into_iter().filter(|b| regal::regal_of(&b.id) == Some(new.as_str())));
    }
    for book in scan_shelf(root)? {
        if !book.regal_folder && book.regal.as_deref() == Some(old) {
            set_meta_key(root, &book.id, "regal", Value::String(new.clone()))?;
            changed.push(summary(root, &book.id)?);
        }
    }
    Ok(changed)
}

/// Files the system leaves in folders; they do not make a Regal "not empty".
const SYSTEM_FILES: [&str; 4] = [regal::REGAL_FILE, "desktop.ini", "Thumbs.db", ".DS_Store"];

/// Removes an empty Regal folder.
pub fn remove_regal(root: &Path, name: &str) -> Result<()> {
    if !regal::is_regal(root, name) {
        return Err(invalid("regal", name));
    }
    let dir = root.join(name);
    let busy = fs::read_dir(&dir)?
        .flatten()
        .any(|e| !SYSTEM_FILES.contains(&e.file_name().to_string_lossy().as_ref()));
    if busy {
        return Err(ShelfError::Invalid(format!("Das Regal „{name}“ ist nicht leer.")));
    }
    fs::remove_dir_all(&dir)?;
    Ok(())
}

/// What turning the older Regal marks into folders did.
#[derive(serde::Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct MigrateResult {
    /// (old id, new id) of every book moved.
    pub moved: Vec<(String, String)>,
    /// (id, why) of every book left where it was.
    pub skipped: Vec<(String, String)>,
}

/// Turns the older Regal marks into Regal folders.
pub fn migrate_regale(root: &Path) -> Result<MigrateResult> {
    let mut result = MigrateResult::default();
    for book in scan_shelf(root)? {
        let Some(r) = book.regal.as_deref().filter(|_| !book.regal_folder) else { continue };
        match set_regal(root, &book.id, Some(r)) {
            Ok(b) => result.moved.push((book.id, b.id)),
            Err(e) => result.skipped.push((book.id, e.to_string())),
        }
    }
    Ok(result)
}

pub fn update_book(
    root: &Path,
    book_id: &str,
    title: Option<&str>,
    color: Option<&str>,
) -> Result<BookSummary> {
    let dir = existing_dir(root, book_id, 1)?;
    if let Some(c) = color {
        let hex = c.strip_prefix('#').unwrap_or("");
        if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(invalid("color", c));
        }
    }
    let current = summary(root, book_id)?;

    // Keep unknown keys of an existing buch.json; never overwrite one we cannot read.
    let json_path = dir.join("buch.json");
    let mut meta: Map<String, Value> = if json_path.exists() {
        fs::read_to_string(&json_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .ok_or_else(|| {
                ShelfError::Invalid(
                    "buch.json ist beschädigt und wurde nicht verändert. \
                     Bitte die Datei reparieren oder löschen."
                        .into(),
                )
            })?
    } else {
        Map::new()
    };
    meta.insert("titel".into(), Value::String(title.map_or(current.title, clean_title)));
    meta.insert("farbe".into(), Value::String(color.map_or(current.color, str::to_string)));

    let mut new_id = book_id.to_string();
    let mut new_dir = dir.clone();
    if let Some(title) = title {
        let base = sanitize_name(title);
        // A book in a Regal stays there: names only clash within the Regal.
        let folder = book_id.rsplit('/').next().unwrap_or(book_id);
        let parent = dir.parent().ok_or_else(|| invalid("id", book_id))?.to_path_buf();
        if !is_name_or_uniquified(folder, &base) {
            let new_folder = if base.to_lowercase() == folder.to_lowercase() {
                base // case-only change of our own folder
            } else {
                unique_name(&parent, &base, "")
            };
            new_id = match regal::regal_of(book_id) {
                Some(r) => format!("{r}/{new_folder}"),
                None => new_folder.clone(),
            };
            new_dir = parent.join(&new_folder);
            fsutil::rename(&dir, &new_dir)?;
        }
    }
    if let Err(e) = atomic_write(&new_dir.join("buch.json"), &buch_json_bytes(&meta)?) {
        if new_dir != dir {
            let _ = fsutil::rename(&new_dir, &dir);
        }
        return Err(e);
    }
    summary(root, &new_id)
}

/// Marks the book as a favorite or not. Keeps the other keys of buch.json.
pub fn set_favorite(root: &Path, book_id: &str, on: bool) -> Result<BookSummary> {
    let dir = existing_dir(root, book_id, 1)?;
    let mut meta = read_meta(&dir)?;
    if on {
        meta.insert("favorit".into(), Value::Bool(true));
    } else {
        meta.remove("favorit");
    }
    atomic_write(&dir.join("buch.json"), &buch_json_bytes(&meta)?)?;
    summary(root, book_id)
}

/// Takes a book out of the backups (`"sicherung": false`) or puts it back in (key removed).
pub fn set_book_backup(root: &Path, book_id: &str, on: bool) -> Result<BookSummary> {
    let dir = existing_dir(root, book_id, 1)?;
    let mut meta = read_meta(&dir)?;
    if on {
        meta.remove("sicherung");
    } else {
        meta.insert("sicherung".into(), Value::Bool(false));
    }
    atomic_write(&dir.join("buch.json"), &buch_json_bytes(&meta)?)?;
    summary(root, book_id)
}

/// Locks a book against changes by mistake (`"gesperrt": true`) or unlocks it (key removed).
pub fn set_book_locked(root: &Path, book_id: &str, on: bool) -> Result<BookSummary> {
    let dir = existing_dir(root, book_id, 1)?;
    let mut meta = read_meta(&dir)?;
    if on {
        meta.insert("gesperrt".into(), Value::Bool(true));
    } else {
        meta.remove("gesperrt");
    }
    atomic_write(&dir.join("buch.json"), &buch_json_bytes(&meta)?)?;
    summary(root, book_id)
}

/// Adds or removes the bookmark of a page; returns the book's bookmarks (page ids).
pub fn set_bookmark(root: &Path, page_id: &str, on: bool) -> Result<Vec<String>> {
    let book_id = regal::book_of_page(page_id);
    let rel = page_id
        .strip_prefix(book_id)
        .and_then(|r| r.strip_prefix('/'))
        .filter(|_| !book_id.is_empty())
        .ok_or_else(|| invalid("page id", page_id))?;
    let dir = existing_dir(root, book_id, 1)?;
    if on && !resolve(root, page_id)?.is_file() {
        return Err(ShelfError::NotFound(page_id.to_string()));
    }
    let mut meta = read_meta(&dir)?;
    let mut marks = bookmark_list(&meta);
    marks.retain(|m| m != rel);
    if on {
        marks.push(rel.to_string());
    }
    store_bookmarks(&mut meta, marks);
    atomic_write(&dir.join("buch.json"), &buch_json_bytes(&meta)?)?;
    Ok(load_book(root, book_id)?.bookmarks)
}

fn bookmark_list(meta: &Map<String, Value>) -> Vec<String> {
    meta.get("lesezeichen")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect())
        .unwrap_or_default()
}

fn store_bookmarks(meta: &mut Map<String, Value>, marks: Vec<String>) {
    if marks.is_empty() {
        meta.remove("lesezeichen");
    } else {
        meta.insert("lesezeichen".into(), Value::Array(marks.into_iter().map(Value::String).collect()));
    }
}

/// Bookmarks follow their pages through renames, moves and renumbering
/// (`log`: absolute paths before → after, in order). Gone pages drop out.
pub fn bookmarks_after_renames(root: &Path, log: &[(PathBuf, PathBuf)]) {
    let ids: Vec<(String, String)> = log
        .iter()
        .filter_map(|(a, b)| Some((super::links::id_of(root, a)?, super::links::id_of(root, b)?)))
        .collect();
    let map = super::links::IdMap::from_renames(&ids);
    if map.is_empty() {
        return;
    }
    let Ok(books) = scan_shelf(root) else { return };
    for book in books {
        let dir = root.join(&book.id);
        let Ok(mut meta) = read_meta(&dir) else { continue };
        let marks = bookmark_list(&meta);
        if marks.is_empty() {
            continue;
        }
        // The book itself may have been renamed in the same operation.
        let old_book = map.backward(&book.id).unwrap_or_else(|| book.id.clone());
        let prefix = format!("{}/", book.id);
        let moved: Vec<String> = marks
            .iter()
            .filter_map(|rel| {
                let old = format!("{old_book}/{rel}");
                let now = map.forward(&old).unwrap_or(old);
                now.strip_prefix(&prefix).map(str::to_string)
            })
            .collect();
        if moved != marks {
            store_bookmarks(&mut meta, moved);
            if let Ok(bytes) = buch_json_bytes(&meta) {
                let _ = atomic_write(&dir.join("buch.json"), &bytes);
            }
        }
    }
}

/// Sets the cover's subtitle and symbol (blank or `None`: removed). Keeps other keys.
pub fn set_book_style(
    root: &Path,
    book_id: &str,
    subtitle: Option<&str>,
    icon: Option<&str>,
) -> Result<BookSummary> {
    let dir = existing_dir(root, book_id, 1)?;
    let icon = icon.map(str::trim).filter(|i| !i.is_empty());
    if let Some(i) = icon {
        if !super::scan::valid_icon(i) {
            return Err(invalid("icon", i));
        }
    }
    let subtitle = subtitle.map(str::trim).filter(|s| !s.is_empty());
    if subtitle.is_some_and(|s| s.chars().count() > 120) {
        return Err(ShelfError::Invalid("Untertitel: höchstens 120 Zeichen".into()));
    }
    let mut meta = read_meta(&dir)?;
    match subtitle {
        Some(s) => meta.insert("untertitel".into(), Value::String(s.to_string())),
        None => meta.remove("untertitel"),
    };
    match icon {
        Some(i) => meta.insert("symbol".into(), Value::String(i.to_string())),
        None => meta.remove("symbol"),
    };
    atomic_write(&dir.join("buch.json"), &buch_json_bytes(&meta)?)?;
    summary(root, book_id)
}

pub fn set_cover(root: &Path, book_id: &str, src: &Path) -> Result<BookSummary> {
    let dir = existing_dir(root, book_id, 1)?;
    let ext = src.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let target = format!("cover.{ext}");
    if !COVER_NAMES.contains(&target.as_str()) || !src.is_file() {
        return Err(invalid("cover image", &src.to_string_lossy()));
    }
    // Copy first, so a failing copy never costs the existing cover.
    let tmp = dir.join(format!("{target}.buchapp-tmp"));
    if let Err(e) = fs::copy(src, &tmp) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    if let Err(e) = trash_covers(&dir) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    if let Err(e) = fs::rename(&tmp, dir.join(&target)) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    summary(root, book_id)
}

pub fn remove_cover(root: &Path, book_id: &str) -> Result<BookSummary> {
    let dir = existing_dir(root, book_id, 1)?;
    trash_covers(&dir)?;
    summary(root, book_id)
}

pub fn create_chapter(root: &Path, book_id: &str, title: &str) -> Result<Chapter> {
    let book_dir = existing_dir(root, book_id, 1)?;
    let title = sanitize_name(title);
    let names = chapter_names(&book_dir)?;
    let placeholder = unique_name(&book_dir, &format!("{PLACEHOLDER_PREFIX}{title}"), "");
    fs::create_dir(book_dir.join(&placeholder))?;
    match insert_and_renumber(&book_dir, names, usize::MAX, &placeholder) {
        Ok(name) => Ok(Chapter { id: format!("{book_id}/{name}"), title, pages: Vec::new() }),
        Err(e) => {
            let _ = fs::remove_dir(book_dir.join(&placeholder));
            Err(e)
        }
    }
}

pub fn create_page(
    root: &Path,
    chapter_id: &str,
    title: &str,
    after: Option<&str>,
    content: &str,
) -> Result<Page> {
    let dir = existing_dir(root, chapter_id, 2)?;
    let title = sanitize_name(title);
    let names = page_names(&dir)?;
    let index = match after {
        None => names.len(),
        Some(after_id) => {
            let name = after_id.rsplit_once('/').map(|(_, n)| n);
            let position = name
                .filter(|_| parent_id(after_id) == chapter_id)
                .and_then(|n| names.iter().position(|x| x == n));
            position.ok_or_else(|| ShelfError::NotFound(after_id.to_string()))? + 1
        }
    };
    let placeholder = unique_name(&dir, &format!("{PLACEHOLDER_PREFIX}{title}"), "md");
    let path = dir.join(&placeholder);
    atomic_write(&path, content.as_bytes())?;
    match insert_and_renumber(&dir, names, index, &placeholder) {
        Ok(name) => Ok(Page {
            id: format!("{chapter_id}/{name}"),
            title,
            kind: PageKind::Markdown,
            modified: None,
        }),
        Err(e) => {
            let _ = fs::remove_file(path);
            Err(e)
        }
    }
}

/// Renames a chapter or page, keeping its order prefix and extension.
/// Returns the new id.
pub fn rename_entry(root: &Path, id: &str, title: &str) -> Result<String> {
    let depth = regal::level_no(root, id).unwrap_or(0);
    if !(2..=3).contains(&depth) {
        return Err(invalid("only chapters and pages can be renamed", id));
    }
    let path = existing(root, id, depth)?;
    let dir = path.parent().ok_or_else(|| invalid("id", id))?;
    let old = file_name(&path);
    let (_, rest) = split_prefix(&old);
    let prefix = &old[..old.len() - rest.len()];
    let ext = if depth == 3 { dotted_ext(&old) } else { String::new() };
    let base = format!("{prefix}{}", sanitize_name(title));

    let new = if format!("{base}{ext}").to_lowercase() == old.to_lowercase() {
        format!("{base}{ext}") // same name, possibly different case
    } else {
        unique_name(dir, &base, &ext)
    };
    if new != old {
        fsutil::rename(&path, &dir.join(&new))?;
    }
    Ok(format!("{}/{new}", parent_id(id)))
}

pub fn reorder_chapters(root: &Path, book_id: &str, ordered: &[String]) -> Result<Book> {
    let dir = existing_dir(root, book_id, 1)?;
    let names = chapter_names(&dir)?;
    let wanted: Vec<String> = ordered
        .iter()
        .map(|id| {
            id.strip_prefix(book_id)
                .and_then(|r| r.strip_prefix('/'))
                .map(str::to_string)
                .ok_or_else(|| invalid("chapter id", id))
        })
        .collect::<Result<_>>()?;
    let mut sorted_wanted = wanted.clone();
    let mut sorted_names = names;
    sorted_wanted.sort();
    sorted_names.sort();
    if sorted_wanted != sorted_names {
        return Err(ShelfError::Invalid("chapter list does not match the book".into()));
    }
    renumber(&dir, &wanted)?;
    load_book(root, book_id)
}

pub fn move_page(
    root: &Path,
    page_id: &str,
    target_chapter_id: &str,
    index: usize,
) -> Result<Book> {
    let page_path = existing(root, page_id, 3)?;
    let target_dir = existing_dir(root, target_chapter_id, 2)?;
    let book_id = regal::book_of_page(page_id);
    if regal::book_of_chapter(target_chapter_id) != book_id {
        // Images are referenced relative to the book, so pages stay in their book.
        return Err(invalid("target chapter is in another book", target_chapter_id));
    }
    let source_dir = page_path.parent().ok_or_else(|| invalid("id", page_id))?.to_path_buf();
    let name = file_name(&page_path);

    if source_dir == target_dir {
        let mut ordered = page_names(&source_dir)?;
        ordered.retain(|n| *n != name);
        ordered.insert(index.min(ordered.len()), name);
        renumber(&source_dir, &ordered)?;
        return load_book(root, book_id);
    }

    let (_, rest) = split_prefix(&name);
    let (stem, ext) = rest.rsplit_once('.').unwrap_or((rest, ""));
    let placeholder = unique_name(&target_dir, &format!("{PLACEHOLDER_PREFIX}{stem}"), ext);
    let moved = target_dir.join(&placeholder);
    fsutil::rename(&page_path, &moved)?;

    let target_names = page_names(&target_dir)?
        .into_iter()
        .filter(|n| *n != placeholder)
        .collect();
    if let Err(e) = insert_and_renumber(&target_dir, target_names, index, &placeholder) {
        let _ = fsutil::rename(&moved, &page_path);
        return Err(e);
    }
    // The page has arrived; a failure here leaves the source folder merely
    // unrenumbered (gaps in the order), never lost files.
    renumber(&source_dir, &page_names(&source_dir)?)?;
    load_book(root, book_id)
}

/// Title of the book quick notes go into.
pub const INBOX: &str = "Eingang";
/// The team's book for tasks that belong in no other book.
pub const TEAM_TASKS: &str = "Aufgaben";
const TASKS: &str = "Aufgaben";

/// A task that belongs in no particular book ("Neue Aufgabe" under Meine Aufgaben): it goes
/// at the end of the page "Aufgaben" in the book `book_title` (all made on first use).
/// Returns the page id.
pub fn add_task(root: &Path, book_title: &str, line: &str) -> Result<String> {
    check_task_line(line)?;
    let page_id = task_page(root, book_title)?;
    append_task(root, &page_id, line)?;
    Ok(page_id)
}

fn check_task_line(line: &str) -> Result<()> {
    let line = line.trim();
    if line.is_empty() || line.contains(['\n', '\r']) {
        return Err(ShelfError::Invalid("Eine Aufgabe ist eine Zeile Text.".into()));
    }
    Ok(())
}

/// The page "Aufgaben" in the book `book_title` (made on first use, see [`add_task`]).
pub fn task_page(root: &Path, book_title: &str) -> Result<String> {
    let book_id = match scan_shelf(root)?.into_iter().find(|b| b.title == book_title) {
        Some(b) => b.id,
        None => {
            let book = create_book_standard(root, book_title)?;
            let _ = set_book_style(root, &book.id, Some("Aufgaben, die in kein anderes Buch gehören"), Some("list-checks"));
            // Its "Kapitel 1" with "Seite 1" become "Aufgaben".
            if let Some(chapter) = load_book(root, &book.id)?.chapters.first() {
                rename_entry(root, &chapter.id, TASKS)?;
            }
            if let Some(page) = load_book(root, &book.id)?.chapters.first().and_then(|c| c.pages.first()) {
                let id = rename_entry(root, &page.id, TASKS)?;
                write_page(root, &id, &format!("# {TASKS}\n\n"))?;
            }
            book.id
        }
    };
    let book = load_book(root, &book_id)?;
    let chapter_id = match book.chapters.iter().find(|c| c.title == TASKS) {
        Some(c) => c.id.clone(),
        None => create_chapter(root, &book_id, TASKS)?.id,
    };
    let chapter = load_book(root, &book_id)?.chapters.into_iter().find(|c| c.id == chapter_id).ok_or(ShelfError::NotFound(chapter_id.clone()))?;
    let page_id = match chapter.pages.iter().find(|p| p.title == TASKS && p.id.ends_with(".md")) {
        Some(p) => p.id.clone(),
        None => create_page(root, &chapter_id, TASKS, None, &format!("# {TASKS}\n\n"))?.id,
    };
    Ok(page_id)
}

/// The page `md` with `- [ ] line` added at its end.
pub fn with_task(md: &str, line: &str) -> Result<String> {
    check_task_line(line)?;
    let mut md = md.to_string();
    if !md.is_empty() && !md.ends_with('\n') {
        md.push('\n');
    }
    md.push_str(&format!("- [ ] {}\n", line.trim()));
    Ok(md)
}

/// Adds `- [ ] line` at the end of the page.
pub fn append_task(root: &Path, page_id: &str, line: &str) -> Result<()> {
    let md = with_task(&read_page(root, page_id)?, line)?;
    write_page(root, page_id, &md)
}

/// A new, empty note page in the book "Eingang" (created on first use, with a
/// chapter "Notizen"). Returns the page id.
pub fn quick_note(root: &Path, title: &str, time: &str) -> Result<String> {
    let inbox = scan_shelf(root)?.into_iter().find(|b| b.title == INBOX);
    let book_id = match inbox {
        Some(b) => b.id,
        None => {
            // A new book comes with "Kapitel 1" and an empty "Seite 1": that page is the first note.
            let book = create_book_standard(root, INBOX)?;
            let _ = set_book_style(root, &book.id, Some("Schnelle Notizen, später einsortieren"), Some("inbox"));
            let fresh = load_book(root, &book.id)?;
            if let Some(chapter) = fresh.chapters.first() {
                let chapter_id = rename_entry(root, &chapter.id, "Notizen")?;
                if let Some(page) = load_book(root, &book.id)?.chapters[0].pages.first() {
                    let id = rename_entry(root, &page.id, title)?;
                    note_time(root, &id, time)?;
                    return Ok(id);
                }
                return Ok(create_page(root, &chapter_id, title, None, &format!("## {time}\n\n"))?.id);
            }
            book.id
        }
    };
    let book = load_book(root, &book_id)?;
    // Not into the tasks' chapter (see `add_task`).
    let chapter = match book.chapters.iter().find(|c| c.title != TASKS) {
        Some(c) => c.clone(),
        None => {
            let id = create_chapter(root, &book_id, "Notizen")?.id;
            let found = load_book(root, &book_id)?.chapters.into_iter().find(|c| c.id == id);
            found.ok_or(ShelfError::NotFound(id))?
        }
    };
    // One page a day: the day's page again, with a heading for this time.
    if let Some(page) = chapter.pages.iter().find(|p| p.title == title && p.id.ends_with(".md")) {
        note_time(root, &page.id, time)?;
        return Ok(page.id.clone());
    }
    Ok(create_page(root, &chapter.id, title, None, &format!("## {time}\n\n"))?.id)
}

/// Adds a heading `## time` at the end of a note page (not twice for the same minute).
fn note_time(root: &Path, page_id: &str, time: &str) -> Result<()> {
    let old = read_page(root, page_id)?;
    let heading = format!("## {time}");
    if old.trim_end().ends_with(&heading) {
        return Ok(());
    }
    let body = old.trim_end();
    let new = if body.is_empty() { format!("{heading}\n\n") } else { format!("{body}\n\n{heading}\n\n") };
    write_page(root, page_id, &new)
}

/// Moves a page into a chapter of another book (at its end). Pictures and files it
/// uses are copied into the other book, so both books keep working. Returns the new id.
pub fn move_page_to_book(root: &Path, page_id: &str, target_chapter_id: &str) -> Result<String> {
    let page_path = existing(root, page_id, 3)?;
    let target_dir = existing_dir(root, target_chapter_id, 2)?;
    let from_book = regal::book_of_page(page_id);
    let to_book = regal::book_of_chapter(target_chapter_id);
    if from_book == to_book {
        let book = move_page(root, page_id, target_chapter_id, usize::MAX)?;
        let name = file_name(&page_path);
        let (_, title) = split_prefix(&name);
        return book
            .chapters
            .iter()
            .find(|c| c.id == target_chapter_id)
            .and_then(|c| c.pages.iter().rev().find(|p| p.id.ends_with(title)).map(|p| p.id.clone()))
            .ok_or_else(|| ShelfError::NotFound(page_id.to_string()));
    }
    let name = file_name(&page_path);
    // Markdown pages: copy the pictures and files they use, and point to the copies.
    if name.to_lowercase().ends_with(".md") {
        let md = fs::read_to_string(&page_path)?;
        let copied = copy_media(&root.join(from_book), &root.join(to_book), &md)?;
        if copied != md {
            atomic_write(&page_path, copied.as_bytes())?;
        }
    }
    let source_dir = page_path.parent().ok_or_else(|| invalid("id", page_id))?.to_path_buf();
    let (stem, ext) = name.rsplit_once('.').map_or((name.clone(), String::new()), |(s, e)| (s.to_string(), e.to_string()));
    let title = split_prefix(&stem).1.to_string();
    let placeholder = unique_name(&target_dir, &format!("{PLACEHOLDER_PREFIX}{title}"), &ext);
    // A tracked rename: references to the page and inside it are rewritten afterwards.
    fsutil::rename(&page_path, &target_dir.join(&placeholder))?;
    let remaining = page_names(&source_dir)?;
    renumber(&source_dir, &remaining)?;
    let names: Vec<String> = page_names(&target_dir)?.into_iter().filter(|n| *n != placeholder).collect();
    let final_name = insert_and_renumber(&target_dir, names, usize::MAX, &placeholder)?;
    Ok(format!("{target_chapter_id}/{final_name}"))
}

/// Moves a book into another shelf (the team's or the own one): it is copied
/// there under a free name, then the original goes to the trash. Returns the new id.
pub fn move_book_to_shelf(root: &Path, book_id: &str, other: &Path) -> Result<String> {
    let src = existing(root, book_id, 1)?;
    if !other.is_dir() {
        return Err(ShelfError::NotFound(other.to_string_lossy().into_owned()));
    }
    // A book in a Regal lands in the Regal of the same name over there; one without in the standard Regal.
    let own = regal::regal_of(book_id);
    if let Some(r) = own {
        regal::ensure_marker(root, r);
    }
    // Without a Regal folder: its older mark's Regal, else the standard one.
    let mark = if own.is_none() { summary(root, book_id).ok().and_then(|b| b.regal) } else { None };
    let into = own.or(mark.as_deref()).or(standard_regal_usable(other).then_some(DEFAULT_REGAL));
    let target = match into {
        Some(r) => ensure_regal(other, r)?,
        None => other.to_path_buf(),
    };
    let regal = into.map(|r| target.file_name().and_then(|n| n.to_str()).unwrap_or(r));
    let folder = book_id.rsplit('/').next().unwrap_or(book_id);
    let name = unique_name(&target, folder, "");
    // Copy under a hidden name first, so the other side never sees half a book.
    let part = target.join(format!("{name}.buchapp-tmp"));
    if let Err(e) = copy_dir(&src, &part) {
        let _ = fs::remove_dir_all(&part);
        return Err(e);
    }
    fs::rename(&part, target.join(&name))?;
    to_trash(&src)?;
    Ok(match regal {
        Some(r) => format!("{r}/{name}"),
        None => name,
    })
}

fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)? {
        let e = e?;
        let target = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_dir(&e.path(), &target)?;
        } else {
            fs::copy(e.path(), target)?;
        }
    }
    Ok(())
}

/// Moves a page into a chapter of a book in another shelf (at its end), with the
/// pictures and files it uses. The original goes to the trash. Returns the new id.
pub fn move_page_to_shelf(root: &Path, page_id: &str, other: &Path, target_chapter_id: &str) -> Result<String> {
    let page_path = existing(root, page_id, 3)?;
    let target_dir = existing_dir(other, target_chapter_id, 2)?;
    let from_book = regal::book_of_page(page_id);
    let to_book = regal::book_of_chapter(target_chapter_id);
    let name = file_name(&page_path);
    let (stem, ext) = name.rsplit_once('.').map_or((name.clone(), String::new()), |(s, e)| (s.to_string(), e.to_string()));
    let title = split_prefix(&stem).1.to_string();
    let placeholder = unique_name(&target_dir, &format!("{PLACEHOLDER_PREFIX}{title}"), &ext);
    if name.to_lowercase().ends_with(".md") {
        let md = fs::read_to_string(&page_path)?;
        let copied = copy_media(&root.join(from_book), &other.join(to_book), &md)?;
        atomic_write(&target_dir.join(&placeholder), copied.as_bytes())?;
    } else {
        fs::copy(&page_path, target_dir.join(&placeholder))?;
    }
    let names: Vec<String> = page_names(&target_dir)?.into_iter().filter(|n| *n != placeholder).collect();
    let final_name = insert_and_renumber(&target_dir, names, usize::MAX, &placeholder)?;
    let source_dir = page_path.parent().ok_or_else(|| invalid("id", page_id))?.to_path_buf();
    to_trash(&page_path)?;
    let remaining = page_names(&source_dir)?;
    renumber(&source_dir, &remaining)?;
    Ok(format!("{target_chapter_id}/{final_name}"))
}

/// Copies `../bilder/…` and `../dateien/…` files used in `md` from one book to another
/// (under a free name) and returns the text pointing to the copies.
fn copy_media(from_book: &Path, to_book: &Path, md: &str) -> Result<String> {
    let mut out = String::with_capacity(md.len());
    let mut last = 0;
    for range in super::links::find_links(md) {
        let raw = &md[range.clone()];
        let inner = raw.strip_prefix('<').and_then(|r| r.strip_suffix('>')).unwrap_or(raw);
        let decoded = super::links::decode(inner);
        let Some((folder, file)) = ["bilder", "dateien"]
            .iter()
            .find_map(|f| decoded.strip_prefix(&format!("../{f}/")).map(|rest| (*f, rest.to_string())))
        else {
            continue;
        };
        if file.contains('/') || file.contains('\\') || file.starts_with('.') {
            continue;
        }
        let src = from_book.join(folder).join(&file);
        if !src.is_file() {
            continue;
        }
        let dest_dir = to_book.join(folder);
        fs::create_dir_all(&dest_dir)?;
        let (stem, ext) = file.rsplit_once('.').unwrap_or((file.as_str(), ""));
        let new_name = unique_name(&dest_dir, stem, ext);
        fs::copy(&src, dest_dir.join(&new_name))?;
        let dest = format!("../{folder}/{new_name}");
        out.push_str(&md[last..range.start]);
        if new_name.contains([' ', '(', ')', '<', '>']) {
            out.push_str(&format!("<{dest}>"));
        } else {
            out.push_str(&dest);
        }
        last = range.end;
    }
    out.push_str(&md[last..]);
    Ok(out)
}

/// The shelf's Papierkorb: deleted entries wait here (hidden, inside the shelf)
/// for [`KEEP_DELETED_DAYS`] and can be brought back until then.
/// (Not the old `.buchapp/geloescht`: Folio before 0.20 sends everything there to the
/// system trash after a minute, and on a team folder some may still use it.)
const HELD_DIR: &str = ".buchapp/papierkorb";
/// Where Folio before 0.20 held deleted entries for its few seconds of "Rückgängig".
const OLD_HELD_DIR: &str = ".buchapp/geloescht";
/// A file whose time, set by the folder's own computer, checks this computer's clock.
const CLOCK_PROBE: &str = ".uhr";
/// How long the Papierkorb keeps a deleted entry.
pub const KEEP_DELETED_DAYS: u64 = 30;
const DAY_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(serde::Serialize, serde::Deserialize)]
struct Held {
    /// The id the entry had.
    id: String,
    /// Its position among its siblings (0-based).
    index: usize,
    /// 1 book, 2 chapter, 3 page (0 in entries from before Regal folders: count the parts).
    #[serde(default)]
    level: usize,
    /// When it was deleted (ms since 1970; 0 from older versions: the folder's time counts).
    #[serde(default)]
    deleted_ms: u64,
    /// Who deleted it.
    #[serde(default)]
    by: String,
}

/// One entry in the Papierkorb.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeletedEntry {
    /// For [`restore_deleted`] and [`purge_deleted`].
    pub token: String,
    /// The id it had.
    pub id: String,
    pub title: String,
    /// 1 book, 2 chapter, 3 page.
    pub level: usize,
    /// Where it was, e.g. "Rust › Kapitel 1" (empty for a book on top).
    pub place: String,
    pub deleted_ms: u64,
    pub by: String,
}

/// Deletes a book, chapter or page so that it can still be brought back: it moves
/// into a hidden holding folder and the siblings are renumbered. Returns a token
/// for [`restore_deleted`]; the Papierkorb keeps it for [`KEEP_DELETED_DAYS`].
pub fn delete_entry_undoable(root: &Path, id: &str) -> Result<String> {
    delete_kept(root, id, "", crate::locks::now_ms())
}

/// [`delete_entry_undoable`], noting who deleted it and when.
pub fn delete_kept(root: &Path, id: &str, by: &str, now_ms: u64) -> Result<String> {
    let depth = regal::level_no(root, id).unwrap_or(0);
    if !(1..=3).contains(&depth) {
        return Err(invalid("id", id));
    }
    let path = existing(root, id, depth)?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let parent = path.parent().ok_or_else(|| invalid("id", id))?.to_path_buf();
    let siblings = match depth {
        1 => Vec::new(),
        2 => chapter_names(&parent)?,
        _ => page_names(&parent)?,
    };
    let index = siblings.iter().position(|n| *n == name).unwrap_or(siblings.len());
    let token = fsutil::temp_token();
    let hold = root.join(HELD_DIR).join(&token);
    fs::create_dir_all(&hold)?;
    if let Some(r) = regal::regal_of(id).filter(|_| depth == 1) {
        regal::ensure_marker(root, r);
    }
    let info = serde_json::to_vec(&Held { id: id.to_string(), index, level: depth, deleted_ms: now_ms, by: by.to_string() })
        .map_err(|e| ShelfError::Invalid(e.to_string()))?;
    atomic_write(&hold.join("info.json"), &info)?;
    // A plain move: the entry leaves the shelf, nothing to rewrite or follow.
    if let Err(e) = fs::rename(&path, hold.join(&name)) {
        let _ = fs::remove_dir_all(&hold);
        return Err(e.into());
    }
    if depth > 1 {
        let remaining: Vec<String> = siblings.into_iter().filter(|n| *n != name).collect();
        renumber(&parent, &remaining)?;
    }
    Ok(token)
}

/// Puts a held entry back where it was (same position among its siblings).
/// Returns its id now. Fails if its book or chapter is gone meanwhile.
pub fn restore_deleted(root: &Path, token: &str) -> Result<String> {
    let hold = held_dir(root, token)?;
    let info: Held = fs::read(hold.join("info.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or_else(|| ShelfError::NotFound(token.to_string()))?;
    let entry = fs::read_dir(&hold)?
        .filter_map(|e| e.ok())
        .find(|e| e.file_name() != "info.json")
        .ok_or_else(|| ShelfError::NotFound(info.id.clone()))?;
    let name = entry.file_name().to_string_lossy().into_owned();
    let depth = if info.level > 0 { info.level } else { info.id.split('/').count() };
    let id = if depth == 1 {
        // Back into its Regal (made again if it went meanwhile).
        // (A Regal whose name a book took meanwhile is no place to go: back on top.)
        let regal = regal::regal_of(&info.id).filter(|r| !root.join(r).exists() || regal::is_regal(root, r));
        let (dir, prefix) = match regal {
            Some(r) => {
                fs::create_dir_all(root.join(r))?;
                regal::ensure_marker(root, r);
                (root.join(r), format!("{r}/"))
            }
            None => (root.to_path_buf(), String::new()),
        };
        let folder = unique_name(&dir, &name, "");
        fs::rename(entry.path(), dir.join(&folder))?;
        format!("{prefix}{folder}")
    } else {
        let parent_id = info.id.rsplit_once('/').map(|(p, _)| p).unwrap_or_default();
        let parent = existing_dir(root, parent_id, depth - 1)
            .ok()
            .or_else(|| chapter_by_title(root, parent_id, depth))
            .ok_or_else(|| {
                ShelfError::Invalid(format!("„{parent_id}“ gibt es nicht mehr, deshalb kann nichts zurückgeholt werden."))
            })?;
        // (The chapter may have another number by now.)
        let parent_id = &crate::shelf::links::id_of(root, &parent).unwrap_or_else(|| parent_id.to_string());
        let (stem, ext) = match name.rsplit_once('.') {
            Some((s, e)) if depth == 3 => (s.to_string(), e.to_string()),
            _ => (name.clone(), String::new()),
        };
        let title = split_prefix(&stem).1.to_string();
        let placeholder = unique_name(&parent, &format!("{PLACEHOLDER_PREFIX}{title}"), &ext);
        fs::rename(entry.path(), parent.join(&placeholder))?;
        let names = if depth == 2 { chapter_names(&parent)? } else { page_names(&parent)? };
        let others: Vec<String> = names.into_iter().filter(|n| *n != placeholder).collect();
        let final_name = insert_and_renumber(&parent, others, info.index, &placeholder)?;
        format!("{parent_id}/{final_name}")
    };
    let _ = fs::remove_dir_all(&hold);
    Ok(id)
}

/// Deletes one entry from the Papierkorb for good.
pub fn purge_deleted(root: &Path, token: &str) -> Result<()> {
    fs::remove_dir_all(held_dir(root, token)?)?;
    Ok(())
}

/// Empties the Papierkorb; fails if something could not be deleted.
pub fn empty_deleted(root: &Path) -> Result<()> {
    let mut failed = None;
    for d in list_deleted(root) {
        if let Err(e) = purge_deleted(root, &d.token) {
            failed = Some(e);
        }
    }
    failed.map_or(Ok(()), Err)
}

/// Takes over what an older Folio holds for its "Rückgängig" (left alone for `grace`,
/// it may still be within that time), so that it is not sent away there.
pub fn adopt_old_holds(root: &Path, grace: std::time::Duration) {
    let Ok(entries) = fs::read_dir(root.join(OLD_HELD_DIR)) else { return };
    let old_enough = |e: &fs::DirEntry| {
        e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_none_or(|age| age >= grace)
    };
    for e in entries.filter_map(|e| e.ok()).filter(old_enough) {
        let dest = root.join(HELD_DIR).join(e.file_name());
        if !dest.exists() && fs::create_dir_all(root.join(HELD_DIR)).is_ok() {
            let _ = fs::rename(e.path(), dest);
        }
    }
}

/// Whether this computer's clock agrees with the folder's (within a day): a wrong
/// clock must not decide what is deleted for good, least of all on a team folder.
fn clock_agrees(root: &Path, now_ms: u64) -> bool {
    let probe = root.join(HELD_DIR).join(CLOCK_PROBE);
    if fs::write(&probe, b"").is_err() {
        return false;
    }
    let Some(folder_ms) = fs::metadata(&probe)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
    else {
        return false;
    };
    now_ms.abs_diff(folder_ms) < DAY_MS
}

/// Deletes for good what has been in the Papierkorb longer than [`KEEP_DELETED_DAYS`]
/// (and takes over what an older Folio holds).
pub fn purge_old_deleted(root: &Path, now_ms: u64) {
    adopt_old_holds(root, std::time::Duration::from_secs(60));
    if list_deleted(root).is_empty() || !clock_agrees(root, now_ms) {
        return;
    }
    let limit = now_ms.saturating_sub(KEEP_DELETED_DAYS * DAY_MS);
    for d in list_deleted(root).into_iter().filter(|d| d.deleted_ms < limit) {
        let _ = purge_deleted(root, &d.token);
    }
}

/// What is in the Papierkorb, newest first.
pub fn list_deleted(root: &Path) -> Vec<DeletedEntry> {
    let Ok(entries) = fs::read_dir(root.join(HELD_DIR)) else { return Vec::new() };
    let mut out: Vec<DeletedEntry> = entries.filter_map(|e| e.ok()).filter_map(|e| deleted_entry(&e)).collect();
    out.sort_by(|a, b| b.deleted_ms.cmp(&a.deleted_ms).then_with(|| a.title.cmp(&b.title)));
    out
}

fn deleted_entry(e: &fs::DirEntry) -> Option<DeletedEntry> {
    let token = e.file_name().to_string_lossy().into_owned();
    let dir = e.path();
    let info: Held = serde_json::from_slice(&fs::read(dir.join("info.json")).ok()?).ok()?;
    let name = fs::read_dir(&dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .find(|n| n != "info.json")?;
    let level = if info.level > 0 { info.level } else { info.id.split('/').count() };
    let title = if level == 1 {
        name
    } else {
        let stem = if level == 3 { name.rsplit_once('.').map_or(name.as_str(), |(s, _)| s) } else { name.as_str() };
        split_prefix(stem).1.to_string()
    };
    let parts: Vec<&str> = info.id.split('/').collect();
    let above = &parts[..parts.len().saturating_sub(1)];
    let place = above
        .iter()
        .enumerate()
        .map(|(i, p)| {
            // The book and those above it keep their names; chapters lose their number.
            if level == 3 && i + 1 == above.len() { split_prefix(p).1 } else { p }
        })
        .collect::<Vec<_>>()
        .join(" › ");
    let deleted_ms = if info.deleted_ms > 0 {
        info.deleted_ms
    } else {
        e.metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(1, |d| d.as_millis() as u64)
    };
    Some(DeletedEntry { token, id: info.id, title, level, place, deleted_ms, by: info.by })
}

/// A page's chapter found by its title, when its number changed since the page was deleted.
fn chapter_by_title(root: &Path, chapter_id: &str, depth: usize) -> Option<PathBuf> {
    if depth != 3 {
        return None;
    }
    let (book_id, chapter) = chapter_id.rsplit_once('/')?;
    let book = existing_dir(root, book_id, 1).ok()?;
    let title = split_prefix(chapter).1;
    chapter_names(&book).ok()?.into_iter().find(|n| split_prefix(n).1 == title).map(|n| book.join(n))
}

fn held_dir(root: &Path, token: &str) -> Result<PathBuf> {
    if token.is_empty() || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(invalid("token", token));
    }
    let dir = root.join(HELD_DIR).join(token);
    if dir.is_dir() { Ok(dir) } else { Err(ShelfError::NotFound(token.to_string())) }
}

/// Sends a book, chapter or page to the trash; chapters and pages leave the
/// parent folder renumbered.
pub fn delete_entry(root: &Path, id: &str) -> Result<()> {
    let depth = regal::level_no(root, id).unwrap_or(0);
    if !(1..=3).contains(&depth) {
        return Err(invalid("id", id));
    }
    let path = existing(root, id, depth)?;
    to_trash(&path)?;
    if depth == 1 {
        return Ok(());
    }
    let dir = path.parent().ok_or_else(|| invalid("id", id))?;
    let remaining = if depth == 2 { chapter_names(dir)? } else { page_names(dir)? };
    renumber(dir, &remaining)?;
    Ok(())
}

pub fn read_page(root: &Path, page_id: &str) -> Result<String> {
    Ok(fs::read_to_string(existing_markdown(root, page_id)?)?)
}

pub fn write_page(root: &Path, page_id: &str, content: &str) -> Result<()> {
    atomic_write(&existing_markdown(root, page_id)?, content.as_bytes())
}

/// Stores an image in `<book>/bilder/` and returns the markdown link target
/// (relative to a page): `../bilder/<unique name>`. The name is reduced to
/// link-safe characters (see [`unique_image_name`]).
pub fn save_image(root: &Path, book_id: &str, file_name: &str, bytes: &[u8]) -> Result<String> {
    let book_dir = existing_dir(root, book_id, 1)?;
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    let (stem, ext) = match leaf.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, ext),
        _ => (leaf, ""),
    };
    let images = book_dir.join(IMAGES_DIR);
    fs::create_dir_all(&images)?;
    let name = unique_image_name(&images, stem, ext);
    atomic_write(&images.join(&name), bytes)?;
    Ok(format!("../{IMAGES_DIR}/{name}"))
}

/// Copies the image file `src` into `<book>/bilder/` (see [`save_image`]).
pub fn import_image(root: &Path, book_id: &str, src: &Path) -> Result<String> {
    let ext = src.extension().map(|e| e.to_string_lossy().to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("png" | "jpg" | "jpeg" | "gif" | "webp")) {
        return Err(invalid("image file", &src.to_string_lossy()));
    }
    let bytes = fs::read(src)?;
    let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    save_image(root, book_id, &name, &bytes)
}

/// A free, link-safe name for `file_name` in `<book>/<folder>/` (created if missing).
fn free_slot(root: &Path, book_id: &str, folder: &str, file_name: &str) -> Result<(PathBuf, String)> {
    let dir = existing_dir(root, book_id, 1)?.join(folder);
    fs::create_dir_all(&dir)?;
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    let (stem, ext) = match leaf.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, ext),
        _ => (leaf, ""),
    };
    let name = unique_image_name(&dir, stem, ext);
    Ok((dir.join(&name), format!("../{folder}/{name}")))
}

/// Stores any file in the book: images in `bilder/`, everything else in
/// `dateien/`. Returns the destination to write into a page.
pub fn save_file(root: &Path, book_id: &str, file_name: &str, bytes: &[u8]) -> Result<String> {
    if is_image_name(file_name) {
        return save_image(root, book_id, file_name, bytes);
    }
    let (path, dest) = free_slot(root, book_id, FILES_DIR, file_name)?;
    atomic_write(&path, bytes)?;
    Ok(dest)
}

/// Copies the file `src` into the book (see [`save_file`]) without loading it
/// into memory, so large videos are fine. The original stays untouched.
pub fn import_file(root: &Path, book_id: &str, src: &Path) -> Result<String> {
    let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if is_image_name(&name) {
        return import_image(root, book_id, src);
    }
    if !src.is_file() {
        return Err(invalid("file", &src.to_string_lossy()));
    }
    let (path, dest) = free_slot(root, book_id, FILES_DIR, &name)?;
    let tmp = path.with_file_name(format!("{}.buchapp-tmp", file_name(&path)));
    if let Err(e) = fs::copy(src, &tmp).and_then(|_| fs::rename(&tmp, &path)) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(dest)
}

/// The file a page destination like `../dateien/x.zip` refers to. Only files
/// directly in the book's own `bilder/` or `dateien/` folder qualify.
pub fn attachment_path(root: &Path, book_id: &str, dest: &str) -> Result<PathBuf> {
    let bad = || invalid("attachment", dest);
    let inner = dest.trim();
    let inner = inner.strip_prefix('<').and_then(|r| r.strip_suffix('>')).unwrap_or(inner);
    let decoded = super::links::decode(inner);
    let rest = decoded.strip_prefix("../").ok_or_else(bad)?;
    let (folder, name) = rest.split_once('/').ok_or_else(bad)?;
    let plain = !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\\', ':']);
    if !(folder == IMAGES_DIR || folder == FILES_DIR) || !plain {
        return Err(bad());
    }
    let path = existing_dir(root, book_id, 1)?.join(folder).join(name);
    if !path.is_file() {
        return Err(ShelfError::NotFound(dest.to_string()));
    }
    Ok(path)
}

pub fn import_pdf(root: &Path, chapter_id: &str, src: &Path) -> Result<Page> {
    let is_pdf = src.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    if !is_pdf || !src.is_file() {
        return Err(invalid("pdf file", &src.to_string_lossy()));
    }
    let stem = src.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    append_pdf(root, chapter_id, &stem, |path| fs::copy(src, path).map(|_| ()))
}

/// Like `import_pdf`, for a file that has no path (e.g. dropped from the file manager).
pub fn import_pdf_bytes(root: &Path, chapter_id: &str, file_name: &str, bytes: &[u8]) -> Result<Page> {
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    let stem = match leaf.rsplit_once('.') {
        Some((stem, ext)) if ext.eq_ignore_ascii_case("pdf") && !stem.is_empty() => stem,
        _ => return Err(invalid("pdf file", file_name)),
    };
    append_pdf(root, chapter_id, stem, |path| fs::write(path, bytes))
}

/// Writes a new PDF page (via `write`) at the end of the chapter and renumbers.
fn append_pdf(
    root: &Path,
    chapter_id: &str,
    stem: &str,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<Page> {
    append_entry(root, chapter_id, stem, "pdf", PageKind::Pdf, write)
}

/// Puts any file into a chapter (at its end): it shows in the chapter tree and opens
/// with its program. PDFs become PDF pages.
pub fn import_into_chapter(root: &Path, chapter_id: &str, src: &Path) -> Result<Page> {
    if !src.is_file() {
        return Err(invalid("file", &src.to_string_lossy()));
    }
    let name = src.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let (stem, ext) = split_file_name(&name);
    append_entry(root, chapter_id, &stem, &ext, kind_of(&ext), |path| fs::copy(src, path).map(|_| ()))
}

/// Like `import_into_chapter`, for a file without a path (dropped from the file manager).
pub fn import_bytes_into_chapter(root: &Path, chapter_id: &str, file_name: &str, bytes: &[u8]) -> Result<Page> {
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    if leaf.is_empty() {
        return Err(invalid("file", file_name));
    }
    let (stem, ext) = split_file_name(leaf);
    append_entry(root, chapter_id, &stem, &ext, kind_of(&ext), |path| fs::write(path, bytes))
}

fn split_file_name(name: &str) -> (String, String) {
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem.to_string(), ext.to_string()),
        _ => (name.to_string(), String::new()),
    }
}

pub(crate) fn kind_of(ext: &str) -> PageKind {
    match ext.to_lowercase().as_str() {
        "md" => PageKind::Markdown,
        "pdf" => PageKind::Pdf,
        "epub" => PageKind::Epub,
        _ => PageKind::File,
    }
}

/// Writes a new entry (via `write`) at the end of the chapter and renumbers.
fn append_entry(
    root: &Path,
    chapter_id: &str,
    stem: &str,
    ext: &str,
    kind: PageKind,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<Page> {
    insert_entry(root, chapter_id, stem, None, ext, kind, usize::MAX, write)
}

/// The title a file gets as a page: without an order number ("03 Angebot" → "Angebot").
pub fn entry_title(stem: &str) -> String {
    sanitize_name(split_prefix(stem).1)
}

/// Writes a new entry (via `write`) at position `index` of the chapter and renumbers. `title`:
/// the page's title as it is (else the file's name without an order number).
#[allow(clippy::too_many_arguments)]
pub(crate) fn insert_entry(
    root: &Path,
    chapter_id: &str,
    stem: &str,
    title: Option<&str>,
    ext: &str,
    kind: PageKind,
    index: usize,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<Page> {
    let dir = existing_dir(root, chapter_id, 2)?;
    // An existing order number of the file ("03 Angebot.xlsx") is not part of its title.
    let title = title.map_or_else(|| entry_title(stem), str::to_string);
    let names = page_names(&dir)?;
    let ext = if ext.trim().is_empty() { String::new() } else { sanitize_name(ext).replace(' ', "") };
    let placeholder = unique_name(&dir, &format!("{PLACEHOLDER_PREFIX}{title}"), &ext);
    let path = dir.join(&placeholder);
    if let Err(e) = write(&path) {
        let _ = fs::remove_file(&path);
        return Err(e.into());
    }
    match insert_and_renumber(&dir, names, index, &placeholder) {
        Ok(name) => Ok(Page {
            id: format!("{chapter_id}/{name}"),
            title,
            kind,
            modified: None,
        }),
        Err(e) => {
            let _ = fs::remove_file(path);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn write(root: &Path, rel: &str, content: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, content).unwrap();
    }

    fn list(root: &Path, rel: &str) -> Vec<String> {
        let mut v: Vec<String> = fs::read_dir(root.join(rel))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        v.sort();
        v
    }

    fn titel(root: &Path, folder: &str) -> String {
        let text = fs::read_to_string(root.join(folder).join("buch.json")).unwrap();
        let v: Value = serde_json::from_str(&text).unwrap();
        v["titel"].as_str().unwrap().to_string()
    }

    #[test]
    fn create_book_keeps_title_and_makes_unique() {
        let tmp = TempDir::new().unwrap();
        let a = create_book(tmp.path(), "Kochen").unwrap();
        let b = create_book(tmp.path(), "Kochen").unwrap();
        assert_eq!((a.id.as_str(), b.id.as_str()), ("Kochen", "Kochen (2)"));
        assert_eq!((a.title.as_str(), b.title.as_str()), ("Kochen", "Kochen"));
        assert_eq!(a.color, PALETTE[0]);
        assert_eq!(b.color, PALETTE[1]);
        assert_eq!(list(tmp.path(), ""), ["Kochen", "Kochen (2)"]);
    }

    #[test]
    fn create_book_starts_with_an_empty_first_page() {
        let tmp = TempDir::new().unwrap();
        let b = create_book(tmp.path(), "Kochen").unwrap();
        assert_eq!((b.chapter_count, b.page_count), (1, 1));
        let book = load_book(tmp.path(), "Kochen").unwrap();
        assert_eq!(book.chapters[0].title, "Kapitel 1");
        let page = &book.chapters[0].pages[0];
        assert_eq!(page.title, "Seite 1");
        assert_eq!(read_page(tmp.path(), &page.id).unwrap(), "");
    }

    #[test]
    fn regal_is_a_folder_and_buch_json_keeps_its_other_keys() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "Rust").unwrap();
        let b = set_regal(tmp.path(), "Rust", Some("  Programmieren ")).unwrap();
        assert_eq!((b.id.as_str(), b.regal.as_deref()), ("Programmieren/Rust", Some("Programmieren")));
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Programmieren/Rust/buch.json")).unwrap()).unwrap();
        assert!(v.get("regal").is_none());
        assert_eq!(v["titel"], "Rust");
        assert_eq!(set_regal(tmp.path(), "Programmieren/Rust", Some("")).unwrap().regal, None);
        assert!(tmp.path().join("Rust/buch.json").is_file());
    }

    #[test]
    fn loose_books_go_into_the_standard_regal() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        create_book_in(root, "Go", Some("Code")).unwrap();
        let result = shelve_loose(root).unwrap();
        assert_eq!(result.moved, vec![("Rust".to_string(), "Allgemein/Rust".to_string())]);
        assert!(result.skipped.is_empty());
        assert!(regal::is_regal(root, DEFAULT_REGAL));
        assert!(root.join("Code/Go").is_dir());
        assert!(root.join("Allgemein/Rust/buch.json").is_file());
        // nothing is left on the top level, and the second run has nothing to do
        assert!(shelve_loose(root).unwrap().moved.is_empty());
    }

    #[test]
    fn folders_that_are_no_books_stay_where_they_are() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("Scans")).unwrap();
        fs::write(root.join("Scans/scan.pdf"), "pdf").unwrap();
        fs::create_dir_all(root.join("Leer")).unwrap();
        // a book made in the Explorer: numbered chapters, no buch.json
        fs::create_dir_all(root.join("Handmade/01 Kapitel")).unwrap();
        let result = shelve_loose(root).unwrap();
        assert_eq!(result.moved, vec![("Handmade".to_string(), "Allgemein/Handmade".to_string())]);
        assert!(root.join("Scans/scan.pdf").is_file());
        assert!(root.join("Leer").is_dir());
        assert!(result.skipped.iter().any(|(id, why)| id == "Scans" && why.contains("kein Folio-Buch")));
    }

    #[test]
    fn a_moved_book_counts_as_moved_even_if_tidying_up_fails() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        fs::write(root.join("Rust/buch.json"), "{ kaputt").unwrap();
        let result = shelve_loose(root).unwrap();
        assert_eq!(result.moved, vec![("Rust".to_string(), "Allgemein/Rust".to_string())]);
        assert!(result.skipped.is_empty());
    }

    #[test]
    fn marked_books_wait_until_the_loose_ones_made_room() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let a = create_book(root, "Aaa").unwrap();
        set_meta_key(root, &a.id, "regal", Value::String("IT".into())).unwrap();
        create_book(root, "IT").unwrap();
        let result = shelve_loose(root).unwrap();
        assert!(result.skipped.is_empty(), "{:?}", result.skipped);
        assert!(root.join("IT/Aaa").is_dir());
        assert!(root.join("Allgemein/IT").is_dir());
    }

    #[test]
    fn a_book_marked_with_its_own_name_goes_to_the_standard_regal() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let b = create_book(root, "IT").unwrap();
        set_meta_key(root, &b.id, "regal", Value::String("IT".into())).unwrap();
        let result = shelve_loose(root).unwrap();
        assert_eq!(result.moved, vec![("IT".to_string(), "Allgemein/IT".to_string())]);
    }

    #[test]
    fn a_marked_book_moved_to_the_other_area_lands_in_its_regal() {
        let tmp = TempDir::new().unwrap();
        let other = TempDir::new().unwrap();
        let b = create_book(tmp.path(), "Linux").unwrap();
        set_meta_key(tmp.path(), &b.id, "regal", Value::String("IT".into())).unwrap();
        assert_eq!(move_book_to_shelf(tmp.path(), "Linux", other.path()).unwrap(), "IT/Linux");
    }

    #[test]
    fn a_book_called_allgemein_does_not_block_new_notes_or_moves() {
        let tmp = TempDir::new().unwrap();
        let other = TempDir::new().unwrap();
        create_book(tmp.path(), "Allgemein").unwrap();
        create_book(other.path(), "Allgemein").unwrap();
        assert!(!standard_regal_usable(tmp.path()));
        assert_eq!(quick_note(tmp.path(), "Notiz", "08:00").unwrap(), "Eingang/01 Notizen/01 Notiz.md");
        create_book(tmp.path(), "Rust").unwrap();
        assert_eq!(move_book_to_shelf(tmp.path(), "Rust", other.path()).unwrap(), "Rust");
        let fresh = TempDir::new().unwrap();
        assert!(standard_regal_usable(fresh.path()));
    }

    #[test]
    fn a_loose_book_keeps_its_older_regal_mark() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let b = create_book(root, "Linux").unwrap();
        set_meta_key(root, &b.id, "regal", Value::String("IT".into())).unwrap();
        let result = shelve_loose(root).unwrap();
        assert_eq!(result.moved, vec![("Linux".to_string(), "IT/Linux".to_string())]);
    }

    #[test]
    fn a_book_called_like_the_standard_regal_is_named_clearly() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Allgemein").unwrap();
        create_book(root, "Rust").unwrap();
        let result = shelve_loose(root).unwrap();
        assert!(result.moved.is_empty());
        let why = |id: &str| result.skipped.iter().find(|(i, _)| i == id).map(|(_, w)| w.clone()).unwrap_or_default();
        assert!(why("Allgemein").contains("umbenennen"), "{}", why("Allgemein"));
        assert!(why("Rust").contains("Buch „Allgemein“") && why("Rust").contains("umbenennen"), "{}", why("Rust"));
        assert!(root.join("Rust").is_dir());
    }

    #[test]
    fn a_loose_book_moved_to_the_other_area_lands_in_the_standard_regal() {
        let tmp = TempDir::new().unwrap();
        let other = TempDir::new().unwrap();
        create_book(tmp.path(), "Rust").unwrap();
        let id = move_book_to_shelf(tmp.path(), "Rust", other.path()).unwrap();
        assert_eq!(id, "Allgemein/Rust");
        assert!(regal::is_regal(other.path(), "Allgemein"));
        assert!(!tmp.path().join("Allgemein").exists());
    }

    #[test]
    fn quick_notes_go_into_the_inbox() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        let first = quick_note(root, "Notiz 1", "08:00").unwrap();
        // Every book stands in a Regal: the inbox in the standard one.
        assert_eq!(first, "Allgemein/Eingang/01 Notizen/01 Notiz 1.md");
        let inbox = load_book(root, "Allgemein/Eingang").unwrap();
        assert_eq!(inbox.summary.icon.as_deref(), Some("inbox"));
        assert_eq!(inbox.chapters[0].pages.len(), 1);
        let second = quick_note(root, "Notiz 2", "09:30").unwrap();
        assert_eq!(second, "Allgemein/Eingang/01 Notizen/02 Notiz 2.md");
        assert_eq!(fs::read_to_string(root.join(&second)).unwrap(), "## 09:30\n\n");
    }

    #[test]
    fn one_note_page_a_day_gets_a_heading_per_click() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let first = quick_note(root, "Notizen 03.12.2026", "08:15").unwrap();
        write_page(root, &first, "## 08:15\n\nDrucker spinnt").unwrap();
        let again = quick_note(root, "Notizen 03.12.2026", "11:40").unwrap();
        assert_eq!(again, first);
        assert_eq!(fs::read_to_string(root.join(&first)).unwrap(), "## 08:15\n\nDrucker spinnt\n\n## 11:40\n\n");
        // the next day: a new page
        let next = quick_note(root, "Notizen 04.12.2026", "07:50").unwrap();
        assert_ne!(next, first);
        // a page already ending in the heading of this minute gets no second one
        assert_eq!(quick_note(root, "Notizen 04.12.2026", "07:50").unwrap(), next);
        assert_eq!(fs::read_to_string(root.join(&next)).unwrap(), "## 07:50\n\n");
    }

    #[test]
    fn a_page_moves_to_another_book_with_its_pictures() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "A").unwrap();
        create_book(root, "B").unwrap();
        fs::create_dir_all(root.join("A/bilder")).unwrap();
        fs::write(root.join("A/bilder/foto.png"), b"png").unwrap();
        fs::create_dir_all(root.join("B/bilder")).unwrap();
        fs::write(root.join("B/bilder/foto.png"), b"other").unwrap();
        let page = create_page(root, "A/01 Kapitel 1", "Mit Bild", None, "Text ![x](../bilder/foto.png) und ![y](https://example.com/a.png)\n").unwrap();
        let ((), log) = {
            let (r, log) = fsutil::track_renames(|| move_page_to_book(root, &page.id, "B/01 Kapitel 1"));
            let id = r.unwrap();
            assert_eq!(id, "B/01 Kapitel 1/02 Mit Bild.md");
            ((), log)
        };
        assert!(!log.is_empty());
        let md = fs::read_to_string(root.join("B/01 Kapitel 1/02 Mit Bild.md")).unwrap();
        assert_eq!(md, "Text ![x](<../bilder/foto (2).png>) und ![y](https://example.com/a.png)\n");
        assert_eq!(fs::read(root.join("B/bilder/foto (2).png")).unwrap(), b"png");
        // The original picture stays for the pages left in A.
        assert!(root.join("A/bilder/foto.png").is_file());
        assert_eq!(page_names(&root.join("A/01 Kapitel 1")).unwrap(), ["01 Seite 1.md"]);
    }

    #[test]
    fn a_deleted_page_comes_back_to_its_place() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        create_page(root, "Rust/01 Kapitel 1", "Zwei", None, "zwei").unwrap();
        create_page(root, "Rust/01 Kapitel 1", "Drei", None, "drei").unwrap();
        let token = delete_entry_undoable(root, "Rust/01 Kapitel 1/02 Zwei.md").unwrap();
        // Gone from the book, the rest renumbered, the book still scans.
        assert_eq!(page_names(&root.join("Rust/01 Kapitel 1")).unwrap(), ["01 Seite 1.md", "02 Drei.md"]);
        assert_eq!(scan_shelf(root).unwrap().len(), 1);
        let id = restore_deleted(root, &token).unwrap();
        assert_eq!(id, "Rust/01 Kapitel 1/02 Zwei.md");
        assert_eq!(page_names(&root.join("Rust/01 Kapitel 1")).unwrap(), ["01 Seite 1.md", "02 Zwei.md", "03 Drei.md"]);
        assert_eq!(fs::read_to_string(root.join(&id)).unwrap(), "zwei");
        assert!(restore_deleted(root, &token).is_err(), "only once");
    }

    #[test]
    fn deleted_chapters_and_books_come_back_too() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        create_chapter(root, "Rust", "Zwei").unwrap();
        let token = delete_entry_undoable(root, "Rust/01 Kapitel 1").unwrap();
        assert_eq!(chapter_names(&root.join("Rust")).unwrap(), ["01 Zwei"]);
        assert_eq!(restore_deleted(root, &token).unwrap(), "Rust/01 Kapitel 1");
        assert_eq!(chapter_names(&root.join("Rust")).unwrap(), ["01 Kapitel 1", "02 Zwei"]);

        let token = delete_entry_undoable(root, "Rust").unwrap();
        assert!(scan_shelf(root).unwrap().is_empty());
        assert_eq!(restore_deleted(root, &token).unwrap(), "Rust");
        assert_eq!(load_book(root, "Rust").unwrap().chapters.len(), 2);
    }

    #[test]
    fn a_page_cannot_come_back_without_its_chapter_and_tokens_are_checked() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        create_chapter(root, "Rust", "Zwei").unwrap();
        let page = delete_entry_undoable(root, "Rust/01 Kapitel 1/01 Seite 1.md").unwrap();
        let chapter = delete_entry_undoable(root, "Rust/01 Kapitel 1").unwrap();
        assert!(restore_deleted(root, &page).is_err());
        assert!(restore_deleted(root, &chapter).is_ok());
        assert!(restore_deleted(root, "../../etc").is_err());
        assert!(purge_deleted(root, "zz").is_err());
    }

    #[test]
    fn the_bin_lists_what_was_deleted_newest_first() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        create_page(root, "Rust/01 Kapitel 1", "Zwei", None, "zwei").unwrap();
        let page = delete_kept(root, "Rust/01 Kapitel 1/02 Zwei.md", "Chris", 1_000).unwrap();
        let book = delete_kept(root, "Rust", "Sam", 2_000).unwrap();
        let bin = list_deleted(root);
        assert_eq!(bin.len(), 2);
        assert_eq!((bin[0].token.as_str(), bin[0].title.as_str(), bin[0].level, bin[0].by.as_str(), bin[0].deleted_ms), (book.as_str(), "Rust", 1, "Sam", 2_000));
        assert_eq!((bin[1].token.as_str(), bin[1].title.as_str(), bin[1].level, bin[1].place.as_str()), (page.as_str(), "Zwei", 3, "Rust › Kapitel 1"));
        // Kept, not sent on: the undo time no longer matters.
        assert_eq!(restore_deleted(root, &book).unwrap(), "Rust");
        assert_eq!(list_deleted(root).len(), 1);
    }

    #[test]
    fn the_bin_forgets_after_thirty_days_and_can_be_emptied() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Alt").unwrap();
        create_book(root, "Neu").unwrap();
        create_book(root, "Mittel").unwrap();
        let day = 24 * 60 * 60 * 1000;
        let now = crate::locks::now_ms();
        delete_kept(root, "Alt", "Chris", now - 31 * day).unwrap();
        let neu = delete_kept(root, "Neu", "Chris", now - day).unwrap();
        let mittel = delete_kept(root, "Mittel", "Chris", now - 2 * day).unwrap();
        purge_old_deleted(root, now);
        let left: Vec<String> = list_deleted(root).into_iter().map(|d| d.title).collect();
        assert_eq!(left, ["Neu", "Mittel"]);
        purge_deleted(root, &neu).unwrap();
        assert_eq!(list_deleted(root).len(), 1);
        assert!(restore_deleted(root, &neu).is_err());
        empty_deleted(root).unwrap();
        assert!(list_deleted(root).is_empty());
        assert!(restore_deleted(root, &mittel).is_err());
        assert!(scan_shelf(root).unwrap().is_empty());
    }

    #[test]
    fn a_computer_with_a_wrong_clock_deletes_nothing_for_good() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        let day = 24 * 60 * 60 * 1000;
        let now = crate::locks::now_ms();
        delete_kept(root, "Rust", "Chris", now).unwrap();
        // This computer thinks it is two months later than the folder does.
        purge_old_deleted(root, now + 60 * day);
        assert_eq!(list_deleted(root).len(), 1);
    }

    #[test]
    fn what_an_older_folio_held_moves_into_the_bin_where_it_leaves_it_alone() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        let old = root.join(".buchapp/geloescht/ab12");
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("info.json"), r#"{"id":"Rust/01 Kapitel 1/01 Seite 1.md","index":0,"level":3}"#).unwrap();
        fs::rename(root.join("Rust/01 Kapitel 1/01 Seite 1.md"), old.join("01 Seite 1.md")).unwrap();
        adopt_old_holds(root, std::time::Duration::ZERO);
        assert!(!old.exists());
        assert_ne!(HELD_DIR, ".buchapp/geloescht", "older versions empty that folder");
        let bin = list_deleted(root);
        assert_eq!((bin.len(), bin[0].title.as_str()), (1, "Seite 1"));
        assert_eq!(restore_deleted(root, "ab12").unwrap(), "Rust/01 Kapitel 1/01 Seite 1.md");
    }

    #[test]
    fn a_page_finds_its_chapter_again_after_the_chapters_were_renumbered() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        create_page(root, "Rust/01 Kapitel 1", "Zwei", None, "zwei").unwrap();
        let token = delete_entry_undoable(root, "Rust/01 Kapitel 1/02 Zwei.md").unwrap();
        // Later a chapter is put in front: "Kapitel 1" is now number 02.
        create_chapter(root, "Rust", "Vorne").unwrap();
        reorder_chapters(root, "Rust", &["Rust/02 Vorne".to_string(), "Rust/01 Kapitel 1".to_string()]).unwrap();
        assert_eq!(chapter_names(&root.join("Rust")).unwrap(), ["01 Vorne", "02 Kapitel 1"]);
        assert_eq!(restore_deleted(root, &token).unwrap(), "Rust/02 Kapitel 1/02 Zwei.md");
    }

    #[test]
    fn entries_held_by_an_older_folio_count_from_their_folder_time() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        let token = delete_entry_undoable(root, "Rust").unwrap();
        // An older Folio wrote no time: the hold is as old as its folder (just now).
        let info = root.join(HELD_DIR).join(&token).join("info.json");
        fs::write(&info, r#"{"id":"Rust","index":0,"level":1}"#).unwrap();
        purge_old_deleted(root, crate::locks::now_ms());
        let bin = list_deleted(root);
        assert_eq!(bin.len(), 1);
        assert!(bin[0].deleted_ms > 0);
    }

    #[test]
    fn a_task_without_a_book_goes_to_its_own_page() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let first = add_task(root, INBOX, "Backup-Band wechseln @Chris jeden Montag bis 07.12.2026").unwrap();
        let again = add_task(root, INBOX, "Toner bestellen @Chris").unwrap();
        assert_eq!(first, again, "one page for all of them");
        assert!(first.ends_with("Aufgaben/01 Aufgaben.md"), "{first}");
        assert_eq!(
            read_page(root, &first).unwrap(),
            "# Aufgaben\n\n- [ ] Backup-Band wechseln @Chris jeden Montag bis 07.12.2026\n- [ ] Toner bestellen @Chris\n"
        );
        // The book "Eingang" with its notes gets a chapter of its own for them.
        let note = quick_note(root, "Notizen 03.12.2026", "21:00").unwrap();
        assert!(note.contains(" Notizen/"), "notes keep their own chapter: {note}");
        let book = scan_shelf(root).unwrap().into_iter().find(|b| b.title == INBOX).unwrap();
        let chapters: Vec<String> = load_book(root, &book.id).unwrap().chapters.into_iter().map(|c| c.title).collect();
        assert!(chapters.contains(&"Aufgaben".to_string()), "{chapters:?}");
        assert!(add_task(root, INBOX, "zwei\n- [ ] Zeilen").is_err());
        assert!(add_task(root, INBOX, "  ").is_err());
    }

    #[test]
    fn favorite_is_stored_in_buch_json() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "Rust").unwrap();
        assert!(!scan_shelf(tmp.path()).unwrap()[0].favorite);
        assert!(set_favorite(tmp.path(), "Rust", true).unwrap().favorite);
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
        assert_eq!(v["favorit"], true);
        assert!(!set_favorite(tmp.path(), "Rust", false).unwrap().favorite);
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
        assert!(v.get("favorit").is_none());
    }

    #[test]
    fn a_book_can_be_locked_against_changes_by_mistake() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "Vorgaben").unwrap();
        assert!(!scan_shelf(tmp.path()).unwrap()[0].locked);
        assert!(set_book_locked(tmp.path(), "Vorgaben", true).unwrap().locked);
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Vorgaben/buch.json")).unwrap()).unwrap();
        assert_eq!(v["gesperrt"], true);
        assert!(!set_book_locked(tmp.path(), "Vorgaben", false).unwrap().locked);
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Vorgaben/buch.json")).unwrap()).unwrap();
        assert!(v.get("gesperrt").is_none());
    }

    #[test]
    fn a_book_can_be_kept_out_of_the_backups() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "Hefte").unwrap();
        assert!(scan_shelf(tmp.path()).unwrap()[0].backup);
        assert!(!set_book_backup(tmp.path(), "Hefte", false).unwrap().backup);
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Hefte/buch.json")).unwrap()).unwrap();
        assert_eq!(v["sicherung"], false);
        assert!(crate::backup::kept_out(&tmp.path().join("Hefte")));
        assert!(set_book_backup(tmp.path(), "Hefte", true).unwrap().backup);
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Hefte/buch.json")).unwrap()).unwrap();
        assert!(v.get("sicherung").is_none());
    }

    #[test]
    fn bookmarks_are_stored_relative_to_the_book() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "Rust").unwrap();
        let page = "Rust/01 Kapitel 1/01 Seite 1.md";
        assert_eq!(set_bookmark(tmp.path(), page, true).unwrap(), vec![page.to_string()]);
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
        assert_eq!(v["lesezeichen"], serde_json::json!(["01 Kapitel 1/01 Seite 1.md"]));
        assert_eq!(load_book(tmp.path(), "Rust").unwrap().bookmarks, vec![page.to_string()]);
        assert!(set_bookmark(tmp.path(), page, false).unwrap().is_empty());
        assert!(set_bookmark(tmp.path(), "Rust/01 Kapitel 1/fehlt.md", true).is_err());
    }

    #[test]
    fn bookmarks_follow_renames_and_renumbering() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        create_book(root, "Rust").unwrap();
        set_bookmark(root, "Rust/01 Kapitel 1/01 Seite 1.md", true).unwrap();
        let with_log = |f: &dyn Fn()| {
            let ((), log) = fsutil::track_renames(f);
            bookmarks_after_renames(root, &log);
        };
        // A page moved in front of it renumbers it to 02.
        let neu = create_page(root, "Rust/01 Kapitel 1", "Neu", None, "").unwrap();
        with_log(&|| {
            move_page(root, &neu.id, "Rust/01 Kapitel 1", 0).unwrap();
        });
        let book = load_book(root, "Rust").unwrap();
        assert_eq!(book.bookmarks, vec!["Rust/01 Kapitel 1/02 Seite 1.md".to_string()]);
        // Renaming the chapter and the book keeps it too.
        with_log(&|| {
            rename_entry(root, "Rust/01 Kapitel 1", "Grundlagen").unwrap();
        });
        with_log(&|| {
            update_book(root, "Rust", Some("Rust Buch"), None).unwrap();
        });
        let book = load_book(root, "Rust Buch").unwrap();
        assert_eq!(book.bookmarks.len(), 1);
        assert!(book.bookmarks[0].starts_with("Rust Buch/01 Grundlagen/"), "{:?}", book.bookmarks);
    }

    #[test]
    fn book_style_is_stored_in_buch_json_and_keeps_other_keys() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "Rust").unwrap();
        set_meta_key(tmp.path(), "Rust", "regal", Value::String("Code".into())).unwrap();
        let b = set_book_style(tmp.path(), "Rust", Some(" Sicher und schnell "), Some("terminal")).unwrap();
        assert_eq!(b.subtitle.as_deref(), Some("Sicher und schnell"));
        assert_eq!(b.icon.as_deref(), Some("terminal"));
        assert_eq!(b.regal.as_deref(), Some("Code"));
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
        assert_eq!(v["untertitel"], "Sicher und schnell");
        assert_eq!(v["symbol"], "terminal");

        let b = set_book_style(tmp.path(), "Rust", Some(""), None).unwrap();
        assert_eq!((b.subtitle, b.icon), (None, None));
        let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
        assert!(v.get("untertitel").is_none() && v.get("symbol").is_none());
        assert_eq!(v["regal"], "Code");

        assert!(set_book_style(tmp.path(), "Rust", None, Some("../x")).is_err());
        assert!(set_book_style(tmp.path(), "Rust", Some(&"x".repeat(121)), None).is_err());
    }

    #[test]
    fn renaming_a_regal_moves_all_its_books() {
        let tmp = TempDir::new().unwrap();
        for t in ["A", "B", "C"] {
            create_book(tmp.path(), t).unwrap();
        }
        set_regal(tmp.path(), "A", Some("Alt")).unwrap();
        set_regal(tmp.path(), "B", Some("Alt")).unwrap();
        set_regal(tmp.path(), "C", Some("Anders")).unwrap();
        let changed = rename_regal(tmp.path(), "Alt", "Neu").unwrap();
        assert_eq!(changed.len(), 2);
        let regale: Vec<Option<String>> = scan_shelf(tmp.path()).unwrap().into_iter().map(|b| b.regal).collect();
        assert_eq!(regale, [Some("Neu".into()), Some("Neu".into()), Some("Anders".into())]);
    }

    #[test]
    fn save_file_puts_images_in_bilder_and_everything_else_in_dateien() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "B").unwrap();
        assert_eq!(save_file(tmp.path(), "B", "Foto.PNG", b"i").unwrap(), "../bilder/Foto.png");
        assert_eq!(save_file(tmp.path(), "B", "Mein Lied.mp3", b"a").unwrap(), "../dateien/Mein-Lied.mp3");
        assert_eq!(save_file(tmp.path(), "B", "Mein Lied.mp3", b"b").unwrap(), "../dateien/Mein-Lied-2.mp3");
        assert_eq!(fs::read(tmp.path().join("B/dateien/Mein-Lied.mp3")).unwrap(), b"a");
        // The files folder is not a chapter.
        assert_eq!(load_book(tmp.path(), "B").unwrap().chapters.len(), 1);
    }

    #[test]
    fn import_file_copies_any_file_into_the_book() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "B").unwrap();
        let src = tmp.path().join("handbuch.zip");
        fs::write(&src, b"zip").unwrap();
        assert_eq!(import_file(tmp.path(), "B", &src).unwrap(), "../dateien/handbuch.zip");
        assert_eq!(fs::read(tmp.path().join("B/dateien/handbuch.zip")).unwrap(), b"zip");
        assert!(src.exists(), "the original stays where it was");
    }

    #[test]
    fn attachment_path_only_reaches_the_books_own_files() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "B").unwrap();
        save_file(tmp.path(), "B", "a b.pdf", b"x").unwrap();
        let ok = attachment_path(tmp.path(), "B", "../dateien/a-b.pdf").unwrap();
        assert_eq!(ok, tmp.path().join("B").join("dateien").join("a-b.pdf"));
        assert!(attachment_path(tmp.path(), "B", "<../dateien/a-b.pdf>").is_ok());
        for bad in ["../dateien/../buch.json", "../../B/dateien/a-b.pdf", "../dateien/x/y", "../dateien/fehlt.pdf", "C:/Windows/notepad.exe", "../01 Kapitel 1/01 Seite 1.md"] {
            assert!(attachment_path(tmp.path(), "B", bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn create_book_with_colon_title() {
        let tmp = TempDir::new().unwrap();
        let b = create_book(tmp.path(), "Notizen: 2026").unwrap();
        assert_eq!(b.id, "Notizen- 2026");
        assert_eq!(titel(tmp.path(), "Notizen- 2026"), "Notizen: 2026");
        assert_eq!(b.title, "Notizen: 2026");
    }

    #[test]
    fn update_book_renames_folder_and_keeps_unknown_keys() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "Alt/buch.json", r##"{"titel":"Alt","farbe":"#111111","extra":1}"##);
        write(tmp.path(), "Alt/01 K/01 p.md", "x");
        let b = update_book(tmp.path(), "Alt", Some("Neu: Titel"), Some("#abcdef")).unwrap();
        assert_eq!((b.id.as_str(), b.title.as_str(), b.color.as_str()), ("Neu- Titel", "Neu: Titel", "#abcdef"));
        assert_eq!(list(tmp.path(), ""), ["Neu- Titel"]);
        let text = fs::read_to_string(tmp.path().join("Neu- Titel/buch.json")).unwrap();
        assert!(text.contains("\"extra\": 1"));
        // color only: folder stays
        let b = update_book(tmp.path(), "Neu- Titel", None, Some("#000000")).unwrap();
        assert_eq!(b.id, "Neu- Titel");
        assert!(update_book(tmp.path(), "Neu- Titel", None, Some("red")).is_err());
        // same title: unchanged id
        let b = update_book(tmp.path(), "Neu- Titel", Some("Neu- Titel"), None).unwrap();
        assert_eq!(b.id, "Neu- Titel");
    }

    #[test]
    fn update_book_refuses_to_overwrite_broken_buch_json() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "Alt/buch.json", "{ kaputt");
        let err = update_book(tmp.path(), "Alt", Some("Neu"), Some("#abcdef")).unwrap_err();
        assert!(matches!(&err, ShelfError::Invalid(m) if m.contains("buch.json ist beschädigt")), "{err}");
        assert_eq!(list(tmp.path(), ""), ["Alt"]);
        assert_eq!(fs::read_to_string(tmp.path().join("Alt/buch.json")).unwrap(), "{ kaputt");
        // a missing buch.json is created
        write(tmp.path(), "Ohne/01 K/01 p.md", "");
        let b = update_book(tmp.path(), "Ohne", None, Some("#123456")).unwrap();
        assert_eq!(b.color, "#123456");
    }

    #[test]
    fn create_page_after_renumbers() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 K/01 a.md", "A");
        write(tmp.path(), "B/01 K/02 b.md", "B");
        let page = create_page(tmp.path(), "B/01 K", "x", Some("B/01 K/01 a.md"), "neu").unwrap();
        assert_eq!(page.id, "B/01 K/02 x.md");
        assert_eq!(page.title, "x");
        assert_eq!(list(tmp.path(), "B/01 K"), ["01 a.md", "02 x.md", "03 b.md"]);
        assert_eq!(read_page(tmp.path(), "B/01 K/02 x.md").unwrap(), "neu");
        assert_eq!(read_page(tmp.path(), "B/01 K/03 b.md").unwrap(), "B");
    }

    #[test]
    fn create_page_appends_with_digit_title_and_empty_content() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 K/01 a.md", "A");
        let page = create_page(tmp.path(), "B/01 K", "2026 Pläne", None, "").unwrap();
        assert_eq!(page.id, "B/01 K/02 2026 Pläne.md");
        assert_eq!(read_page(tmp.path(), &page.id).unwrap(), "");
        let err = create_page(tmp.path(), "B/01 K", "y", Some("B/01 K/09 nope.md"), "").unwrap_err();
        assert!(matches!(err, ShelfError::NotFound(_)));
        assert_eq!(list(tmp.path(), "B/01 K"), ["01 a.md", "02 2026 Pläne.md"]);
    }

    #[test]
    fn create_chapter_appends_and_renumbers() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 A/01 p.md", "");
        write(tmp.path(), "B/Lose/01 p.md", "");
        let ch = create_chapter(tmp.path(), "B", "Neu").unwrap();
        assert_eq!(ch.id, "B/03 Neu");
        assert_eq!(ch.title, "Neu");
        assert_eq!(list(tmp.path(), "B"), ["01 A", "02 Lose", "03 Neu"]);
    }

    #[test]
    fn reorder_chapters_swaps_without_collision() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 A/01 p.md", "in A");
        write(tmp.path(), "B/02 B/01 p.md", "in B");
        let book = reorder_chapters(tmp.path(), "B", &["B/02 B".into(), "B/01 A".into()]).unwrap();
        assert_eq!(list(tmp.path(), "B"), ["01 B", "02 A"]);
        assert_eq!(fs::read_to_string(tmp.path().join("B/01 B/01 p.md")).unwrap(), "in B");
        assert_eq!(fs::read_to_string(tmp.path().join("B/02 A/01 p.md")).unwrap(), "in A");
        assert_eq!(book.chapters[0].id, "B/01 B");
        // a list that does not match the book is refused
        assert!(reorder_chapters(tmp.path(), "B", &["B/01 B".into()]).is_err());
        assert!(reorder_chapters(tmp.path(), "B", &["B/01 B".into(), "B/01 B".into()]).is_err());
    }

    #[test]
    fn move_page_across_chapters_keeps_image_link() {
        let tmp = TempDir::new().unwrap();
        let body = "![x](../bilder/p.png)";
        write(tmp.path(), "B/01 K1/01 a.md", "a");
        write(tmp.path(), "B/01 K1/02 p.md", body);
        write(tmp.path(), "B/02 K2/01 z.md", "z");
        let book = move_page(tmp.path(), "B/01 K1/02 p.md", "B/02 K2", 0).unwrap();
        assert_eq!(list(tmp.path(), "B/01 K1"), ["01 a.md"]);
        assert_eq!(list(tmp.path(), "B/02 K2"), ["01 p.md", "02 z.md"]);
        assert_eq!(read_page(tmp.path(), "B/02 K2/01 p.md").unwrap(), body);
        assert_eq!(book.chapters[1].pages[0].id, "B/02 K2/01 p.md");
        // other books are off limits
        write(tmp.path(), "C/01 K/01 q.md", "");
        assert!(move_page(tmp.path(), "B/02 K2/01 p.md", "C/01 K", 0).is_err());
    }

    #[test]
    fn move_page_within_chapter_and_closes_gap() {
        let tmp = TempDir::new().unwrap();
        for (n, c) in [("01 a.md", "a"), ("02 b.md", "b"), ("03 c.md", "c")] {
            write(tmp.path(), &format!("B/01 K/{n}"), c);
        }
        move_page(tmp.path(), "B/01 K/03 c.md", "B/01 K", 0).unwrap();
        assert_eq!(read_page(tmp.path(), "B/01 K/01 c.md").unwrap(), "c");
        assert_eq!(read_page(tmp.path(), "B/01 K/03 b.md").unwrap(), "b");
        write(tmp.path(), "B/02 L/01 z.md", "z");
        move_page(tmp.path(), "B/01 K/01 c.md", "B/02 L", 99).unwrap();
        assert_eq!(list(tmp.path(), "B/01 K"), ["01 a.md", "02 b.md"]);
        assert_eq!(list(tmp.path(), "B/02 L"), ["01 z.md", "02 c.md"]);
    }

    #[test]
    fn rename_keeps_prefix_and_ext() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 K/02 alt.md", "x");
        write(tmp.path(), "B/01 K/Lose.pdf", "p");
        let id = rename_entry(tmp.path(), "B/01 K/02 alt.md", "neu").unwrap();
        assert_eq!(id, "B/01 K/02 neu.md");
        let id = rename_entry(tmp.path(), "B/01 K/Lose.pdf", "a/b").unwrap();
        assert_eq!(id, "B/01 K/a-b.pdf");
        let id = rename_entry(tmp.path(), "B/01 K", "Kapitel").unwrap();
        assert_eq!(id, "B/01 Kapitel");
        assert!(tmp.path().join("B/01 Kapitel/02 neu.md").is_file());
        // case-only change keeps the same file
        let id = rename_entry(tmp.path(), "B/01 Kapitel/02 neu.md", "NEU").unwrap();
        assert_eq!(id, "B/01 Kapitel/02 NEU.md");
        // books are renamed via update_book
        assert!(matches!(rename_entry(tmp.path(), "B", "X"), Err(ShelfError::Invalid(_))));
    }

    #[test]
    fn untouched_folder_not_renumbered() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 K1/01 a.md", "");
        write(tmp.path(), "B/02 K2/Notizen.md", "");
        create_page(tmp.path(), "B/01 K1", "x", None, "").unwrap();
        assert_eq!(list(tmp.path(), "B/02 K2"), ["Notizen.md"]);
    }

    #[test]
    fn save_image_unique() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/buch.json", "{}");
        assert_eq!(save_image(tmp.path(), "B", "a.png", b"1").unwrap(), "../bilder/a.png");
        assert_eq!(save_image(tmp.path(), "B", "a.png", b"2").unwrap(), "../bilder/a-2.png");
        assert_eq!(save_image(tmp.path(), "B", "A.PNG", b"3").unwrap(), "../bilder/A-3.png");
        assert_eq!(save_image(tmp.path(), "B", "..\\x/b:c.jpg", b"4").unwrap(), "../bilder/b-c.jpg");
        assert_eq!(fs::read(tmp.path().join("B/bilder/a-2.png")).unwrap(), b"2");
        assert_eq!(list(tmp.path(), "B/bilder").len(), 4);
    }

    #[test]
    fn save_image_names_are_link_safe() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/buch.json", "{}");
        let cases = [
            ("Bildschirmfoto 2026-11-29 (2).PNG", "../bilder/Bildschirmfoto-2026-11-29-2.png"),
            ("image (2).png", "../bilder/image-2.png"),
            ("Über  uns!.jpg", "../bilder/ber-uns.jpg"),
            ("äöü.webp", "../bilder/bild.webp"),
            ("noext", "../bilder/noext"),
            (".png", "../bilder/png"),
        ];
        for (input, expected) in cases {
            assert_eq!(save_image(tmp.path(), "B", input, b"x").unwrap(), expected, "{input}");
        }
        for name in list(tmp.path(), "B/bilder") {
            assert!(
                name.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)),
                "{name}"
            );
        }
    }

    #[test]
    fn import_image_sanitizes_name() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/buch.json", "{}");
        write(tmp.path(), "src/Mein Foto (1).JPG", "img");
        let rel = import_image(tmp.path(), "B", &tmp.path().join("src/Mein Foto (1).JPG")).unwrap();
        assert_eq!(rel, "../bilder/Mein-Foto-1.jpg");
    }

    #[test]
    fn import_image_copies_file() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/buch.json", "{}");
        write(tmp.path(), "src/Foto.png", "img");
        let rel = import_image(tmp.path(), "B", &tmp.path().join("src/Foto.png")).unwrap();
        assert_eq!(rel, "../bilder/Foto.png");
        assert_eq!(fs::read_to_string(tmp.path().join("B/bilder/Foto.png")).unwrap(), "img");
        assert!(import_image(tmp.path(), "B", &tmp.path().join("src/fehlt.png")).is_err());
        write(tmp.path(), "src/x.txt", "");
        assert!(import_image(tmp.path(), "B", &tmp.path().join("src/x.txt")).is_err());
    }

    #[test]
    fn set_cover_copies_new_cover() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/buch.json", "{}");
        write(tmp.path(), "src/neu.PNG", "new");
        let s = set_cover(tmp.path(), "B", &tmp.path().join("src/neu.PNG")).unwrap();
        assert_eq!(fs::read_to_string(tmp.path().join("B/cover.png")).unwrap(), "new");
        assert!(s.cover.unwrap().ends_with("cover.png"));
        write(tmp.path(), "src/x.gif", "");
        assert!(set_cover(tmp.path(), "B", &tmp.path().join("src/x.gif")).is_err());
    }

    #[test]
    #[ignore = "moves files to the real recycle bin"]
    fn set_cover_replaces_other_ext() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/cover.jpg", "old");
        write(tmp.path(), "src/neu.png", "new");
        set_cover(tmp.path(), "B", &tmp.path().join("src/neu.png")).unwrap();
        assert_eq!(list(tmp.path(), "B"), ["cover.png"]);
        let s = remove_cover(tmp.path(), "B").unwrap();
        assert!(s.cover.is_none());
        assert!(list(tmp.path(), "B").is_empty());
    }

    #[test]
    fn update_book_keeps_uniquified_folder_when_title_unchanged() {
        let tmp = TempDir::new().unwrap();
        create_book(tmp.path(), "Kochen").unwrap();
        create_book(tmp.path(), "Kochen").unwrap();
        let b = update_book(tmp.path(), "Kochen (2)", Some("Kochen"), None).unwrap();
        assert_eq!((b.id.as_str(), b.title.as_str()), ("Kochen (2)", "Kochen"));
        let b = update_book(tmp.path(), "Kochen (2)", Some("Kochen"), Some("#123456")).unwrap();
        assert_eq!((b.id.as_str(), b.color.as_str()), ("Kochen (2)", "#123456"));
        assert_eq!(list(tmp.path(), ""), ["Kochen", "Kochen (2)"]);
    }

    #[test]
    fn non_entries_are_never_touched() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/buch.json", "{}");
        write(tmp.path(), "B/bilder/a.png", "img");
        write(tmp.path(), "B/01 K/01 p.md", "p");
        write(tmp.path(), "B/01 K/x.txt", "t");
        write(tmp.path(), "B/01 K/sub/y.md", "y");
        for id in ["B/bilder", "B/buch.json", "B/01 K/x.txt", "B/01 K/sub", "B/bilder/a.png"] {
            assert!(rename_entry(tmp.path(), id, "x").is_err(), "rename {id}");
            assert!(delete_entry(tmp.path(), id).is_err(), "delete {id}");
            assert!(move_page(tmp.path(), id, "B/01 K", 0).is_err(), "move {id}");
        }
        assert!(move_page(tmp.path(), "B/01 K/01 p.md", "B/bilder", 0).is_err());
        assert!(create_page(tmp.path(), "B/bilder", "x", None, "").is_err());
        assert!(create_page(tmp.path(), "B/01 K", "x", Some("B/01 K/x.txt"), "").is_err());
        assert!(read_page(tmp.path(), "B/01 K/x.txt").is_err());
        assert_eq!(list(tmp.path(), "B"), ["01 K", "bilder", "buch.json"]);
        assert_eq!(list(tmp.path(), "B/01 K"), ["01 p.md", "sub", "x.txt"]);
        assert_eq!(list(tmp.path(), "B/bilder"), ["a.png"]);
    }

    #[test]
    fn import_pdf_appends_copy() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 K/01 a.md", "");
        write(tmp.path(), "src/Skript v2.pdf", "pdf");
        let page = import_pdf(tmp.path(), "B/01 K", &tmp.path().join("src/Skript v2.pdf")).unwrap();
        assert_eq!(page.id, "B/01 K/02 Skript v2.pdf");
        assert_eq!(page.kind, PageKind::Pdf);
        assert!(tmp.path().join("src/Skript v2.pdf").is_file());
    }

    #[test]
    fn import_pdf_bytes_appends_and_rejects_non_pdf() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 K/01 a.md", "");
        let page = import_pdf_bytes(tmp.path(), "B/01 K", "C:\\x\\Skript v2.PDF", b"%PDF").unwrap();
        assert_eq!(page.id, "B/01 K/02 Skript v2.pdf");
        assert_eq!(page.title, "Skript v2");
        assert_eq!(fs::read(tmp.path().join("B/01 K/02 Skript v2.pdf")).unwrap(), b"%PDF");
        assert!(import_pdf_bytes(tmp.path(), "B/01 K", "x.txt", b"1").is_err());
        assert_eq!(list(tmp.path(), "B/01 K").len(), 2);
    }

    #[test]
    fn atomic_write_leaves_no_tmp() {
        let tmp = TempDir::new().unwrap();
        write(tmp.path(), "B/01 K/01 a.md", "alt");
        write_page(tmp.path(), "B/01 K/01 a.md", "neu").unwrap();
        assert_eq!(read_page(tmp.path(), "B/01 K/01 a.md").unwrap(), "neu");
        assert!(list(tmp.path(), "B/01 K").iter().all(|n| !n.ends_with(".buchapp-tmp")));
        assert!(matches!(
            write_page(tmp.path(), "B/01 K/09 fehlt.md", "x"),
            Err(ShelfError::NotFound(_))
        ));
    }

    #[test]
    fn ids_outside_root_rejected() {
        let tmp = TempDir::new().unwrap();
        for bad in ["../x.md", "/etc/x.md", "B/../../x.md", "C:x.md"] {
            assert!(matches!(read_page(tmp.path(), bad), Err(ShelfError::Invalid(_))), "{bad}");
        }
        assert!(matches!(delete_entry(tmp.path(), "../B"), Err(ShelfError::Invalid(_))));
        assert!(matches!(load_book(tmp.path(), "a/b"), Err(ShelfError::Invalid(_))));
    }

    #[test]
    #[ignore = "moves files to the real recycle bin"]
    fn delete_page_renumbers_rest() {
        let tmp = TempDir::new().unwrap();
        for (n, c) in [("01 a.md", "a"), ("02 b.md", "b"), ("03 c.md", "c")] {
            write(tmp.path(), &format!("B/01 K/{n}"), c);
        }
        delete_entry(tmp.path(), "B/01 K/02 b.md").unwrap();
        assert_eq!(list(tmp.path(), "B/01 K"), ["01 a.md", "02 c.md"]);
    }

    #[test]
    fn an_epub_put_into_a_chapter_is_an_epub_page() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let book = create_book(root, "Lesen").unwrap();
        let chapter = create_chapter(root, &book.id, "Romane").unwrap();
        let page = import_bytes_into_chapter(root, &chapter.id, "Der Roman.epub", b"PK").unwrap();
        assert_eq!(page.kind, PageKind::Epub);
        assert_eq!(page.title, "Der Roman");
    }

    #[test]
    fn books_and_pages_move_between_shelves() {
        let own = tempfile::tempdir().unwrap();
        let team = tempfile::tempdir().unwrap();
        let (a, b) = (own.path(), team.path());
        let book = create_book(a, "Netz").unwrap();
        let ch = create_chapter(a, &book.id, "Router").unwrap();
        let page = create_page(a, &ch.id, "Fritzbox", None, "![Bild](../bilder/fritz.png)\n").unwrap();
        create_page(a, &ch.id, "Zweite", None, "").unwrap();
        fs::create_dir_all(a.join("Netz/bilder")).unwrap();
        fs::write(a.join("Netz/bilder/fritz.png"), "png").unwrap();
        // a book with the same name is in the team shelf's standard Regal already
        create_book_in(b, "Netz", Some(DEFAULT_REGAL)).unwrap();
        let target = create_book(b, "Team").unwrap();
        let tch = create_chapter(b, &target.id, "Allgemein").unwrap();

        let moved = move_page_to_shelf(a, &page.id, b, &tch.id).unwrap();
        assert!(moved.starts_with("Team/02 Allgemein/"), "{moved}");
        assert!(fs::read_to_string(b.join(&moved)).unwrap().contains("../bilder/fritz.png"));
        assert_eq!(fs::read(b.join("Team/bilder/fritz.png")).unwrap(), b"png");
        // the rest of the chapter is renumbered
        let left = crate::shelf::scan::load_book(a, &book.id).unwrap();
        let router = left.chapters.iter().find(|c| c.title == "Router").unwrap();
        assert_eq!(router.pages.len(), 1);
        assert!(router.pages[0].id.ends_with("/01 Zweite.md"));

        let id = move_book_to_shelf(a, &book.id, b).unwrap();
        assert_eq!(id, "Allgemein/Netz (2)");
        assert!(b.join(format!("Allgemein/Netz (2)/{}", router.pages[0].id.split_once('/').unwrap().1)).is_file());
        assert!(!a.join("Netz").exists());
        assert!(fs::read_dir(b).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().ends_with(".buchapp-tmp")));
    }

    #[test]
    fn any_file_can_live_in_a_chapter() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book(root, "Ablage").unwrap();
        let chapter = load_book(root, &book.id).unwrap().chapters[0].id.clone();
        let src = root.join("Angebot Q4.xlsx");
        fs::write(&src, "xlsx").unwrap();
        let page = import_into_chapter(root, &chapter, &src).unwrap();
        assert_eq!(page.kind, PageKind::File);
        assert_eq!(page.title, "Angebot Q4");
        assert!(page.id.ends_with("/02 Angebot Q4.xlsx"), "{}", page.id);
        let zip = import_bytes_into_chapter(root, &chapter, "C:\\Temp\\03 Backup.zip", b"zip").unwrap();
        assert!(zip.id.ends_with("/03 Backup.zip"), "{}", zip.id);
        let pdf = import_bytes_into_chapter(root, &chapter, "Handbuch.pdf", b"%PDF").unwrap();
        assert_eq!(pdf.kind, PageKind::Pdf);
        let noext = import_bytes_into_chapter(root, &chapter, "Makefile", b"all:").unwrap();
        assert!(noext.id.ends_with("/05 Makefile"), "{}", noext.id);
        // junk and files copied in by hand (without a number) are not listed
        let dir = root.join(&chapter);
        fs::write(dir.join("~$Angebot Q4.xlsx"), "").unwrap();
        fs::write(dir.join("Thumbs.db"), "").unwrap();
        fs::write(dir.join("notiz.txt"), "").unwrap();
        let loaded = load_book(root, &book.id).unwrap();
        let kinds: Vec<(String, PageKind)> = loaded.chapters[0].pages.iter().map(|p| (p.title.clone(), p.kind)).collect();
        assert_eq!(
            kinds,
            [
                ("Seite 1".to_string(), PageKind::Markdown),
                ("Angebot Q4".to_string(), PageKind::File),
                ("Backup".to_string(), PageKind::File),
                ("Handbuch".to_string(), PageKind::Pdf),
                ("Makefile".to_string(), PageKind::File),
            ]
        );
        // renaming keeps the extension, deleting renumbers like pages
        let renamed = rename_entry(root, &page.id, "Angebot 2027").unwrap();
        assert!(renamed.ends_with("/02 Angebot 2027.xlsx"));
    }

    /// A Regal `2025` with the book `Max` (one chapter, one page).
    fn regal_shelf() -> TempDir {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        write(r, "2025/regal.json", "{}");
        write(r, "2025/Max/buch.json", r#"{"titel":"Max"}"#);
        write(r, "2025/Max/01 Akte/01 Antrag.md", "# Antrag");
        tmp
    }

    #[test]
    fn everything_works_inside_a_regal() {
        let tmp = regal_shelf();
        let r = tmp.path();
        let books = scan_shelf(r).unwrap();
        assert_eq!(books.len(), 1);
        assert_eq!(books[0].id, "2025/Max");
        assert_eq!(books[0].regal.as_deref(), Some("2025"));
        assert!(books[0].regal_folder);
        let book = load_book(r, "2025/Max").unwrap();
        assert_eq!(book.chapters[0].pages[0].id, "2025/Max/01 Akte/01 Antrag.md");

        let ch = create_chapter(r, "2025/Max", "Nachweise").unwrap();
        assert_eq!(ch.id, "2025/Max/02 Nachweise");
        let p = create_page(r, &ch.id, "Einkommen", None, "x").unwrap();
        assert_eq!(p.id, "2025/Max/02 Nachweise/01 Einkommen.md");
        let renamed = rename_entry(r, &p.id, "Einkommen Eltern").unwrap();
        assert_eq!(renamed, "2025/Max/02 Nachweise/01 Einkommen Eltern.md");
        let moved = move_page(r, &renamed, "2025/Max/01 Akte", 0).unwrap();
        assert_eq!(moved.chapters[0].pages[0].id, "2025/Max/01 Akte/01 Einkommen Eltern.md");
        let reordered = reorder_chapters(r, "2025/Max", &["2025/Max/02 Nachweise".into(), "2025/Max/01 Akte".into()]).unwrap();
        assert_eq!(reordered.chapters[0].id, "2025/Max/01 Nachweise");
        assert_eq!(read_page(r, "2025/Max/02 Akte/02 Antrag.md").unwrap(), "# Antrag");

        let token = delete_entry_undoable(r, "2025/Max").unwrap();
        assert!(scan_shelf(r).unwrap().is_empty());
        assert_eq!(restore_deleted(r, &token).unwrap(), "2025/Max");
        let token = delete_entry_undoable(r, "2025/Max/02 Akte/02 Antrag.md").unwrap();
        assert_eq!(restore_deleted(r, &token).unwrap(), "2025/Max/02 Akte/02 Antrag.md");
    }

    #[test]
    fn bookmarks_work_in_a_regal() {
        let tmp = regal_shelf();
        let r = tmp.path();
        let marks = set_bookmark(r, "2025/Max/01 Akte/01 Antrag.md", true).unwrap();
        assert_eq!(marks, ["2025/Max/01 Akte/01 Antrag.md"]);
    }

    #[test]
    fn a_hand_made_regal_keeps_being_one_after_its_last_book_left() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        write(r, "2026/Anna/buch.json", "{}");
        let token = delete_entry_undoable(r, "2026/Anna").unwrap();
        assert!(r.join("2026/regal.json").is_file(), "Folio marks the Regal before it empties");
        assert_eq!(restore_deleted(r, &token).unwrap(), "2026/Anna");
    }

    #[test]
    fn ids_with_too_many_parts_are_refused() {
        let tmp = regal_shelf();
        assert!(load_book(tmp.path(), "2025/Max/01 Akte").is_err());
        assert!(load_book(tmp.path(), "Max").is_err());
        assert!(read_page(tmp.path(), "2025/Max/01 Akte/01 Antrag.md/x").is_err());
    }

    #[test]
    fn set_regal_moves_the_folder() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        let max = create_book(r, "Max").unwrap();
        let moved = set_regal(r, &max.id, Some("2025")).unwrap();
        assert_eq!(moved.id, "2025/Max");
        assert!(moved.regal_folder);
        assert!(r.join("2025/regal.json").is_file());
        assert!(r.join("2025/Max/buch.json").is_file());
        assert!(!r.join("Max").exists());
        let back = set_regal(r, "2025/Max", None).unwrap();
        assert_eq!(back.id, "Max");
        assert!(!back.regal_folder && back.regal.is_none());
        assert!(r.join("2025").is_dir(), "an empty Regal stays");
        assert_eq!(super::regal::regale(r), ["2025"]);
    }

    #[test]
    fn same_name_in_target_gets_a_number() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        let a = create_book(r, "Max").unwrap();
        set_regal(r, &a.id, Some("2025")).unwrap();
        let b = create_book(r, "Max").unwrap();
        assert_eq!(set_regal(r, &b.id, Some("2025")).unwrap().id, "2025/Max (2)");
    }

    #[test]
    fn regal_and_book_names_do_not_clash() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        create_book(r, "IT").unwrap();
        let max = create_book(r, "Max").unwrap();
        let err = set_regal(r, &max.id, Some("IT")).unwrap_err().to_string();
        assert!(err.contains("Es gibt schon ein Buch „IT“ ohne Regal"), "{err}");
        assert!(r.join("Max/buch.json").is_file(), "nothing moved");
        set_regal(r, &max.id, Some("2025")).unwrap();
        let err = rename_regal(r, "2025", "IT").unwrap_err().to_string();
        assert!(err.contains("Es gibt schon ein Buch „IT“ ohne Regal"), "{err}");
    }

    #[test]
    fn rename_and_remove_regal() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        let max = create_book(r, "Max").unwrap();
        set_regal(r, &max.id, Some("2025")).unwrap();
        let changed = rename_regal(r, "2025", "Jahr 2025").unwrap();
        assert_eq!(changed[0].id, "Jahr 2025/Max");
        assert!(r.join("Jahr 2025/regal.json").is_file());
        let err = remove_regal(r, "Jahr 2025").unwrap_err().to_string();
        assert!(err.contains("Das Regal „Jahr 2025“ ist nicht leer"), "{err}");
        set_regal(r, "Jahr 2025/Max", None).unwrap();
        remove_regal(r, "Jahr 2025").unwrap();
        assert!(!r.join("Jahr 2025").exists());
        assert!(remove_regal(r, "Max").is_err(), "a book is no Regal");
    }

    #[test]
    fn migrate_turns_labels_into_folders() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        for t in ["Linux", "Windows", "Notizen"] {
            create_book(r, t).unwrap();
        }
        for t in ["Linux", "Windows"] {
            set_meta_key(r, t, "regal", Value::String("Handbücher".into())).unwrap();
        }
        let result = migrate_regale(r).unwrap();
        assert_eq!(
            result.moved,
            [("Linux".to_string(), "Handbücher/Linux".to_string()), ("Windows".to_string(), "Handbücher/Windows".to_string())]
        );
        assert!(result.skipped.is_empty());
        let meta = fs::read_to_string(r.join("Handbücher/Linux/buch.json")).unwrap();
        assert!(!meta.contains("regal"), "{meta}");
        assert!(r.join("Notizen/buch.json").is_file());
        assert!(migrate_regale(r).unwrap().moved.is_empty(), "nothing left to do");
    }

    #[test]
    fn moves_keep_their_regal() {
        let own = tempfile::tempdir().unwrap();
        let team = tempfile::tempdir().unwrap();
        let (a, b) = (own.path(), team.path());
        let book = create_book(a, "Max").unwrap();
        let book = set_regal(a, &book.id, Some("2025")).unwrap();
        let id = move_book_to_shelf(a, &book.id, b).unwrap();
        assert_eq!(id, "2025/Max");
        assert!(b.join("2025/regal.json").is_file());
        assert!(b.join("2025/Max/buch.json").is_file());
        assert!(!a.join("2025/Max").exists());
        assert!(a.join("2025").is_dir(), "the emptied Regal stays at home");
    }

    #[test]
    fn page_into_regal_book_of_other_shelf() {
        let own = tempfile::tempdir().unwrap();
        let team = tempfile::tempdir().unwrap();
        let (a, b) = (own.path(), team.path());
        let src = create_book(a, "Netz").unwrap();
        let ch = create_chapter(a, &src.id, "Router").unwrap();
        let page = create_page(a, &ch.id, "Fritzbox", None, "![Bild](../bilder/fritz.png)\n").unwrap();
        fs::create_dir_all(a.join("Netz/bilder")).unwrap();
        fs::write(a.join("Netz/bilder/fritz.png"), "png").unwrap();
        let max = create_book(b, "Max").unwrap();
        let max = set_regal(b, &max.id, Some("2025")).unwrap();
        let chapter = load_book(b, &max.id).unwrap().chapters[0].id.clone();
        let moved = move_page_to_shelf(a, &page.id, b, &chapter).unwrap();
        assert!(moved.starts_with("2025/Max/01 Kapitel 1/"), "{moved}");
        assert_eq!(fs::read(b.join("2025/Max/bilder/fritz.png")).unwrap(), b"png");
    }

    #[test]
    fn a_new_title_keeps_the_book_in_its_regal() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        let max = create_book(r, "Max").unwrap();
        set_regal(r, &max.id, Some("2025")).unwrap();
        assert_eq!(update_book(r, "2025/Max", Some("Max"), None).unwrap().id, "2025/Max");
        let renamed = update_book(r, "2025/Max", Some("Moritz"), None).unwrap();
        assert_eq!(renamed.id, "2025/Moritz");
        assert!(r.join("2025/Moritz/buch.json").is_file());
        create_book(r, "Anna").unwrap();
        assert_eq!(update_book(r, "2025/Moritz", Some("Anna"), None).unwrap().id, "2025/Anna", "names clash only within the Regal");
    }

    #[test]
    fn a_regal_name_in_other_letters_means_the_same_regal() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        let a = create_book(r, "A").unwrap();
        set_regal(r, &a.id, Some("Programmieren")).unwrap();
        let b = create_book(r, "B").unwrap();
        assert_eq!(set_regal(r, &b.id, Some("programmieren")).unwrap().id, "Programmieren/B");
    }

    #[test]
    fn migrate_names_what_it_had_to_leave() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        create_book(r, "IT").unwrap();
        create_book(r, "Linux").unwrap();
        set_meta_key(r, "Linux", "regal", Value::String("IT".into())).unwrap();
        let result = migrate_regale(r).unwrap();
        assert!(result.moved.is_empty());
        assert_eq!(result.skipped.len(), 1);
        assert_eq!(result.skipped[0].0, "Linux");
        assert!(result.skipped[0].1.contains("Es gibt schon ein Buch „IT“"), "{:?}", result.skipped);
    }

    #[test]
    fn a_new_book_for_a_refused_regal_is_not_left_behind() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        create_book(r, "IT").unwrap();
        assert!(create_book_in(r, "Neu", Some("IT")).is_err());
        assert!(!r.join("Neu").exists());
        assert_eq!(create_book_in(r, "Neu", Some("2025")).unwrap().id, "2025/Neu");
        assert_eq!(create_book_in(r, "Lose", None).unwrap().id, "Lose");
    }

    #[test]
    fn a_book_whose_regal_became_a_book_comes_back_on_top() {
        let tmp = TempDir::new().unwrap();
        let r = tmp.path();
        let max = create_book(r, "Max").unwrap();
        set_regal(r, &max.id, Some("2025")).unwrap();
        let token = delete_entry_undoable(r, "2025/Max").unwrap();
        remove_regal(r, "2025").unwrap();
        create_book(r, "2025").unwrap();
        assert_eq!(restore_deleted(r, &token).unwrap(), "Max");
        assert!(!r.join("2025/regal.json").exists(), "the book stays a book");
    }
}
