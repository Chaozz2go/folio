//! Edit locks for shared shelves: whoever edits a page holds a small file in
//! `.buchapp/sperren`, so other people (other program starts) only read it.
//!
//! A lock carries the session (a random id per program start), the user's name
//! and a heartbeat. The holder refreshes it while editing; a lock whose heartbeat
//! is older than [`STALE_MS`] belongs to a crashed or disconnected program and
//! may be taken over.

use crate::shelf::fsutil::atomic_write;
use crate::shelf::{Result, ShelfError};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const LOCK_DIR: &str = ".buchapp/sperren";
/// A lock not refreshed for this long is considered abandoned.
pub const STALE_MS: u64 = 2 * 60 * 1000;
/// The lock of the whole shelf (while a backup is put back): nobody else starts editing.
pub const SHELF: &str = "*";

/// Who edits which page since when.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LockInfo {
    pub page_id: String,
    pub user: String,
    pub session: String,
    /// When editing started (ms since 1970).
    pub since: u64,
    /// The last heartbeat (ms since 1970).
    pub beat: u64,
}

/// This program start.
#[derive(Debug, Clone)]
pub struct Me {
    pub session: String,
    pub user: String,
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// How long a measured difference to the file server's clock is used before it is measured again.
const CLOCK_EVERY_MS: u64 = 60 * 1000;

/// "Now" by the clock of the shelf's file server. Every lock's times are in this clock, so a
/// computer whose own clock runs minutes ahead or behind neither takes over a live lock nor
/// keeps a crashed one alive. The difference to our clock is measured by writing a small file
/// and reading its modification time (set by the server), at most once a minute per shelf.
/// Without a measurement (read-only share, error) our own clock counts.
pub fn shelf_now(root: &Path) -> u64 {
    use std::collections::HashMap;
    use std::sync::Mutex;
    static OFFSETS: Mutex<Option<HashMap<PathBuf, (i64, u64)>>> = Mutex::new(None);

    let now = now_ms();
    let cached = OFFSETS
        .lock()
        .ok()
        .and_then(|m| m.as_ref()?.get(root).copied())
        .filter(|&(_, at)| now.saturating_sub(at) < CLOCK_EVERY_MS);
    let offset = match cached {
        Some((offset, _)) => offset,
        None => {
            let offset = measure_offset(root).unwrap_or(0);
            if let Ok(mut m) = OFFSETS.lock() {
                m.get_or_insert_with(HashMap::new).insert(root.to_path_buf(), (offset, now));
            }
            offset
        }
    };
    now.saturating_add_signed(offset)
}

/// The file server's clock minus ours, in ms.
fn measure_offset(root: &Path) -> Option<i64> {
    let dir = root.join(LOCK_DIR);
    fs::create_dir_all(&dir).ok()?;
    let probe = dir.join(format!(".uhr-{}", crate::shelf::fsutil::temp_token()));
    let before = now_ms();
    let written = fs::write(&probe, b"x");
    let after = now_ms();
    let modified = written
        .ok()
        .and_then(|_| fs::metadata(&probe).and_then(|m| m.modified()).ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64);
    let _ = fs::remove_file(&probe);
    let ours = (before / 2 + after / 2) as i64;
    let offset = modified? - ours;
    // Within a second it is the same clock (or file times are coarse): nothing to correct.
    Some(if offset.abs() < 1000 { 0 } else { offset })
}

fn fnv1a(s: &str) -> u64 {
    s.bytes().fold(0xcbf29ce484222325, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3))
}

fn file(root: &Path, page_id: &str) -> PathBuf {
    root.join(LOCK_DIR).join(format!("{:016x}.json", fnv1a(page_id)))
}

fn read(path: &Path) -> Option<LockInfo> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

fn is_stale(info: &LockInfo, now: u64) -> bool {
    now.saturating_sub(info.beat) > STALE_MS
}

/// A broken lock file (half written, from an old version): stale once old enough.
fn broken_and_old(path: &Path, now: u64) -> bool {
    let modified = fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64);
    modified.is_none_or(|m| now.saturating_sub(m) > STALE_MS)
}

fn serialize(info: &LockInfo) -> Vec<u8> {
    serde_json::to_vec_pretty(info).unwrap_or_default()
}

/// Locks `page_id` for `me`. Returns `None` when the lock is ours now, or the
/// other person's lock when someone else edits the page.
pub fn acquire(root: &Path, page_id: &str, me: &Me, now: u64) -> Result<Option<LockInfo>> {
    if let Some(whole) = holder(root, SHELF, me, now).filter(|_| page_id != SHELF) {
        return Ok(Some(whole));
    }
    let path = file(root, page_id);
    fs::create_dir_all(path.parent().unwrap_or(root))?;
    let mine = LockInfo {
        page_id: page_id.to_string(),
        user: me.user.clone(),
        session: me.session.clone(),
        since: now,
        beat: now,
    };
    for _ in 0..3 {
        // `create_new` is atomic, also on network shares: of two people only one wins.
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                f.write_all(&serialize(&mine))?;
                return Ok(None);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
        match read(&path) {
            Some(other) if other.page_id == page_id && other.session == me.session => {
                // Ours already (edited again): just refresh.
                atomic_write(&path, &serialize(&LockInfo { beat: now, ..other }))?;
                return Ok(None);
            }
            Some(other) if other.page_id == page_id && !is_stale(&other, now) => return Ok(Some(other)),
            Some(_) => {}
            None if !broken_and_old(&path, now) => {
                // Being written right now by someone else: count it as theirs.
                return Ok(Some(LockInfo { user: "jemand anderes".into(), session: String::new(), ..mine }));
            }
            None => {}
        }
        // Abandoned (or a hash collision with an abandoned page): remove and try again.
        let _ = fs::remove_file(&path);
    }
    Err(ShelfError::Io(std::io::Error::other("Die Sperre der Seite lässt sich nicht anlegen")))
}

/// Holds the whole shelf for `me` for up to `for_ms` (it counts as live that long without
/// a heartbeat). Released like a page lock, with [`SHELF`].
pub fn hold_shelf(root: &Path, me: &Me, now: u64, for_ms: u64) -> Result<()> {
    let path = file(root, SHELF);
    fs::create_dir_all(path.parent().unwrap_or(root))?;
    let info = LockInfo {
        page_id: SHELF.to_string(),
        user: me.user.clone(),
        session: me.session.clone(),
        since: now,
        beat: now + for_ms,
    };
    atomic_write(&path, &serialize(&info))
}

/// Keeps our lock alive. `false`: the lock is gone or someone else took it over.
pub fn refresh(root: &Path, page_id: &str, me: &Me, now: u64) -> Result<bool> {
    let path = file(root, page_id);
    match read(&path) {
        Some(info) if info.page_id == page_id && info.session == me.session => {
            atomic_write(&path, &serialize(&LockInfo { beat: now, ..info }))?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// Gives our lock on `page_id` up (someone else's stays).
pub fn release(root: &Path, page_id: &str, me: &Me) {
    let path = file(root, page_id);
    if read(&path).is_some_and(|i| i.page_id == page_id && i.session == me.session) {
        let _ = fs::remove_file(path);
    }
}

/// Removes whoever's lock on `page_id` (someone left the page open and is away).
pub fn break_lock(root: &Path, page_id: &str) {
    let path = file(root, page_id);
    if read(&path).is_none_or(|i| i.page_id == page_id) {
        let _ = fs::remove_file(path);
    }
}

/// Where the newest program version that used a shared shelf is noted.
pub const VERSION_FILE: &str = ".buchapp/version.json";

fn version_parts(v: &str) -> Vec<u32> {
    v.trim().trim_start_matches('v').split('.').map(|p| p.parse().unwrap_or(0)).collect()
}

/// Notes `ours` as the version using the shelf. Returns the newer version that used
/// it already, if any: then this program may misread what the newer one wrote.
pub fn check_version(root: &Path, ours: &str, user: &str) -> Option<String> {
    let path = root.join(VERSION_FILE);
    let stored: Option<String> = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("version")?.as_str().map(str::to_string));
    match stored {
        Some(s) if version_parts(&s) > version_parts(ours) => Some(s),
        Some(s) if version_parts(&s) == version_parts(ours) => None,
        _ => {
            let json = serde_json::json!({ "version": ours, "von": user, "zeit": now_ms() });
            if fs::create_dir_all(path.parent().unwrap_or(root)).is_ok() {
                let _ = atomic_write(&path, &serde_json::to_vec_pretty(&json).unwrap_or_default());
            }
            None
        }
    }
}

/// Whether this program may write into the shelf (a read-only share is not).
pub fn writable(root: &Path, me: &Me) -> bool {
    let probe = root.join(".buchapp").join(format!(".schreibtest-{}", me.session));
    let ok = fs::create_dir_all(root.join(".buchapp")).is_ok() && fs::write(&probe, b"").is_ok();
    let _ = fs::remove_file(&probe);
    ok
}

/// Gives every lock of this program start up (when closing).
pub fn release_all(root: &Path, me: &Me) {
    for info in all(root) {
        if info.session == me.session {
            let _ = fs::remove_file(file(root, &info.page_id));
        }
    }
}

fn all(root: &Path) -> Vec<LockInfo> {
    let Ok(entries) = fs::read_dir(root.join(LOCK_DIR)) else { return vec![] };
    entries.filter_map(|e| e.ok()).filter_map(|e| read(&e.path())).collect()
}

/// Someone else's live lock on `page_id`, if any.
pub fn holder(root: &Path, page_id: &str, me: &Me, now: u64) -> Option<LockInfo> {
    read(&file(root, page_id)).filter(|i| i.page_id == page_id && i.session != me.session && !is_stale(i, now))
}

/// Every live lock of other people (for the chapter tree).
pub fn others(root: &Path, me: &Me, now: u64) -> Vec<LockInfo> {
    all(root).into_iter().filter(|i| i.session != me.session && !is_stale(i, now)).collect()
}

/// Someone else's live lock on a page inside `prefix` (a book or chapter id), if any.
pub fn held_inside(root: &Path, prefixes: &[&str], me: &Me, now: u64) -> Option<LockInfo> {
    others(root, me, now).into_iter().find(|i| {
        prefixes
            .iter()
            .any(|p| i.page_id == *p || i.page_id.starts_with(&format!("{p}/")))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn me(s: &str) -> Me {
        Me { session: s.into(), user: format!("Nutzer {s}") }
    }
    const P: &str = "B/01 K/01 Seite.md";

    #[test]
    fn shelf_clock_on_a_local_disk_is_our_clock_and_leaves_no_file() {
        let tmp = tempfile::tempdir().unwrap();
        let before = now_ms();
        let t = shelf_now(tmp.path());
        assert!(t >= before && t <= now_ms() + 1000);
        let left: Vec<_> = fs::read_dir(tmp.path().join(LOCK_DIR)).unwrap().collect();
        assert!(left.is_empty());
        // the probe is not taken for a lock
        assert!(others(tmp.path(), &me("a"), t).is_empty());
    }

    #[test]
    fn nobody_starts_editing_while_the_shelf_is_held() {
        let tmp = tempfile::tempdir().unwrap();
        let (a, b) = (me("a"), me("b"));
        hold_shelf(tmp.path(), &a, 1000, 60 * 60 * 1000).unwrap();
        // long after the usual stale time, still held
        let theirs = acquire(tmp.path(), P, &b, 1000 + 10 * STALE_MS).unwrap().unwrap();
        assert_eq!(theirs.user, "Nutzer a");
        assert_eq!(theirs.page_id, SHELF);
        assert!(!file(tmp.path(), P).exists());
        // the holder itself may still lock pages
        assert_eq!(acquire(tmp.path(), P, &a, 2000).unwrap(), None);
        release(tmp.path(), P, &a);
        release(tmp.path(), SHELF, &a);
        assert_eq!(acquire(tmp.path(), P, &b, 3000).unwrap(), None);
    }

    #[test]
    fn only_one_person_edits_a_page() {
        let tmp = tempfile::tempdir().unwrap();
        let (a, b) = (me("a"), me("b"));
        assert_eq!(acquire(tmp.path(), P, &a, 1000).unwrap(), None);
        // again by a: still ours
        assert_eq!(acquire(tmp.path(), P, &a, 2000).unwrap(), None);
        let theirs = acquire(tmp.path(), P, &b, 3000).unwrap().unwrap();
        assert_eq!(theirs.user, "Nutzer a");
        assert_eq!(theirs.since, 1000);
        assert_eq!(holder(tmp.path(), P, &b, 3000).unwrap().session, "a");
        assert_eq!(holder(tmp.path(), P, &a, 3000), None);
        // b cannot release a's lock
        release(tmp.path(), P, &b);
        assert!(holder(tmp.path(), P, &b, 3000).is_some());
        release(tmp.path(), P, &a);
        assert_eq!(acquire(tmp.path(), P, &b, 4000).unwrap(), None);
    }

    #[test]
    fn an_abandoned_lock_can_be_taken_over() {
        let tmp = tempfile::tempdir().unwrap();
        let (a, b) = (me("a"), me("b"));
        acquire(tmp.path(), P, &a, 1000).unwrap();
        assert!(refresh(tmp.path(), P, &a, 60_000).unwrap());
        // still alive thanks to the heartbeat
        assert!(acquire(tmp.path(), P, &b, 60_000 + STALE_MS - 1).unwrap().is_some());
        assert_eq!(acquire(tmp.path(), P, &b, 60_000 + STALE_MS + 1).unwrap(), None);
        // a notices it lost the lock
        assert!(!refresh(tmp.path(), P, &a, 60_000 + STALE_MS + 2).unwrap());
    }

    #[test]
    fn locks_inside_a_book_or_chapter_are_found() {
        let tmp = tempfile::tempdir().unwrap();
        let (a, b) = (me("a"), me("b"));
        acquire(tmp.path(), P, &a, 1000).unwrap();
        assert!(held_inside(tmp.path(), &["B"], &b, 1000).is_some());
        assert!(held_inside(tmp.path(), &["B/01 K"], &b, 1000).is_some());
        assert!(held_inside(tmp.path(), &["B/02 L", "C"], &b, 1000).is_none());
        assert!(held_inside(tmp.path(), &["B"], &a, 1000).is_none());
        release_all(tmp.path(), &a);
        assert!(others(tmp.path(), &b, 1000).is_empty());
    }

    #[test]
    fn a_left_lock_can_be_lifted() {
        let tmp = tempfile::tempdir().unwrap();
        let (a, b) = (me("a"), me("b"));
        acquire(tmp.path(), P, &a, 1000).unwrap();
        break_lock(tmp.path(), P);
        assert_eq!(acquire(tmp.path(), P, &b, 2000).unwrap(), None);
        assert!(!refresh(tmp.path(), P, &a, 3000).unwrap());
    }

    #[test]
    fn newer_versions_are_noticed() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(check_version(tmp.path(), "0.6.0", "A"), None);
        assert_eq!(check_version(tmp.path(), "0.7.0", "B"), None);
        assert_eq!(check_version(tmp.path(), "0.6.9", "C").as_deref(), Some("0.7.0"));
        assert_eq!(check_version(tmp.path(), "0.10.0", "D"), None, "numbers, not text");
        assert!(writable(tmp.path(), &me("a")));
        assert!(fs::read_dir(tmp.path().join(".buchapp")).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().starts_with(".schreib")));
    }
}
