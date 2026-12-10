//! Deleting with undo: the bin under `.buchapp/papierkorb` and its clean-up.

use super::*;

/// The shelf's Papierkorb: deleted entries wait here (hidden, inside the shelf)
/// for [`KEEP_DELETED_DAYS`] and can be brought back until then.
/// (Not the old `.buchapp/geloescht`: Folio before 0.20 sends everything there to the
/// system trash after a minute, and on a team folder some may still use it.)
pub(super) const HELD_DIR: &str = ".buchapp/papierkorb";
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
