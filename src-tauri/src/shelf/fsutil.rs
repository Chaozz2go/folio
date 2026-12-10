//! Low-level file helpers: id resolution, atomic writes, trash, renumbering.

use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

use super::names::{format_prefix, split_prefix};
use super::{Result, ShelfError};

thread_local! {
    /// Renames done by [`rename`] while [`track_renames`] runs on this thread.
    static RENAMES: std::cell::RefCell<Option<Vec<(PathBuf, PathBuf)>>> =
        const { std::cell::RefCell::new(None) };
}

/// `fs::rename` that is recorded while [`track_renames`] runs. Every rename of a
/// book, chapter or page goes through here, so references can be updated.
pub fn rename(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::rename(from, to)?;
    RENAMES.with(|r| {
        if let Some(log) = r.borrow_mut().as_mut() {
            log.push((from.to_path_buf(), to.to_path_buf()));
        }
    });
    Ok(())
}

/// Notes a rename made another way (e.g. a move that must not replace anything),
/// so [`track_renames`] sees it too.
pub fn note_rename(from: &Path, to: &Path) {
    RENAMES.with(|r| {
        if let Some(log) = r.borrow_mut().as_mut() {
            log.push((from.to_path_buf(), to.to_path_buf()));
        }
    });
}

/// Runs `f` and returns, in order, the renames it made through [`rename`].
pub fn track_renames<T>(f: impl FnOnce() -> T) -> (T, Vec<(PathBuf, PathBuf)>) {
    let outer = RENAMES.with(|r| r.borrow_mut().replace(Vec::new()));
    let result = f();
    let log = RENAMES.with(|r| std::mem::replace(&mut *r.borrow_mut(), outer)).unwrap_or_default();
    (result, log)
}

/// Turns a relative id ("Book/01 Chapter/01 Page.md") into a path below `root`.
/// Every segment must be a plain, non-hidden name: no `..`, no absolute paths,
/// no drive prefixes, no empty segments, no backslashes.
pub fn resolve(root: &Path, id: &str) -> Result<PathBuf> {
    let invalid = || ShelfError::Invalid(format!("id: {id}"));
    if id.is_empty() || id.contains('\\') {
        return Err(invalid());
    }
    let segments: Vec<&str> = id.split('/').collect();
    let bad_segment = |s: &&str| {
        s.is_empty() || s.starts_with('.') || (cfg!(windows) && s.contains(':'))
    };
    if segments.iter().any(bad_segment) {
        return Err(invalid());
    }
    let rel = Path::new(id);
    let all_normal = rel.components().all(|c| matches!(c, Component::Normal(_)));
    if !all_normal || rel.components().count() != segments.len() {
        return Err(invalid());
    }
    Ok(root.join(rel))
}

/// Writes `bytes` to `<path>.<random>.buchapp-tmp`, then renames it over `path`.
///
/// The random part matters on shared shelves: two people saving the same file at the same
/// moment (a book's settings, the team's) must not write into the same temporary file.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut tmp_name = path
        .file_name()
        .ok_or_else(|| ShelfError::Invalid(format!("path: {}", path.display())))?
        .to_os_string();
    let legacy = path.with_file_name({
        let mut n = tmp_name.clone();
        n.push(".buchapp-tmp");
        n
    });
    tmp_name.push(format!(".{}.buchapp-tmp", temp_token()));
    let tmp = path.with_file_name(tmp_name);

    let result = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, path)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    remove_if_old(&legacy);
    Ok(())
}

/// A temporary file of a crashed save (older versions used one fixed name per file). Only once
/// it is old, since an older Folio elsewhere may be writing it right now.
fn remove_if_old(leftover: &Path) {
    const OLD: std::time::Duration = std::time::Duration::from_secs(10 * 60);
    let old = fs::metadata(leftover)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age > OLD);
    if old {
        let _ = fs::remove_file(leftover);
    }
}

/// Moves a file or folder to the system trash (recycle bin).
pub fn to_trash(path: &Path) -> Result<()> {
    trash::delete(path).map_err(|e| ShelfError::Io(std::io::Error::other(e.to_string())))
}

/// 8 random hex digits, so temporary names never meet leftovers of an earlier run.
pub(crate) fn temp_token() -> String {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u128(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos()),
    );
    format!("{:08x}", h.finish() as u32)
}

/// Temporary name for entry `i` during a renumber. Files keep their extension,
/// so a leftover after a crash is still listed (and opened) as a page.
fn temp_name(token: &str, i: usize, original: &str, is_dir: bool) -> String {
    let ext = match original.rsplit_once('.') {
        Some((stem, ext)) if !is_dir && !stem.is_empty() => format!(".{ext}"),
        _ => String::new(),
    };
    format!("__buchapp_tmp_{token}_{i}{ext}")
}

/// Renames the entries of `dir` (given in their desired order, by current
/// file name) to `NN Title.ext`. Entries whose name is already correct are
/// left alone; the others are moved in two phases through temporary names so
/// swaps never collide. On failure, already moved entries are moved back.
/// Returns the new file names, aligned with `ordered`.
pub fn renumber(dir: &Path, ordered: &[String]) -> Result<Vec<String>> {
    let total = ordered.len();
    let targets: Vec<String> = ordered
        .iter()
        .enumerate()
        .map(|(i, name)| format!("{} {}", format_prefix(i as u32 + 1, total), split_prefix(name).1))
        .collect();
    let changing: Vec<usize> = (0..total).filter(|&i| targets[i] != ordered[i]).collect();
    if changing.is_empty() {
        return Ok(targets);
    }

    // Refuse to overwrite anything that is not one of the entries being moved.
    let mut occupied: HashSet<String> = fs::read_dir(dir)?
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_lowercase())
        .collect();
    for &i in &changing {
        occupied.remove(&ordered[i].to_lowercase());
    }
    let token = temp_token();
    let temps: Vec<String> = (0..total)
        .map(|i| temp_name(&token, i, &ordered[i], dir.join(&ordered[i]).is_dir()))
        .collect();
    for &i in &changing {
        for name in [&targets[i], &temps[i]] {
            if occupied.contains(&name.to_lowercase()) {
                return Err(ShelfError::Invalid(format!("name already taken: {name}")));
            }
        }
    }

    let mut done: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut step = |from: PathBuf, to: PathBuf| -> Result<()> {
        rename(&from, &to)?;
        done.push((from, to));
        Ok(())
    };
    let outcome = (|| -> Result<()> {
        for &i in &changing {
            step(dir.join(&ordered[i]), dir.join(&temps[i]))?;
        }
        for &i in &changing {
            step(dir.join(&temps[i]), dir.join(&targets[i]))?;
        }
        Ok(())
    })();
    if let Err(e) = outcome {
        for (from, to) in done.iter().rev() {
            let _ = rename(to, from);
        }
        return Err(e);
    }
    Ok(targets)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn atomic_write_never_meets_another_writer_and_clears_old_leftovers_only() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("buch.json");
        // An older Folio elsewhere writes its fixed temp file right now: left alone.
        let busy = dir.path().join("buch.json.buchapp-tmp");
        fs::write(&busy, "halb").unwrap();
        atomic_write(&path, b"eins").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "eins");
        assert_eq!(fs::read_to_string(&busy).unwrap(), "halb");
        // Left over from a crash long ago: removed with the next save.
        let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
        fs::File::options().write(true).open(&busy).unwrap().set_modified(long_ago).unwrap();
        atomic_write(&path, b"zwei").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "zwei");
        let names: Vec<_> = fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names, ["buch.json"]);
    }

    #[test]
    fn temporary_names_differ_each_time() {
        assert_ne!(temp_token(), temp_token());
    }

    #[test]
    fn resolve_accepts_plain_ids_only() {
        let root = Path::new("root");
        assert_eq!(resolve(root, "A/01 B/01 c.md").unwrap(), root.join("A/01 B/01 c.md"));
        for bad in ["", "..", "../x", "a/../b", "a/./b", "/abs", "a//b", "a/", ".hidden/x",
            "a/.buchapp", "a\\b", "\\\\server\\share"]
        {
            assert!(matches!(resolve(root, bad), Err(ShelfError::Invalid(_))), "{bad}");
        }
        // Drive letters only mean something on Windows (elsewhere "C:foo" is a plain name).
        for drive in ["C:foo", "C:/x"] {
            assert_eq!(matches!(resolve(root, drive), Err(ShelfError::Invalid(_))), cfg!(windows), "{drive}");
        }
    }

    #[test]
    fn renumber_swaps_and_skips_correct_names() {
        let tmp = TempDir::new().unwrap();
        for (n, c) in [("01 A.md", "a"), ("02 B.md", "b"), ("03 C.md", "c")] {
            fs::write(tmp.path().join(n), c).unwrap();
        }
        let order = ["02 B.md", "01 A.md", "03 C.md"].map(String::from);
        let out = renumber(tmp.path(), &order).unwrap();
        assert_eq!(out, ["01 B.md", "02 A.md", "03 C.md"]);
        assert_eq!(fs::read_to_string(tmp.path().join("01 B.md")).unwrap(), "b");
        assert_eq!(fs::read_to_string(tmp.path().join("02 A.md")).unwrap(), "a");
        assert_eq!(fs::read_to_string(tmp.path().join("03 C.md")).unwrap(), "c");
    }

    #[test]
    fn renumber_refuses_to_overwrite_foreign_files() {
        let tmp = TempDir::new().unwrap();
        fs::write(tmp.path().join("b.md"), "mine").unwrap();
        fs::write(tmp.path().join("01 b.md"), "foreign").unwrap();
        // "01 b.md" is not part of the ordered set, so "b.md" -> "01 b.md" must fail.
        let err = renumber(tmp.path(), &["b.md".to_string()]).unwrap_err();
        assert!(matches!(err, ShelfError::Invalid(_)));
        assert_eq!(fs::read_to_string(tmp.path().join("b.md")).unwrap(), "mine");
        assert_eq!(fs::read_to_string(tmp.path().join("01 b.md")).unwrap(), "foreign");
    }

    #[test]
    fn renumber_temp_names_keep_extension_and_are_random() {
        let a = temp_token();
        let b = temp_token();
        assert_eq!(a.len(), 8);
        assert!(a.bytes().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
        assert_eq!(temp_name(&a, 3, "05 Seite.md", false), format!("__buchapp_tmp_{a}_3.md"));
        assert_eq!(temp_name(&a, 0, "02 Skript v2.PDF", false), format!("__buchapp_tmp_{a}_0.PDF"));
        assert_eq!(temp_name(&a, 1, "01 Kapitel 1.5", true), format!("__buchapp_tmp_{a}_1"));
    }

    #[test]
    fn atomic_write_replaces_and_leaves_no_tmp() {
        let tmp = TempDir::new().unwrap();
        let p = tmp.path().join("x.md");
        atomic_write(&p, b"one").unwrap();
        atomic_write(&p, b"two").unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "two");
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
    }
}
