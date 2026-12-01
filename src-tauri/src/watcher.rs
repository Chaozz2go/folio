//! Recursive, debounced file watcher for the shelf folder.
//!
//! Reports shelf-relative ids (forward slashes) of externally changed entries.
//! Changes caused by the app itself can be suppressed with `mark_own_write`.

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const DEBOUNCE: Duration = Duration::from_millis(300);
const OWN_WRITE_TTL: Duration = Duration::from_secs(2);

type OwnWrites = Arc<Mutex<Vec<(String, Instant)>>>;

pub struct ShelfWatcher {
    // Dropping the watcher closes the event channel, which ends the worker thread.
    _watcher: Option<RecommendedWatcher>,
    own_writes: OwnWrites,
    /// Ends the polling thread (shared shelves) when the watcher is dropped.
    stop: Arc<AtomicBool>,
}

impl Drop for ShelfWatcher {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// How often a shared shelf is compared with its last state.
pub const POLL_EVERY: Duration = Duration::from_secs(10);

/// Modification time and size of every file below `root` (shelf-relative ids).
pub fn snapshot(root: &Path) -> HashMap<String, (u128, u64)> {
    fn walk(root: &Path, dir: &Path, out: &mut HashMap<String, (u128, u64)>) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        for e in entries.filter_map(|e| e.ok()) {
            let path = e.path();
            let Some(id) = shelf_id(root, &path) else { continue };
            let Ok(meta) = e.metadata() else { continue };
            if meta.is_dir() {
                walk(root, &path, out);
            } else {
                let mtime = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_millis());
                out.insert(id, (mtime, meta.len()));
            }
        }
    }
    let mut out = HashMap::new();
    walk(root, root, &mut out);
    out
}

/// Ids whose files differ between two snapshots (changed, new or gone).
pub fn changed_ids(old: &HashMap<String, (u128, u64)>, new: &HashMap<String, (u128, u64)>) -> Vec<String> {
    let mut ids: Vec<String> = new
        .iter()
        .filter(|(id, v)| old.get(*id) != Some(v))
        .map(|(id, _)| id.clone())
        .chain(old.keys().filter(|id| !new.contains_key(*id)).cloned())
        .collect();
    ids.sort();
    ids
}

impl ShelfWatcher {
    pub fn start(
        root: PathBuf,
        on_change: impl Fn(Vec<String>) + Send + Sync + 'static,
    ) -> notify::Result<ShelfWatcher> {
        Self::start_with(root, on_change, false)
    }

    /// Like `start`; with `poll` the shelf is also compared every [`POLL_EVERY`],
    /// because change events from network drives are unreliable. Then a failing
    /// event watcher is no error either.
    pub fn start_with(
        root: PathBuf,
        on_change: impl Fn(Vec<String>) + Send + Sync + 'static,
        poll: bool,
    ) -> notify::Result<ShelfWatcher> {
        let on_change = Arc::new(on_change);
        let own_writes: OwnWrites = Arc::default();
        let stop = Arc::new(AtomicBool::new(false));
        let watcher = match Self::start_events(root.clone(), on_change.clone(), own_writes.clone()) {
            Ok(w) => Some(w),
            Err(e) if !poll => return Err(e),
            Err(_) => None,
        };
        if poll {
            let (root, own, stop, on_change) = (root.clone(), own_writes.clone(), stop.clone(), on_change.clone());
            std::thread::spawn(move || {
                let mut last = snapshot(&root);
                loop {
                    let mut waited = Duration::ZERO;
                    while waited < POLL_EVERY {
                        if stop.load(Ordering::Relaxed) {
                            return;
                        }
                        std::thread::sleep(Duration::from_millis(250));
                        waited += Duration::from_millis(250);
                    }
                    if !root.is_dir() {
                        continue; // the network drive is away for now
                    }
                    let now = snapshot(&root);
                    let ids: Vec<String> =
                        changed_ids(&last, &now).into_iter().filter(|id| !is_own_write(&own, id)).collect();
                    last = now;
                    if !ids.is_empty() && !stop.load(Ordering::Relaxed) {
                        on_change(ids);
                    }
                }
            });
        }
        Ok(ShelfWatcher { _watcher: watcher, own_writes, stop })
    }

    fn start_events(
        root: PathBuf,
        on_change: Arc<impl Fn(Vec<String>) + Send + Sync + 'static>,
        own_writes: OwnWrites,
    ) -> notify::Result<RecommendedWatcher> {
        let (tx, rx) = mpsc::channel::<Event>();
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if let Ok(ev) = res {
                let _ = tx.send(ev);
            }
        })?;
        watcher.watch(&root, RecursiveMode::Recursive)?;

        let own = own_writes;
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

        Ok(watcher)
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

    #[test]
    fn snapshots_show_changed_new_and_removed_files() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("B/01 K")).unwrap();
        fs::create_dir_all(root.join(".buchapp/sperren")).unwrap();
        fs::write(root.join("B/01 K/01 A.md"), "a").unwrap();
        fs::write(root.join("B/01 K/02 B.md"), "b").unwrap();
        fs::write(root.join(".buchapp/sperren/x.json"), "{}").unwrap();
        let before = snapshot(root);
        assert_eq!(before.len(), 2, "the app folder is ignored");
        fs::write(root.join("B/01 K/01 A.md"), "anders").unwrap();
        fs::remove_file(root.join("B/01 K/02 B.md")).unwrap();
        fs::write(root.join("B/01 K/03 C.md"), "c").unwrap();
        let after = snapshot(root);
        assert_eq!(changed_ids(&before, &after), ["B/01 K/01 A.md", "B/01 K/02 B.md", "B/01 K/03 C.md"]);
        assert!(changed_ids(&after, &after).is_empty());
    }
}
