//! Earlier versions of pages, as plain files below `.buchapp/verlauf/<page id>/<unix ms>.md`.
//! Who wrote what is noted next to them in `autoren.json`: the last change of the
//! page and, for each version, who had written that text.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::shelf::fsutil::{atomic_write, resolve};
use crate::shelf::{Result, ShelfError, ops};

/// A new version is kept at most this often while a page is being edited.
pub const MIN_GAP_MS: u64 = 10 * 60 * 1000;
/// Versions older than this are deleted.
pub const MAX_AGE_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const DIR: &str = ".buchapp/verlauf";
const AUTHORS: &str = "autoren.json";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub id: String,
    /// Unix time in milliseconds.
    pub time: u64,
    /// Who had written this text (unknown for versions from before 0.10).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
}

/// The last change of a page made in Folio.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Edit {
    pub name: String,
    /// Unix time in milliseconds.
    pub time: u64,
}

#[derive(Serialize, Deserialize, Default)]
struct Authors {
    #[serde(default, rename = "zuletzt", skip_serializing_if = "Option::is_none")]
    last: Option<Edit>,
    #[serde(default, rename = "versionen")]
    versions: BTreeMap<String, String>,
}

fn load_authors(dir: &Path) -> Authors {
    fs::read_to_string(dir.join(AUTHORS))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn save_authors(dir: &Path, a: &Authors) -> Result<()> {
    fs::create_dir_all(dir)?;
    let json = serde_json::to_string_pretty(a).map_err(|e| ShelfError::Invalid(e.to_string()))?;
    atomic_write(&dir.join(AUTHORS), json.as_bytes())
}

/// Who changed the page last in Folio, and when.
pub fn last_edit(root: &Path, page_id: &str) -> Result<Option<Edit>> {
    Ok(load_authors(&page_dir(root, page_id)?).last)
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
    let authors = load_authors(&dir);
    let mut out: Vec<Version> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let time = name.strip_suffix(".md")?.parse::<u64>().ok()?;
            let id = time.to_string();
            let author = authors.versions.get(&id).cloned();
            Some(Version { id, time, author })
        })
        .collect();
    out.sort_by_key(|v| std::cmp::Reverse(v.time));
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
/// The new version is credited to whoever made the page's last change.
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
    let mut authors = load_authors(&dir);
    let mut touched = false;
    if let Some(last) = &authors.last {
        authors.versions.insert(stamp.to_string(), last.name.clone());
        touched = true;
    }
    for v in versions {
        if now.saturating_sub(v.time) > MAX_AGE_MS {
            let _ = fs::remove_file(dir.join(format!("{}.md", v.id)));
            touched |= authors.versions.remove(&v.id).is_some();
        }
    }
    if touched {
        save_authors(&dir, &authors)?;
    }
    Ok(())
}

/// Notes `who` as the one who changed the page last.
pub fn note_edit(root: &Path, page_id: &str, who: &str, now: u64) -> Result<()> {
    let dir = page_dir(root, page_id)?;
    let mut authors = load_authors(&dir);
    authors.last = Some(Edit { name: who.to_string(), time: now });
    save_authors(&dir, &authors)
}

/// Called before `who` replaces a page with `new`: keeps the current text and
/// notes `who` as the one who changed it last.
pub fn before_write(root: &Path, page_id: &str, new: &str, now: u64, who: &str) -> Result<()> {
    match ops::read_page(root, page_id) {
        Ok(old) if old != new => {
            let kept = keep(root, page_id, &old, now, false);
            note_edit(root, page_id, who, now)?;
            kept
        }
        _ => Ok(()),
    }
}

/// Puts a version back as the page's text and returns it. The current text is
/// kept as a version first, so restoring never loses anything.
pub fn restore(root: &Path, page_id: &str, version_id: &str, now: u64, who: &str) -> Result<String> {
    let text = read(root, page_id, version_id)?;
    let current = ops::read_page(root, page_id)?;
    keep(root, page_id, &current, now, true)?;
    ops::write_page(root, page_id, &text)?;
    note_edit(root, page_id, who, now)?;
    Ok(text)
}

/// Copies the versions of a book or page (`from` in `root`) to `to` in the shelf
/// `other`, when it moves there.
pub fn copy_to(root: &Path, from: &str, other: &Path, to: &str) {
    let (src, dst) = (root.join(DIR).join(from), other.join(DIR).join(to));
    if src.is_dir() && !dst.exists() {
        let _ = copy_dir(&src, &dst);
    }
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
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
        before_write(r, PAGE, "zwei", 1_000 * MIN, "Anna").unwrap();
        ops::write_page(r, PAGE, "zwei").unwrap();
        before_write(r, PAGE, "drei", 1_005 * MIN, "Anna").unwrap(); // too soon
        ops::write_page(r, PAGE, "drei").unwrap();
        before_write(r, PAGE, "vier", 1_011 * MIN, "Anna").unwrap();
        assert_eq!(texts(r), ["drei", "eins"]);
        assert_eq!(list(r, PAGE).unwrap()[0].time, 1_011 * MIN);
    }

    #[test]
    fn nothing_kept_for_unchanged_or_empty_pages() {
        let tmp = shelf("gleich");
        before_write(tmp.path(), PAGE, "gleich", MIN, "Anna").unwrap();
        assert!(texts(tmp.path()).is_empty());
        fs::write(tmp.path().join(PAGE), "  \n").unwrap();
        before_write(tmp.path(), PAGE, "neu", MIN, "Anna").unwrap();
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
        assert_eq!(restore(r, PAGE, &id, 1_001 * MIN, "Anna").unwrap(), "eins");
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

    #[test]
    fn notes_who_wrote_each_version() {
        let tmp = shelf("von früher");
        let r = tmp.path();
        assert_eq!(last_edit(r, PAGE).unwrap(), None);
        before_write(r, PAGE, "von Anna", 1_000 * MIN, "Anna").unwrap();
        ops::write_page(r, PAGE, "von Anna").unwrap();
        before_write(r, PAGE, "von Ben", 1_020 * MIN, "Ben").unwrap();
        ops::write_page(r, PAGE, "von Ben").unwrap();
        assert_eq!(last_edit(r, PAGE).unwrap(), Some(Edit { name: "Ben".into(), time: 1_020 * MIN }));
        let authors: Vec<Option<String>> = list(r, PAGE).unwrap().into_iter().map(|v| v.author).collect();
        // newest first: Anna's text, then the text from before Folio knew authors
        assert_eq!(authors, [Some("Anna".to_string()), None]);
        let id = list(r, PAGE).unwrap()[1].id.clone();
        restore(r, PAGE, &id, 1_021 * MIN, "Anna").unwrap();
        assert_eq!(list(r, PAGE).unwrap()[0].author.as_deref(), Some("Ben"));
        assert_eq!(last_edit(r, PAGE).unwrap().unwrap().name, "Anna");
    }

    #[test]
    fn versions_move_along_to_another_shelf() {
        let tmp = shelf("a");
        let r = tmp.path();
        before_write(r, PAGE, "b", MIN, "Anna").unwrap();
        let other = TempDir::new().unwrap();
        copy_to(r, "B", other.path(), "B 2");
        let moved = "B 2/01 K/01 Seite.md";
        assert_eq!(texts_of(other.path(), moved), ["a"]);
        assert_eq!(last_edit(other.path(), moved).unwrap().unwrap().name, "Anna");
    }
}
