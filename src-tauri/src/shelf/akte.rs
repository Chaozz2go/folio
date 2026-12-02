//! Akten ("art": "akte" in buch.json): files sorted by a document list.
//! The list is a page with `art: dokumentliste` whose first table holds the kinds
//! of documents ("Nr", "Bezeichnung"); its row order is the order in every Akte.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use super::incident::{field, front_matter};
use super::links::markdown_pages;
use super::ops::{create_book, create_chapter, create_page, rename_entry, set_meta_key};
use super::scan::{load_book, scan_shelf};
use super::fsutil::{self, renumber};
use super::names::{sanitize_name, split_prefix, unique_name};
use super::scan::page_names;
use super::{BookSummary, Result, ShelfError};

pub const KIND: &str = "akte";
pub const LIST_KIND: &str = "dokumentliste";
pub const CHAPTER: &str = "Akte";

/// One kind of document of a list.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DocType {
    pub nr: String,
    pub name: String,
}

/// A document list: the page it is on and its kinds, in order.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DocList {
    pub page_id: String,
    pub title: String,
    pub types: Vec<DocType>,
}

fn cells(line: &str) -> Vec<String> {
    let t = line.trim();
    let t = t.strip_prefix('|').unwrap_or(t);
    let t = t.strip_suffix('|').unwrap_or(t);
    t.split('|').map(|c| c.trim().to_string()).collect()
}

/// The kinds of the first table with the columns "Nr" and "Bezeichnung".
pub fn parse_list(md: &str) -> Vec<DocType> {
    let lines: Vec<&str> = md.lines().collect();
    let mut i = 0;
    while i < lines.len() {
        if !lines[i].trim_start().starts_with('|') {
            i += 1;
            continue;
        }
        let start = i;
        while i < lines.len() && lines[i].trim_start().starts_with('|') {
            i += 1;
        }
        let table = &lines[start..i];
        let head: Vec<String> = cells(table[0]).iter().map(|c| c.to_lowercase()).collect();
        let (Some(nr), Some(name)) = (head.iter().position(|c| c == "nr"), head.iter().position(|c| c == "bezeichnung")) else {
            continue;
        };
        return table
            .iter()
            .skip(2)
            .map(|l| cells(l))
            .filter_map(|row| {
                let name = row.get(name)?.clone();
                (!name.is_empty()).then(|| DocType { nr: row.get(nr).cloned().unwrap_or_default(), name })
            })
            .collect();
    }
    Vec::new()
}

fn title_of(page_id: &str) -> String {
    let name = page_id.rsplit('/').next().unwrap_or(page_id);
    let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
    super::names::split_prefix(stem).1.to_string()
}

/// All document lists of the shelf.
pub fn lists(root: &Path) -> Vec<DocList> {
    let mut out = Vec::new();
    for (id, path) in markdown_pages(root) {
        let Ok(md) = fs::read_to_string(&path) else { continue };
        let md = md.replace("\r\n", "\n");
        if !md.trim_start_matches('\u{feff}').starts_with("---") {
            continue;
        }
        if field(&front_matter(&md), "art").eq_ignore_ascii_case(LIST_KIND) {
            out.push(DocList { title: title_of(&id), types: parse_list(&md), page_id: id });
        }
    }
    out.sort_by(|a, b| a.page_id.cmp(&b.page_id));
    out
}

/// The list of an Akte: the one named in its buch.json, else the only one there is.
pub fn list_of(root: &Path, book_id: &str) -> Option<DocList> {
    let chosen = fs::read_to_string(root.join(book_id).join("buch.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("liste").and_then(Value::as_str).map(str::to_string));
    let all = lists(root);
    match chosen {
        Some(id) => all.into_iter().find(|l| l.page_id == id),
        None if all.len() == 1 => all.into_iter().next(),
        None => None,
    }
}

/// Turns the fresh "Kapitel 1 / Seite 1" of a new book into the chapter `title` (empty).
fn first_chapter_as(root: &Path, book_id: &str, title: &str) -> Result<String> {
    let fresh = load_book(root, book_id)?;
    match fresh.chapters.first() {
        Some(chapter) => {
            for page in &chapter.pages {
                let _ = fs::remove_file(root.join(&page.id));
            }
            rename_entry(root, &chapter.id, title)
        }
        None => Ok(create_chapter(root, book_id, title)?.id),
    }
}

/// A new Akte: the kind, its document list (if given) and the chapter "01 Akte".
pub fn create(root: &Path, title: &str, list_page: Option<&str>) -> Result<BookSummary> {
    let book = create_book(root, title)?;
    set_meta_key(root, &book.id, "art", Value::String(KIND.into()))?;
    if let Some(list) = list_page.filter(|l| !l.is_empty()) {
        set_meta_key(root, &book.id, "liste", Value::String(list.into()))?;
    }
    let _ = super::ops::set_book_style(root, &book.id, None, Some("folder-open"));
    first_chapter_as(root, &book.id, CHAPTER)?;
    super::ops::summary(root, &book.id)
}

const EXAMPLE: &str = "---\nart: dokumentliste\n---\n# Dokumentliste BAföG\n\nDie Reihenfolge der Zeilen ist die Reihenfolge in jeder Akte und beim Drucken. Zeilen verschieben, ergänzen oder umbenennen: Folio sortiert die Akten beim nächsten Öffnen neu.\n\n| Nr | Bezeichnung |\n| --- | --- |\n| 01 | Erstantrag |\n| 02 | Immatrikulationsbescheinigung |\n| 03 | Einkommensnachweis |\n";

/// Puts an example document list into the book "Vorgaben" (made when missing); returns its page id.
pub fn example_list(root: &Path) -> Result<String> {
    let existing = scan_shelf(root)?.into_iter().find(|b| b.title == "Vorgaben" && b.kind.is_none());
    let chapter = match existing {
        Some(b) => match load_book(root, &b.id)?.chapters.first() {
            Some(c) => c.id.clone(),
            None => create_chapter(root, &b.id, "Listen")?.id,
        },
        None => {
            let b = create_book(root, "Vorgaben")?;
            first_chapter_as(root, &b.id, "Listen")?
        }
    };
    Ok(create_page(root, &chapter, "Dokumentliste BAföG", None, EXAMPLE)?.id)
}

/// A file in an Akte that is not filed yet.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Loose {
    /// Relative to the Akte folder (`scan.pdf`, `01 Akte/foo.pdf`).
    pub name: String,
    pub path: String,
    pub size: u64,
    /// Changed in the last seconds: probably still being copied.
    pub settling: bool,
    /// PDF or image: can be printed.
    pub printable: bool,
    /// The kind whose "Nr" the file name starts with.
    pub suggested: Option<String>,
}

/// A filed document of an Akte.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Filed {
    pub page_id: String,
    pub name: String,
    pub doc_type: String,
    /// Its kind is on the list (else it goes last).
    pub known: bool,
    pub printable: bool,
    pub path: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AkteView {
    pub list: Option<DocList>,
    pub loose: Vec<Loose>,
    pub filed: Vec<Filed>,
}

/// A file that changed this recently may still be copied over the network.
pub const SETTLE_MS: u64 = 5_000;
const PRINTABLE: [&str; 4] = ["pdf", "jpg", "jpeg", "png"];

fn ext_of(name: &str) -> String {
    name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default()
}

fn printable(name: &str) -> bool {
    PRINTABLE.contains(&ext_of(name).as_str())
}

/// The kind of a filed document: its title without "(2)" and the like.
fn doc_type_of(file_name: &str) -> (String, u32) {
    let stem = file_name.rsplit_once('.').map_or(file_name, |(s, _)| s);
    let title = split_prefix(stem).1;
    if let Some((base, Ok(n))) = title.strip_suffix(')').and_then(|t| t.rsplit_once(" (")).map(|(b, n)| (b, n.parse::<u32>())) {
        return (base.to_string(), n);
    }
    (title.to_string(), 1)
}

/// The filed documents: numbered files of the chapter, in order (unnumbered ones,
/// copied in by hand, are still to file).
fn filed_names(ch_dir: &Path) -> Result<Vec<String>> {
    Ok(page_names(ch_dir)?
        .into_iter()
        .filter(|n| split_prefix(n.rsplit_once('.').map_or(n.as_str(), |(s, _)| s)).0.is_some())
        .collect())
}

/// The folder of the Akte's chapter (its first one, "01 Akte").
fn chapter_dir(root: &Path, book_id: &str) -> Result<(String, PathBuf)> {
    let book = load_book(root, book_id)?;
    let chapter = book.chapters.first().ok_or_else(|| ShelfError::Invalid(format!("Die Akte „{book_id}“ hat kein Kapitel.")))?;
    Ok((chapter.id.clone(), root.join(&chapter.id)))
}

fn is_junk(name: &str) -> bool {
    name.starts_with('.')
        || name.ends_with(".buchapp-tmp")
        || name == "buch.json"
        || name == super::regal::REGAL_FILE
        || super::scan::COVER_NAMES.contains(&name)
        || ["desktop.ini", "Thumbs.db"].contains(&name)
}

fn files_in(dir: &Path) -> Vec<String> {
    let Ok(rd) = fs::read_dir(dir) else { return Vec::new() };
    rd.flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| !is_junk(n))
        .collect()
}

fn mtime_ms(path: &Path) -> u64 {
    super::scan::modified_ms(path).unwrap_or(0)
}

/// The kind whose "Nr" the name starts with (`07.pdf`, `07_x.pdf`, `07 x.pdf`; not `070.pdf`).
fn suggest(list: Option<&DocList>, name: &str) -> Option<String> {
    let leaf = name.rsplit('/').next().unwrap_or(name);
    list?.types.iter().find_map(|t| {
        let rest = leaf.strip_prefix(t.nr.as_str()).filter(|_| !t.nr.is_empty())?;
        (!rest.starts_with(|c: char| c.is_ascii_digit())).then(|| t.name.clone())
    })
}

/// What the Akte holds: files still to file, and the filed documents in order.
pub fn view(root: &Path, book_id: &str, now_ms: u64) -> Result<AkteView> {
    let list = list_of(root, book_id);
    let book_dir = root.join(book_id);
    let (chapter_id, ch_dir) = chapter_dir(root, book_id)?;
    let filed_names = filed_names(&ch_dir)?;
    let chapter_name = ch_dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mut loose_names: Vec<(String, PathBuf)> = files_in(&book_dir).into_iter().map(|n| (n.clone(), book_dir.join(n))).collect();
    loose_names.extend(
        files_in(&ch_dir)
            .into_iter()
            .filter(|n| !filed_names.contains(n))
            .map(|n| (format!("{chapter_name}/{n}"), ch_dir.join(n))),
    );
    loose_names.sort_by_key(|a| a.0.to_lowercase());
    let loose = loose_names
        .into_iter()
        .map(|(name, path)| Loose {
            size: fs::metadata(&path).map(|m| m.len()).unwrap_or(0),
            settling: now_ms.saturating_sub(mtime_ms(&path)) < SETTLE_MS,
            printable: printable(&name),
            suggested: suggest(list.as_ref(), &name),
            path: path.to_string_lossy().into_owned(),
            name,
        })
        .collect();
    let known = |t: &str| list.as_ref().is_some_and(|l| l.types.iter().any(|k| k.name.eq_ignore_ascii_case(t)));
    let filed = filed_names
        .into_iter()
        .map(|name| {
            let (doc_type, _) = doc_type_of(&name);
            Filed {
                page_id: format!("{chapter_id}/{name}"),
                known: known(&doc_type),
                printable: printable(&name),
                path: ch_dir.join(&name).to_string_lossy().into_owned(),
                doc_type,
                name,
            }
        })
        .collect();
    Ok(AkteView { list, loose, filed })
}

/// Files `loose_name` (relative to the Akte folder) as a document of the kind `doc_type`
/// and sorts the Akte; returns the document's page id.
pub fn assign(root: &Path, book_id: &str, loose_name: &str, doc_type: &str) -> Result<String> {
    if loose_name.split('/').any(|p| p.is_empty() || p == "." || p == ".." || p.contains('\\')) {
        return Err(ShelfError::Invalid(format!("Datei: {loose_name}")));
    }
    let src = root.join(book_id).join(loose_name);
    if !src.is_file() {
        return Err(ShelfError::Invalid(format!("Schon zugeordnet: „{loose_name}“ liegt nicht mehr hier.")));
    }
    let doc_type = sanitize_name(doc_type.trim());
    if doc_type.is_empty() {
        return Err(ShelfError::Invalid("Bitte eine Dokumentart wählen.".into()));
    }
    let (chapter_id, ch_dir) = chapter_dir(root, book_id)?;
    let same = filed_names(&ch_dir)?.iter().filter(|n| doc_type_of(n).0.eq_ignore_ascii_case(&doc_type)).count();
    let base = if same == 0 { doc_type.clone() } else { format!("{doc_type} ({})", same + 1) };
    let ext = match ext_of(loose_name).as_str() {
        "" => String::new(),
        e => format!(".{e}"),
    };
    // Goes in last; sorting puts it where it belongs.
    let name = unique_name(&ch_dir, &format!("999 {base}"), &ext);
    fsutil::rename(&src, &ch_dir.join(&name))?;
    sort(root, book_id)?;
    let title = base;
    let now = filed_names(&ch_dir)?
        .into_iter()
        .find(|n| split_prefix(n.rsplit_once('.').map_or(n.as_str(), |(s, _)| s)).1 == title)
        .unwrap_or(name);
    Ok(format!("{chapter_id}/{now}"))
}

/// Puts a filed document back among the files still to file.
pub fn unassign(root: &Path, page_id: &str) -> Result<()> {
    let book_id = super::regal::book_of_page(page_id).to_string();
    let path = super::fsutil::resolve(root, page_id)?;
    if !path.is_file() {
        return Err(ShelfError::NotFound(page_id.to_string()));
    }
    let name = page_id.rsplit('/').next().unwrap_or(page_id);
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) => (s, format!(".{e}")),
        None => (name, String::new()),
    };
    let book_dir = root.join(&book_id);
    let target = unique_name(&book_dir, split_prefix(stem).1, &ext);
    fsutil::rename(&path, &book_dir.join(target))?;
    sort(root, &book_id)?;
    Ok(())
}

/// Orders the documents by the list (same kinds by their number, unknown kinds last)
/// and renumbers them; true if anything changed.
pub fn sort(root: &Path, book_id: &str) -> Result<bool> {
    let list = list_of(root, book_id);
    let (_, ch_dir) = chapter_dir(root, book_id)?;
    let names = filed_names(&ch_dir)?;
    let rank = |t: &str| {
        list.as_ref()
            .and_then(|l| l.types.iter().position(|k| k.name.eq_ignore_ascii_case(t)))
            .unwrap_or(usize::MAX)
    };
    let mut ordered: Vec<(usize, String)> = names.iter().cloned().enumerate().collect();
    ordered.sort_by_key(|(i, n)| {
        let (t, dup) = doc_type_of(n);
        (rank(&t), dup, *i)
    });
    let ordered: Vec<String> = ordered.into_iter().map(|(_, n)| n).collect();
    let renamed = renumber(&ch_dir, &ordered)?;
    Ok(renamed != names)
}

/// A file dropped onto the Akte: it waits in the Akte folder to be filed. Returns its name there.
pub fn import_loose(root: &Path, book_id: &str, file_name: &str, bytes: &[u8]) -> Result<String> {
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    if leaf.is_empty() || is_junk(leaf) {
        return Err(ShelfError::Invalid(format!("Datei: {file_name}")));
    }
    let dir = root.join(book_id);
    if !dir.join("buch.json").is_file() {
        return Err(ShelfError::NotFound(book_id.to_string()));
    }
    let (stem, ext) = match leaf.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (sanitize_name(s), format!(".{e}")),
        _ => (sanitize_name(leaf), String::new()),
    };
    let name = unique_name(&dir, &stem, &ext);
    fsutil::atomic_write(&dir.join(&name), bytes)?;
    Ok(name)
}

/// Subfolders of `folder` that hold files (the people of a year, say).
fn folders_with_files(dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(rd) = fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<(String, PathBuf)> = rd
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
        .filter(|(n, p)| !n.starts_with('.') && !files_in(p).is_empty())
        .collect();
    out.sort();
    out
}

/// How many Akten the folder `book_id` would give: a top folder without buch.json and
/// without chapters whose subfolders hold files (else 0).
pub fn adoptable(root: &Path, book_id: &str) -> usize {
    if book_id.contains('/') || super::regal::is_regal(root, book_id) {
        return 0;
    }
    let dir = root.join(book_id);
    let has_chapters = super::scan::chapter_names(&dir).is_ok_and(|c| c.iter().any(|n| split_prefix(n).0.is_some()));
    if !dir.is_dir() || dir.join("buch.json").exists() || has_chapters {
        return 0;
    }
    folders_with_files(&dir).len()
}

/// Makes `folder` a Regal and each of its subfolders with files an Akte (the files stay
/// where they are: still to file). Returns the Akten's ids.
pub fn adopt(root: &Path, folder: &str, list_page: Option<&str>) -> Result<Vec<String>> {
    if adoptable(root, folder) == 0 {
        return Err(ShelfError::Invalid(format!("„{folder}“ enthält keine Ordner, die Akten werden können.")));
    }
    let dir = root.join(folder);
    let people = folders_with_files(&dir);
    super::regal::ensure_marker(root, folder);
    let mut ids = Vec::new();
    for (name, path) in people {
        let mut meta = serde_json::Map::new();
        meta.insert("titel".into(), Value::String(name.clone()));
        meta.insert("art".into(), Value::String(KIND.into()));
        meta.insert("symbol".into(), Value::String("folder-open".into()));
        if let Some(l) = list_page.filter(|l| !l.is_empty()) {
            meta.insert("liste".into(), Value::String(l.into()));
        }
        let bytes = serde_json::to_vec_pretty(&Value::Object(meta)).map_err(|e| ShelfError::Invalid(e.to_string()))?;
        fsutil::atomic_write(&path.join("buch.json"), &bytes)?;
        fs::create_dir_all(path.join(format!("01 {CHAPTER}")))?;
        ids.push(format!("{folder}/{name}"));
    }
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, rel: &str, text: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    const LIST: &str = "---\nart: dokumentliste\n---\n# Liste\n\n| Bezeichnung | Nr |\n|---|---|\n| Erstantrag | 01 |\n|  | 05 |\n| Einkommensnachweis | 07 |\n\nText\n\n| Nr | Bezeichnung |\n|---|---|\n| 99 | Anderes |\n";

    #[test]
    fn parses_the_first_table() {
        let types: Vec<(String, String)> = parse_list(LIST).into_iter().map(|t| (t.nr, t.name)).collect();
        assert_eq!(types, [("01".to_string(), "Erstantrag".to_string()), ("07".to_string(), "Einkommensnachweis".to_string())]);
    }

    #[test]
    fn finds_lists_and_the_list_of_an_akte() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        assert!(lists(r).is_empty());
        write(r, "Vorgaben/01 K/01 Liste.md", LIST);
        let akte = create(r, "Max", None).unwrap();
        assert_eq!(list_of(r, &akte.id).unwrap().page_id, "Vorgaben/01 K/01 Liste.md");
        write(r, "Vorgaben/01 K/02 Andere.md", "---\nart: dokumentliste\n---\n| Nr | Bezeichnung |\n|--|--|\n| 1 | X |\n");
        assert_eq!(lists(r).len(), 2);
        assert!(list_of(r, &akte.id).is_none(), "two lists, none chosen");
        let chosen = create(r, "Anna", Some("Vorgaben/01 K/02 Andere.md")).unwrap();
        assert_eq!(list_of(r, &chosen.id).unwrap().types[0].name, "X");
    }

    #[test]
    fn create_makes_the_akte_chapter() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        let akte = create(r, "Mustermann, Max, 123456", None).unwrap();
        assert_eq!(akte.kind.as_deref(), Some(KIND));
        let book = crate::shelf::scan::load_book(r, &akte.id).unwrap();
        assert_eq!(book.chapters.iter().map(|c| c.id.clone()).collect::<Vec<_>>(), [format!("{}/01 Akte", akte.id)]);
        assert!(book.chapters[0].pages.is_empty());
    }

    #[test]
    fn example_list_is_a_doc_list() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        let id = example_list(r).unwrap();
        let all = lists(r);
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].page_id, id);
        assert_eq!(all[0].types.len(), 3);
    }

    const TWO: &str = "---\nart: dokumentliste\n---\n| Nr | Bezeichnung |\n|--|--|\n| 01 | Erstantrag |\n| 07 | Einkommensnachweis |\n";

    /// An Akte "2025/Max" with the list above; returns (tmp, akte id, chapter folder).
    fn akte() -> (tempfile::TempDir, String, std::path::PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        write(r, "Vorgaben/01 K/01 Liste.md", TWO);
        let a = create(r, "Max", None).unwrap();
        let a = crate::shelf::ops::set_regal(r, &a.id, Some("2025")).unwrap();
        let ch = r.join(&a.id).join("01 Akte");
        (tmp, a.id, ch)
    }

    fn names(dir: &Path) -> Vec<String> {
        crate::shelf::scan::page_names(dir).unwrap()
    }

    fn mtime(p: &Path) -> u64 {
        fs::metadata(p).unwrap().modified().unwrap().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64
    }

    #[test]
    fn loose_files_are_found_and_suggested() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        for f in ["scan.pdf", "07_gehalt.pdf", "cover.jpg", ".hidden", "7.pdf"] {
            write(r, &format!("{id}/{f}"), "x");
        }
        fs::write(ch.join("foo.pdf"), "x").unwrap();
        let t = mtime(&r.join(&id).join("scan.pdf"));
        let v = view(r, &id, t + 10_000).unwrap();
        let loose: Vec<&str> = v.loose.iter().map(|l| l.name.as_str()).collect();
        assert_eq!(loose, ["01 Akte/foo.pdf", "07_gehalt.pdf", "7.pdf", "scan.pdf"]);
        let g = v.loose.iter().find(|l| l.name == "07_gehalt.pdf").unwrap();
        assert_eq!(g.suggested.as_deref(), Some("Einkommensnachweis"));
        assert!(v.loose.iter().find(|l| l.name == "7.pdf").unwrap().suggested.is_none());
        assert!(v.loose.iter().all(|l| !l.settling));
        assert!(v.loose.iter().all(|l| l.printable));
        let soon = view(r, &id, t + 1_000).unwrap();
        assert!(soon.loose.iter().find(|l| l.name == "scan.pdf").unwrap().settling);
        assert_eq!(v.list.unwrap().types.len(), 2);
    }

    #[test]
    fn assign_names_and_sorts() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        for f in ["a.pdf", "b.pdf", "c.pdf"] {
            write(r, &format!("{id}/{f}"), f);
        }
        assign(r, &id, "b.pdf", "Einkommensnachweis").unwrap();
        let page = assign(r, &id, "a.pdf", "Erstantrag").unwrap();
        assert_eq!(page, format!("{id}/01 Akte/01 Erstantrag.pdf"));
        assign(r, &id, "c.pdf", "Einkommensnachweis").unwrap();
        assert_eq!(names(&ch), ["01 Erstantrag.pdf", "02 Einkommensnachweis.pdf", "03 Einkommensnachweis (2).pdf"]);
        assert_eq!(fs::read_to_string(ch.join("02 Einkommensnachweis.pdf")).unwrap(), "b.pdf");
        let v = view(r, &id, u64::MAX / 2).unwrap();
        assert!(v.loose.is_empty());
        assert_eq!(v.filed.iter().map(|f| f.doc_type.as_str()).collect::<Vec<_>>(), ["Erstantrag", "Einkommensnachweis", "Einkommensnachweis"]);
    }

    #[test]
    fn assign_twice_refuses_the_second() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        write(r, &format!("{id}/a.pdf"), "a");
        assign(r, &id, "a.pdf", "Erstantrag").unwrap();
        let err = assign(r, &id, "a.pdf", "Einkommensnachweis").unwrap_err().to_string();
        assert!(err.starts_with("Schon zugeordnet"), "shown as it is: {err}");
        assert_eq!(names(&ch), ["01 Erstantrag.pdf"]);
        assert!(assign(r, &id, "../../x.pdf", "Erstantrag").is_err());
    }

    #[test]
    fn resort_after_list_change_swaps_safely() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        for f in ["a.pdf", "b.pdf", "c.pdf"] {
            write(r, &format!("{id}/{f}"), f);
        }
        assign(r, &id, "a.pdf", "Erstantrag").unwrap();
        assign(r, &id, "b.pdf", "Einkommensnachweis").unwrap();
        assign(r, &id, "c.pdf", "Einkommensnachweis").unwrap();
        write(r, "Vorgaben/01 K/01 Liste.md", "---\nart: dokumentliste\n---\n| Nr | Bezeichnung |\n|--|--|\n| 07 | Einkommensnachweis |\n| 01 | Erstantrag |\n");
        assert!(sort(r, &id).unwrap());
        assert_eq!(names(&ch), ["01 Einkommensnachweis.pdf", "02 Einkommensnachweis (2).pdf", "03 Erstantrag.pdf"]);
        assert_eq!(fs::read_to_string(ch.join("01 Einkommensnachweis.pdf")).unwrap(), "b.pdf");
        assert_eq!(fs::read_to_string(ch.join("03 Erstantrag.pdf")).unwrap(), "a.pdf");
        assert!(!sort(r, &id).unwrap(), "already in order");
    }

    #[test]
    fn unknown_types_go_last_and_unassign_brings_back() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        fs::write(ch.join("01 Alt.pdf"), "alt").unwrap();
        write(r, &format!("{id}/a.pdf"), "a");
        assign(r, &id, "a.pdf", "Erstantrag").unwrap();
        assert_eq!(names(&ch), ["01 Erstantrag.pdf", "02 Alt.pdf"]);
        let v = view(r, &id, u64::MAX / 2).unwrap();
        assert!(!v.filed[1].known);
        unassign(r, &format!("{id}/01 Akte/02 Alt.pdf")).unwrap();
        assert_eq!(fs::read_to_string(r.join(&id).join("Alt.pdf")).unwrap(), "alt");
        assert_eq!(names(&ch), ["01 Erstantrag.pdf"]);
    }

    #[test]
    fn adopts_existing_year_folders() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        write(r, "Vorgaben/01 K/01 Liste.md", TWO);
        write(r, "2025/Muster,Max,1/a.pdf", "a");
        write(r, "2025/Muster,Max,1/b.pdf", "b");
        fs::create_dir_all(r.join("2025/Leer")).unwrap();
        assert_eq!(adoptable(r, "2025"), 1);
        assert_eq!(adoptable(r, "Vorgaben"), 0);
        let ids = adopt(r, "2025", None).unwrap();
        assert_eq!(ids, ["2025/Muster,Max,1"]);
        assert!(crate::shelf::regal::is_regal(r, "2025"));
        let akte = scan_shelf(r).unwrap().into_iter().find(|b| b.id == "2025/Muster,Max,1").unwrap();
        assert_eq!(akte.kind.as_deref(), Some(KIND));
        let v = view(r, &akte.id, u64::MAX / 2).unwrap();
        assert_eq!(v.loose.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(), ["a.pdf", "b.pdf"]);
        assert_eq!(fs::read_to_string(r.join("2025/Muster,Max,1/a.pdf")).unwrap(), "a");
        assert_eq!(adoptable(r, "2025"), 0, "done");
    }

    #[test]
    fn dropped_files_wait_to_be_filed() {
        let (tmp, id, _) = akte();
        let r = tmp.path();
        assert_eq!(import_loose(r, &id, "C:\\Scans\\scan.pdf", b"1").unwrap(), "scan.pdf");
        assert_eq!(import_loose(r, &id, "scan.pdf", b"2").unwrap(), "scan (2).pdf");
        assert!(import_loose(r, &id, "", b"x").is_err());
        let v = view(r, &id, u64::MAX / 2).unwrap();
        assert_eq!(v.loose.len(), 2);
    }
}
