//! Earlier versions of pages, as plain files below `.buchapp/verlauf/<page id>/<unix ms>.md`.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::shelf::fsutil::{atomic_write, resolve};
use crate::shelf::{Result, ShelfError, ops};

/// A new version is kept at most this often while a page is being edited.
pub const MIN_GAP_MS: u64 = 10 * 60 * 1000;
/// Versions older than this are deleted.
pub const MAX_AGE_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const DIR: &str = ".buchapp/verlauf";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub id: String,
    /// Unix time in milliseconds.
    pub time: u64,
}

fn page_dir(root: &Path, page_id: &str) -> Result<PathBuf> {
    resolve(root, page_id)?; // validates the id
    Ok(root.join(DIR).join(page_id))
}

/// Versions of a page, newest first.
pub fn list(root: &Path, page_id: &str) -> Result<Vec<Version>> {
    let dir = page_dir(root, page_id)?;
    let Ok(rd) = fs::read_dir(&dir) else {
        return Ok(Vec::new());
    };
    let mut out: Vec<Version> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let time = name.strip_suffix(".md")?.parse::<u64>().ok()?;
            Some(Version { id: time.to_string(), time })
        })
        .collect();
    out.sort_by(|a, b| b.time.cmp(&a.time));
    Ok(out)
}

/// The text of one version.
pub fn read(root: &Path, page_id: &str, version_id: &str) -> Result<String> {
    if version_id.is_empty() || !version_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(ShelfError::Invalid(format!("version: {version_id}")));
    }
    let path = page_dir(root, page_id)?.join(format!("{version_id}.md"));
    fs::read_to_string(&path).map_err(|_| ShelfError::NotFound(version_id.to_string()))
}

/// Keeps `old` (the page's text before a change) as a version, unless the
/// newest version is younger than [`MIN_GAP_MS`] (`force` skips that check)
/// or already holds the same text. Prunes versions older than [`MAX_AGE_MS`].
pub fn keep(root: &Path, page_id: &str, old: &str, now: u64, force: bool) -> Result<()> {
    if old.trim().is_empty() {
        return Ok(());
    }
    let versions = list(root, page_id)?;
    if let Some(newest) = versions.first() {
        if !force && now.saturating_sub(newest.time) < MIN_GAP_MS {
            return Ok(());
        }
        if read(root, page_id, &newest.id).is_ok_and(|t| t == old) {
            return Ok(());
        }
    }
    let dir = page_dir(root, page_id)?;
    fs::create_dir_all(&dir)?;
    // Two versions in the same millisecond (a forced one): take the next free one.
    let mut stamp = now;
    while dir.join(format!("{stamp}.md")).exists() {
        stamp += 1;
    }
    atomic_write(&dir.join(format!("{stamp}.md")), old.as_bytes())?;
    for v in versions {
        if now.saturating_sub(v.time) > MAX_AGE_MS {
            let _ = fs::remove_file(dir.join(format!("{}.md", v.id)));
        }
    }
    Ok(())
}

/// Called before a save replaces a page with `new`: keeps the current text.
pub fn before_write(root: &Path, page_id: &str, new: &str, now: u64) -> Result<()> {
    match ops::read_page(root, page_id) {
        Ok(old) if old != new => keep(root, page_id, &old, now, false),
        _ => Ok(()),
    }
}

/// Puts a version back as the page's text and returns it. The current text is
/// kept as a version first, so restoring never loses anything.
pub fn restore(root: &Path, page_id: &str, version_id: &str, now: u64) -> Result<String> {
    let text = read(root, page_id, version_id)?;
    let current = ops::read_page(root, page_id)?;
    keep(root, page_id, &current, now, true)?;
    ops::write_page(root, page_id, &text)?;
    Ok(text)
}

/// Replays renames of books, chapters and pages on the history folders, so the
/// versions move along with their pages.
pub fn after_renames(root: &Path, log: &[(PathBuf, PathBuf)]) {
    let base = root.join(DIR);
    for (from, to) in log {
        let (Ok(f), Ok(t)) = (from.strip_prefix(root), to.strip_prefix(root)) else {
            continue;
        };
        let (src, dst) = (base.join(f), base.join(t));
        if src.exists() && !dst.exists() {
            if let Some(parent) = dst.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let _ = fs::rename(&src, &dst);
        }
    }
}

/// Unix time in milliseconds.
pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    const PAGE: &str = "B/01 K/01 Seite.md";
    const MIN: u64 = 60 * 1000;

    fn shelf(text: &str) -> TempDir {
        let tmp = TempDir::new().unwrap();
        fs::create_dir_all(tmp.path().join("B/01 K")).unwrap();
        fs::write(tmp.path().join(PAGE), text).unwrap();
        tmp
    }

    fn texts(root: &Path) -> Vec<String> {
        list(root, PAGE)
            .unwrap()
            .iter()
            .map(|v| read(root, PAGE, &v.id).unwrap())
            .collect()
    }

    #[test]
    fn keeps_old_text_at_most_every_ten_minutes() {
        let tmp = shelf("eins");
        let r = tmp.path();
        before_write(r, PAGE, "zwei", 1_000 * MIN).unwrap();
        ops::write_page(r, PAGE, "zwei").unwrap();
        before_write(r, PAGE, "drei", 1_005 * MIN).unwrap(); // too soon
        ops::write_page(r, PAGE, "drei").unwrap();
        before_write(r, PAGE, "vier", 1_011 * MIN).unwrap();
        assert_eq!(texts(r), ["drei", "eins"]);
        assert_eq!(list(r, PAGE).unwrap()[0].time, 1_011 * MIN);
    }

    #[test]
    fn nothing_kept_for_unchanged_or_empty_pages() {
        let tmp = shelf("gleich");
        before_write(tmp.path(), PAGE, "gleich", MIN).unwrap();
        assert!(texts(tmp.path()).is_empty());
        fs::write(tmp.path().join(PAGE), "  \n").unwrap();
        before_write(tmp.path(), PAGE, "neu", MIN).unwrap();
        assert!(texts(tmp.path()).is_empty());
    }

    #[test]
    fn prunes_versions_older_than_thirty_days() {
        let tmp = shelf("a");
        let r = tmp.path();
        keep(r, PAGE, "alt", 0, false).unwrap();
        keep(r, PAGE, "neu", MAX_AGE_MS + MIN, false).unwrap();
        assert_eq!(texts(r), ["neu"]);
    }

    #[test]
    fn restore_keeps_the_current_text_first() {
        let tmp = shelf("eins");
        let r = tmp.path();
        keep(r, PAGE, "eins", 1_000 * MIN, false).unwrap();
        ops::write_page(r, PAGE, "zwei").unwrap();
        let id = list(r, PAGE).unwrap()[0].id.clone();
        // Restoring right away (no 10-minute gap) still keeps "zwei".
        assert_eq!(restore(r, PAGE, &id, 1_001 * MIN).unwrap(), "eins");
        assert_eq!(ops::read_page(r, PAGE).unwrap(), "eins");
        assert_eq!(texts(r), ["zwei", "eins"]);
    }

    #[test]
    fn rejects_bad_ids() {
        let tmp = shelf("a");
        assert!(read(tmp.path(), PAGE, "../x").is_err());
        assert!(read(tmp.path(), "../B/x.md", "1").is_err());
        assert!(list(tmp.path(), "B/../../x.md").is_err());
    }

    #[test]
    fn versions_follow_app_renames_and_reorders() {
        let tmp = shelf("a");
        let r = tmp.path();
        fs::create_dir_all(r.join("B/02 Zwei")).unwrap();
        keep(r, PAGE, "alt", MIN, false).unwrap();
        let (res, log) = crate::shelf::fsutil::track_renames(|| {
            ops::rename_entry(r, PAGE, "Neu")?;
            ops::reorder_chapters(r, "B", &["B/02 Zwei".into(), "B/01 K".into()])
        });
        let book = res.unwrap();
        after_renames(r, &log);
        let page = &book.chapters[1].pages[0].id;
        assert_eq!(page, "B/02 K/01 Neu.md");
        assert_eq!(texts_of(r, page), ["alt"]);
    }

    fn texts_of(root: &Path, page: &str) -> Vec<String> {
        list(root, page)
            .unwrap()
            .iter()
            .map(|v| read(root, page, &v.id).unwrap())
            .collect()
    }

    #[test]
    fn versions_follow_renames() {
        let tmp = shelf("a");
        let r = tmp.path();
        keep(r, PAGE, "alt", MIN, false).unwrap();
        let from = r.join("B/01 K");
        let to = r.join("B/02 Kapitel");
        fs::rename(&from, &to).unwrap();
        after_renames(r, &[(from, to)]);
        assert_eq!(list(r, "B/02 Kapitel/01 Seite.md").unwrap().len(), 1);
        assert!(list(r, PAGE).unwrap().is_empty());
    }
}
