//! "Was ist neu?" in a shared shelf: every program notes which pages it changed in a
//! file of its own (`.buchapp/aenderungen/<name>@<computer>.jsonl`), so nobody ever
//! writes into someone else's file. Reading merges all files.

use crate::shelf::names::{sanitize_name, split_prefix};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const DIR: &str = ".buchapp/aenderungen";
/// A page changed again within this time is not noted again.
pub const QUIET_MS: u64 = 10 * 60 * 1000;
/// Older entries are dropped.
pub const KEEP_MS: u64 = 30 * 24 * 60 * 60 * 1000;

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub page_id: String,
    pub user: String,
    /// ms since 1970
    pub at: u64,
    /// "neu" or "geändert"
    pub kind: String,
}

/// A change as the shelf shows it.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShownChange {
    pub page_id: String,
    pub book_id: String,
    pub page_title: String,
    pub user: String,
    pub at: u64,
    pub kind: String,
}

pub fn computer_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "PC".into())
}

fn own_file(root: &Path, user: &str, computer: &str) -> PathBuf {
    root.join(DIR).join(format!("{}@{}.jsonl", sanitize_name(user), sanitize_name(computer)))
}

/// Notes a change; `recent` remembers the last note per page (quiet time).
pub fn record(
    root: &Path,
    user: &str,
    computer: &str,
    page_id: &str,
    kind: &str,
    now: u64,
    recent: &mut HashMap<String, u64>,
) -> std::io::Result<()> {
    if recent.get(page_id).is_some_and(|&t| now.saturating_sub(t) < QUIET_MS) && kind != "neu" {
        return Ok(());
    }
    recent.insert(page_id.to_string(), now);
    let path = own_file(root, user, computer);
    fs::create_dir_all(path.parent().unwrap_or(root))?;
    let line = serde_json::to_string(&Change { page_id: page_id.into(), user: user.into(), at: now, kind: kind.into() })
        .map_err(std::io::Error::other)?;
    let mut f = fs::OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(f, "{line}")
}

/// Drops entries older than [`KEEP_MS`] from the own file.
pub fn prune(root: &Path, user: &str, computer: &str, now: u64) {
    let path = own_file(root, user, computer);
    let Ok(text) = fs::read_to_string(&path) else { return };
    let kept: Vec<&str> = text
        .lines()
        .filter(|l| serde_json::from_str::<Change>(l).is_ok_and(|c| now.saturating_sub(c.at) < KEEP_MS))
        .collect();
    if kept.len() != text.lines().count() {
        let mut out = kept.join("\n");
        if !out.is_empty() {
            out.push('\n');
        }
        let _ = crate::shelf::fsutil::atomic_write(&path, out.as_bytes());
    }
}

/// Changes of other people since `since`, newest first, one per page and person,
/// pages that still exist only.
pub fn others(root: &Path, me: &str, since: u64) -> Vec<ShownChange> {
    let Ok(entries) = fs::read_dir(root.join(DIR)) else { return vec![] };
    let mut newest: HashMap<(String, String), Change> = HashMap::new();
    for e in entries.filter_map(|e| e.ok()) {
        let Ok(text) = fs::read_to_string(e.path()) else { continue };
        for c in text.lines().filter_map(|l| serde_json::from_str::<Change>(l).ok()) {
            if c.at < since || c.user.eq_ignore_ascii_case(me) {
                continue;
            }
            let key = (c.page_id.clone(), c.user.clone());
            match newest.get(&key) {
                Some(old) if old.at >= c.at => {}
                _ => {
                    newest.insert(key, c);
                }
            }
        }
    }
    let mut out: Vec<ShownChange> = newest
        .into_values()
        .filter(|c| root.join(&c.page_id).is_file())
        .map(|c| {
            let name = c.page_id.rsplit('/').next().unwrap_or(&c.page_id);
            let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
            ShownChange {
                book_id: c.page_id.split('/').next().unwrap_or_default().to_string(),
                page_title: split_prefix(stem).1.to_string(),
                page_id: c.page_id,
                user: c.user,
                at: c.at,
                kind: c.kind,
            }
        })
        .collect();
    out.sort_by_key(|c| std::cmp::Reverse(c.at));
    out
}

/// Everyone who opened the team's shelf leaves their name here, for suggestions
/// (`@Name`, roles). One file per name, written only by that person.
pub const PEOPLE_DIR: &str = ".buchapp/personen";

#[derive(Serialize, Deserialize)]
struct Person {
    name: String,
    /// last seen (ms since 1970)
    zuletzt: u64,
}

/// Notes `user` as a member of the team (at most once a day).
pub fn register_person(root: &Path, user: &str, now: u64) -> std::io::Result<()> {
    let user = user.trim();
    if user.is_empty() {
        return Ok(());
    }
    let path = root.join(PEOPLE_DIR).join(format!("{}.json", sanitize_name(user)));
    let fresh = fs::read_to_string(&path)
        .ok()
        .and_then(|t| serde_json::from_str::<Person>(&t).ok())
        .is_some_and(|p| p.name == user && now.saturating_sub(p.zuletzt) < 24 * 60 * 60 * 1000);
    if fresh {
        return Ok(());
    }
    fs::create_dir_all(path.parent().unwrap_or(root))?;
    let json = serde_json::to_vec_pretty(&Person { name: user.to_string(), zuletzt: now }).map_err(std::io::Error::other)?;
    crate::shelf::fsutil::atomic_write(&path, &json).map_err(|e| std::io::Error::other(e.to_string()))
}

/// The names of everybody who used the team's shelf, sorted.
pub fn people(root: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(root.join(PEOPLE_DIR)) else { return vec![] };
    let mut names: Vec<String> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| serde_json::from_str::<Person>(&fs::read_to_string(e.path()).ok()?).ok())
        .map(|p| p.name.trim().to_string())
        .filter(|n| !n.is_empty())
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    names.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_changes_quietly_and_shows_those_of_others() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("B/01 K")).unwrap();
        fs::write(root.join("B/01 K/01 Netz.md"), "x").unwrap();
        fs::write(root.join("B/01 K/02 Mail.md"), "x").unwrap();
        let (mut anna, mut tom) = (HashMap::new(), HashMap::new());
        record(root, "Anna", "PC1", "B/01 K/01 Netz.md", "geändert", 1_000, &mut anna).unwrap();
        // typing on: no new note within the quiet time
        record(root, "Anna", "PC1", "B/01 K/01 Netz.md", "geändert", 2_000, &mut anna).unwrap();
        record(root, "Tom", "PC2", "B/01 K/02 Mail.md", "neu", 3_000, &mut tom).unwrap();
        record(root, "Anna", "PC1", "B/01 K/01 Netz.md", "geändert", 1_000 + QUIET_MS, &mut anna).unwrap();
        // a page that is gone
        record(root, "Tom", "PC2", "B/01 K/09 Weg.md", "neu", 4_000, &mut tom).unwrap();

        let seen_by_chris = others(root, "Chris", 0);
        assert_eq!(seen_by_chris.len(), 2);
        assert_eq!(seen_by_chris[0].user, "Anna");
        assert_eq!(seen_by_chris[0].at, 1_000 + QUIET_MS);
        assert_eq!(seen_by_chris[0].page_title, "Netz");
        assert_eq!(seen_by_chris[1].kind, "neu");
        // my own changes are not news for me
        assert!(others(root, "anna", 0).iter().all(|c| c.user != "Anna"));
        assert_eq!(others(root, "Chris", 5_000).len(), 1);

        prune(root, "Anna", "PC1", KEEP_MS + 1_500);
        let left = fs::read_to_string(own_file(root, "Anna", "PC1")).unwrap();
        assert_eq!(left.lines().count(), 1);
    }

    #[test]
    fn people_register_once_a_day_and_are_listed() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        register_person(root, "Tom", 1_000).unwrap();
        register_person(root, " Anna Müller ", 1_000).unwrap();
        register_person(root, "", 1_000).unwrap();
        let file = root.join(PEOPLE_DIR).join("Tom.json");
        let before = fs::read_to_string(&file).unwrap();
        register_person(root, "Tom", 2_000).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), before, "not rewritten within a day");
        assert_eq!(people(root), ["Anna Müller", "Tom"]);
    }
}
