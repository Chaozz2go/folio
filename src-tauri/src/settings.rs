//! App settings, stored as `settings.json` in the app config directory.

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

#[cfg(test)]
mod tests {
    use super::*;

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
