//! Zip backups of the whole shelf, kept next to the shelf folder.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use zip::CompressionMethod;
use zip::write::SimpleFileOptions;

/// How many backups are kept (newest first); older ones are deleted.
pub const KEEP: usize = 14;
const PREFIX: &str = "Sicherung ";
/// Marks the backup made right before a restore.
const BEFORE: &str = " vor Wiederherstellung";
/// How many of those are kept (apart from the [`KEEP`] regular ones).
pub const BEFORE_KEEP: usize = 5;
/// Where a restore unpacks and sets aside, inside the shelf.
pub const WORK: &str = ".folio-wiederherstellung";

/// Not worth backing up: a cache that is rebuilt from the PDFs.
const SKIP: &[&str] = &[".buchapp/pdftext", crate::locks::LOCK_DIR];

/// The program's own files when the shelf is the portable app's folder itself: the webview's
/// data (held open while Folio runs), the exe, its settings and marker. Neither backed up nor
/// put back; only at the top of the shelf (a chapter may hold an .exe as an attachment).
pub fn app_owned(top_level_name: &str) -> bool {
    let lower = top_level_name.to_ascii_lowercase();
    lower == ".buchapp-webview"
        || lower == crate::settings::PORTABLE_MARKER
        || lower == "settings.json"
        || lower == "build-commit.txt"
        || lower.ends_with(".exe")
        || lower.ends_with(".dll")
}
/// Already compressed: storing them as they are is much faster.
const STORED: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "pdf", "mp3", "m4a", "aac", "ogg", "oga", "opus",
    "flac", "mp4", "webm", "ogv", "mov", "m4v", "zip", "docx", "xlsx", "pptx",
];

/// `<shelf name> Sicherungen`, next to the shelf folder.
pub fn backup_dir(root: &Path) -> io::Result<PathBuf> {
    let name = root
        .file_name()
        .ok_or_else(|| io::Error::other("Das Regal liegt direkt auf einem Laufwerk"))?;
    let parent = root
        .parent()
        .ok_or_else(|| io::Error::other("Das Regal hat keinen übergeordneten Ordner"))?;
    Ok(parent.join(format!("{} Sicherungen", name.to_string_lossy())))
}

/// Zips the shelf into `Sicherung <stamp>.zip` and prunes old backups.
/// `stamp` is the local time as `YYYY-MM-DD HH-MM-SS`.
pub fn create(root: &Path, stamp: &str) -> io::Result<PathBuf> {
    create_in(root, &backup_dir(root)?, stamp)
}

/// Like [`create`], into the folder `dir`.
pub fn create_in(root: &Path, dir: &Path, stamp: &str) -> io::Result<PathBuf> {
    create_kept(root, dir, stamp, KEEP)
}

/// Like [`create_in`], keeping the newest `keep` backups.
pub fn create_kept(root: &Path, dir: &Path, stamp: &str, keep: usize) -> io::Result<PathBuf> {
    let target = create_in_unpruned(root, dir, stamp)?;
    prune(dir, keep.max(1));
    Ok(target)
}

/// How often backups are made on their own, and how many are kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Schedule {
    /// Hours between backups; 0 = none on their own, 24 = once a calendar day.
    pub every_hours: u32,
    pub keep: usize,
}

impl Default for Schedule {
    fn default() -> Self {
        Schedule { every_hours: 24, keep: KEEP }
    }
}

/// The choices offered (hours between backups, backups kept).
pub const EVERY_HOURS: &[u32] = &[0, 1, 4, 12, 24, 168];
pub const KEEP_CHOICES: &[usize] = &[7, 14, 30, 60];

/// `Sicherung 2026-12-03 08-00-00.zip` / a stamp → that time.
fn time_of(stamp: &str) -> Option<chrono::NaiveDateTime> {
    chrono::NaiveDateTime::parse_from_str(stamp.get(..19)?, "%Y-%m-%d %H-%M-%S").ok()
}

fn create_in_unpruned(root: &Path, dir: &Path, stamp: &str) -> io::Result<PathBuf> {
    if inside_each_other(root, dir) {
        return Err(io::Error::other("Backup-Ordner und Regal dürfen nicht ineinander liegen."));
    }
    let dir = dir.to_path_buf();
    fs::create_dir_all(&dir)?;
    let target = dir.join(format!("{PREFIX}{stamp}.zip"));
    let part = dir.join(format!("{PREFIX}{stamp}.zip.part"));
    // Serialize manual, automatic and pre-restore backups in this process.
    static BACKUP_MUTEX: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = BACKUP_MUTEX.lock().map_err(|e| io::Error::other(e.to_string()))?;
    if target.exists() {
        return Err(io::Error::other("Eine Sicherung mit diesem Zeitstempel existiert bereits."));
    }
    let mut result = write_zip(root, &part);
    for _ in 0..2 {
        if result.is_ok() { break; }
        std::thread::sleep(std::time::Duration::from_millis(350));
        result = write_zip(root, &part);
    }
    let result = result.and_then(|()| fs::rename(&part, &target));
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result?;
    Ok(target)
}

/// Puts a backup back: the shelf becomes what the zip holds. First the shelf as it is now is
/// backed up (`Sicherung <stamp> vor Wiederherstellung.zip` in `dir`). The zip is unpacked inside
/// the shelf ([`WORK`], so moving in is a rename on the same drive and nothing lands next to the
/// shelf); `before_swap` may still stop it (someone started editing meanwhile). Then the shelf's
/// contents are swapped; a failure puts them back. The activity log of now is kept.
/// Returns the backup of before.
pub fn restore(
    root: &Path,
    zip_path: &Path,
    dir: &Path,
    stamp: &str,
    before_swap: &dyn Fn() -> io::Result<()>,
) -> io::Result<PathBuf> {
    let refuse = |why: &str| io::Error::other(why.to_string());
    if inside_each_other(root, dir) {
        return Err(refuse(
            "Der Backup-Ordner liegt im Regal (oder das Regal in ihm). Bitte unter Einstellungen → Sicherungen einen Ordner außerhalb des Regals wählen.",
        ));
    }
    let mut archive = zip::ZipArchive::new(fs::File::open(zip_path)?)
        .map_err(|_| refuse("Die Datei ist kein ZIP-Archiv."))?;
    // Only a Folio backup, and nothing that would land outside the shelf.
    let mut folio = false;
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(io::Error::other)?;
        let Some(path) = entry.enclosed_name() else {
            return Err(refuse("Die Sicherung enthält Pfade außerhalb des Regals und wird nicht eingespielt."));
        };
        let name = path.to_string_lossy().to_lowercase();
        folio |= name.ends_with("buch.json") || name.ends_with(".md");
    }
    if !folio {
        return Err(refuse("Das ist keine Folio-Sicherung (keine Bücher darin)."));
    }
    let before = create_in_unpruned(root, dir, &format!("{stamp}{BEFORE}"))?;
    prune_before(dir, BEFORE_KEEP, &[zip_path, &before]);

    let work = root.join(WORK);
    let staged = work.join("neu");
    let aside = work.join("alt");
    let _ = fs::remove_dir_all(&work);
    let mut unpack = || -> io::Result<()> {
        fs::create_dir_all(&staged)?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(io::Error::other)?;
            let Some(rel) = entry.enclosed_name() else { continue };
            let top = rel.components().next().map(|c| c.as_os_str().to_string_lossy().into_owned()).unwrap_or_default();
            if rel.starts_with(WORK) || app_owned(&top) {
                continue;
            }
            let target = staged.join(rel);
            if entry.is_dir() {
                fs::create_dir_all(&target)?;
                continue;
            }
            if let Some(dir) = target.parent() {
                fs::create_dir_all(dir)?;
            }
            io::copy(&mut entry, &mut fs::File::create(&target)?)?;
        }
        Ok(())
    };
    if let Err(e) = unpack().and_then(|()| before_swap()) {
        let _ = fs::remove_dir_all(&work);
        return Err(e);
    }

    // Swap: what is there goes aside, the backup comes in; on a failure all goes back.
    let entries = |d: &Path| -> io::Result<Vec<std::ffi::OsString>> {
        fs::read_dir(d)?
            .filter(|e| {
                e.as_ref().map_or(true, |e| {
                    let n = e.file_name();
                    n != WORK && !app_owned(&n.to_string_lossy())
                })
            })
            .map(|e| e.map(|e| e.file_name()))
            .collect()
    };
    let move_all = |from: &Path, to: &Path, moved: &mut Vec<std::ffi::OsString>| -> io::Result<()> {
        for n in entries(from)? {
            fs::rename(from.join(&n), to.join(&n))?;
            moved.push(n);
        }
        Ok(())
    };
    let back = |from: &Path, to: &Path, moved: &[std::ffi::OsString], failed: &mut Vec<String>| {
        for n in moved {
            if let Err(e) = fs::rename(from.join(n), to.join(n)) {
                failed.push(format!("{}: {e}", n.to_string_lossy()));
            }
        }
    };
    let rolled_back = |e: io::Error, failed: Vec<String>| -> io::Error {
        if failed.is_empty() {
            let _ = fs::remove_dir_all(&work);
            return e;
        }
        io::Error::other(format!(
            "Die Sicherung ließ sich nicht einspielen ({e}), und das Regal ließ sich nicht ganz zurückstellen ({}). \
             Der bisherige Stand liegt im Ordner {} und vollständig in der Sicherung {}.",
            failed.join("; "),
            aside.display(),
            before.display()
        ))
    };
    fs::create_dir_all(&aside)?;
    let mut set_aside = Vec::new();
    if let Err(e) = move_all(root, &aside, &mut set_aside) {
        let mut failed = Vec::new();
        back(&aside, root, &set_aside, &mut failed);
        return Err(rolled_back(e, failed));
    }
    let mut brought = Vec::new();
    if let Err(e) = move_all(&staged, root, &mut brought) {
        let mut failed = Vec::new();
        back(root, &staged, &brought, &mut failed);
        back(&aside, root, &set_aside, &mut failed);
        return Err(rolled_back(e, failed));
    }
    // The activity log goes on: what everyone did up to now stays (also the restore itself).
    let log_now = aside.join(crate::activity::DIR);
    if let Ok(files) = fs::read_dir(&log_now) {
        let log = root.join(crate::activity::DIR);
        let _ = fs::create_dir_all(&log);
        for f in files.flatten() {
            let _ = fs::rename(f.path(), log.join(f.file_name()));
        }
    }
    let _ = fs::remove_dir_all(&work);
    Ok(before)
}

/// Moves everything of the shelf except the program's own files (see [`app_owned`]) into the
/// new subfolder `name` and returns it: for a shelf that was the portable program folder.
/// Only renames on the same drive; a failure puts back what was moved. Refused when the
/// subfolder exists and is not empty.
pub fn move_into_subfolder(root: &Path, name: &str) -> io::Result<PathBuf> {
    let sub = root.join(name);
    if sub.exists() && fs::read_dir(&sub)?.next().is_some() {
        return Err(io::Error::other(format!("Der Ordner {} gibt es schon und er ist nicht leer.", sub.display())));
    }
    fs::create_dir_all(&sub)?;
    let names: Vec<std::ffi::OsString> = fs::read_dir(root)?
        .filter_map(|e| e.ok().map(|e| e.file_name()))
        .filter(|n| {
            let text = n.to_string_lossy();
            text != name && text != WORK && !app_owned(&text)
        })
        .collect();
    let mut moved = Vec::new();
    for n in &names {
        if let Err(e) = fs::rename(root.join(n), sub.join(n)) {
            let mut failed = Vec::new();
            for m in &moved {
                if fs::rename(sub.join(m), root.join(m)).is_err() {
                    failed.push(std::path::Path::new(m).display().to_string());
                }
            }
            if failed.is_empty() {
                let _ = fs::remove_dir(&sub);
            }
            return Err(if failed.is_empty() {
                io::Error::other(format!("„{}“ ließ sich nicht verschieben: {e}. Es ist nichts verändert.", n.to_string_lossy()))
            } else {
                io::Error::other(format!(
                    "„{}“ ließ sich nicht verschieben ({e}), und {} blieben in {}.",
                    n.to_string_lossy(),
                    failed.join(", "),
                    sub.display()
                ))
            });
        }
        moved.push(n.clone());
    }
    Ok(sub)
}

/// One folder lies inside the other (or they are the same). Folders that do not exist yet
/// count by their nearest existing parent.
pub fn inside_each_other(a: &Path, b: &Path) -> bool {
    fn real(p: &Path) -> PathBuf {
        let mut rest = Vec::new();
        let mut cur = p.to_path_buf();
        loop {
            if let Ok(c) = fs::canonicalize(&cur) {
                return rest.iter().rev().fold(c, |acc: PathBuf, n: &std::ffi::OsString| acc.join(n));
            }
            match (cur.file_name().map(|n| n.to_os_string()), cur.parent()) {
                (Some(n), Some(parent)) => {
                    rest.push(n);
                    cur = parent.to_path_buf();
                }
                _ => return p.to_path_buf(),
            }
        }
    }
    let (a, b) = (real(a), real(b));
    a.starts_with(&b) || b.starts_with(&a)
}

/// Makes today's backup unless one exists already. `stamp` as in [`create`].
pub fn daily(root: &Path, stamp: &str) -> io::Result<Option<PathBuf>> {
    daily_in(root, &backup_dir(root)?, stamp)
}

/// Like [`daily`], into the folder `dir`.
pub fn daily_in(root: &Path, dir: &Path, stamp: &str) -> io::Result<Option<PathBuf>> {
    due_in(root, dir, stamp, Schedule::default())
}

/// Makes a backup when the schedule says one is due: for 24 hours once a calendar day, else
/// when the newest is at least `every_hours` old (0: never on its own).
pub fn due_in(root: &Path, dir: &Path, stamp: &str, schedule: Schedule) -> io::Result<Option<PathBuf>> {
    if schedule.every_hours == 0 {
        return Ok(None);
    }
    let dir = dir.to_path_buf();
    let newest = backups(&dir).last().and_then(|n| n.strip_prefix(PREFIX).and_then(time_of));
    let slot = if schedule.every_hours == 24 {
        let day = stamp.get(..10).unwrap_or(stamp);
        if backups(&dir).iter().any(|name| name.starts_with(&format!("{PREFIX}{day}"))) {
            return Ok(None);
        }
        day.to_string()
    } else {
        let (Some(now), newest) = (time_of(stamp), newest) else { return Ok(None) };
        if newest.is_some_and(|t| now.signed_duration_since(t) < chrono::Duration::hours(schedule.every_hours as i64)) {
            return Ok(None);
        }
        stamp.get(..13).unwrap_or(stamp).to_string()
    };
    // On a shared shelf several people run Folio: whoever creates the slot's marker first
    // makes the backup, the others skip it.
    fs::create_dir_all(&dir)?;
    let claim = dir.join(format!(".{slot}.claim"));
    match fs::OpenOptions::new().write(true).create_new(true).open(&claim) {
        Ok(_) => {}
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
            let fresh = fs::metadata(&claim)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|age| age < std::time::Duration::from_secs(3600));
            if fresh {
                return Ok(None);
            }
            // The other program gave up (closed mid-backup): try again.
            let _ = fs::remove_file(&claim);
            match fs::OpenOptions::new().write(true).create_new(true).open(&claim) {
                Ok(_) => {}
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Ok(None),
                Err(e) => return Err(e),
            }
        }
        Err(e) => return Err(e),
    }
    // Old markers of earlier slots go.
    if let Ok(entries) = fs::read_dir(&dir) {
        for e in entries.filter_map(|e| e.ok()) {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.ends_with(".claim") && n != format!(".{slot}.claim") {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    let result = create_kept(root, &dir, stamp, schedule.keep).map(Some);
    let _ = fs::remove_file(&claim);
    result
}

/// How the backups in `dir` look: the newest one's time (Unix ms) and how many there are.
pub fn status(dir: &Path) -> (Option<u64>, usize) {
    let names = backups(dir);
    let newest = names.last().and_then(|n| {
        let modified = fs::metadata(dir.join(n)).and_then(|m| m.modified()).ok()?;
        Some(modified.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64)
    });
    (newest, names.len())
}

/// Backup file names in `dir`, oldest first (the names sort by time).
fn backups(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| n.starts_with(PREFIX) && n.ends_with(".zip") && !n.contains(BEFORE))
                .collect()
        })
        .unwrap_or_default();
    names.sort();
    names
}

fn prune(dir: &Path, keep: usize) {
    let names = backups(dir);
    let extra = names.len().saturating_sub(keep);
    for name in &names[..extra] {
        let _ = fs::remove_file(dir.join(name));
    }
}

/// Keeps the newest `keep` backups made before a restore, and never those in `spare`.
fn prune_before(dir: &Path, keep: usize, spare: &[&Path]) {
    let mut names: Vec<String> = fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| n.starts_with(PREFIX) && n.ends_with(&format!("{BEFORE}.zip")))
                .collect()
        })
        .unwrap_or_default();
    names.sort();
    let extra = names.len().saturating_sub(keep);
    for name in &names[..extra] {
        let path = dir.join(name);
        if !spare.iter().any(|s| inside_each_other(s, &path) && s.file_name() == path.file_name()) {
            let _ = fs::remove_file(path);
        }
    }
}

fn open_for_backup(path: &Path) -> io::Result<fs::File> {
    for attempt in 0..5 {
        match fs::File::open(path) {
            Ok(file) => return Ok(file),
            Err(e) if attempt < 4 && matches!(e.raw_os_error(), Some(32 | 33)) => {
                std::thread::sleep(std::time::Duration::from_millis(250));
            }
            Err(e) => return Err(io::Error::new(e.kind(), format!("{}: {e}", path.display()))),
        }
    }
    unreachable!()
}

fn write_zip(root: &Path, out: &Path) -> io::Result<()> {
    let mut zip = zip::ZipWriter::new(fs::File::create(out)?);
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let mut entries: Vec<_> = fs::read_dir(&dir)?.collect::<io::Result<Vec<_>>>()?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let path = entry.path();
            let Ok(rel) = path.strip_prefix(root) else { continue };
            let rel = rel.to_string_lossy().replace('\\', "/");
            let name = entry.file_name().to_string_lossy().into_owned();
            if SKIP.contains(&rel.as_str())
                || rel == WORK
                || (!rel.contains('/') && app_owned(&name))
                || name.ends_with(".buchapp-tmp")
                || name.starts_with("__buchapp_tmp_")
            {
                continue;
            }
            let kind = entry.file_type()?;
            if kind.is_dir() {
                stack.push(path);
            } else if kind.is_file() {
                let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
                let method = if ext.is_some_and(|e| STORED.contains(&e.as_str())) {
                    CompressionMethod::Stored
                } else {
                    CompressionMethod::Deflated
                };
                let options = SimpleFileOptions::default()
                    .compression_method(method)
                    .large_file(entry.metadata()?.len() >= u32::MAX as u64);
                zip.start_file(rel, options).map_err(io::Error::other)?;
                // Retry the read before writing anything into the archive. A failed
                // read must never leave a partially successful backup.
                let mut source = open_for_backup(&path)?;
                io::copy(&mut source, &mut zip).map_err(|e| {
                    io::Error::new(e.kind(), format!("{}: {e}", path.display()))
                })?;
            }
        }
    }
    zip.finish().map_err(io::Error::other)?.flush()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn shelf() -> (TempDir, PathBuf) {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path().join("Bücherregal");
        for (rel, text) in [
            ("B/buch.json", "{}"),
            ("B/01 K/01 Seite.md", "Hallo"),
            ("B/bilder/a.png", "png"),
            (".buchapp/pdftext/x.txt", "cache"),
            (".buchapp/sperren/test.json", "lock"),
            (".buchapp/verlauf/B/01 K/01 Seite.md/1.md", "alt"),
            ("B/01 K/02 x.md.buchapp-tmp", "halb"),
        ] {
            let p = root.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        (tmp, root)
    }

    fn names_in(zip: &Path) -> Vec<String> {
        let mut a = zip::ZipArchive::new(fs::File::open(zip).unwrap()).unwrap();
        let mut n: Vec<String> = (0..a.len())
            .map(|i| a.by_index(i).unwrap().name().unwrap().to_string())
            .collect();
        n.sort();
        n
    }

    fn read(root: &Path, rel: &str) -> Option<String> {
        fs::read_to_string(root.join(rel)).ok()
    }

    fn zip_of(path: &Path, files: &[(&str, &str)]) {
        let mut w = zip::ZipWriter::new(fs::File::create(path).unwrap());
        for (name, text) in files {
            w.start_file(*name, SimpleFileOptions::default()).unwrap();
            w.write_all(text.as_bytes()).unwrap();
        }
        w.finish().unwrap();
    }

    #[test]
    fn restores_the_shelf_and_keeps_what_was_there_before() {
        let (tmp, root) = shelf();
        let zip = create(&root, "2026-11-30 21-44-05").unwrap();
        fs::write(root.join("B/01 K/01 Seite.md"), "geändert").unwrap();
        fs::remove_file(root.join("B/bilder/a.png")).unwrap();
        fs::create_dir_all(root.join("C")).unwrap();
        fs::write(root.join("C/buch.json"), "{}").unwrap();
        let dir = tmp.path().join("Bücherregal Sicherungen");
        let before = restore(&root, &zip, &dir, "2026-12-03 09-00-00", &ok).unwrap();
        assert_eq!(read(&root, "B/01 K/01 Seite.md").as_deref(), Some("Hallo"));
        assert_eq!(read(&root, "B/bilder/a.png").as_deref(), Some("png"));
        assert!(!root.join("C").exists());
        // what was there before is a backup of its own
        assert!(names_in(&before).contains(&"C/buch.json".to_string()));
        assert!(before.file_name().unwrap().to_string_lossy().contains("vor Wiederherstellung"));
        // nothing left over next to the shelf
        let around: Vec<String> = fs::read_dir(tmp.path()).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert_eq!(around.len(), 2, "{around:?}");
    }

    fn ok() -> io::Result<()> {
        Ok(())
    }

    #[test]
    fn leaves_the_program_out_when_the_shelf_is_the_portable_folder() {
        let (tmp, root) = shelf();
        for (rel, text) in [
            (".buchapp-webview/EBWebView/Default/shared_proto_db/LOCK", "gesperrt"),
            ("Folio.exe", "programm"),
            ("portable.txt", ""),
            ("settings.json", "{}"),
            ("build-commit.txt", "abc"),
        ] {
            let p = root.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        let zip = create(&root, "2026-12-03 15-30-00").unwrap();
        let names = names_in(&zip);
        assert!(names.iter().all(|n| !n.starts_with(".buchapp-webview") && n != "Folio.exe" && n != "portable.txt" && n != "settings.json" && n != "build-commit.txt"), "{names:?}");
        assert!(names.contains(&"B/01 K/01 Seite.md".to_string()));
        // a chapter may still hold an .exe as an attachment
        fs::write(root.join("B/01 K/setup.exe"), "anhang").unwrap();
        let zip = create(&root, "2026-12-03 15-31-00").unwrap();
        assert!(names_in(&zip).contains(&"B/01 K/setup.exe".to_string()));
        // putting it back neither moves nor replaces the program's files
        let odd = tmp.path().join("alt.zip");
        zip_of(&odd, &[("B/buch.json", "{}"), ("Folio.exe", "alte exe"), ("settings.json", "{\"alt\":1}")]);
        let dir = backup_dir(&root).unwrap();
        restore(&root, &odd, &dir, "2026-12-03 15-32-00", &ok).unwrap();
        assert_eq!(fs::read_to_string(root.join("Folio.exe")).unwrap(), "programm");
        assert_eq!(fs::read_to_string(root.join("settings.json")).unwrap(), "{}");
        assert!(root.join(".buchapp-webview/EBWebView/Default/shared_proto_db/LOCK").exists());
        assert!(root.join("portable.txt").exists());
        assert!(root.join("B/buch.json").exists());
    }

    #[test]
    fn moves_the_books_out_of_the_program_folder_into_a_subfolder() {
        let (_tmp, root) = shelf();
        for (rel, text) in [(".buchapp-webview/LOCK", "x"), ("Folio.exe", "p"), ("portable.txt", ""), ("settings.json", "{}")] {
            let p = root.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        fs::create_dir_all(root.join(".buchapp/verlauf")).unwrap();
        fs::write(root.join(".buchapp/verlauf/x"), "v").unwrap();
        let sub = move_into_subfolder(&root, "Bücherregal").unwrap();
        assert_eq!(sub, root.join("Bücherregal"));
        assert_eq!(fs::read_to_string(sub.join("B/01 K/01 Seite.md")).unwrap(), "Hallo");
        assert!(sub.join(".buchapp/verlauf/x").exists(), "history moves along");
        assert!(!root.join("B").exists());
        // the program stays where it is
        for rel in [".buchapp-webview/LOCK", "Folio.exe", "portable.txt", "settings.json"] {
            assert!(root.join(rel).exists(), "{rel}");
        }
        // a second time: the subfolder exists and is not empty, nothing happens
        fs::create_dir_all(root.join("C")).unwrap();
        assert!(move_into_subfolder(&root, "Bücherregal").is_err());
        assert!(root.join("C").exists());
    }

    #[test]
    fn refuses_a_backup_folder_inside_the_shelf_or_around_it() {
        let (tmp, root) = shelf();
        let zip = create(&root, "2026-11-30 21-44-05").unwrap();
        for dir in [root.join("Sicherungen"), tmp.path().to_path_buf()] {
            let err = restore(&root, &zip, &dir, "2026-12-03 09-00-00", &ok).unwrap_err();
            assert!(err.to_string().contains("Backup-Ordner"), "{err}");
        }
        assert!(!root.join("Sicherungen").exists());
        assert!(inside_each_other(&root, &root.join("x/y")));
        assert!(!inside_each_other(&root, &tmp.path().join("Bücherregal Sicherungen")));
    }

    #[test]
    fn restoring_keeps_every_backup_and_counts_the_safety_zip_apart() {
        let (tmp, root) = shelf();
        for day in 1..=14 {
            create(&root, &format!("2026-11-{day:02} 10-00-00")).unwrap();
        }
        let dir = backup_dir(&root).unwrap();
        let oldest = dir.join("Sicherung 2026-11-01 10-00-00.zip");
        let before = restore(&root, &oldest, &dir, "2026-12-03 09-00-00", &ok).unwrap();
        assert!(oldest.exists(), "the restored zip stays");
        assert!(before.exists());
        assert_eq!(backups(&dir).len(), KEEP, "the safety zip does not push a backup out");
        assert_eq!(status(&dir).1, KEEP);
        // the restored state still gets today's backup
        assert!(daily_in(&root, &dir, "2026-12-03 10-00-00").unwrap().is_some());
        // restoring a safety zip keeps it, too, and only a few safety zips stay
        for n in 0..BEFORE_KEEP + 2 {
            restore(&root, &before, &dir, &format!("2026-12-04 09-00-{n:02}"), &ok).unwrap();
        }
        assert!(before.exists());
        let safety = fs::read_dir(&dir).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().contains(BEFORE)).count();
        assert!(safety <= BEFORE_KEEP + 1, "{safety}");
        drop(tmp);
    }

    #[test]
    fn stages_inside_the_shelf_and_stops_when_told_to_before_the_swap() {
        let (tmp, root) = shelf();
        let zip = create(&root, "2026-11-30 21-44-05").unwrap();
        fs::write(root.join("B/01 K/01 Seite.md"), "geändert").unwrap();
        let dir = backup_dir(&root).unwrap();
        let seen = std::cell::Cell::new(false);
        let check = || {
            seen.set(root.join(WORK).join("neu/B/buch.json").exists());
            let around = fs::read_dir(tmp.path()).unwrap().count();
            assert_eq!(around, 2, "nothing next to the shelf");
            Err(io::Error::other("Max bearbeitet gerade etwas"))
        };
        let err = restore(&root, &zip, &dir, "2026-12-03 09-00-00", &check).unwrap_err();
        assert!(seen.get(), "unpacked inside the shelf");
        assert!(err.to_string().contains("Max"));
        assert_eq!(read(&root, "B/01 K/01 Seite.md").as_deref(), Some("geändert"));
        assert!(!root.join(WORK).exists());
    }

    #[test]
    fn keeps_the_activity_log_of_now() {
        let (tmp, root) = shelf();
        fs::create_dir_all(root.join(".buchapp/protokoll")).unwrap();
        fs::write(root.join(".buchapp/protokoll/anna@pc.jsonl"), "alt\n").unwrap();
        let zip = create(&root, "2026-11-30 21-44-05").unwrap();
        fs::write(root.join(".buchapp/protokoll/anna@pc.jsonl"), "alt\nneu\n").unwrap();
        fs::write(root.join(".buchapp/protokoll/max@pc.jsonl"), "max\n").unwrap();
        let dir = backup_dir(&root).unwrap();
        restore(&root, &zip, &dir, "2026-12-03 09-00-00", &ok).unwrap();
        assert_eq!(read(&root, ".buchapp/protokoll/anna@pc.jsonl").as_deref(), Some("alt\nneu\n"));
        assert_eq!(read(&root, ".buchapp/protokoll/max@pc.jsonl").as_deref(), Some("max\n"));
        drop(tmp);
    }

    #[test]
    fn a_zip_holding_the_work_folder_does_not_break_the_swap() {
        let (tmp, root) = shelf();
        let odd = tmp.path().join("odd.zip");
        zip_of(&odd, &[("B/buch.json", "{}"), (".folio-wiederherstellung/x.md", "x")]);
        let dir = backup_dir(&root).unwrap();
        restore(&root, &odd, &dir, "2026-12-03 09-00-00", &ok).unwrap();
        assert!(root.join("B/buch.json").exists());
        assert!(!root.join(WORK).exists());
    }

    #[test]
    fn refuses_a_zip_that_is_no_folio_backup_and_changes_nothing() {
        let (tmp, root) = shelf();
        let other = tmp.path().join("fremd.zip");
        zip_of(&other, &[("readme.txt", "hallo")]);
        let dir = tmp.path().join("Bücherregal Sicherungen");
        assert!(restore(&root, &other, &dir, "2026-12-03 09-00-00", &ok).is_err());
        assert_eq!(read(&root, "B/01 K/01 Seite.md").as_deref(), Some("Hallo"));
        let garbage = tmp.path().join("kaputt.zip");
        fs::write(&garbage, "kein zip").unwrap();
        assert!(restore(&root, &garbage, &dir, "2026-12-03 09-00-00", &ok).is_err());
        assert!(!dir.exists(), "no backup made for a refused zip");
    }

    #[test]
    fn refuses_paths_outside_the_shelf() {
        let (tmp, root) = shelf();
        let evil = tmp.path().join("evil.zip");
        zip_of(&evil, &[("B/buch.json", "{}"), ("../draußen.md", "x")]);
        let dir = tmp.path().join("Bücherregal Sicherungen");
        assert!(restore(&root, &evil, &dir, "2026-12-03 09-00-00", &ok).is_err());
        assert!(!tmp.path().join("draußen.md").exists());
        assert_eq!(read(&root, "B/01 K/01 Seite.md").as_deref(), Some("Hallo"));
    }

    #[test]
    fn zips_the_shelf_next_to_it_without_caches() {
        let (tmp, root) = shelf();
        let zip = create(&root, "2026-11-30 21-44-05").unwrap();
        assert_eq!(
            zip,
            tmp.path().join("Bücherregal Sicherungen/Sicherung 2026-11-30 21-44-05.zip")
        );
        assert_eq!(
            names_in(&zip),
            [
                ".buchapp/verlauf/B/01 K/01 Seite.md/1.md",
                "B/01 K/01 Seite.md",
                "B/bilder/a.png",
                "B/buch.json"
            ]
        );
        let mut a = zip::ZipArchive::new(fs::File::open(&zip).unwrap()).unwrap();
        let mut text = String::new();
        io::Read::read_to_string(&mut a.by_name("B/01 K/01 Seite.md").unwrap(), &mut text).unwrap();
        assert_eq!(text, "Hallo");
        assert!(!zip.with_extension("zip.part").exists());
    }

    #[test]
    fn backs_up_as_often_as_set_and_keeps_as_many() {
        let (_tmp, root) = shelf();
        let dir = backup_dir(&root).unwrap();
        let hourly = Schedule { every_hours: 1, keep: 3 };
        assert!(due_in(&root, &dir, "2026-12-03 08-00-00", hourly).unwrap().is_some());
        assert!(due_in(&root, &dir, "2026-12-03 08-59-00", hourly).unwrap().is_none(), "not yet an hour");
        assert!(due_in(&root, &dir, "2026-12-03 09-00-00", hourly).unwrap().is_some());
        for h in 10..=14 {
            assert!(due_in(&root, &dir, &format!("2026-12-03 {h}-00-00"), hourly).unwrap().is_some());
        }
        let left = backups(&dir);
        assert_eq!(left.len(), 3, "keeps 3");
        assert_eq!(left[2], "Sicherung 2026-12-03 14-00-00.zip");
        // across midnight: elapsed time counts, not the date
        let four = Schedule { every_hours: 4, keep: 14 };
        assert!(due_in(&root, &dir, "2026-12-03 17-59-00", four).unwrap().is_none());
        assert!(due_in(&root, &dir, "2026-12-03 18-00-00", four).unwrap().is_some());
        let weekly = Schedule { every_hours: 168, keep: 14 };
        assert!(due_in(&root, &dir, "2026-12-09 18-00-00", weekly).unwrap().is_none());
        assert!(due_in(&root, &dir, "2026-12-10 18-00-00", weekly).unwrap().is_some());
        // off: never on its own
        let off = Schedule { every_hours: 0, keep: 14 };
        assert!(due_in(&root, &dir, "2027-01-01 08-00-00", off).unwrap().is_none());
        // daily stays "once a calendar day"
        let daily = Schedule::default();
        assert_eq!(daily, Schedule { every_hours: 24, keep: KEEP });
        assert!(due_in(&root, &dir, "2026-12-11 07-00-00", daily).unwrap().is_some());
        assert!(due_in(&root, &dir, "2026-12-11 23-00-00", daily).unwrap().is_none());
        // a backup made by hand keeps the chosen number, too
        create_kept(&root, &dir, "2026-12-11 23-30-00", 2).unwrap();
        assert_eq!(backups(&dir).len(), 2);
    }

    #[test]
    fn daily_only_once_per_day() {
        let (_tmp, root) = shelf();
        assert!(daily(&root, "2026-11-30 08-00-00").unwrap().is_some());
        assert!(daily(&root, "2026-11-30 18-00-00").unwrap().is_none());
        assert!(daily(&root, "2026-12-01 08-00-00").unwrap().is_some());
    }

    #[test]
    fn keeps_the_newest_fourteen() {
        let (_tmp, root) = shelf();
        for day in 1..=16 {
            create(&root, &format!("2026-11-{day:02} 10-00-00")).unwrap();
        }
        let left = backups(&backup_dir(&root).unwrap());
        assert_eq!(left.len(), KEEP);
        assert_eq!(left[0], "Sicherung 2026-11-03 10-00-00.zip");
        assert_eq!(left[13], "Sicherung 2026-11-16 10-00-00.zip");
    }

    #[test]
    fn backs_up_into_a_chosen_folder_and_reports_the_newest() {
        let (tmp, root) = shelf();
        let dir = tmp.path().join("USB/Folio");
        assert_eq!(status(&dir), (None, 0));
        assert!(daily_in(&root, &dir, "2026-11-30 08-00-00").unwrap().is_some());
        assert!(daily_in(&root, &dir, "2026-11-30 09-00-00").unwrap().is_none());
        let (newest, count) = status(&dir);
        assert_eq!(count, 1);
        assert!(newest.is_some());
        assert!(!backup_dir(&root).unwrap().exists());
    }
}
