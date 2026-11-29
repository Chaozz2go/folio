//! Recursive, debounced file watcher for the shelf folder.
//!
//! Reports shelf-relative ids (forward slashes) of externally changed entries.
//! Changes caused by the app itself can be suppressed with `mark_own_write`.

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const DEBOUNCE: Duration = Duration::from_millis(300);
const OWN_WRITE_TTL: Duration = Duration::from_secs(2);

type OwnWrites = Arc<Mutex<Vec<(String, Instant)>>>;

pub struct ShelfWatcher {
    // Dropping the watcher closes the event channel, which ends the worker thread.
    _watcher: RecommendedWatcher,
    own_writes: OwnWrites,
}

impl ShelfWatcher {
    pub fn start(
        root: PathBuf,
        on_change: impl Fn(Vec<String>) + Send + 'static,
    ) -> notify::Result<ShelfWatcher> {
        let (tx, rx) = mpsc::channel::<Event>();
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if let Ok(ev) = res {
                let _ = tx.send(ev);
            }
        })?;
        watcher.watch(&root, RecursiveMode::Recursive)?;

        let own_writes: OwnWrites = Arc::default();
        let own = own_writes.clone();
        std::thread::spawn(move || {
            let mut pending: Vec<String> = Vec::new();
            loop {
                let received = if pending.is_empty() {
                    rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
                } else {
                    rx.recv_timeout(DEBOUNCE)
                };
                match received {
                    Ok(ev) => {
                        if matches!(ev.kind, EventKind::Access(_)) {
                            continue;
                        }
                        for path in &ev.paths {
                            if let Some(id) = shelf_id(&root, path) {
                                if !is_own_write(&own, &id) && !pending.contains(&id) {
                                    pending.push(id);
                                }
                            }
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => {
                        if !pending.is_empty() {
                            on_change(std::mem::take(&mut pending));
                        }
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
        });

        Ok(ShelfWatcher { _watcher: watcher, own_writes })
    }

    /// Suppresses, for 2 s, changes to `prefix` and everything below it.
    pub fn mark_own_write(&self, prefix: &str) {
        if let Ok(mut own) = self.own_writes.lock() {
            let now = Instant::now();
            own.retain(|(_, t)| now.duration_since(*t) < OWN_WRITE_TTL);
            own.push((prefix.to_string(), now));
        }
    }
}

fn is_own_write(own: &OwnWrites, id: &str) -> bool {
    let Ok(own) = own.lock() else { return false };
    let now = Instant::now();
    own.iter().any(|(prefix, t)| {
        now.duration_since(*t) < OWN_WRITE_TTL
            && (id == prefix
                || id.strip_prefix(prefix.as_str()).is_some_and(|r| r.starts_with('/'))
                // Ancestor directories get Modify events when a child is created/renamed.
                || prefix.strip_prefix(id).is_some_and(|r| r.starts_with('/')))
    })
}

/// Shelf-relative id for `path`, or None if outside the root or ignored.
fn shelf_id(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for c in rel.components() {
        let Component::Normal(name) = c else { return None };
        let name = name.to_str()?;
        if name == ".buchapp"
            || name.ends_with(".buchapp-tmp")
            || name.starts_with("__buchapp_tmp_")
        {
            return None;
        }
        parts.push(name);
    }
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::Receiver;
    use tempfile::TempDir;

    fn start(dir: &TempDir) -> (ShelfWatcher, Receiver<Vec<String>>) {
        let (tx, rx) = mpsc::channel();
        let w = ShelfWatcher::start(dir.path().to_path_buf(), move |ids| {
            let _ = tx.send(ids);
        })
        .unwrap();
        (w, rx)
    }

    /// Waits until `id` shows up in some batch, or the timeout passes.
    fn reported(rx: &Receiver<Vec<String>>, id: &str, timeout: Duration) -> bool {
        let end = Instant::now() + timeout;
        while let Some(left) = end.checked_duration_since(Instant::now()) {
            match rx.recv_timeout(left) {
                Ok(ids) if ids.iter().any(|i| i == id) => return true,
                Ok(_) => {}
                Err(_) => return false,
            }
        }
        false
    }

    #[test]
    fn external_write_reported() {
        let dir = TempDir::new().unwrap();
        fs::create_dir(dir.path().join("Book")).unwrap();
        let (_w, rx) = start(&dir);
        fs::write(dir.path().join("Book").join("01 Page.md"), "x").unwrap();
        assert!(reported(&rx, "Book/01 Page.md", Duration::from_secs(3)));
    }

    #[test]
    fn own_write_suppressed() {
        let dir = TempDir::new().unwrap();
        fs::create_dir(dir.path().join("Book")).unwrap();
        let (w, rx) = start(&dir);
        w.mark_own_write("Book/01 Page.md");
        fs::write(dir.path().join("Book").join("01 Page.md"), "x").unwrap();
        assert!(!reported(&rx, "Book/01 Page.md", Duration::from_secs(1)));
    }

    #[test]
    fn own_write_prefix_covers_children() {
        let dir = TempDir::new().unwrap();
        fs::create_dir(dir.path().join("Book")).unwrap();
        let (w, rx) = start(&dir);
        w.mark_own_write("Book");
        fs::write(dir.path().join("Book").join("01 Page.md"), "x").unwrap();
        assert!(!reported(&rx, "Book/01 Page.md", Duration::from_secs(1)));
    }

    #[test]
    fn image_mark_hides_images_but_not_pages_of_the_same_book() {
        let dir = TempDir::new().unwrap();
        let book = dir.path().join("Book");
        fs::create_dir_all(book.join("bilder")).unwrap();
        fs::create_dir_all(book.join("01 K")).unwrap();
        let (w, rx) = start(&dir);
        w.mark_own_write(&crate::commands::images_prefix("Book"));
        fs::write(book.join("bilder").join("a.png"), "x").unwrap();
        fs::write(book.join("01 K").join("01 S.md"), "extern").unwrap();
        let ids = collect(&rx, Duration::from_secs(2));
        assert!(ids.iter().any(|i| i == "Book/01 K/01 S.md"), "page edit must be reported: {ids:?}");
        assert!(!ids.iter().any(|i| i.starts_with("Book/bilder")), "own image write leaked: {ids:?}");
    }

    /// Collects everything reported within `window`.
    fn collect(rx: &Receiver<Vec<String>>, window: Duration) -> Vec<String> {
        let end = Instant::now() + window;
        let mut all = Vec::new();
        while let Some(left) = end.checked_duration_since(Instant::now()) {
            match rx.recv_timeout(left) {
                Ok(ids) => all.extend(ids),
                Err(_) => break,
            }
        }
        all
    }

    #[test]
    fn own_atomic_write_reports_nothing_incl_parents() {
        let dir = TempDir::new().unwrap();
        let chapter = dir.path().join("Book").join("01 K");
        fs::create_dir_all(&chapter).unwrap();
        fs::write(chapter.join("01 Page.md"), "old").unwrap();
        let (w, rx) = start(&dir);
        w.mark_own_write("Book/01 K/01 Page.md");
        fs::write(chapter.join("01 Page.md.buchapp-tmp"), "new").unwrap();
        fs::rename(chapter.join("01 Page.md.buchapp-tmp"), chapter.join("01 Page.md")).unwrap();
        let got = collect(&rx, Duration::from_secs(1));
        assert!(got.is_empty(), "{got:?}");
    }

    #[test]
    fn own_write_mark_expires() {
        let dir = TempDir::new().unwrap();
        fs::create_dir(dir.path().join("Book")).unwrap();
        let (w, rx) = start(&dir);
        w.mark_own_write("Book/01 Page.md");
        std::thread::sleep(Duration::from_millis(2500));
        fs::write(dir.path().join("Book").join("01 Page.md"), "x").unwrap();
        assert!(reported(&rx, "Book/01 Page.md", Duration::from_secs(3)));
    }

    #[test]
    fn buchapp_dir_ignored() {
        let dir = TempDir::new().unwrap();
        fs::create_dir(dir.path().join(".buchapp")).unwrap();
        let (_w, rx) = start(&dir);
        fs::write(dir.path().join(".buchapp").join("index.db"), "x").unwrap();
        fs::write(dir.path().join("a.md.buchapp-tmp"), "x").unwrap();
        // Sentinel proves the watcher is live, so the silence above is meaningful.
        fs::write(dir.path().join("sentinel.md"), "x").unwrap();
        let end = Instant::now() + Duration::from_secs(3);
        let mut all: Vec<String> = Vec::new();
        while !all.iter().any(|i| i == "sentinel.md") {
            let left = end.checked_duration_since(Instant::now()).expect("sentinel not reported");
            all.extend(rx.recv_timeout(left).expect("sentinel not reported"));
        }
        assert!(all.iter().all(|i| !i.contains(".buchapp")), "{all:?}");
    }
}
