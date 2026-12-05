//! Eingangsstempel on the PDFs of an Akte: the stamp is written into the file
//! itself (so it shows without Folio). The untouched file is kept first, in
//! `.buchapp/stempel/<page id>/original.pdf`, with `stempel.json` beside it:
//! changing the stamp draws it again on the original, removing puts it back.
//! The folders follow renames like the comments.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::shelf::fsutil::{atomic_write, resolve};
use crate::shelf::{Result, ShelfError};

const DIR: &str = ".buchapp/stempel";
const ORIGINAL: &str = "original.pdf";
const INFO: &str = "stempel.json";

/// Where the stamp is (PDF page, 0-based; centre as a fraction of the page as shown) and what it says.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stamp {
    pub page: u32,
    pub x: f64,
    pub y: f64,
    /// `YYYY-MM-DD`.
    pub date: String,
    pub name: String,
}

impl Stamp {
    fn checked(self) -> Result<Stamp> {
        let inside = |v: f64| (0.0..=1.0).contains(&v);
        let b = self.date.as_bytes();
        let date_ok = b.len() == 10
            && b[4] == b'-'
            && b[7] == b'-'
            && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
        if !inside(self.x) || !inside(self.y) || !date_ok || self.name.chars().count() > 80 {
            return Err(ShelfError::Invalid("Ungültiger Stempel.".into()));
        }
        Ok(self)
    }
}

fn pdf_file(root: &Path, page_id: &str) -> Result<PathBuf> {
    let path = resolve(root, page_id)?;
    if !page_id.to_lowercase().ends_with(".pdf") {
        return Err(ShelfError::Invalid("Nur PDFs können gestempelt werden.".into()));
    }
    if !path.is_file() {
        return Err(ShelfError::NotFound(page_id.to_string()));
    }
    Ok(path)
}

fn dir(root: &Path, page_id: &str) -> PathBuf {
    root.join(DIR).join(page_id)
}

/// The stamp of a PDF, if it has one.
pub fn info(root: &Path, page_id: &str) -> Result<Option<Stamp>> {
    resolve(root, page_id)?;
    match fs::read(dir(root, page_id).join(INFO)) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).ok()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// The PDF as it was before any stamp (the file itself if it has none).
pub fn original(root: &Path, page_id: &str) -> Result<Vec<u8>> {
    let file = pdf_file(root, page_id)?;
    let kept = dir(root, page_id).join(ORIGINAL);
    Ok(if kept.is_file() { fs::read(kept)? } else { fs::read(file)? })
}

/// Writes the stamped PDF; the untouched one is kept first (once).
pub fn save(root: &Path, page_id: &str, bytes: &[u8], stamp: Stamp) -> Result<()> {
    let file = pdf_file(root, page_id)?;
    let stamp = stamp.checked()?;
    if !bytes.starts_with(b"%PDF") {
        return Err(ShelfError::Invalid("Das ist keine PDF.".into()));
    }
    let d = dir(root, page_id);
    fs::create_dir_all(&d)?;
    let kept = d.join(ORIGINAL);
    if !kept.is_file() {
        atomic_write(&kept, &fs::read(&file)?)?;
    }
    atomic_write(&d.join(INFO), &serde_json::to_vec_pretty(&stamp).map_err(std::io::Error::other)?)?;
    atomic_write(&file, bytes)
}

/// Takes the stamp off: the original goes back.
pub fn remove(root: &Path, page_id: &str) -> Result<()> {
    let file = pdf_file(root, page_id)?;
    let d = dir(root, page_id);
    let kept = d.join(ORIGINAL);
    if kept.is_file() {
        atomic_write(&file, &fs::read(&kept)?)?;
    }
    if d.exists() {
        fs::remove_dir_all(&d)?;
    }
    Ok(())
}

/// Moves the kept originals along with renamed pages, chapters and books.
pub fn after_renames(root: &Path, log: &[(PathBuf, PathBuf)]) {
    let base = root.join(DIR);
    for (from, to) in log {
        let (Ok(f), Ok(t)) = (from.strip_prefix(root), to.strip_prefix(root)) else { continue };
        let (src, dst) = (base.join(f), base.join(t));
        if src.exists() && !dst.exists() {
            if let Some(parent) = dst.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let _ = fs::rename(&src, &dst);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const P: &str = "Akte/01 Akte/01 Rechnung.pdf";

    fn shelf() -> tempfile::TempDir {
        let t = tempfile::tempdir().unwrap();
        fs::create_dir_all(t.path().join("Akte/01 Akte")).unwrap();
        fs::write(t.path().join(P), b"%PDF-1.4 plain").unwrap();
        t
    }

    fn stamp(date: &str) -> Stamp {
        Stamp { page: 0, x: 0.8, y: 0.1, date: date.into(), name: "Chris".into() }
    }

    #[test]
    fn stamping_twice_keeps_the_first_original() {
        let t = shelf();
        let root = t.path();
        save(root, P, b"%PDF-1.4 stamped one", stamp("2026-12-05")).unwrap();
        save(root, P, b"%PDF-1.4 stamped two", stamp("2026-12-06")).unwrap();
        assert_eq!(fs::read(root.join(P)).unwrap(), b"%PDF-1.4 stamped two");
        assert_eq!(original(root, P).unwrap(), b"%PDF-1.4 plain");
        assert_eq!(info(root, P).unwrap().unwrap().date, "2026-12-06");
    }

    #[test]
    fn removing_puts_the_original_back() {
        let t = shelf();
        let root = t.path();
        save(root, P, b"%PDF-1.4 stamped", stamp("2026-12-05")).unwrap();
        remove(root, P).unwrap();
        assert_eq!(fs::read(root.join(P)).unwrap(), b"%PDF-1.4 plain");
        assert_eq!(info(root, P).unwrap(), None);
        assert!(!dir(root, P).exists());
    }

    #[test]
    fn the_stamp_follows_a_renamed_page() {
        let t = shelf();
        let root = t.path();
        save(root, P, b"%PDF-1.4 stamped", stamp("2026-12-05")).unwrap();
        let to = "Akte/01 Akte/02 Rechnung.pdf";
        let (_, log) = crate::shelf::fsutil::track_renames(|| {
            crate::shelf::fsutil::rename(&root.join(P), &root.join(to)).unwrap();
        });
        after_renames(root, &log);
        assert_eq!(original(root, to).unwrap(), b"%PDF-1.4 plain");
        assert!(info(root, to).unwrap().is_some());
    }

    #[test]
    fn rejects_what_is_not_a_pdf() {
        let t = shelf();
        let root = t.path();
        assert!(save(root, P, b"<html>", stamp("2026-12-05")).is_err());
        assert!(save(root, P, b"%PDF-1.4", stamp("5.12.2026")).is_err());
        assert!(save(root, P, b"%PDF-1.4", Stamp { x: 1.5, ..stamp("2026-12-05") }).is_err());
        fs::write(root.join("Akte/01 Akte/02 Notiz.md"), "x").unwrap();
        assert!(save(root, "Akte/01 Akte/02 Notiz.md", b"%PDF-1.4", stamp("2026-12-05")).is_err());
        assert!(save(root, "../x.pdf", b"%PDF-1.4", stamp("2026-12-05")).is_err());
        assert_eq!(fs::read(root.join(P)).unwrap(), b"%PDF-1.4 plain");
    }
}
