//! Page templates, as plain Markdown files below `.buchapp/vorlagen/<name>.md`.

use std::fs;
use std::path::{Path, PathBuf};

use crate::shelf::fsutil::atomic_write;
use crate::shelf::{Result, ShelfError};

const DIR: &str = ".buchapp/vorlagen";

/// The file of a template; rejects names that are not a plain file name.
fn file(root: &Path, name: &str) -> Result<PathBuf> {
    let bad = name.trim() != name
        || name.is_empty()
        || name.chars().count() > 80
        || name.starts_with('.')
        || name.ends_with('.')
        || name.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c));
    if bad {
        return Err(ShelfError::Invalid(format!("Vorlagenname: {name}")));
    }
    Ok(root.join(DIR).join(format!("{name}.md")))
}

/// Names of all templates, sorted alphabetically (ignoring case).
pub fn list(root: &Path) -> Result<Vec<String>> {
    let Ok(rd) = fs::read_dir(root.join(DIR)) else {
        return Ok(Vec::new());
    };
    let mut names: Vec<String> = rd
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_file())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            name.strip_suffix(".md").filter(|n| file(root, n).is_ok()).map(str::to_string)
        })
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    Ok(names)
}

pub fn read(root: &Path, name: &str) -> Result<String> {
    fs::read_to_string(file(root, name)?).map_err(|_| ShelfError::NotFound(name.to_string()))
}

/// Saves (or replaces) a template.
pub fn save(root: &Path, name: &str, content: &str) -> Result<()> {
    let path = file(root, name)?;
    fs::create_dir_all(path.parent().unwrap())?;
    atomic_write(&path, content.as_bytes())
}

/// Gives a template a new name; refuses when one of that name exists already.
pub fn rename(root: &Path, old: &str, new: &str) -> Result<()> {
    let (from, to) = (file(root, old)?, file(root, new)?);
    if old == new {
        return Ok(());
    }
    // A change of case only ("notiz" → "Notiz") is the same file on Windows.
    if to.exists() && !old.eq_ignore_ascii_case(new) {
        return Err(ShelfError::Invalid(format!("Es gibt schon eine Vorlage „{new}“.")));
    }
    fs::rename(&from, &to).map_err(|_| ShelfError::NotFound(old.to_string()))?;
    Ok(())
}

pub fn delete(root: &Path, name: &str) -> Result<()> {
    match fs::remove_file(file(root, name)?) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        r => Ok(r?),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_list_read_delete() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(list(root).unwrap().is_empty());
        save(root, "Tagebuch", "# Datum\n\n").unwrap();
        save(root, "arbeitsblatt", "- [ ] Punkt\n").unwrap();
        assert_eq!(list(root).unwrap(), vec!["arbeitsblatt", "Tagebuch"]);
        assert_eq!(read(root, "Tagebuch").unwrap(), "# Datum\n\n");
        assert!(root.join(".buchapp/vorlagen/Tagebuch.md").is_file());

        save(root, "Tagebuch", "neu").unwrap();
        assert_eq!(read(root, "Tagebuch").unwrap(), "neu");

        delete(root, "Tagebuch").unwrap();
        delete(root, "Tagebuch").unwrap(); // already gone: fine
        assert_eq!(list(root).unwrap(), vec!["arbeitsblatt"]);
        assert!(matches!(read(root, "Tagebuch"), Err(ShelfError::NotFound(_))));
    }

    #[test]
    fn rejects_names_that_leave_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        for bad in ["", " x", "../x", "a/b", "a\\b", ".x", "x.", "a:b", &"x".repeat(81)] {
            assert!(save(dir.path(), bad, "x").is_err(), "{bad:?}");
        }
        assert!(!dir.path().join("x.md").exists());
    }

    #[test]
    fn rename_keeps_content_and_refuses_taken_names() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        save(root, "Alt", "# A\n").unwrap();
        save(root, "Besetzt", "# B\n").unwrap();
        rename(root, "Alt", "Neu").unwrap();
        assert_eq!(read(root, "Neu").unwrap(), "# A\n");
        assert!(read(root, "Alt").is_err());
        assert!(rename(root, "Neu", "Besetzt").is_err());
        assert!(rename(root, "Neu", "a/b").is_err());
        assert!(rename(root, "Gibtsnicht", "X").is_err());
    }
}
