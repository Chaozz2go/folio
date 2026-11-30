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
}
