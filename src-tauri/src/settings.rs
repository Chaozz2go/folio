//! App settings, stored as `settings.json` in the app config directory — or, in
//! portable mode (a `portable.txt` next to the exe), next to the exe itself.

use crate::shelf::ShelfError;
use crate::shelf::fsutil::atomic_write;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Default, Debug, PartialEq, Clone)]
pub struct Settings {
    /// The own (private) shelf.
    pub shelf_path: Option<PathBuf>,
    /// The name others see on locks and timeline entries (default: the login name).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_name: Option<String>,
    /// The shared shelf for the team, usually on a network drive.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub team_path: Option<PathBuf>,
    /// The area open last: "team" or private (anything else).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<String>,
    /// Where the own shelf's backups go (default: next to the shelf).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backup_path: Option<PathBuf>,
    /// Hours between automatic backups (0 = none; default 24 = once a day).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backup_every_hours: Option<u32>,
    /// How many backups are kept (default 14).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backup_keep: Option<usize>,
    /// The setup assistant: "fertig" (gone through) or "aus" (not wanted at the start).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub setup: Option<String>,
    /// Closing keeps Folio running in the notification area (on unless switched off).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tray: Option<bool>,
    /// The note "Folio läuft im Infobereich weiter" was shown once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tray_told: Option<bool>,
}

/// The private shelf or the shared one of the team.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Area {
    Privat,
    Team,
}

impl Area {
    pub fn parse(s: Option<&str>) -> Area {
        if s == Some("team") { Area::Team } else { Area::Privat }
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Area::Privat => "privat",
            Area::Team => "team",
        }
    }
}

/// The login name of the user, as a default for `user_name`.
pub fn login_name() -> String {
    std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unbekannt".to_string())
}

/// The name to show for this user.
pub fn user_name(dir: &Path) -> String {
    load(dir)
        .user_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(login_name)
}

/// Changes the settings file: reads it, applies `f`, writes it back.
pub fn update(dir: &Path, f: impl FnOnce(&mut Settings)) -> io::Result<()> {
    let mut s = load(dir);
    f(&mut s);
    save(dir, &s)
}

fn file(dir: &Path) -> PathBuf {
    dir.join("settings.json")
}

/// Missing or unreadable settings fall back to the default.
pub fn load(dir: &Path) -> Settings {
    fs::read_to_string(file(dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save(dir: &Path, settings: &Settings) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let json = serde_json::to_string_pretty(settings).map_err(io::Error::other)?;
    atomic_write(&file(dir), json.as_bytes()).map_err(|e| match e {
        ShelfError::Io(e) => e,
        other => io::Error::other(other.to_string()),
    })
}

/// A file with this name next to the exe switches the app to portable mode.
pub const PORTABLE_MARKER: &str = "portable.txt";

/// Name of the shelf folder a portable app creates next to itself.
pub const PORTABLE_SHELF: &str = "Bücherregal";
/// A file next to the program naming the team folder (first line that is no `#` comment):
/// whoever hands Folio on puts it there, and the setup assistant takes the folder over.
pub const TEAM_PRESET: &str = "team.txt";

/// The team folder named in [`TEAM_PRESET`] in `program_dir`.
pub fn preset_team(program_dir: &Path) -> Option<PathBuf> {
    let text = fs::read_to_string(program_dir.join(TEAM_PRESET)).ok()?;
    text.lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with('#'))
        .map(PathBuf::from)
        // A share (\\server\…) or a full path; a relative one would depend on where Folio was started.
        .filter(|p| p.is_absolute() || p.to_string_lossy().starts_with("\\\\") || p.to_string_lossy().starts_with("//"))
}

/// Where settings live, and whether paths inside are stored relative to it.
#[derive(Debug, Clone, PartialEq)]
pub struct Location {
    pub dir: PathBuf,
    pub portable: bool,
}

/// The file the user started: on Linux an AppImage runs from a temporary mount,
/// so the AppImage file itself (`$APPIMAGE`) is what sits in the user's folder.
pub fn program_file(exe: PathBuf, appimage: Option<std::ffi::OsString>) -> PathBuf {
    match appimage.map(PathBuf::from) {
        Some(p) if p.is_absolute() && p.is_file() => p,
        _ => exe,
    }
}

/// The exe's folder when it carries the portable marker.
pub fn portable_dir(exe: &Path) -> Option<PathBuf> {
    let dir = exe.parent()?;
    dir.join(PORTABLE_MARKER).is_file().then(|| dir.to_path_buf())
}

/// The shelf folder from the settings; relative entries resolve against the settings folder.
pub fn load_shelf(loc: &Location) -> Option<PathBuf> {
    let p = load(&loc.dir).shelf_path?;
    Some(if p.is_relative() { loc.dir.join(p) } else { p })
}

/// Saves the shelf folder. A portable app stores it relative when it lies inside its own
/// folder, so the whole folder keeps working after moving it (or on another drive letter).
pub fn save_shelf(loc: &Location, shelf: &Path) -> io::Result<()> {
    let stored = match shelf.strip_prefix(&loc.dir) {
        Ok(rel) if loc.portable && !rel.as_os_str().is_empty() => rel.to_path_buf(),
        _ => shelf.to_path_buf(),
    };
    update(&loc.dir, |s| s.shelf_path = Some(stored))
}

/// The own backup folder from the settings; relative entries resolve like the shelf's.
pub fn load_backup(loc: &Location) -> Option<PathBuf> {
    let p = load(&loc.dir).backup_path?;
    Some(if p.is_relative() { loc.dir.join(p) } else { p })
}

/// Saves (or with `None` forgets) the own backup folder, relative in a portable app
/// when it lies inside the app's folder.
pub fn save_backup(loc: &Location, dir: Option<&Path>) -> io::Result<()> {
    let stored = dir.map(|d| match d.strip_prefix(&loc.dir) {
        Ok(rel) if loc.portable && !rel.as_os_str().is_empty() => rel.to_path_buf(),
        _ => d.to_path_buf(),
    });
    update(&loc.dir, |s| s.backup_path = stored)
}

/// Whether the setup assistant opens at the start: until it was gone through or turned off.
/// `had_shelf`: a shelf was chosen before (an installation from before the assistant opened
/// by itself) – then it counts as set up.
pub fn setup_wanted(dir: &Path, had_shelf: bool) -> bool {
    let s = load(dir);
    if s.setup.is_some() {
        return false;
    }
    if had_shelf {
        let _ = update(dir, |s| s.setup = Some("fertig".into()));
        return false;
    }
    true
}

/// The assistant was gone through (or, with `off`, is not wanted at the start any more).
pub fn finish_setup(dir: &Path, off: bool) -> io::Result<()> {
    update(dir, |s| s.setup = Some(if off { "aus" } else { "fertig" }.into()))
}

/// The folder is Folio's own program folder (the running exe's, or a portable one by its
/// marks): no place for the books, the program's files would mix with them.
pub fn is_program_folder(dir: &Path, exe_dir: Option<&Path>) -> bool {
    let same = |a: &Path, b: &Path| match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    };
    if exe_dir.is_some_and(|e| same(dir, e)) {
        return true;
    }
    let Ok(entries) = fs::read_dir(dir) else { return false };
    entries.flatten().any(|e| {
        let name = e.file_name().to_string_lossy().to_ascii_lowercase();
        name == PORTABLE_MARKER || name == ".buchapp-webview" || (name.starts_with("folio") && name.ends_with(".exe"))
    })
}

/// How often to back up and how many to keep; unknown values fall back to the default.
pub fn load_schedule(loc: &Location) -> crate::backup::Schedule {
    let s = load(&loc.dir);
    let d = crate::backup::Schedule::default();
    crate::backup::Schedule {
        every_hours: s.backup_every_hours.filter(|h| crate::backup::EVERY_HOURS.contains(h)).unwrap_or(d.every_hours),
        keep: s.backup_keep.filter(|k| crate::backup::KEEP_CHOICES.contains(k)).unwrap_or(d.keep),
    }
}

/// Whether closing keeps Folio running in the notification area.
pub fn tray_on(dir: &Path) -> bool {
    load(dir).tray.unwrap_or(true)
}

pub fn set_tray(dir: &Path, on: bool) -> io::Result<()> {
    update(dir, |s| s.tray = Some(on))
}

/// Saves the schedule (only the offered values).
pub fn save_schedule(loc: &Location, schedule: crate::backup::Schedule) -> io::Result<()> {
    if !crate::backup::EVERY_HOURS.contains(&schedule.every_hours) || !crate::backup::KEEP_CHOICES.contains(&schedule.keep) {
        return Err(io::Error::other("Diese Einstellung für Sicherungen gibt es nicht."));
    }
    update(&loc.dir, |s| {
        s.backup_every_hours = Some(schedule.every_hours);
        s.backup_keep = Some(schedule.keep);
    })
}

/// The team shelf from the settings (stored as given; network paths are absolute).
pub fn load_team(loc: &Location) -> Option<PathBuf> {
    load(&loc.dir).team_path
}

#[cfg(test)]
mod tests {
    use super::*;

    fn portable(dir: &Path) -> Location {
        Location { dir: dir.to_path_buf(), portable: true }
    }

    #[test]
    fn an_appimage_counts_as_the_program_file() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = PathBuf::from("/tmp/.mount_Folio/usr/bin/Folio");
        let image = tmp.path().join("Folio.AppImage");
        assert_eq!(program_file(exe.clone(), None), exe);
        // not there (or relative): ignored
        assert_eq!(program_file(exe.clone(), Some(image.clone().into())), exe);
        assert_eq!(program_file(exe.clone(), Some("Folio.AppImage".into())), exe);
        fs::write(&image, "").unwrap();
        assert_eq!(program_file(exe.clone(), Some(image.clone().into())), image);
        fs::write(tmp.path().join(PORTABLE_MARKER), "").unwrap();
        assert_eq!(portable_dir(&image), Some(tmp.path().to_path_buf()));
    }

    #[test]
    fn portable_dir_needs_marker() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("Buch-App.exe");
        assert_eq!(portable_dir(&exe), None);
        fs::write(tmp.path().join(PORTABLE_MARKER), "").unwrap();
        assert_eq!(portable_dir(&exe), Some(tmp.path().to_path_buf()));
    }

    #[test]
    fn portable_shelf_inside_is_stored_relative_and_survives_moving() {
        let tmp = tempfile::tempdir().unwrap();
        let old = tmp.path().join("alt");
        fs::create_dir_all(&old).unwrap();
        save_shelf(&portable(&old), &old.join(PORTABLE_SHELF)).unwrap();
        assert_eq!(load(&old).shelf_path, Some(PathBuf::from(PORTABLE_SHELF)));
        let new = tmp.path().join("neu");
        fs::rename(&old, &new).unwrap();
        assert_eq!(load_shelf(&portable(&new)), Some(new.join(PORTABLE_SHELF)));
    }

    #[test]
    fn shelf_outside_or_installed_stays_absolute() {
        let tmp = tempfile::tempdir().unwrap();
        // Absolute on every system (a path like "D:/Woanders" is only absolute on Windows).
        let elsewhere = tempfile::tempdir().unwrap();
        let outside = elsewhere.path().join("Woanders");
        save_shelf(&portable(tmp.path()), &outside).unwrap();
        assert_eq!(load_shelf(&portable(tmp.path())), Some(outside));
        let installed = Location { dir: tmp.path().to_path_buf(), portable: false };
        let inside = tmp.path().join("Regal");
        save_shelf(&installed, &inside).unwrap();
        assert_eq!(load(tmp.path()).shelf_path, Some(inside));
    }

    #[test]
    fn settings_roundtrip() {
        let tmp = tempfile::tempdir().unwrap();
        let s = Settings { shelf_path: Some(PathBuf::from("C:/Buecher")), ..Default::default() };
        save(tmp.path(), &s).unwrap();
        assert_eq!(load(tmp.path()), s);
    }

    #[test]
    fn save_replaces_atomically_without_leftovers() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(file(tmp.path()), "{\"shelf_path\":\"C:/Alt\"}").unwrap();
        // A stale temp file from a crashed save must not break the next one.
        let stale = tmp.path().join("settings.json.buchapp-tmp");
        fs::write(&stale, "x").unwrap();
        let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
        fs::File::options().write(true).open(&stale).unwrap().set_modified(long_ago).unwrap();
        let s = Settings { shelf_path: Some(PathBuf::from("C:/Neu")), ..Default::default() };
        save(tmp.path(), &s).unwrap();
        assert_eq!(load(tmp.path()), s);
        let names: Vec<_> = fs::read_dir(tmp.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, ["settings.json"]);
    }

    #[test]
    fn missing_settings_is_default() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(load(&tmp.path().join("nope")), Settings::default());
    }

    #[test]
    fn saving_the_shelf_keeps_name_and_team() {
        let tmp = tempfile::tempdir().unwrap();
        let loc = Location { dir: tmp.path().to_path_buf(), portable: false };
        update(&loc.dir, |s| {
            s.user_name = Some("Anna".into());
            s.team_path = Some(PathBuf::from("/srv/team"));
        })
        .unwrap();
        save_shelf(&loc, &tmp.path().join("regal")).unwrap();
        let s = load(&loc.dir);
        assert_eq!(s.user_name.as_deref(), Some("Anna"));
        assert_eq!(load_team(&loc), Some(PathBuf::from("/srv/team")));
        assert_eq!(user_name(&loc.dir), "Anna");
        // old files without the new fields still load
        fs::write(file(&loc.dir), r#"{"shelf_path":"/x"}"#).unwrap();
        assert_eq!(load(&loc.dir).team_path, None);
        assert!(!user_name(&loc.dir).is_empty());
    }

    #[test]
    fn backup_folder_is_stored_relative_in_a_portable_app() {
        let tmp = tempfile::tempdir().unwrap();
        let loc = portable(tmp.path());
        let inside = tmp.path().join("Sicherungen");
        save_backup(&loc, Some(&inside)).unwrap();
        assert_eq!(load(tmp.path()).backup_path, Some(PathBuf::from("Sicherungen")));
        assert_eq!(load_backup(&loc), Some(inside));
        save_backup(&loc, None).unwrap();
        assert_eq!(load_backup(&loc), None);
    }

    #[test]
    fn keeps_the_backup_schedule_and_refuses_other_values() {
        let tmp = tempfile::tempdir().unwrap();
        let loc = Location { dir: tmp.path().to_path_buf(), portable: false };
        assert_eq!(load_schedule(&loc), crate::backup::Schedule::default());
        save_schedule(&loc, crate::backup::Schedule { every_hours: 4, keep: 30 }).unwrap();
        assert_eq!(load_schedule(&loc), crate::backup::Schedule { every_hours: 4, keep: 30 });
        assert!(save_schedule(&loc, crate::backup::Schedule { every_hours: 5, keep: 30 }).is_err());
        assert!(save_schedule(&loc, crate::backup::Schedule { every_hours: 4, keep: 0 }).is_err());
        // the other settings stay
        save_backup(&loc, Some(&tmp.path().join("B"))).unwrap();
        assert_eq!(load_schedule(&loc).keep, 30);
    }

    #[test]
    fn knows_the_program_folder_when_it_is_chosen_as_shelf() {
        let tmp = tempfile::tempdir().unwrap();
        let app = tmp.path().join("Folio-Portable");
        fs::create_dir_all(&app).unwrap();
        // the running program's folder
        assert!(is_program_folder(&app, Some(&app)));
        // a portable folder recognised by its marks, also when another Folio runs
        fs::write(app.join(PORTABLE_MARKER), "").unwrap();
        assert!(is_program_folder(&app, None));
        let other = tmp.path().join("Andere");
        fs::create_dir_all(other.join(".buchapp-webview")).unwrap();
        assert!(is_program_folder(&other, None));
        let exe = tmp.path().join("Mit Exe");
        fs::create_dir_all(&exe).unwrap();
        fs::write(exe.join("Folio.exe"), "").unwrap();
        assert!(is_program_folder(&exe, None));
        // the shelf folder next to it is fine, and so is any other
        assert!(!is_program_folder(&app.join(PORTABLE_SHELF), Some(&app)));
        assert!(!is_program_folder(&tmp.path().join("Bücher"), Some(&app)));
    }

    #[test]
    fn shows_the_assistant_at_the_start_until_done_or_turned_off() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        // a new installation
        assert!(setup_wanted(dir, false));
        finish_setup(dir, false).unwrap();
        assert!(!setup_wanted(dir, false), "gone through");
        let other = tempfile::tempdir().unwrap();
        finish_setup(other.path(), true).unwrap();
        assert!(!setup_wanted(other.path(), false), "turned off");
        assert_eq!(load(other.path()).setup.as_deref(), Some("aus"));
        // set up before this version (a shelf already chosen): not again
        let old = tempfile::tempdir().unwrap();
        assert!(!setup_wanted(old.path(), true));
        assert_eq!(load(old.path()).setup.as_deref(), Some("fertig"));
    }

    #[test]
    fn reads_the_team_folder_given_next_to_the_program() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(preset_team(tmp.path()), None);
        fs::write(tmp.path().join(TEAM_PRESET), "# Team-Ordner für Folio\n\n  \\\\server\\it\\Folio-Team  \n").unwrap();
        assert_eq!(preset_team(tmp.path()), Some(PathBuf::from("\\\\server\\it\\Folio-Team")));
        fs::write(tmp.path().join(TEAM_PRESET), "# nur ein Kommentar\n").unwrap();
        assert_eq!(preset_team(tmp.path()), None);
        // Relative to what? Only a full path counts.
        fs::write(tmp.path().join(TEAM_PRESET), "Team\n").unwrap();
        assert_eq!(preset_team(tmp.path()), None);
        fs::write(tmp.path().join(TEAM_PRESET), "//server/team\n").unwrap();
        assert_eq!(preset_team(tmp.path()), Some(PathBuf::from("//server/team")));
    }
}
