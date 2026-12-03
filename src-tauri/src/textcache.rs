//! The text of pages, kept between reads: lists over all pages (tasks, mentions, incidents,
//! runbooks) read only what changed since the last time. A page counts as unchanged while its
//! size and modification time are; checking that is one small call instead of reading the
//! file (which matters on network drives).

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::SystemTime;

/// At most this much text is kept (then the least recently used goes).
const MAX_BYTES: usize = 64 * 1024 * 1024;

struct Entry {
    modified: SystemTime,
    len: u64,
    text: Arc<String>,
    used: u64,
}

#[derive(Default)]
struct Cache {
    pages: HashMap<PathBuf, Entry>,
    bytes: usize,
    clock: u64,
    /// How often each file was read from disk (for the tests).
    #[cfg(test)]
    reads: HashMap<PathBuf, u64>,
}

fn cache() -> &'static Mutex<Cache> {
    static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

/// The text of the file at `path`, from the cache while the file is unchanged.
pub fn read(path: &Path) -> Option<Arc<String>> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    let len = meta.len();
    {
        let mut c = cache().lock().ok()?;
        c.clock += 1;
        let now = c.clock;
        if let Some(e) = c.pages.get_mut(path).filter(|e| e.modified == modified && e.len == len) {
            e.used = now;
            return Some(e.text.clone());
        }
    }
    let text = Arc::new(fs::read_to_string(path).ok()?);
    let mut c = cache().lock().ok()?;
    #[cfg(test)]
    {
        *c.reads.entry(path.to_path_buf()).or_default() += 1;
    }
    c.clock += 1;
    let now = c.clock;
    if let Some(old) = c.pages.remove(path) {
        c.bytes -= old.text.len();
    }
    c.bytes += text.len();
    c.pages.insert(path.to_path_buf(), Entry { modified, len, text: text.clone(), used: now });
    while c.bytes > MAX_BYTES && c.pages.len() > 1 {
        let Some(oldest) = c.pages.iter().min_by_key(|(_, e)| e.used).map(|(p, _)| p.clone()) else { break };
        if let Some(e) = c.pages.remove(&oldest) {
            c.bytes -= e.text.len();
        }
    }
    Some(text)
}

/// How often the file at `path` was read from disk so far.
#[cfg(test)]
pub fn reads_of(path: &Path) -> u64 {
    cache().lock().map(|c| c.reads.get(path).copied().unwrap_or(0)).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_page_again_only_when_it_changed() {
        let tmp = tempfile::tempdir().unwrap();
        let page = tmp.path().join("01 Seite.md");
        fs::write(&page, "eins").unwrap();
        assert_eq!(read(&page).as_deref().map(String::as_str), Some("eins"));
        assert_eq!(read(&page).as_deref().map(String::as_str), Some("eins"));
        assert_eq!(reads_of(&page), 1, "unchanged: from the cache");
        // a change of size is seen at once
        fs::write(&page, "eins und zwei").unwrap();
        assert_eq!(read(&page).as_deref().map(String::as_str), Some("eins und zwei"));
        // same size, newer time: read again too
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(&page, "EINS UND ZWEI").unwrap();
        let t = SystemTime::now() + std::time::Duration::from_secs(5);
        fs::File::options().write(true).open(&page).unwrap().set_modified(t).unwrap();
        assert_eq!(read(&page).as_deref().map(String::as_str), Some("EINS UND ZWEI"));
        // gone: nothing
        fs::remove_file(&page).unwrap();
        assert!(read(&page).is_none());
    }
}
