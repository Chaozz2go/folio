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

/// The team's settings in the team folder: where and how often the team folder is backed up
/// (the same for everybody), and the last backup.
pub const TEAM_SETTINGS: &str = ".buchapp/team.json";
/// Next to the backups: the state of the shelf at the newest one, when and by whom.
const STATE_FILE: &str = ".stand.json";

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
        || lower == crate::settings::TEAM_PRESET
        || lower.ends_with(".exe")
        || lower.ends_with(".dll")
}
/// Already compressed: storing them as they are is much faster.
const STORED: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "pdf", "epub", "mp3", "m4a", "aac", "ogg", "oga", "opus",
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

/// Files that change without anything being written in the books: locks, presence, the
/// activity log and change feed, the version mark, the team's settings, the bin's clock probe.
const COMES_AND_GOES: &[&str] = &[
    crate::locks::LOCK_DIR,
    ".buchapp/personen",
    ".buchapp/protokoll",
    ".buchapp/aenderungen",
    crate::locks::VERSION_FILE,
    TEAM_SETTINGS,
    ".buchapp/papierkorb/.uhr",
];

/// A book found in a backup.
#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct BackupBook {
    /// Its folder in the backup ("Regal/Buch").
    pub id: String,
    pub title: String,
}

/// The books a backup holds (folders with a buch.json, top level or in a Regal), by title.
pub fn books_in(zip_path: &Path) -> io::Result<Vec<BackupBook>> {
    let mut archive = zip::ZipArchive::new(fs::File::open(zip_path)?).map_err(|_| io::Error::other("Die Datei ist kein ZIP-Archiv."))?;
    let mut books = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(io::Error::other)?;
        let Some(path) = entry.enclosed_name() else { continue };
        let parts: Vec<String> = path.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
        if !(2..=3).contains(&parts.len()) || parts.last().map(String::as_str) != Some("buch.json") || parts[0].starts_with('.') {
            continue;
        }
        let id = parts[..parts.len() - 1].join("/");
        let mut text = String::new();
        let _ = io::Read::read_to_string(&mut entry, &mut text);
        let title = serde_json::from_str::<serde_json::Value>(&text)
            .ok()
            .and_then(|v| v.get("titel").and_then(|t| t.as_str()).map(str::to_string))
            .unwrap_or_else(|| parts[parts.len() - 2].clone());
        books.push(BackupBook { id, title });
    }
    books.sort_by_key(|b| (b.title.to_lowercase(), b.id.clone()));
    Ok(books)
}

/// "01.12.2026 21:44" from a backup's name ("Sicherung 2026-12-01 21-44-05.zip"), else its name.
fn backup_label(zip_path: &Path) -> String {
    let stem = zip_path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let b = stem.as_bytes();
    let digits = |at: usize, r: std::ops::Range<usize>| b.get(at + r.start..at + r.end).is_some_and(|s| s.iter().all(u8::is_ascii_digit));
    let at = (0..b.len().saturating_sub(15)).find(|&i| {
        digits(i, 0..4) && b[i + 4] == b'-' && digits(i, 5..7) && b[i + 7] == b'-' && digits(i, 8..10) && b[i + 10] == b' ' && digits(i, 11..13) && digits(i, 14..16)
    });
    match at {
        Some(i) => format!("{}.{}.{} {}:{}", &stem[i + 8..i + 10], &stem[i + 5..i + 7], &stem[i..i + 4], &stem[i + 11..i + 13], &stem[i + 14..i + 16]),
        None => stem,
    }
}

/// Opens one book of a backup as a copy beside the current one ("Titel (Sicherung 01.12.2026
/// 21:44)", in its Regal if that is there): the rest of the shelf stays as it is. The copy is
/// kept out of the backups (it is one). Returns its id.
pub fn copy_book_out(zip_path: &Path, book_id: &str, root: &Path) -> io::Result<String> {
    let book = books_in(zip_path)?
        .into_iter()
        .find(|b| b.id == book_id)
        .ok_or_else(|| io::Error::other("Dieses Buch ist nicht in der Sicherung."))?;
    let label = backup_label(zip_path);
    let title = format!("{} (Sicherung {label})", book.title);
    let regal = book_id.rsplit_once('/').map(|(r, _)| r).filter(|r| root.join(r).is_dir());
    let base = crate::shelf::names::sanitize_name(&title.replace(':', "-"));
    let mut name = base.clone();
    let mut n = 2;
    let id_of = |name: &str| regal.map_or_else(|| name.to_string(), |r| format!("{r}/{name}"));
    while root.join(id_of(&name)).exists() {
        name = format!("{base} ({n})");
        n += 1;
    }
    let id = id_of(&name);
    let target = root.join(&id);
    let prefix = format!("{book_id}/");
    let mut archive = zip::ZipArchive::new(fs::File::open(zip_path)?).map_err(io::Error::other)?;
    let result = (|| -> io::Result<()> {
        fs::create_dir_all(&target)?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(io::Error::other)?;
            let Some(path) = entry.enclosed_name() else { continue };
            let rel = path.to_string_lossy().replace('\\', "/");
            let Some(inner) = rel.strip_prefix(&prefix) else { continue };
            let out = target.join(inner);
            if entry.is_dir() {
                fs::create_dir_all(&out)?;
                continue;
            }
            if let Some(dir) = out.parent() {
                fs::create_dir_all(dir)?;
            }
            io::copy(&mut entry, &mut fs::File::create(&out)?)?;
        }
        let meta_path = target.join("buch.json");
        let mut meta: serde_json::Map<String, serde_json::Value> = fs::read_to_string(&meta_path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        meta.insert("titel".into(), title.clone().into());
        meta.insert("sicherung".into(), false.into());
        meta.insert("untertitel".into(), format!("Kopie aus der Sicherung vom {label}").into());
        meta.remove("favorit");
        fs::write(&meta_path, serde_json::to_vec_pretty(&meta).map_err(io::Error::other)?)
    })();
    if let Err(e) = result {
        let _ = fs::remove_dir_all(&target);
        return Err(e);
    }
    Ok(id)
}

/// A book its owners took out of the backups (`"sicherung": false` in its buch.json): neither
/// zipped nor part of the fingerprint, and a restore leaves it as it is.
pub fn kept_out(dir: &Path) -> bool {
    fs::read_to_string(dir.join("buch.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .is_some_and(|v| v.get("sicherung") == Some(&serde_json::Value::Bool(false)))
}

/// The books kept out of the backups: (title, bytes).
pub fn not_backed_up(root: &Path) -> Vec<(String, u64)> {
    kept_out_books(root)
        .into_iter()
        .map(|(id, dir)| {
            let title = fs::read_to_string(dir.join("buch.json"))
                .ok()
                .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
                .and_then(|v| v.get("titel").and_then(|t| t.as_str()).map(str::to_string))
                .unwrap_or_else(|| id.rsplit('/').next().unwrap_or(&id).to_string());
            (title, size_of(&dir))
        })
        .collect()
}

/// (relative id, folder) of the books kept out of the backups.
fn kept_out_books(root: &Path) -> Vec<(String, PathBuf)> {
    crate::shelf::regal::book_dirs(root).into_iter().filter(|(_, dir)| kept_out(dir)).collect()
}

fn size_of(dir: &Path) -> u64 {
    let mut total = 0;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in fs::read_dir(&d).into_iter().flatten().flatten() {
            match e.metadata() {
                Ok(m) if m.is_dir() => stack.push(e.path()),
                Ok(m) => total += m.len(),
                Err(_) => {}
            }
        }
    }
    total
}

/// A fingerprint of what a backup would hold (paths, sizes, change times): equal fingerprints
/// mean nothing was written since.
pub fn state_of(root: &Path) -> io::Result<String> {
    // FNV-1a: the same on every computer and every version of Folio.
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    let mut feed = |bytes: &[u8]| {
        for b in bytes {
            hash ^= u64::from(*b);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    };
    let mut stack = vec![root.to_path_buf()];
    let mut files = 0u64;
    while let Some(dir) = stack.pop() {
        let mut entries: Vec<_> = fs::read_dir(&dir)?.collect::<io::Result<Vec<_>>>()?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let path = entry.path();
            let Ok(rel) = path.strip_prefix(root) else { continue };
            let rel = rel.to_string_lossy().replace('\\', "/");
            let name = entry.file_name().to_string_lossy().into_owned();
            if SKIP.contains(&rel.as_str())
                || COMES_AND_GOES.contains(&rel.as_str())
                || rel == WORK
                || (!rel.contains('/') && app_owned(&name))
                || name.ends_with(".buchapp-tmp")
                || name.starts_with("__buchapp_tmp_")
            {
                continue;
            }
            let meta = entry.metadata()?;
            if meta.is_dir() {
                if !kept_out(&path) {
                    stack.push(path);
                }
            } else if meta.is_file() {
                let changed = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_millis());
                feed(rel.as_bytes());
                feed(&[0]);
                feed(&meta.len().to_le_bytes());
                feed(&changed.to_le_bytes());
                files += 1;
            }
        }
    }
    Ok(format!("{hash:016x}-{files}"))
}

/// The newest backup in `dir`: when, by whom and the shelf's state then.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct LastBackup {
    /// `YYYY-MM-DD HH-MM-SS`
    pub at: String,
    pub by: String,
    pub state: String,
}

pub fn last_backup(dir: &Path) -> Option<LastBackup> {
    serde_json::from_slice(&fs::read(dir.join(STATE_FILE)).ok()?).ok()
}

/// What [`due_changed`] did.
#[derive(Debug)]
pub enum Due {
    /// Not yet time (or someone else is at it).
    No,
    /// Time, but nothing was written since the newest backup.
    Unchanged,
    /// A new backup.
    Made(PathBuf),
}

/// Like [`due_in`], but only when something was written since the newest backup; `by`
/// is noted with it. A time slot looked at and found unchanged is not looked at again.
pub fn due_changed(root: &Path, dir: &Path, stamp: &str, schedule: Schedule, by: &str) -> io::Result<Due> {
    let Some(slot) = due_slot(dir, stamp, schedule) else { return Ok(Due::No) };
    let looked = dir.join(format!(".{slot}.geprueft"));
    if looked.exists() {
        return Ok(Due::No);
    }
    let Some(claim) = claim_slot(dir, &slot)? else { return Ok(Due::No) };
    let result = (|| {
        let state = state_of(root)?;
        if last_backup(dir).is_some_and(|l| l.state == state) {
            fs::write(&looked, b"")?;
            return Ok(Due::Unchanged);
        }
        Ok(Due::Made(make(root, dir, stamp, schedule.keep, by, Some(state))?))
    })();
    let _ = fs::remove_file(&claim);
    result
}

/// A backup now (kept like the others), noting when, by whom and the shelf's state.
pub fn make(root: &Path, dir: &Path, stamp: &str, keep: usize, by: &str, state: Option<String>) -> io::Result<PathBuf> {
    let state = match state {
        Some(s) => s,
        None => state_of(root)?,
    };
    let made = create_kept(root, dir, stamp, keep)?;
    let last = LastBackup { at: stamp.to_string(), by: by.to_string(), state };
    fs::write(dir.join(STATE_FILE), serde_json::to_vec_pretty(&last).map_err(io::Error::other)?)?;
    Ok(made)
}

/// The team's backup settings ([`TEAM_SETTINGS`], key "sicherung").
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct TeamBackup {
    /// Where the team's backups go (empty: next to the team folder).
    #[serde(rename = "ordner", default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    #[serde(rename = "alle_stunden", default, skip_serializing_if = "Option::is_none")]
    pub every_hours: Option<u32>,
    #[serde(rename = "behalten", default, skip_serializing_if = "Option::is_none")]
    pub keep: Option<usize>,
}

impl TeamBackup {
    pub fn schedule(&self) -> Schedule {
        let d = Schedule::default();
        Schedule { every_hours: self.every_hours.unwrap_or(d.every_hours), keep: self.keep.unwrap_or(d.keep) }
    }
}

fn team_json(root: &Path) -> serde_json::Map<String, serde_json::Value> {
    fs::read(root.join(TEAM_SETTINGS))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

pub fn load_team(root: &Path) -> TeamBackup {
    team_json(root)
        .get("sicherung")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default()
}

/// Saves the team's backup settings (only the offered values), keeping the rest of the file.
pub fn save_team(root: &Path, team: &TeamBackup) -> io::Result<()> {
    let s = team.schedule();
    if !EVERY_HOURS.contains(&s.every_hours) || !KEEP_CHOICES.contains(&s.keep) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Diese Auswahl gibt es nicht."));
    }
    let mut json = team_json(root);
    json.insert("sicherung".into(), serde_json::to_value(team).map_err(io::Error::other)?);
    let path = root.join(TEAM_SETTINGS);
    fs::create_dir_all(path.parent().unwrap_or(root))?;
    fs::write(path, serde_json::to_vec_pretty(&json).map_err(io::Error::other)?)
}

/// Notes the team's newest backup in [`TEAM_SETTINGS`] (key "letzte_sicherung"), for everybody.
pub fn note_team_backup(root: &Path, last: &LastBackup) -> io::Result<()> {
    let mut json = team_json(root);
    json.insert(
        "letzte_sicherung".into(),
        serde_json::json!({ "zeit": last.at, "von": last.by, "stand": last.state }),
    );
    fs::write(root.join(TEAM_SETTINGS), serde_json::to_vec_pretty(&json).map_err(io::Error::other)?)
}

/// The team's newest backup as noted in [`TEAM_SETTINGS`].
pub fn team_last_backup(root: &Path) -> Option<LastBackup> {
    let v = team_json(root).get("letzte_sicherung")?.clone();
    Some(LastBackup {
        at: v.get("zeit")?.as_str()?.to_string(),
        by: v.get("von")?.as_str().unwrap_or_default().to_string(),
        state: v.get("stand").and_then(|s| s.as_str()).unwrap_or_default().to_string(),
    })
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
    // Books kept out of the backups that an earlier restore could not bring back wait in the
    // work folder, and they are in no backup: nothing may clear it before they are back.
    let left = root.join(WORK).join("alt");
    let waiting = kept_out_books(&left);
    if !waiting.is_empty() {
        let names: Vec<String> = waiting.into_iter().map(|(id, _)| id).collect();
        return Err(refuse(&format!(
            "Im Ordner {} liegen noch nicht gesicherte Bücher von einem früheren Einspielen ({}). Bitte sie zuerst zurück ins Regal holen.",
            left.display(),
            names.join(", ")
        )));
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
    // Books kept out of the backups stay as they are now (the backup has none or an old one).
    let kept: Vec<String> = kept_out_books(root).into_iter().map(|(id, _)| id).collect();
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
    let mut not_back = Vec::new();
    for id in &kept {
        let now = aside.join(id);
        let target = root.join(id);
        let result = (|| -> io::Result<()> {
            if target.exists() {
                let replaced = work.join("ersetzt").join(id);
                fs::create_dir_all(replaced.parent().unwrap_or(&work))?;
                fs::rename(&target, &replaced)?;
            }
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::rename(&now, &target)
        })();
        if let Err(e) = result {
            not_back.push(format!("{id}: {e}"));
        }
    }
    if !not_back.is_empty() {
        // These books are in no backup: their folders stay in the work folder, never deleted.
        return Err(io::Error::other(format!(
            "Die Sicherung ist eingespielt, aber nicht gesicherte Bücher ließen sich nicht zurückholen ({}). Sie liegen unverändert im Ordner {}.",
            not_back.join("; "),
            aside.display()
        )));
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
    let Some(slot) = due_slot(dir, stamp, schedule) else { return Ok(None) };
    let Some(claim) = claim_slot(dir, &slot)? else { return Ok(None) };
    let result = create_kept(root, dir, stamp, schedule.keep).map(Some);
    let _ = fs::remove_file(&claim);
    result
}

/// The time slot a backup is due for (a day, or an hour), or None when it is not time yet.
fn due_slot(dir: &Path, stamp: &str, schedule: Schedule) -> Option<String> {
    if schedule.every_hours == 0 {
        return None;
    }
    let newest = backups(dir).last().and_then(|n| n.strip_prefix(PREFIX).and_then(time_of));
    if schedule.every_hours == 24 {
        let day = stamp.get(..10).unwrap_or(stamp);
        if backups(dir).iter().any(|name| name.starts_with(&format!("{PREFIX}{day}"))) {
            return None;
        }
        return Some(day.to_string());
    }
    let now = time_of(stamp)?;
    if newest.is_some_and(|t| now.signed_duration_since(t) < chrono::Duration::hours(schedule.every_hours as i64)) {
        return None;
    }
    Some(stamp.get(..13).unwrap_or(stamp).to_string())
}

/// On a shared shelf several people run Folio: whoever creates the slot's marker first
/// makes the backup, the others skip it (None). Returns the marker to remove afterwards.
fn claim_slot(dir: &Path, slot: &str) -> io::Result<Option<PathBuf>> {
    fs::create_dir_all(dir)?;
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
    // Old markers of earlier slots go (claims and slots looked at).
    if let Ok(entries) = fs::read_dir(dir) {
        for e in entries.filter_map(|e| e.ok()) {
            let n = e.file_name().to_string_lossy().into_owned();
            if (n.ends_with(".claim") || n.ends_with(".geprueft")) && !n.starts_with(&format!(".{slot}.")) {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    Ok(Some(claim))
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
                if !kept_out(&path) {
                    stack.push(path);
                }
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

    #[test]
    fn the_state_changes_with_the_books_not_with_who_is_around() {
        let (_tmp, root) = shelf();
        let before = state_of(&root).unwrap();
        // Locks, presence, the activity log, the change feed, the version and the team's own
        // settings come and go without anything being written.
        for (rel, text) in [
            (".buchapp/sperren/y.json", "lock"),
            (".buchapp/personen/anna.json", "{}"),
            (".buchapp/protokoll/anna@pc.jsonl", "{}"),
            (".buchapp/aenderungen/1.json", "{}"),
            (".buchapp/version.json", "{}"),
            (TEAM_SETTINGS, "{}"),
            (".buchapp/papierkorb/.uhr", ""),
        ] {
            fs::create_dir_all(root.join(rel).parent().unwrap()).unwrap();
            fs::write(root.join(rel), text).unwrap();
        }
        assert_eq!(state_of(&root).unwrap(), before);
        fs::write(root.join("B/01 K/01 Seite.md"), "Hallo Welt").unwrap();
        assert_ne!(state_of(&root).unwrap(), before);
        let after = state_of(&root).unwrap();
        fs::write(root.join(".buchapp/kommentare/c.json"), "{}").unwrap_or_else(|_| {
            fs::create_dir_all(root.join(".buchapp/kommentare")).unwrap();
            fs::write(root.join(".buchapp/kommentare/c.json"), "{}").unwrap();
        });
        assert_ne!(state_of(&root).unwrap(), after, "comments are content");
    }

    #[test]
    fn a_backup_only_when_something_changed() {
        let (tmp, root) = shelf();
        let dir = tmp.path().join("Sicherungen");
        let daily = Schedule { every_hours: 24, keep: 14 };
        let first = due_changed(&root, &dir, "2026-12-01 09-00-00", daily, "Chris").unwrap();
        assert!(matches!(first, Due::Made(_)), "{first:?}");
        assert_eq!(last_backup(&dir).map(|l| (l.at, l.by)), Some(("2026-12-01 09-00-00".to_string(), "Chris".to_string())));
        // The next day, nothing written: no new backup, and the day counts as looked at.
        assert!(matches!(due_changed(&root, &dir, "2026-12-02 09-00-00", daily, "Anna").unwrap(), Due::Unchanged));
        assert!(matches!(due_changed(&root, &dir, "2026-12-02 09-10-00", daily, "Anna").unwrap(), Due::No));
        assert_eq!(backups(&dir).len(), 1);
        // Something changed: the next day there is one again.
        fs::write(root.join("B/01 K/01 Seite.md"), "neu").unwrap();
        assert!(matches!(due_changed(&root, &dir, "2026-12-03 09-00-00", daily, "Anna").unwrap(), Due::Made(_)));
        assert_eq!(backups(&dir).len(), 2);
        assert_eq!(last_backup(&dir).unwrap().by, "Anna");
    }

    #[test]
    fn the_team_settles_its_backups_in_the_team_folder() {
        let (_tmp, root) = shelf();
        assert_eq!(load_team(&root), TeamBackup::default());
        assert_eq!(load_team(&root).schedule(), Schedule::default());
        let set = TeamBackup { folder: Some("//nas/folio-sicherung".into()), every_hours: Some(4), keep: Some(30) };
        save_team(&root, &set).unwrap();
        assert_eq!(load_team(&root), set);
        assert_eq!(load_team(&root).schedule(), Schedule { every_hours: 4, keep: 30 });
        // Only the offered values.
        let odd = TeamBackup { folder: None, every_hours: Some(5), keep: Some(3) };
        assert!(save_team(&root, &odd).is_err());
    }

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

    fn kept_out_book(root: &Path, rel: &str, text: &str) {
        for (f, t) in [("buch.json", r#"{"titel":"Hefte","sicherung":false}"#), ("2025/01 ct.pdf", text)] {
            let p = root.join(rel).join(f);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, t).unwrap();
        }
    }

    #[test]
    fn lists_the_books_in_a_backup() {
        let tmp = TempDir::new().unwrap();
        let zip = tmp.path().join("2026-12-01 21-44-05.zip");
        zip_of(&zip, &[
            ("Netz/buch.json", r#"{"titel":"Netzwerk"}"#),
            ("Netz/01 K/01 S.md", "x"),
            ("2025/Max/buch.json", r#"{"titel":"Max, Anna","art":"akte"}"#),
            ("2025/Max/01 Akte/01 Antrag.pdf", "pdf"),
            ("Ohne/01 K/01 S.md", "y"),
            (".buchapp/vorlagen/x.md", "t"),
        ]);
        let books = books_in(&zip).unwrap();
        let shown: Vec<_> = books.iter().map(|b| (b.id.as_str(), b.title.as_str())).collect();
        assert_eq!(shown, [("2025/Max", "Max, Anna"), ("Netz", "Netzwerk")]);
    }

    #[test]
    fn opens_one_book_of_a_backup_as_a_copy_next_to_the_current_one() {
        let (tmp, root) = shelf();
        fs::create_dir_all(root.join("2025/Max")).unwrap();
        fs::write(root.join("2025/Max/buch.json"), r#"{"titel":"Max, Anna"}"#).unwrap();
        let zip = tmp.path().join("Sicherung 2026-12-01 21-44-05.zip");
        zip_of(&zip, &[
            ("2025/Max/buch.json", r#"{"titel":"Max, Anna","art":"akte"}"#),
            ("2025/Max/01 Akte/01 Antrag.pdf", "alt"),
            ("2025/Max/bilder/a.png", "png"),
            ("Netz/buch.json", r#"{"titel":"Netzwerk"}"#),
        ]);
        let id = copy_book_out(&zip, "2025/Max", &root).unwrap();
        assert_eq!(id, "2025/Max, Anna (Sicherung 01.12.2026 21-44)");
        assert_eq!(read(&root, &format!("{id}/01 Akte/01 Antrag.pdf")).as_deref(), Some("alt"));
        assert_eq!(read(&root, &format!("{id}/bilder/a.png")).as_deref(), Some("png"));
        let meta: serde_json::Value = serde_json::from_str(&read(&root, &format!("{id}/buch.json")).unwrap()).unwrap();
        assert_eq!(meta["titel"], "Max, Anna (Sicherung 01.12.2026 21:44)");
        assert_eq!(meta["art"], "akte");
        assert_eq!(meta["sicherung"], false);
        // The current book and the rest of the shelf are untouched; nothing else came out.
        assert_eq!(read(&root, "2025/Max/buch.json").as_deref(), Some(r#"{"titel":"Max, Anna"}"#));
        assert!(!root.join("Netz").exists());
        // Once more: a second copy beside it.
        let again = copy_book_out(&zip, "2025/Max", &root).unwrap();
        assert_ne!(again, id);
        assert!(root.join(&again).join("buch.json").is_file());
        // A book that is not in it.
        assert!(copy_book_out(&zip, "Gibt/Es nicht", &root).is_err());
    }

    #[test]
    fn books_kept_out_are_not_in_the_backup() {
        let (_tmp, root) = shelf();
        kept_out_book(&root, "Hefte", "pdf");
        kept_out_book(&root, "Zeitschriften/Hefte", "pdf");
        let zip = create(&root, "2026-12-04 10-00-00").unwrap();
        let names = names_in(&zip);
        assert!(names.contains(&"B/01 K/01 Seite.md".to_string()), "{names:?}");
        assert!(!names.iter().any(|n| n.contains("Hefte")), "{names:?}");
        assert!(kept_out(&root.join("Hefte")));
        assert!(!kept_out(&root.join("B")));
        let list = not_backed_up(&root);
        assert_eq!(list.len(), 2, "{list:?}");
        assert!(list.iter().all(|(t, bytes)| t == "Hefte" && *bytes > 0));
    }

    #[test]
    fn no_restore_while_books_kept_out_wait_in_the_work_folder() {
        let (tmp, root) = shelf();
        let zip = create(&root, "2026-11-30 21-44-05").unwrap();
        // An earlier restore could not bring this book back: it is in no backup.
        kept_out_book(&root.join(WORK).join("alt"), "Hefte", "einzig");
        let dir = tmp.path().join("Bücherregal Sicherungen");
        let err = restore(&root, &zip, &dir, "2026-12-04 09-00-00", &ok).unwrap_err().to_string();
        assert!(err.contains("Hefte"), "{err}");
        assert_eq!(read(&root, &format!("{WORK}/alt/Hefte/2025/01 ct.pdf")).as_deref(), Some("einzig"));
    }

    #[test]
    fn new_issues_in_a_kept_out_book_change_nothing() {
        let (_tmp, root) = shelf();
        kept_out_book(&root, "Hefte", "pdf");
        let before = state_of(&root).unwrap();
        fs::write(root.join("Hefte/2025/02 ct.pdf"), "neu").unwrap();
        assert_eq!(state_of(&root).unwrap(), before);
        fs::write(root.join("B/01 K/01 Seite.md"), "neu").unwrap();
        assert_ne!(state_of(&root).unwrap(), before);
    }

    #[test]
    fn restoring_keeps_the_books_kept_out_as_they_are() {
        let (tmp, root) = shelf();
        // An old backup from before the book was kept out holds an older version of it.
        kept_out_book(&root, "Hefte", "alt");
        fs::write(root.join("Hefte/buch.json"), r#"{"titel":"Hefte"}"#).unwrap();
        let zip = create(&root, "2026-11-30 21-44-05").unwrap();
        assert!(names_in(&zip).contains(&"Hefte/2025/01 ct.pdf".to_string()));
        kept_out_book(&root, "Hefte", "neu");
        kept_out_book(&root, "Regal/Mehr", "mehr");
        fs::write(root.join("Hefte/2025/03 ix.pdf"), "ix").unwrap();
        let dir = tmp.path().join("Bücherregal Sicherungen");
        restore(&root, &zip, &dir, "2026-12-04 09-00-00", &ok).unwrap();
        assert_eq!(read(&root, "Hefte/2025/01 ct.pdf").as_deref(), Some("neu"));
        assert_eq!(read(&root, "Hefte/2025/03 ix.pdf").as_deref(), Some("ix"));
        assert_eq!(read(&root, "Regal/Mehr/2025/01 ct.pdf").as_deref(), Some("mehr"));
        assert_eq!(read(&root, "B/01 K/01 Seite.md").as_deref(), Some("Hallo"));
        assert!(!root.join(WORK).exists());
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
