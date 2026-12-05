//! Comments in the margin: remarks on a passage of a page, without editing (and so
//! without locking) the page. Every comment is a file of its own in
//! `.buchapp/kommentare/<page id>/<comment id>.json`, written by its author only
//! (resolving rewrites it); the folders follow renames like the history.

use crate::shelf::fsutil::{atomic_write, resolve};
use crate::shelf::{Result, ShelfError};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DIR: &str = ".buchapp/kommentare";

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: String,
    /// The comment this one answers.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    /// The passage it is about (empty: the whole page).
    #[serde(default)]
    pub quote: String,
    pub text: String,
    pub user: String,
    /// ms since 1970
    pub at: u64,
    #[serde(default)]
    pub resolved: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_by: Option<String>,
    /// In a PDF: the marked place (a text passage or a drawn area), on which page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<PdfArea>,
}

/// A place in a PDF page: rectangles as fractions of the page (x, y, width, height, 0 … 1).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct PdfArea {
    /// The PDF page, from 0.
    pub page: u32,
    pub rects: Vec<[f64; 4]>,
}

impl PdfArea {
    /// Within the page and not too many pieces (a passage over many lines is still fine).
    fn checked(self) -> Result<PdfArea> {
        let fine = |r: &[f64; 4]| r.iter().all(|v| v.is_finite() && (-0.01..=1.01).contains(v)) && r[2] > 0.0 && r[3] > 0.0;
        if self.rects.is_empty() || self.rects.len() > 200 || !self.rects.iter().all(fine) {
            return Err(ShelfError::Invalid("Die markierte Stelle liegt nicht auf der Seite.".into()));
        }
        Ok(self)
    }
}

fn page_dir(root: &Path, page_id: &str) -> Result<PathBuf> {
    // `resolve` checks the id stays inside the shelf.
    resolve(root, page_id)?;
    Ok(root.join(DIR).join(page_id))
}

fn file(root: &Path, page_id: &str, id: &str) -> Result<PathBuf> {
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return Err(ShelfError::Invalid(format!("comment id: {id}")));
    }
    Ok(page_dir(root, page_id)?.join(format!("{id}.json")))
}

/// The comments of a page, oldest first.
pub fn list(root: &Path, page_id: &str) -> Result<Vec<Comment>> {
    let Ok(entries) = fs::read_dir(page_dir(root, page_id)?) else { return Ok(vec![]) };
    let mut out: Vec<Comment> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().ends_with(".json"))
        .filter_map(|e| serde_json::from_str(&fs::read_to_string(e.path()).ok()?).ok())
        .collect();
    out.sort_by(|a, b| a.at.cmp(&b.at).then_with(|| a.id.cmp(&b.id)));
    Ok(out)
}

/// Adds a comment (or, with `parent`, an answer); returns it.
#[allow(clippy::too_many_arguments)]
pub fn add(root: &Path, page_id: &str, quote: &str, text: &str, parent: Option<&str>, user: &str, now: u64, token: &str) -> Result<Comment> {
    add_at(root, page_id, quote, None, text, parent, user, now, token)
}

/// Like `add`, for a marked place in a PDF.
#[allow(clippy::too_many_arguments)]
pub fn add_at(
    root: &Path,
    page_id: &str,
    quote: &str,
    area: Option<PdfArea>,
    text: &str,
    parent: Option<&str>,
    user: &str,
    now: u64,
    token: &str,
) -> Result<Comment> {
    let area = area.map(PdfArea::checked).transpose()?;
    let text = text.trim();
    if text.is_empty() {
        return Err(ShelfError::Invalid("Der Kommentar ist leer.".into()));
    }
    if !root.join(page_id).is_file() {
        return Err(ShelfError::NotFound(page_id.to_string()));
    }
    let comment = Comment {
        id: format!("{now}-{token}"),
        parent: parent.map(str::to_string),
        quote: quote.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(300).collect(),
        text: text.to_string(),
        user: user.to_string(),
        at: now,
        resolved: false,
        resolved_by: None,
        area,
    };
    let path = file(root, page_id, &comment.id)?;
    fs::create_dir_all(path.parent().unwrap_or(root))?;
    atomic_write(&path, &serde_json::to_vec_pretty(&comment).map_err(|e| ShelfError::Invalid(e.to_string()))?)?;
    Ok(comment)
}

/// Marks a comment as done (or open again).
pub fn resolve_comment(root: &Path, page_id: &str, id: &str, resolved: bool, user: &str) -> Result<Comment> {
    let path = file(root, page_id, id)?;
    let mut c: Comment = serde_json::from_str(&fs::read_to_string(&path).map_err(|_| ShelfError::NotFound(id.to_string()))?)
        .map_err(|e| ShelfError::Invalid(e.to_string()))?;
    c.resolved = resolved;
    c.resolved_by = resolved.then(|| user.to_string());
    atomic_write(&path, &serde_json::to_vec_pretty(&c).map_err(|e| ShelfError::Invalid(e.to_string()))?)?;
    Ok(c)
}

/// Deletes an own comment (with its answers).
pub fn delete(root: &Path, page_id: &str, id: &str, user: &str) -> Result<()> {
    let all = list(root, page_id)?;
    let c = all.iter().find(|c| c.id == id).ok_or_else(|| ShelfError::NotFound(id.to_string()))?;
    if !c.user.eq_ignore_ascii_case(user) {
        return Err(ShelfError::Invalid(format!("Nur {} kann diesen Kommentar löschen.", c.user)));
    }
    for answer in all.iter().filter(|a| a.parent.as_deref() == Some(id)) {
        let _ = fs::remove_file(file(root, page_id, &answer.id)?);
    }
    fs::remove_file(file(root, page_id, id)?)?;
    Ok(())
}

/// How many open comments (not answers) each page of `book_id` has.
pub fn open_counts(root: &Path, book_id: &str) -> Vec<(String, usize)> {
    fn walk(root: &Path, base: &Path, dir: &Path, out: &mut Vec<(String, usize)>) {
        let Ok(entries) = fs::read_dir(dir) else { return };
        let mut open = 0;
        for e in entries.filter_map(|e| e.ok()) {
            let path = e.path();
            if path.is_dir() {
                walk(root, base, &path, out);
            } else if fs::read_to_string(&path)
                .ok()
                .and_then(|t| serde_json::from_str::<Comment>(&t).ok())
                .is_some_and(|c| !c.resolved && c.parent.is_none())
            {
                open += 1;
            }
        }
        let id = dir
            .strip_prefix(base)
            .ok()
            .map(|rel| rel.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"));
        if let Some(id) = id.filter(|id| open > 0 && root.join(id).is_file()) {
            out.push((id, open));
        }
    }
    let base = root.join(DIR);
    let mut out = Vec::new();
    walk(root, &base, &base.join(book_id), &mut out);
    out
}

/// Moves the comments along with renamed pages, chapters and books.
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

    const P: &str = "B/01 K/01 Seite.md";

    fn shelf() -> tempfile::TempDir {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join("B/01 K")).unwrap();
        fs::write(tmp.path().join(P), "# Seite\n\nDer Router steht im Keller.\n").unwrap();
        tmp
    }

    #[test]
    fn comment_answer_resolve_delete() {
        let tmp = shelf();
        let root = tmp.path();
        let c = add(root, P, "Router  steht\nim Keller", "Stimmt das noch?", None, "Anna", 1000, "a1").unwrap();
        assert_eq!(c.quote, "Router steht im Keller");
        let a = add(root, P, "", "Ja, seit Mai.", Some(&c.id), "Tom", 2000, "b2").unwrap();
        assert_eq!(list(root, P).unwrap().iter().map(|c| c.user.as_str()).collect::<Vec<_>>(), ["Anna", "Tom"]);
        assert_eq!(open_counts(root, "B"), [(P.to_string(), 1)]);

        let done = resolve_comment(root, P, &c.id, true, "Tom").unwrap();
        assert!(done.resolved);
        assert_eq!(done.resolved_by.as_deref(), Some("Tom"));
        assert!(open_counts(root, "B").is_empty());

        assert!(delete(root, P, &c.id, "Tom").is_err(), "only the author deletes");
        delete(root, P, &c.id, "anna").unwrap();
        assert!(list(root, P).unwrap().is_empty(), "answers go with it: {a:?}");
        assert!(add(root, P, "", "  ", None, "Anna", 3000, "c3").is_err());
        assert!(add(root, "B/01 K/99 Weg.md", "", "x", None, "Anna", 3000, "c3").is_err());
        assert!(list(root, "../aussen").is_err());
    }

    #[test]
    fn comments_follow_renames() {
        let tmp = shelf();
        let root = tmp.path();
        add(root, P, "", "Hallo", None, "Anna", 1000, "a1").unwrap();
        let (_, log) = crate::shelf::fsutil::track_renames(|| {
            crate::shelf::fsutil::rename(&root.join("B/01 K"), &root.join("B/02 Kapitel")).unwrap();
        });
        after_renames(root, &log);
        assert_eq!(list(root, "B/02 Kapitel/01 Seite.md").unwrap().len(), 1);
    }

    #[test]
    fn a_comment_on_a_marked_place_in_a_pdf_keeps_the_place() {
        let tmp = tempfile::TempDir::new().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("A/01 Akte")).unwrap();
        fs::write(root.join("A/01 Akte/01 Antrag.pdf"), "%PDF").unwrap();
        let area = PdfArea { page: 1, rects: vec![[0.1, 0.2, 0.3, 0.05], [0.1, 0.25, 0.2, 0.05]] };
        let c = add_at(root, "A/01 Akte/01 Antrag.pdf", "Einkommen 2025", Some(area.clone()), "Stimmt das?", None, "Chris", 5, "a").unwrap();
        assert_eq!(c.area.as_ref(), Some(&area));
        assert_eq!(list(root, "A/01 Akte/01 Antrag.pdf").unwrap()[0].area.as_ref(), Some(&area));
        // Off the page: refused.
        let off = PdfArea { page: 0, rects: vec![[0.5, 0.5, 2.0, 0.1]] };
        assert!(add_at(root, "A/01 Akte/01 Antrag.pdf", "", Some(off), "x", None, "Chris", 6, "b").is_err());
        // A comment without a place stays as it was.
        let plain = add(root, "A/01 Akte/01 Antrag.pdf", "", "Ganze Seite", None, "Chris", 7, "c").unwrap();
        assert!(serde_json::to_string(&plain).unwrap().find("area").is_none());
    }
}
