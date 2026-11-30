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
    pub shelf_path: Option<PathBuf>,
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
    save(&loc.dir, &Settings { shelf_path: Some(stored) })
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
        let outside = PathBuf::from("D:/Woanders");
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
        let s = Settings { shelf_path: Some(PathBuf::from("C:/Buecher")) };
        save(tmp.path(), &s).unwrap();
        assert_eq!(load(tmp.path()), s);
    }

    #[test]
    fn save_replaces_atomically_without_leftovers() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(file(tmp.path()), "{\"shelf_path\":\"C:/Alt\"}").unwrap();
        // A stale temp file from a crashed save must not break the next one.
        fs::write(tmp.path().join("settings.json.buchapp-tmp"), "x").unwrap();
        let s = Settings { shelf_path: Some(PathBuf::from("C:/Neu")) };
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
}
