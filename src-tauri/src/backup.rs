//! Zip backups of the whole shelf, kept next to the shelf folder.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use zip::CompressionMethod;
use zip::write::SimpleFileOptions;

/// How many backups are kept (newest first); older ones are deleted.
pub const KEEP: usize = 14;
const PREFIX: &str = "Sicherung ";
/// Not worth backing up: a cache that is rebuilt from the PDFs.
const SKIP: &[&str] = &[".buchapp/pdftext"];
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
    let dir = dir.to_path_buf();
    fs::create_dir_all(&dir)?;
    let target = dir.join(format!("{PREFIX}{stamp}.zip"));
    let part = dir.join(format!("{PREFIX}{stamp}.zip.part"));
    let result = write_zip(root, &part).and_then(|()| fs::rename(&part, &target));
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result?;
    prune(&dir, KEEP);
    Ok(target)
}

/// Puts a backup back: the shelf becomes what the zip holds. First the shelf as it is now is
/// backed up (`Sicherung <stamp> vor Wiederherstellung.zip` in `dir`). The zip is unpacked next
/// to the shelf and only then swapped in, so a failure leaves the shelf as it was.
/// Returns the backup of before.
pub fn restore(root: &Path, zip_path: &Path, dir: &Path, stamp: &str) -> io::Result<PathBuf> {
    let refuse = |why: &str| io::Error::other(why.to_string());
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
    let parent = root.parent().ok_or_else(|| refuse("Das Regal hat keinen übergeordneten Ordner."))?;
    let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let before = create_in(root, dir, &format!("{stamp} vor Wiederherstellung"))?;

    // Unpack next to the shelf (same drive: moving in is a rename).
    let staged = parent.join(format!(".{name}.wiederherstellung-{stamp}"));
    let mut unpack = || -> io::Result<()> {
        fs::create_dir_all(&staged)?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(io::Error::other)?;
            let Some(rel) = entry.enclosed_name() else { continue };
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
    if let Err(e) = unpack() {
        let _ = fs::remove_dir_all(&staged);
        return Err(e);
    }

    // Swap: what is there goes aside, the backup comes in; on a failure all goes back.
    let aside = parent.join(format!(".{name}.alt-{stamp}"));
    let entries = |d: &Path| -> io::Result<Vec<std::ffi::OsString>> {
        fs::read_dir(d)?.map(|e| e.map(|e| e.file_name())).collect()
    };
    let move_all = |from: &Path, to: &Path, moved: &mut Vec<std::ffi::OsString>| -> io::Result<()> {
        for n in entries(from)? {
            fs::rename(from.join(&n), to.join(&n))?;
            moved.push(n);
        }
        Ok(())
    };
    let back = |from: &Path, to: &Path, moved: &[std::ffi::OsString]| {
        for n in moved {
            let _ = fs::rename(from.join(n), to.join(n));
        }
    };
    fs::create_dir_all(&aside)?;
    let mut set_aside = Vec::new();
    if let Err(e) = move_all(root, &aside, &mut set_aside) {
        back(&aside, root, &set_aside);
        let _ = fs::remove_dir_all(&staged);
        let _ = fs::remove_dir(&aside);
        return Err(e);
    }
    let mut brought = Vec::new();
    if let Err(e) = move_all(&staged, root, &mut brought) {
        back(root, &staged, &brought);
        back(&aside, root, &set_aside);
        let _ = fs::remove_dir_all(&staged);
        let _ = fs::remove_dir(&aside);
        return Err(e);
    }
    let _ = fs::remove_dir_all(&staged);
    let _ = fs::remove_dir_all(&aside);
    Ok(before)
}

/// Makes today's backup unless one exists already. `stamp` as in [`create`].
pub fn daily(root: &Path, stamp: &str) -> io::Result<Option<PathBuf>> {
    daily_in(root, &backup_dir(root)?, stamp)
}

/// Like [`daily`], into the folder `dir`.
pub fn daily_in(root: &Path, dir: &Path, stamp: &str) -> io::Result<Option<PathBuf>> {
    let day = stamp.get(..10).unwrap_or(stamp);
    let dir = dir.to_path_buf();
    let done_today = backups(&dir)
        .iter()
        .any(|name| name.starts_with(&format!("{PREFIX}{day}")));
    if done_today {
        return Ok(None);
    }
    // On a shared shelf several people start Folio in the morning: whoever creates
    // the day's marker first makes the backup, the others skip it.
    fs::create_dir_all(&dir)?;
    let claim = dir.join(format!(".{day}.claim"));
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
            let _ = fs::OpenOptions::new().write(true).create_new(true).open(&claim);
        }
        Err(e) => return Err(e),
    }
    // Old markers of earlier days go.
    if let Ok(entries) = fs::read_dir(&dir) {
        for e in entries.filter_map(|e| e.ok()) {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.ends_with(".claim") && n != format!(".{day}.claim") {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    create_in(root, &dir, stamp).map(Some)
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
                .filter(|n| n.starts_with(PREFIX) && n.ends_with(".zip"))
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

fn write_zip(root: &Path, out: &Path) -> io::Result<()> {
    let mut zip = zip::ZipWriter::new(fs::File::create(out)?);
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let mut entries: Vec<_> = fs::read_dir(&dir)?.filter_map(|e| e.ok()).collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let path = entry.path();
            let Ok(rel) = path.strip_prefix(root) else { continue };
            let rel = rel.to_string_lossy().replace('\\', "/");
            let name = entry.file_name().to_string_lossy().into_owned();
            if SKIP.contains(&rel.as_str())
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
                io::copy(&mut fs::File::open(&path)?, &mut zip)?;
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
        let before = restore(&root, &zip, &dir, "2026-12-03 09-00-00").unwrap();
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

    #[test]
    fn refuses_a_zip_that_is_no_folio_backup_and_changes_nothing() {
        let (tmp, root) = shelf();
        let other = tmp.path().join("fremd.zip");
        zip_of(&other, &[("readme.txt", "hallo")]);
        let dir = tmp.path().join("Bücherregal Sicherungen");
        assert!(restore(&root, &other, &dir, "2026-12-03 09-00-00").is_err());
        assert_eq!(read(&root, "B/01 K/01 Seite.md").as_deref(), Some("Hallo"));
        let garbage = tmp.path().join("kaputt.zip");
        fs::write(&garbage, "kein zip").unwrap();
        assert!(restore(&root, &garbage, &dir, "2026-12-03 09-00-00").is_err());
        assert!(!dir.exists(), "no backup made for a refused zip");
    }

    #[test]
    fn refuses_paths_outside_the_shelf() {
        let (tmp, root) = shelf();
        let evil = tmp.path().join("evil.zip");
        zip_of(&evil, &[("B/buch.json", "{}"), ("../draußen.md", "x")]);
        let dir = tmp.path().join("Bücherregal Sicherungen");
        assert!(restore(&root, &evil, &dir, "2026-12-03 09-00-00").is_err());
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
