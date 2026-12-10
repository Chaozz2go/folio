//! Regale: folders that group books, the standard Regal, moving loose books into it.

use super::*;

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
