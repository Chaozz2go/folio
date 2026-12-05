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

/// `stempel.json`: the stamp and the fingerprint of the stamped file it wrote.
/// A file that no longer matches (replaced, edited elsewhere, another document
/// under a reused name) is not taken for the stamped one.
#[derive(Serialize, Deserialize)]
struct Record {
    #[serde(flatten)]
    stamp: Stamp,
    written: String,
}

/// What Folio knows about a PDF: its stamp (if it is the file Folio stamped) and
/// the fingerprint of the file as it is now (sent back when writing, so nothing
/// that changed in between is overwritten).
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StampState {
    pub stamp: Option<Stamp>,
    pub current: String,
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

/// Size and FNV-1a hash: tells one file's content from another's.
pub fn fingerprint(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{}-{h:016x}", bytes.len())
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

fn changed() -> ShelfError {
    ShelfError::Invalid("Das Dokument wurde inzwischen geändert. Bitte öffne es noch einmal und versuch es erneut.".into())
}

/// The file now, its fingerprint, and the stamp if it belongs to exactly this file
/// (with its original kept).
fn read(root: &Path, page_id: &str) -> Result<(PathBuf, Vec<u8>, String, Option<Stamp>)> {
    let file = pdf_file(root, page_id)?;
    let bytes = fs::read(&file)?;
    let current = fingerprint(&bytes);
    let d = dir(root, page_id);
    let stamp = fs::read(d.join(INFO))
        .ok()
        .and_then(|b| serde_json::from_slice::<Record>(&b).ok())
        .filter(|r| r.written == current && d.join(ORIGINAL).is_file())
        .map(|r| r.stamp);
    Ok((file, bytes, current, stamp))
}

/// The stamp of a PDF (if it is the file Folio stamped) and its fingerprint.
pub fn info(root: &Path, page_id: &str) -> Result<StampState> {
    let (_, _, current, stamp) = read(root, page_id)?;
    Ok(StampState { stamp, current })
}

/// The PDF as it was before it was stamped (the file itself if it has no stamp of Folio's).
pub fn original(root: &Path, page_id: &str) -> Result<Vec<u8>> {
    let (_, bytes, _, stamp) = read(root, page_id)?;
    Ok(if stamp.is_some() { fs::read(dir(root, page_id).join(ORIGINAL))? } else { bytes })
}

/// Writes the stamped PDF over the file whose fingerprint is `base`; the untouched
/// one is kept first. Returns the new fingerprint.
pub fn save(root: &Path, page_id: &str, bytes: &[u8], stamp: Stamp, base: &str) -> Result<String> {
    let stamp = stamp.checked()?;
    if !bytes.starts_with(b"%PDF") {
        return Err(ShelfError::Invalid("Das ist keine PDF.".into()));
    }
    let (file, now, current, known) = read(root, page_id)?;
    if current != base {
        return Err(changed());
    }
    let d = dir(root, page_id);
    if known.is_none() {
        // Left over from another file under this name (or this one was changed elsewhere):
        // it is not this file's original.
        if d.exists() {
            fs::remove_dir_all(&d)?;
        }
        fs::create_dir_all(&d)?;
        let mut kept = fs::OpenOptions::new().write(true).create_new(true).open(d.join(ORIGINAL))?;
        std::io::Write::write_all(&mut kept, &now)?;
        kept.sync_all()?;
    }
    let written = fingerprint(bytes);
    let record = Record { stamp, written: written.clone() };
    atomic_write(&d.join(INFO), &serde_json::to_vec_pretty(&record).map_err(std::io::Error::other)?)?;
    atomic_write(&file, bytes)?;
    Ok(written)
}

/// Takes the stamp off the file whose fingerprint is `base`: the original goes back.
/// Returns the new fingerprint.
pub fn remove(root: &Path, page_id: &str, base: &str) -> Result<String> {
    let (file, _, current, known) = read(root, page_id)?;
    if current != base {
        return Err(changed());
    }
    if known.is_none() {
        return Err(ShelfError::Invalid("Zu diesem Stempel fehlt die Datei ohne Stempel; er lässt sich nicht entfernen.".into()));
    }
    let d = dir(root, page_id);
    let original = fs::read(d.join(ORIGINAL))?;
    atomic_write(&file, &original)?;
    fs::remove_dir_all(&d)?;
    Ok(fingerprint(&original))
}

/// Moves the kept originals along with renamed pages, chapters and books.
pub fn after_renames(root: &Path, log: &[(PathBuf, PathBuf)]) {
    let base = root.join(DIR);
    for (from, to) in log {
        let (Ok(f), Ok(t)) = (from.strip_prefix(root), to.strip_prefix(root)) else { continue };
        let (src, dst) = (base.join(f), base.join(t));
        if !src.exists() {
            continue;
        }
        // Whatever lies at the new name belongs to no file there any more.
        if dst.exists() {
            let _ = fs::remove_dir_all(&dst);
        }
        if let Some(parent) = dst.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::rename(&src, &dst);
    }
}

/// Copies a page's (or book's) stamp folders to the other area (moved there).
pub fn copy_to(root: &Path, from: &str, other: &Path, to: &str) {
    let (src, dst) = (root.join(DIR).join(from), other.join(DIR).join(to));
    if src.is_dir() && !dst.exists() {
        let _ = copy_dir(&src, &dst);
    }
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)? {
        let e = e?;
        let target = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_dir(&e.path(), &target)?;
        } else {
            fs::copy(e.path(), target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const P: &str = "Akte/01 Akte/01 Rechnung.pdf";
    const PLAIN: &[u8] = b"%PDF-1.4 plain";

    fn shelf() -> tempfile::TempDir {
        let t = tempfile::tempdir().unwrap();
        fs::create_dir_all(t.path().join("Akte/01 Akte")).unwrap();
        fs::write(t.path().join(P), PLAIN).unwrap();
        t
    }

    fn stamp(date: &str) -> Stamp {
        Stamp { page: 0, x: 0.8, y: 0.1, date: date.into(), name: "Chris".into() }
    }

    fn now(root: &Path, id: &str) -> String {
        info(root, id).unwrap().current
    }

    #[test]
    fn stamping_twice_keeps_the_first_original() {
        let t = shelf();
        let root = t.path();
        let first = save(root, P, b"%PDF-1.4 stamped one", stamp("2026-12-05"), &fingerprint(PLAIN)).unwrap();
        save(root, P, b"%PDF-1.4 stamped two", stamp("2026-12-06"), &first).unwrap();
        assert_eq!(fs::read(root.join(P)).unwrap(), b"%PDF-1.4 stamped two");
        assert_eq!(original(root, P).unwrap(), PLAIN);
        assert_eq!(info(root, P).unwrap().stamp.unwrap().date, "2026-12-06");
    }

    #[test]
    fn removing_puts_the_original_back() {
        let t = shelf();
        let root = t.path();
        let written = save(root, P, b"%PDF-1.4 stamped", stamp("2026-12-05"), &now(root, P)).unwrap();
        assert_eq!(remove(root, P, &written).unwrap(), fingerprint(PLAIN));
        assert_eq!(fs::read(root.join(P)).unwrap(), PLAIN);
        assert_eq!(info(root, P).unwrap().stamp, None);
        assert!(!dir(root, P).exists());
    }

    #[test]
    fn the_stamp_follows_a_renamed_page() {
        let t = shelf();
        let root = t.path();
        save(root, P, b"%PDF-1.4 stamped", stamp("2026-12-05"), &now(root, P)).unwrap();
        let to = "Akte/01 Akte/02 Rechnung.pdf";
        let (_, log) = crate::shelf::fsutil::track_renames(|| {
            crate::shelf::fsutil::rename(&root.join(P), &root.join(to)).unwrap();
        });
        after_renames(root, &log);
        assert_eq!(original(root, to).unwrap(), PLAIN);
        assert!(info(root, to).unwrap().stamp.is_some());
    }

    #[test]
    fn another_document_under_a_reused_name_is_not_taken_for_the_stamped_one() {
        let t = shelf();
        let root = t.path();
        save(root, P, b"%PDF-1.4 stamped", stamp("2026-12-05"), &now(root, P)).unwrap();
        // The stamped one went to the trash; a new scan was filed under the same number.
        fs::write(root.join(P), b"%PDF-1.4 new scan").unwrap();
        assert_eq!(info(root, P).unwrap().stamp, None);
        assert_eq!(original(root, P).unwrap(), b"%PDF-1.4 new scan");
        assert!(remove(root, P, &now(root, P)).is_err());
        assert_eq!(fs::read(root.join(P)).unwrap(), b"%PDF-1.4 new scan");
        // Stamping it keeps the new scan as its original.
        save(root, P, b"%PDF-1.4 new stamped", stamp("2026-12-07"), &now(root, P)).unwrap();
        assert_eq!(original(root, P).unwrap(), b"%PDF-1.4 new scan");
    }

    #[test]
    fn a_file_changed_in_between_is_not_overwritten() {
        let t = shelf();
        let root = t.path();
        let seen = now(root, P);
        fs::write(root.join(P), b"%PDF-1.4 someone else").unwrap();
        assert!(save(root, P, b"%PDF-1.4 stamped", stamp("2026-12-05"), &seen).is_err());
        assert_eq!(fs::read(root.join(P)).unwrap(), b"%PDF-1.4 someone else");
    }

    #[test]
    fn a_stamp_without_its_original_is_not_taken_off() {
        let t = shelf();
        let root = t.path();
        let written = save(root, P, b"%PDF-1.4 stamped", stamp("2026-12-05"), &now(root, P)).unwrap();
        fs::remove_file(dir(root, P).join(ORIGINAL)).unwrap();
        assert!(remove(root, P, &written).is_err());
        assert_eq!(fs::read(root.join(P)).unwrap(), b"%PDF-1.4 stamped");
    }

    #[test]
    fn rejects_what_is_not_a_pdf() {
        let t = shelf();
        let root = t.path();
        let base = now(root, P);
        assert!(save(root, P, b"<html>", stamp("2026-12-05"), &base).is_err());
        assert!(save(root, P, b"%PDF-1.4", stamp("5.12.2026"), &base).is_err());
        assert!(save(root, P, b"%PDF-1.4", Stamp { x: 1.5, ..stamp("2026-12-05") }, &base).is_err());
        fs::write(root.join("Akte/01 Akte/02 Notiz.md"), "x").unwrap();
        assert!(save(root, "Akte/01 Akte/02 Notiz.md", b"%PDF-1.4", stamp("2026-12-05"), &base).is_err());
        assert!(save(root, "../x.pdf", b"%PDF-1.4", stamp("2026-12-05"), &base).is_err());
        assert_eq!(fs::read(root.join(P)).unwrap(), PLAIN);
    }
}
