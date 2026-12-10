//! Books: create, rename and restyle them, their buch.json, covers and bookmarks.

use super::*;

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
pub(super) fn read_meta(dir: &Path) -> Result<Map<String, Value>> {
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
        .filter_map(|(a, b)| Some((crate::shelf::links::id_of(root, a)?, crate::shelf::links::id_of(root, b)?)))
        .collect();
    let map = crate::shelf::links::IdMap::from_renames(&ids);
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
    if let Some(i) = icon
        && !crate::shelf::scan::valid_icon(i) {
            return Err(invalid("icon", i));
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
    let tmp = dir.join(format!("{target}.{}.buchapp-tmp", crate::shelf::fsutil::temp_token()));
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
