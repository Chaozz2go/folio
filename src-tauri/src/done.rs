//! "Erledigt" in Meine Aufgaben: what someone ticked off, newest first, per person
//! (`.buchapp/erledigt/<Name>.json` in the area). The page keeps working as before (a task for
//! someone goes, others are ticked); this list remembers the line, so it can come back.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::shelf::fsutil::atomic_write;
use crate::shelf::names::sanitize_name;

/// More is not kept per person (the oldest go).
const KEEP: usize = 500;

/// One change of the lists at a time (two ticks at once must not lose one).
static LISTS: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// An id no other entry has, even in the same millisecond.
pub fn new_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    format!("{ms}-{}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed))
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Done {
    pub id: String,
    pub page_id: String,
    pub book_title: String,
    pub page_title: String,
    /// The task as shown.
    pub text: String,
    /// The line as it was in the page, still open (`- [ ] …`).
    pub line: String,
    /// Where it was (line number) and the line above it, to find the place again.
    pub at: usize,
    pub before: Option<String>,
    /// The line went (a task for someone); else it stayed, ticked.
    pub removed: bool,
    /// A recurring task: its next turn is open already, this one does not come back.
    pub recurring: bool,
    /// When (ms since 1970).
    pub done: i64,
}

fn file(root: &Path, user: &str) -> PathBuf {
    let name = sanitize_name(user);
    root.join(".buchapp").join("erledigt").join(format!("{}.json", if name.is_empty() { "_" } else { &name }))
}

pub fn list(root: &Path, user: &str) -> Vec<Done> {
    fs::read_to_string(file(root, user))
        .ok()
        .and_then(|t| serde_json::from_str::<Vec<Done>>(&t).ok())
        .unwrap_or_default()
}

fn store(root: &Path, user: &str, items: &[Done]) -> std::io::Result<()> {
    let path = file(root, user);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let bytes = serde_json::to_vec_pretty(items).map_err(std::io::Error::other)?;
    atomic_write(&path, &bytes).map_err(std::io::Error::other)
}

/// What changed between the page before and after ticking off: the task's line (`None` when
/// nothing did). Fills `line`, `at`, `before`, `removed`.
pub fn what_was_done(old: &str, new: &str) -> Option<(String, usize, Option<String>, bool)> {
    let old: Vec<&str> = old.split('\n').map(|l| l.trim_end_matches('\r')).collect();
    let new: Vec<&str> = new.split('\n').map(|l| l.trim_end_matches('\r')).collect();
    let at = (0..old.len()).find(|&i| new.get(i) != Some(&old[i]))?;
    let line = old[at].to_string();
    let ticked = line.replacen("[ ]", "[x]", 1);
    let removed = new.get(at).is_none_or(|l| *l != ticked);
    // The nearest line above that says something (a blank one is everywhere).
    let before = (0..at).rev().map(|i| old[i]).find(|l| !l.trim().is_empty()).map(str::to_string);
    Some((line, at, before, removed))
}

/// Notes a task ticked off, newest first.
pub fn record(root: &Path, user: &str, item: Done) -> std::io::Result<()> {
    let _one = LISTS.lock().unwrap_or_else(|e| e.into_inner());
    let mut items = list(root, user);
    items.insert(0, item);
    items.truncate(KEEP);
    store(root, user, &items)
}

/// Takes one (`Some(id)`) or all off the list; the pages stay as they are.
pub fn forget(root: &Path, user: &str, id: Option<&str>) -> std::io::Result<()> {
    let _one = LISTS.lock().unwrap_or_else(|e| e.into_inner());
    let mut items = list(root, user);
    match id {
        Some(id) => items.retain(|d| d.id != id),
        None => items.clear(),
    }
    store(root, user, &items)
}

/// The page with the task open again: a line that went comes back below the line it stood
/// under (else where it was), a ticked one is unticked.
pub fn reopen(md: &str, done: &Done) -> Result<String, String> {
    let crlf = md.contains("\r\n");
    let mut lines: Vec<String> = md.replace("\r\n", "\n").split('\n').map(str::to_string).collect();
    // Of several equal lines, the one nearest to where it stood.
    let near = |want: &str, lines: &[String]| -> Option<usize> {
        let target = done.at.min(lines.len());
        lines.iter().enumerate().filter(|(_, l)| *l == want).map(|(i, _)| i).min_by_key(|&i| i.abs_diff(target))
    };
    if done.removed {
        let at = done
            .before
            .as_deref()
            .and_then(|b| near(b, &lines))
            .map(|i| {
                // Below the neighbour, past the blank lines that stood between them.
                let mut j = i + 1;
                while j < lines.len() && lines[j].trim().is_empty() && j < i + 1 + done.at.saturating_sub(i).min(3) {
                    j += 1;
                }
                j
            })
            .unwrap_or(done.at.min(lines.len()));
        // Back already (Ctrl+Z, a page not saved): nothing to do.
        let lo = at.saturating_sub(2);
        let hi = (at + 2).min(lines.len());
        if lines[lo..hi].iter().any(|l| *l == done.line) {
            let out = lines.join("\n");
            return Ok(if crlf { out.replace('\n', "\r\n") } else { out });
        }
        lines.insert(at, done.line.clone());
    } else {
        let ticked = done.line.replacen("[ ]", "[x]", 1);
        let i = near(&ticked, &lines).ok_or_else(|| "Die Aufgabe steht nicht mehr auf der Seite.".to_string())?;
        lines[i] = done.line.clone();
    }
    let out = lines.join("\n");
    Ok(if crlf { out.replace('\n', "\r\n") } else { out })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn item(id: &str, line: &str, at: usize, before: Option<&str>, removed: bool) -> Done {
        Done {
            id: id.into(),
            page_id: "B/01 K/01 S.md".into(),
            book_title: "B".into(),
            page_title: "S".into(),
            text: line.trim_start_matches("- [ ] ").into(),
            line: line.into(),
            at,
            before: before.map(str::to_string),
            removed,
            recurring: false,
            done: 1,
        }
    }

    #[test]
    fn sees_what_was_done_a_line_gone_or_ticked() {
        let old = "# S\n- [ ] Erst\n- [ ] @Patrick Drucker\n- [ ] Rest";
        assert_eq!(
            what_was_done(old, "# S\n- [ ] Erst\n- [ ] Rest"),
            Some(("- [ ] @Patrick Drucker".into(), 2, Some("- [ ] Erst".into()), true))
        );
        assert_eq!(
            what_was_done(old, "# S\n- [x] Erst\n- [ ] @Patrick Drucker\n- [ ] Rest"),
            Some(("- [ ] Erst".into(), 1, Some("# S".into()), false))
        );
        assert_eq!(what_was_done(old, old), None);
    }

    #[test]
    fn a_line_that_went_comes_back_under_its_neighbour_even_when_the_page_moved() {
        let d = item("1", "- [ ] @Patrick Drucker", 2, Some("- [ ] Erst"), true);
        // Someone put two lines on top meanwhile.
        let now = "# S\nneu\nneu\n- [ ] Erst\n- [ ] Rest";
        assert_eq!(reopen(now, &d).unwrap(), "# S\nneu\nneu\n- [ ] Erst\n- [ ] @Patrick Drucker\n- [ ] Rest");
        // Its neighbour is gone too: where it was.
        assert_eq!(reopen("# S\na\nb", &d).unwrap(), "# S\na\n- [ ] @Patrick Drucker\nb");
    }

    #[test]
    fn the_line_comes_back_at_its_own_place_not_below_the_first_blank_line() {
        let old = "# S\n\nIntro\n\n## Aufgaben\n\n- [ ] @Chris Drucker\n- [ ] Rest";
        let new = "# S\n\nIntro\n\n## Aufgaben\n\n- [ ] Rest";
        let (line, at, before, removed) = what_was_done(old, new).unwrap();
        // The neighbour is the nearest line that says something, not the blank one.
        assert_eq!(before.as_deref(), Some("## Aufgaben"));
        let d = Done { line, at, before, removed, ..item("1", "", 0, None, true) };
        assert_eq!(reopen(new, &d).unwrap(), "# S\n\nIntro\n\n## Aufgaben\n\n- [ ] @Chris Drucker\n- [ ] Rest");
        // A neighbour that is there twice: the one nearest to where it stood.
        let twice = item("1", "- [ ] b", 5, Some("## A"), true);
        assert_eq!(reopen("## A\nx\n## B\n## A\ny", &twice).unwrap(), "## A\nx\n## B\n## A\n- [ ] b\ny");
    }

    #[test]
    fn a_line_that_is_back_already_is_not_put_in_twice() {
        let d = item("1", "- [ ] @Patrick Drucker", 2, Some("- [ ] Erst"), true);
        let page = "# S\n- [ ] Erst\n- [ ] @Patrick Drucker\n- [ ] Rest";
        assert_eq!(reopen(page, &d).unwrap(), page);
    }

    #[test]
    fn of_two_ticked_twins_the_one_ticked_is_unticked() {
        let d = item("1", "- [ ] Logs sichern", 4, Some("## B"), false);
        let page = "## A\n- [x] Logs sichern\n\n## B\n- [x] Logs sichern";
        assert_eq!(reopen(page, &d).unwrap(), "## A\n- [x] Logs sichern\n\n## B\n- [ ] Logs sichern");
    }

    #[test]
    fn records_at_the_same_moment_keep_apart() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().to_path_buf();
        let handles: Vec<_> = (0..8)
            .map(|i| {
                let root = root.clone();
                std::thread::spawn(move || {
                    let mut d = item("", &format!("- [ ] t{i}"), 0, None, false);
                    d.id = new_id();
                    record(&root, "Chris", d).unwrap();
                })
            })
            .collect();
        for h in handles {
            h.join().unwrap();
        }
        let all = list(&root, "Chris");
        assert_eq!(all.len(), 8);
        let ids: std::collections::HashSet<_> = all.iter().map(|d| d.id.clone()).collect();
        assert_eq!(ids.len(), 8);
    }

    #[test]
    fn a_ticked_task_is_unticked_and_says_so_when_it_is_gone() {
        let d = item("1", "- [ ] Erst", 1, Some("# S"), false);
        assert_eq!(reopen("# S\n- [x] Erst\n", &d.clone()).unwrap(), "# S\n- [ ] Erst\n");
        assert!(reopen("# S\n", &d).is_err());
    }

    #[test]
    fn the_list_is_per_person_newest_first_and_can_be_cleared() {
        let tmp = TempDir::new().unwrap();
        record(tmp.path(), "Chris", item("1", "- [ ] a", 0, None, false)).unwrap();
        record(tmp.path(), "Chris", item("2", "- [ ] b", 0, None, false)).unwrap();
        record(tmp.path(), "Anna", item("3", "- [ ] c", 0, None, false)).unwrap();
        assert_eq!(list(tmp.path(), "Chris").iter().map(|d| d.id.as_str()).collect::<Vec<_>>(), ["2", "1"]);
        forget(tmp.path(), "Chris", Some("2")).unwrap();
        assert_eq!(list(tmp.path(), "Chris").len(), 1);
        forget(tmp.path(), "Chris", None).unwrap();
        assert!(list(tmp.path(), "Chris").is_empty());
        assert_eq!(list(tmp.path(), "Anna").len(), 1);
    }
}
