//! The log under Einstellungen → Protokoll: who did what in a shelf, and when.
//! Like "Was ist neu?" every program writes into a file of its own
//! (`.buchapp/protokoll/<name>@<computer>.jsonl`), so nobody writes into someone else's;
//! reading merges all files. Edits of a page are noted once per quiet time.

use crate::shelf::names::sanitize_name;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const DIR: &str = ".buchapp/protokoll";
/// The same page edited again within this time is not noted again.
pub const QUIET_MS: u64 = 10 * 60 * 1000;
/// Entries older than this are not shown and go when the own file is tidied.
pub const KEEP_MS: u64 = 365 * 24 * 60 * 60 * 1000;
/// The own file is tidied (old entries dropped) once it is bigger than this.
const TIDY_BYTES: u64 = 2 * 1024 * 1024;
/// … down to at most this (the newest entries stay), so it is not tidied again right away.
const TIDY_TO: u64 = 1024 * 1024;

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// ms since 1970
    pub at: u64,
    pub user: String,
    /// What was done: "angelegt", "geändert", "gelöscht", "verschoben" …
    pub action: String,
    /// The page, chapter or book (its id at that time).
    pub target: String,
    /// More about it, e.g. where it went ("→ Allgemein/IT").
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub detail: String,
}

fn own_file(root: &Path, user: &str, computer: &str) -> PathBuf {
    root.join(DIR).join(format!("{}@{}.jsonl", sanitize_name(user), sanitize_name(computer)))
}

/// Notes what `user` did. With `quiet` (edits of a page), the same action on the same target
/// is noted only once per [`QUIET_MS`].
pub fn record(
    root: &Path,
    computer: &str,
    entry: &Entry,
    quiet: Option<&mut HashMap<String, u64>>,
) -> std::io::Result<()> {
    if let Some(recent) = quiet {
        let key = format!("{}|{}", entry.action, entry.target);
        if recent.get(&key).is_some_and(|&t| entry.at.saturating_sub(t) < QUIET_MS) {
            return Ok(());
        }
        recent.insert(key, entry.at);
    }
    let file = own_file(root, &entry.user, computer);
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    if fs::metadata(&file).is_ok_and(|m| m.len() > TIDY_BYTES) {
        tidy(&file, entry.at);
    }
    let mut line = serde_json::to_string(entry).map_err(std::io::Error::other)?;
    line.push('\n');
    OpenOptions::new().create(true).append(true).open(&file)?.write_all(line.as_bytes())
}

/// Drops entries older than [`KEEP_MS`] from the own file, and the oldest ones beyond
/// [`TIDY_TO`]. Written aside first, then swapped in, so a crash does not cut the file.
fn tidy(file: &Path, now: u64) {
    let Ok(text) = fs::read_to_string(file) else { return };
    let recent: Vec<&str> = text
        .lines()
        .filter(|l| serde_json::from_str::<Entry>(l).is_ok_and(|e| now.saturating_sub(e.at) < KEEP_MS))
        .collect();
    let mut size = 0u64;
    let mut from = recent.len();
    while from > 0 && size + (recent[from - 1].len() as u64) < TIDY_TO {
        from -= 1;
        size += recent[from].len() as u64 + 1;
    }
    let keep: String = recent[from..].iter().map(|l| format!("{l}\n")).collect();
    let part = file.with_extension("jsonl.part");
    if fs::write(&part, keep).and_then(|()| fs::rename(&part, file)).is_err() {
        let _ = fs::remove_file(&part);
    }
}

/// Everybody's entries since `since` (ms), newest first, at most `limit`.
pub fn list(root: &Path, since: u64, limit: usize) -> Vec<Entry> {
    let mut out: Vec<Entry> = fs::read_dir(root.join(DIR))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "jsonl"))
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .flat_map(|text| text.lines().filter_map(|l| serde_json::from_str::<Entry>(l).ok()).collect::<Vec<_>>())
        .filter(|e| e.at >= since)
        .collect();
    out.sort_by_key(|e| std::cmp::Reverse(e.at));
    out.truncate(limit);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn entry(user: &str, action: &str, target: &str, at: u64) -> Entry {
        Entry { at, user: user.into(), action: action.into(), target: target.into(), detail: String::new() }
    }

    #[test]
    fn a_big_file_of_recent_entries_is_cut_to_the_newest_once() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let file = own_file(root, "Anna", "PC1");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        let line = serde_json::to_string(&entry("Anna", "angelegt", &"x".repeat(200), 5)).unwrap();
        let lines = (TIDY_BYTES as usize / line.len()) + 100;
        fs::write(&file, format!("{line}\n").repeat(lines)).unwrap();
        record(root, "PC1", &entry("Anna", "gelöscht", "Neu", 10), None).unwrap();
        let size = fs::metadata(&file).unwrap().len();
        assert!(size <= TIDY_TO + 1024, "{size}");
        assert_eq!(list(root, 0, 1)[0].target, "Neu");
        // the next entry does not rewrite the file again
        let modified = |f: &Path| fs::read_to_string(f).unwrap().lines().count();
        let before = modified(&file);
        record(root, "PC1", &entry("Anna", "gelöscht", "Neu2", 11), None).unwrap();
        assert_eq!(modified(&file), before + 1);
        assert_eq!(fs::read_dir(file.parent().unwrap()).unwrap().count(), 1, "no temp file left");
    }

    #[test]
    fn notes_who_did_what_and_shows_everybody_newest_first() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        record(root, "PC1", &entry("Anna", "angelegt", "IT/01 K/01 Netz.md", 1_000), None).unwrap();
        record(root, "PC2", &Entry { detail: "→ Allgemein/IT".into(), ..entry("Max", "verschoben", "IT", 2_000) }, None).unwrap();
        record(root, "PC1", &entry("Anna", "gelöscht", "Alt", 3_000), None).unwrap();
        let all = list(root, 0, 100);
        assert_eq!(all.iter().map(|e| (e.user.as_str(), e.action.as_str())).collect::<Vec<_>>(), [("Anna", "gelöscht"), ("Max", "verschoben"), ("Anna", "angelegt")]);
        assert_eq!(all[1].detail, "→ Allgemein/IT");
        // each writes into a file of their own
        assert_eq!(fs::read_dir(root.join(DIR)).unwrap().count(), 2);
        assert_eq!(list(root, 1_500, 100).len(), 2);
        assert_eq!(list(root, 0, 1).len(), 1);
    }

    #[test]
    fn notes_edits_of_a_page_once_in_a_while() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let mut recent = HashMap::new();
        for at in [0, 60_000, 120_000] {
            record(root, "PC", &entry("Anna", "geändert", "B/01 K/01 S.md", at), Some(&mut recent)).unwrap();
        }
        record(root, "PC", &entry("Anna", "geändert", "B/01 K/02 T.md", 130_000), Some(&mut recent)).unwrap();
        record(root, "PC", &entry("Anna", "geändert", "B/01 K/01 S.md", QUIET_MS + 1), Some(&mut recent)).unwrap();
        assert_eq!(list(root, 0, 100).len(), 3);
    }

    #[test]
    fn a_broken_line_does_not_hide_the_rest() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        record(root, "PC", &entry("Anna", "angelegt", "B", 5), None).unwrap();
        let file = own_file(root, "Anna", "PC");
        let mut text = fs::read_to_string(&file).unwrap();
        text.push_str("{halb\n");
        fs::write(&file, text).unwrap();
        record(root, "PC", &entry("Anna", "gelöscht", "B", 6), None).unwrap();
        assert_eq!(list(root, 0, 100).len(), 2);
    }
}
