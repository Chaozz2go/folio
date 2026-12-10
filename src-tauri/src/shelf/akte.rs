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
/// The book that holds the document lists (made with the example list).
pub const PRESETS: &str = "Akten-Vorgaben";
/// Its name before 1.4: too general to tell it belongs to the Akten.
pub const OLD_PRESETS: &str = "Vorgaben";
/// Marks a shelf whose old "Vorgaben" book was looked at (renamed or not), once.
const PRESETS_RENAMED: &str = ".buchapp/akten-vorgaben";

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

/// The document list on the page `id`, if it is one.
fn read_list(root: &Path, id: &str) -> Option<DocList> {
    let md = fs::read_to_string(super::fsutil::resolve(root, id).ok()?).ok()?.replace("\r\n", "\n");
    field(&front_matter(&md), "art")
        .eq_ignore_ascii_case(LIST_KIND)
        .then(|| DocList { title: title_of(id), types: parse_list(&md), page_id: id.to_string() })
}

/// Whether a page starts with front matter naming it a document list (reads only its start).
fn looks_like_list(path: &Path) -> bool {
    use std::io::Read;
    let mut head = String::new();
    let Ok(f) = fs::File::open(path) else { return false };
    if f.take(1024).read_to_string(&mut head).is_err() {
        // cut inside a character: look at the bytes we have
        let mut bytes = Vec::new();
        let _ = fs::File::open(path).map(|f| f.take(1024).read_to_end(&mut bytes));
        head = String::from_utf8_lossy(&bytes).into_owned();
    }
    let head = head.trim_start_matches('\u{feff}');
    head.starts_with("---") && head.to_lowercase().contains(LIST_KIND)
}

/// All document lists of the shelf.
pub fn lists(root: &Path) -> Vec<DocList> {
    let mut out: Vec<DocList> = markdown_pages(root)
        .into_iter()
        .filter(|(_, path)| looks_like_list(path))
        .filter_map(|(id, _)| read_list(root, &id))
        .collect();
    out.sort_by(|a, b| a.page_id.cmp(&b.page_id));
    out
}

/// The list of an Akte: the one named in its buch.json, else (also when that page is
/// gone) the only one there is.
pub fn list_of(root: &Path, book_id: &str) -> Option<DocList> {
    let chosen = fs::read_to_string(root.join(book_id).join("buch.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("liste").and_then(Value::as_str).map(str::to_string));
    if let Some(list) = chosen.as_deref().and_then(|id| read_list(root, id)) {
        return Some(list);
    }
    let mut all = lists(root);
    (all.len() == 1).then(|| all.remove(0))
}

/// Sets (or with `None` forgets) the document list of an Akte.
pub fn set_list(root: &Path, book_id: &str, page: Option<&str>) -> Result<()> {
    akte_dir(root, book_id)?;
    match page.filter(|p| !p.is_empty()) {
        Some(p) => {
            read_list(root, p).ok_or_else(|| ShelfError::Invalid(format!("„{p}“ ist keine Dokumentliste.")))?;
            set_meta_key(root, book_id, "liste", Value::String(p.into()))
        }
        None => super::ops::remove_meta_key(root, book_id, "liste"),
    }
}

/// The lists of Akten follow their pages through renames and moves.
pub fn lists_after_renames(root: &Path, log: &[(PathBuf, PathBuf)]) {
    let ids: Vec<(String, String)> = log
        .iter()
        .filter_map(|(a, b)| Some((super::links::id_of(root, a)?, super::links::id_of(root, b)?)))
        .collect();
    let map = super::links::IdMap::from_renames(&ids);
    if map.is_empty() {
        return;
    }
    let Ok(books) = scan_shelf(root) else { return };
    for book in books.into_iter().filter(|b| b.kind.as_deref() == Some(KIND)) {
        let Ok(text) = fs::read_to_string(root.join(&book.id).join("buch.json")) else { continue };
        let Some(old) = serde_json::from_str::<Value>(&text).ok().and_then(|v| v.get("liste").and_then(Value::as_str).map(str::to_string)) else {
            continue;
        };
        if let Some(new) = map.forward(&old) {
            let _ = set_meta_key(root, &book.id, "liste", Value::String(new));
        }
    }
}

/// The folder of the Akte `book_id` (a book, not a Regal; inside the shelf).
fn akte_dir(root: &Path, book_id: &str) -> Result<PathBuf> {
    if super::regal::level(root, book_id) != Some(super::regal::Level::Book) {
        return Err(ShelfError::Invalid(format!("Keine Akte: {book_id}")));
    }
    let dir = super::fsutil::resolve(root, book_id)?;
    if !dir.join("buch.json").is_file() {
        return Err(ShelfError::NotFound(book_id.to_string()));
    }
    Ok(dir)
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
    let available = lists(root);
    let list_page = list_page.filter(|p| !p.is_empty()).or_else(|| {
        (available.len() == 1).then(|| available[0].page_id.as_str())
    });
    if let Some(p) = list_page {
        read_list(root, p).ok_or_else(|| ShelfError::Invalid(format!("„{p}“ ist keine Dokumentliste.")))?;
    }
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

/// Puts an example document list into the book "Akten-Vorgaben" (made when missing; an older
/// "Vorgaben" with lists counts too); returns its page id.
pub fn example_list(root: &Path) -> Result<String> {
    let books: Vec<BookSummary> = scan_shelf(root)?.into_iter().filter(|b| b.kind.is_none()).collect();
    let existing = books
        .iter()
        .find(|b| b.title == PRESETS)
        .or_else(|| books.iter().find(|b| b.title == OLD_PRESETS && holds_lists(root, &b.id)))
        .cloned();
    let chapter = match existing {
        Some(b) => match load_book(root, &b.id)?.chapters.first() {
            Some(c) => c.id.clone(),
            None => create_chapter(root, &b.id, "Listen")?.id,
        },
        None => {
            let b = super::ops::create_book_standard(root, PRESETS)?;
            let chapter = first_chapter_as(root, &b.id, "Listen")?;
            // The lists say how every Akte is ordered: not to be changed by mistake.
            super::ops::set_book_locked(root, &b.id, true)?;
            chapter
        }
    };
    Ok(create_page(root, &chapter, "Dokumentliste BAföG", None, EXAMPLE)?.id)
}

/// Whether a page of the book is a document list.
fn holds_lists(root: &Path, book_id: &str) -> bool {
    let prefix = format!("{book_id}/");
    lists(root).iter().any(|l| l.page_id.starts_with(&prefix))
}

/// Older versions called the book with the document lists just "Vorgaben", which does not
/// say that it belongs to the Akten. Once per shelf, such a book (a plain book with a
/// document list in it) gets the title "Akten-Vorgaben". Only the title in buch.json
/// changes: the folder, and with it every Akte's link to its list, stays as it is.
/// Nothing happens when there is an "Akten-Vorgaben" already, or the folder is read-only.
/// Returns the ids of the renamed books.
pub fn rename_old_presets(root: &Path) -> Vec<String> {
    let marker = root.join(PRESETS_RENAMED);
    if marker.exists() || !root.is_dir() {
        return Vec::new();
    }
    let Ok(books) = scan_shelf(root) else { return Vec::new() };
    let mut renamed = Vec::new();
    if !books.iter().any(|b| b.title == PRESETS) {
        for b in books.iter().filter(|b| b.title == OLD_PRESETS && b.kind.is_none()) {
            if holds_lists(root, &b.id) && set_meta_key(root, &b.id, "titel", Value::String(PRESETS.into())).is_ok() {
                renamed.push(b.id.clone());
                // One is enough: two books with the same new name would not help.
                break;
            }
        }
    }
    if let Some(dir) = marker.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let _ = fs::write(&marker, "");
    renamed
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
    /// Why the documents may not be in list order right now.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// A file that changed this recently may still be copied over the network.
pub const SETTLE_MS: u64 = 5_000;

/// "Now" by the clock of the shelf's file server (a marker's modification time), so a
/// server clock running ahead or behind does not fool the "still copied" check.
fn server_now(root: &Path) -> u64 {
    let marker = root.join(".buchapp").join("zeit");
    let written = fs::create_dir_all(root.join(".buchapp")).and_then(|_| fs::write(&marker, b"x"));
    match written.ok().and_then(|_| super::scan::modified_ms(&marker)) {
        Some(t) => t,
        None => crate::history::now_ms(),
    }
}

/// The key a kind is compared by: as a file name holds it, without letter case.
fn key(name: &str) -> String {
    sanitize_name(name.trim()).to_lowercase()
}

/// Moves a file without ever replacing one: a hard link first (fails if the target
/// exists), then the source goes. Where links are not possible, a checked rename.
pub fn move_new(from: &Path, to: &Path) -> std::io::Result<()> {
    match fs::hard_link(from, to) {
        Ok(()) => {
            if let Err(e) = fs::remove_file(from) {
                let _ = fs::remove_file(to);
                return Err(e);
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists || e.kind() == std::io::ErrorKind::NotFound => return Err(e),
        Err(_) => {
            if to.exists() {
                return Err(std::io::Error::from(std::io::ErrorKind::AlreadyExists));
            }
            fs::rename(from, to)?;
        }
    }
    fsutil::note_rename(from, to);
    Ok(())
}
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

/// Files that are no documents: Folio's own, the system's, Office lock files and
/// leftovers of an interrupted renaming (any letter case: Windows ignores it).
fn is_junk(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.starts_with('.')
        || lower.starts_with("~$")
        || lower.starts_with("__buchapp_tmp_")
        || lower.ends_with(".buchapp-tmp")
        || lower == "buch.json"
        || lower == super::regal::REGAL_FILE
        || super::scan::COVER_NAMES.contains(&lower.as_str())
        || lower == "desktop.ini"
        || lower == "thumbs.db"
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
pub fn view(root: &Path, book_id: &str) -> Result<AkteView> {
    let book_dir = akte_dir(root, book_id)?;
    let list = list_of(root, book_id);
    let now_ms = server_now(root);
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
    let on_list = |t: &str| list.as_ref().and_then(|l| l.types.iter().find(|k| key(&k.name) == key(t)).map(|k| k.name.clone()));
    let filed = filed_names
        .into_iter()
        .map(|name| {
            let (from_name, _) = doc_type_of(&name);
            let listed = on_list(&from_name);
            Filed {
                page_id: format!("{chapter_id}/{name}"),
                known: listed.is_some(),
                printable: printable(&name),
                path: ch_dir.join(&name).to_string_lossy().into_owned(),
                doc_type: listed.unwrap_or(from_name),
                name,
            }
        })
        .collect();
    Ok(AkteView { list, loose, filed, note: None })
}

/// Files `loose_name` (relative to the Akte folder) as a document of the kind `doc_type`
/// and sorts the Akte; returns the document's page id.
pub fn assign(root: &Path, book_id: &str, loose_name: &str, doc_type: &str) -> Result<String> {
    let book_dir = akte_dir(root, book_id)?;
    let (chapter_id, ch_dir) = chapter_dir(root, book_id)?;
    // Only a file of the Akte folder itself or one copied into its chapter.
    let chapter_name = ch_dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let parts: Vec<&str> = loose_name.split('/').collect();
    let plain = |p: &str| !p.is_empty() && p != "." && p != ".." && !p.contains(['\\', ':']);
    let allowed = match parts.as_slice() {
        [name] => plain(name),
        [folder, name] => *folder == chapter_name && plain(name),
        _ => false,
    };
    if !allowed {
        return Err(ShelfError::Invalid(format!("Datei: {loose_name}")));
    }
    let src = book_dir.join(loose_name);
    if !src.is_file() {
        return Err(ShelfError::Invalid(format!("Schon zugeordnet: „{loose_name}“ liegt nicht mehr hier.")));
    }
    if server_now(root).saturating_sub(mtime_ms(&src)) < SETTLE_MS {
        return Err(ShelfError::Invalid(format!("„{loose_name}“ wird noch kopiert. Bitte gleich noch einmal.")));
    }
    let doc_type = sanitize_name(doc_type.trim());
    if doc_type.trim().is_empty() {
        return Err(ShelfError::Invalid("Bitte eine Dokumentart wählen.".into()));
    }
    // The smallest free number: a document put back and filed again takes its old place.
    let taken: Vec<u32> = filed_names(&ch_dir)?
        .iter()
        .map(|n| doc_type_of(n))
        .filter(|(t, _)| key(t) == key(&doc_type))
        .map(|(_, n)| n)
        .collect();
    let n = (1..).find(|k| !taken.contains(k)).unwrap_or(1);
    let base = if n == 1 { doc_type.clone() } else { format!("{doc_type} ({n})") };
    let ext = match ext_of(loose_name).as_str() {
        "" => String::new(),
        e => format!(".{e}"),
    };
    // Goes in last; sorting puts it where it belongs. Someone else may be filing at
    // the same moment: never replace their file, take the next free name.
    let mut name = String::new();
    for _ in 0..5 {
        name = unique_name(&ch_dir, &format!("999 {base}"), &ext);
        match move_new(&src, &ch_dir.join(&name)) {
            Ok(()) => break,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => name.clear(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Err(ShelfError::Invalid(format!("Schon zugeordnet: „{loose_name}“ liegt nicht mehr hier.")));
            }
            Err(e) => return Err(e.into()),
        }
    }
    if name.is_empty() {
        return Err(ShelfError::Invalid("Gerade ordnet jemand anderes zu. Bitte gleich noch einmal.".into()));
    }
    let placed = sort_named(root, book_id, &name)?;
    Ok(format!("{chapter_id}/{placed}"))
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
/// and renumbers them; true if anything changed. Without a list nothing moves.
pub fn sort(root: &Path, book_id: &str) -> Result<bool> {
    let before = filed_names(&chapter_dir(root, book_id)?.1)?;
    let after = sorted(root, book_id)?;
    Ok(after.is_some_and(|a| a != before))
}

/// Sorts, then tells where the document that was `name` is now.
fn sort_named(root: &Path, book_id: &str, name: &str) -> Result<String> {
    let Some(after) = sorted(root, book_id)? else { return Ok(name.to_string()) };
    // Renumbering only changes the number in front of the name.
    Ok(after.into_iter().find(|n| split_prefix(n).1 == split_prefix(name).1).unwrap_or_else(|| name.to_string()))
}

/// The chapter's names after sorting by the list; `None` when there is no list.
fn sorted(root: &Path, book_id: &str) -> Result<Option<Vec<String>>> {
    let Some(list) = list_of(root, book_id) else { return Ok(None) };
    let (_, ch_dir) = chapter_dir(root, book_id)?;
    let names = filed_names(&ch_dir)?;
    let rank = |t: &str| list.types.iter().position(|k| key(&k.name) == key(t)).unwrap_or(usize::MAX);
    let mut ordered: Vec<(usize, String)> = names.iter().cloned().enumerate().collect();
    ordered.sort_by_key(|(i, n)| {
        let (t, dup) = doc_type_of(n);
        (rank(&t), dup, *i)
    });
    let ordered: Vec<String> = ordered.into_iter().map(|(_, n)| n).collect();
    Ok(Some(renumber(&ch_dir, &ordered)?))
}

/// A file dropped onto the Akte: it waits in the Akte folder to be filed. Returns its name there.
pub fn import_loose(root: &Path, book_id: &str, file_name: &str, bytes: &[u8]) -> Result<String> {
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    if leaf.is_empty() || is_junk(leaf) {
        return Err(ShelfError::Invalid(format!("Datei: {file_name}")));
    }
    let dir = akte_dir(root, book_id)?;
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
        .filter(|(n, p)| !n.starts_with('.') && !p.join("buch.json").exists() && !files_in(p).is_empty())
        .collect();
    out.sort();
    out
}

/// How many Akten the folder `book_id` would give: a top folder without buch.json and
/// without chapters whose subfolders hold files (else 0).
pub fn adoptable(root: &Path, book_id: &str) -> usize {
    if book_id.contains('/') || book_id.starts_with('.') || book_id.is_empty() {
        return 0;
    }
    let dir = root.join(book_id);
    // Half adopted already (e.g. a write failed): the rest can still be adopted.
    if super::regal::is_regal(root, book_id) {
        return folders_with_files(&dir).len();
    }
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
        assert_eq!(list_of(r, &akte.id).unwrap().page_id, "Vorgaben/01 K/01 Liste.md", "the original list stays assigned");
        let chosen = create(r, "Anna", Some("Vorgaben/01 K/02 Andere.md")).unwrap();
        assert_eq!(list_of(r, &chosen.id).unwrap().types[0].name, "X");
    }

    #[test]
    fn multiple_akten_keep_the_same_document_list() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        let page = "Vorgaben/01 K/01 Liste.md";
        write(r, page, LIST);
        let a = create(r, "Anna", None).unwrap();
        let b = create(r, "Max", None).unwrap();
        let b = super::super::ops::set_regal(r, &b.id, Some("Akten")).unwrap();
        assert_eq!(a.kind.as_deref(), Some(KIND));
        assert_eq!(b.kind.as_deref(), Some(KIND));
        for id in [&a.id, &b.id] {
            let meta: Value = serde_json::from_str(&fs::read_to_string(r.join(id).join("buch.json")).unwrap()).unwrap();
            assert_eq!(meta["liste"].as_str(), Some(page));
            assert_eq!(list_of(r, id).unwrap().page_id, page);
        }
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
        // The new Akten-Vorgaben book is locked: a list is not changed by mistake.
        let presets = scan_shelf(r).unwrap().into_iter().find(|b| b.title == PRESETS).unwrap();
        assert!(presets.locked);
        assert!(id.starts_with(&format!("{}/", presets.id)), "{id}");
        // A second example goes into the same book.
        let again = example_list(r).unwrap();
        assert!(again.starts_with(&format!("{}/", presets.id)), "{again}");
        assert_eq!(scan_shelf(r).unwrap().iter().filter(|b| b.title == PRESETS).count(), 1);
    }

    #[test]
    fn example_list_goes_into_an_older_vorgaben_book() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        write(r, "Vorgaben/01 Listen/01 BAföG.md", TWO);
        let id = example_list(r).unwrap();
        assert!(id.starts_with("Vorgaben/01 Listen/"), "{id}");
        assert!(!scan_shelf(r).unwrap().iter().any(|b| b.title == PRESETS));
    }

    #[test]
    fn an_older_vorgaben_book_gets_its_clear_name_once_and_akten_keep_their_list() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        write(r, "Vorgaben/buch.json", "{\"titel\":\"Vorgaben\",\"farbe\":\"#123456\",\"gesperrt\":true}");
        write(r, "Vorgaben/01 Listen/01 BAföG.md", TWO);
        let akte = create(r, "Anna", Some("Vorgaben/01 Listen/01 BAföG.md")).unwrap();
        // A book that only happens to be called "Vorgaben" (no list in it) is left alone.
        write(r, "Andere/Vorgaben/buch.json", "{}");
        write(r, "Andere/Vorgaben/01 K/01 Seite.md", "# Nur Text\n");

        assert_eq!(rename_old_presets(r), vec!["Vorgaben".to_string()]);
        let books = scan_shelf(r).unwrap();
        let presets = books.iter().find(|b| b.id == "Vorgaben").unwrap();
        assert_eq!(presets.title, PRESETS);
        assert!(presets.locked, "other keys of buch.json stay");
        assert_eq!(books.iter().find(|b| b.id == "Andere/Vorgaben").unwrap().title, OLD_PRESETS);
        // Folder and list stay: the Akte still finds its list.
        assert_eq!(list_of(r, &akte.id).unwrap().page_id, "Vorgaben/01 Listen/01 BAföG.md");

        // Once only: renamed back by hand, it stays as the user wants it.
        set_meta_key(r, "Vorgaben", "titel", Value::String(OLD_PRESETS.into())).unwrap();
        assert!(rename_old_presets(r).is_empty());
        assert_eq!(scan_shelf(r).unwrap().iter().find(|b| b.id == "Vorgaben").unwrap().title, OLD_PRESETS);
    }

    #[test]
    fn no_rename_when_akten_vorgaben_exists_already() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        write(r, "Vorgaben/01 Listen/01 BAföG.md", TWO);
        write(r, "Akten-Vorgaben/01 Listen/01 Andere.md", TWO);
        assert!(rename_old_presets(r).is_empty());
        assert_eq!(scan_shelf(r).unwrap().iter().filter(|b| b.title == PRESETS).count(), 1);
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

    #[test]
    fn loose_files_are_found_and_suggested() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        for f in ["scan.pdf", "07_gehalt.pdf", "cover.jpg", ".hidden", "7.pdf"] {
            put(r, &format!("{id}/{f}"), "x");
        }
        fs::write(ch.join("foo.pdf"), "x").unwrap();
        age(&ch.join("foo.pdf"));
                let v = view(r, &id).unwrap();
        let loose: Vec<&str> = v.loose.iter().map(|l| l.name.as_str()).collect();
        assert_eq!(loose, ["01 Akte/foo.pdf", "07_gehalt.pdf", "7.pdf", "scan.pdf"]);
        let g = v.loose.iter().find(|l| l.name == "07_gehalt.pdf").unwrap();
        assert_eq!(g.suggested.as_deref(), Some("Einkommensnachweis"));
        assert!(v.loose.iter().find(|l| l.name == "7.pdf").unwrap().suggested.is_none());
        assert!(v.loose.iter().all(|l| !l.settling));
        assert!(v.loose.iter().all(|l| l.printable));
        write(r, &format!("{id}/scan.pdf"), "neu");
        let soon = view(r, &id).unwrap();
        assert!(soon.loose.iter().find(|l| l.name == "scan.pdf").unwrap().settling);
        assert_eq!(v.list.unwrap().types.len(), 2);
    }

    #[test]
    fn assign_names_and_sorts() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        for f in ["a.pdf", "b.pdf", "c.pdf"] {
            put(r, &format!("{id}/{f}"), f);
        }
        assign(r, &id, "b.pdf", "Einkommensnachweis").unwrap();
        let page = assign(r, &id, "a.pdf", "Erstantrag").unwrap();
        assert_eq!(page, format!("{id}/01 Akte/01 Erstantrag.pdf"));
        assign(r, &id, "c.pdf", "Einkommensnachweis").unwrap();
        assert_eq!(names(&ch), ["01 Erstantrag.pdf", "02 Einkommensnachweis.pdf", "03 Einkommensnachweis (2).pdf"]);
        assert_eq!(fs::read_to_string(ch.join("02 Einkommensnachweis.pdf")).unwrap(), "b.pdf");
        let v = view(r, &id).unwrap();
        assert!(v.loose.is_empty());
        assert_eq!(v.filed.iter().map(|f| f.doc_type.as_str()).collect::<Vec<_>>(), ["Erstantrag", "Einkommensnachweis", "Einkommensnachweis"]);
    }

    #[test]
    fn assign_twice_refuses_the_second() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        put(r, &format!("{id}/a.pdf"), "a");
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
            put(r, &format!("{id}/{f}"), f);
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
        put(r, &format!("{id}/a.pdf"), "a");
        assign(r, &id, "a.pdf", "Erstantrag").unwrap();
        assert_eq!(names(&ch), ["01 Erstantrag.pdf", "02 Alt.pdf"]);
        let v = view(r, &id).unwrap();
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
        let v = view(r, &akte.id).unwrap();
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
        let v = view(r, &id).unwrap();
        assert_eq!(v.loose.len(), 2);
    }

    /// Makes a file look old (copied long ago).
    fn age(p: &Path) {
        let f = fs::File::options().append(true).open(p).unwrap();
        f.set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(60)).unwrap();
    }

    fn put(r: &Path, rel: &str, text: &str) {
        write(r, rel, text);
        age(&r.join(rel));
    }

    #[test]
    fn kinds_with_characters_a_file_name_cannot_hold_are_recognized() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        write(r, "Vorgaben/01 K/01 Liste.md", "---\nart: dokumentliste\n---\n| Nr | Bezeichnung |\n|--|--|\n| 01 | Formblatt 1: Antrag |\n| 02 | Nachweis Vater/Mutter |\n");
        put(r, &format!("{id}/b.pdf"), "b");
        put(r, &format!("{id}/a.pdf"), "a");
        assign(r, &id, "b.pdf", "Nachweis Vater/Mutter").unwrap();
        assign(r, &id, "a.pdf", "Formblatt 1: Antrag").unwrap();
        assert_eq!(names(&ch), ["01 Formblatt 1- Antrag.pdf", "02 Nachweis Vater-Mutter.pdf"]);
        let v = view(r, &id).unwrap();
        assert!(v.filed.iter().all(|f| f.known));
        assert_eq!(v.filed[0].doc_type, "Formblatt 1: Antrag", "shown as on the list");
    }

    #[test]
    fn without_a_list_nothing_is_reshuffled() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        for f in ["a.pdf", "b.pdf", "c.pdf", "d.pdf"] {
            put(r, &format!("{id}/{f}"), f);
        }
        assign(r, &id, "a.pdf", "Erstantrag").unwrap();
        assign(r, &id, "b.pdf", "Einkommensnachweis").unwrap();
        assign(r, &id, "c.pdf", "Einkommensnachweis").unwrap();
        fs::write(ch.join("04 Anderes.pdf"), "x").unwrap();
        let before = names(&ch);
        fs::remove_file(r.join("Vorgaben/01 K/01 Liste.md")).unwrap();
        assert!(!sort(r, &id).unwrap());
        assert_eq!(names(&ch), before);
    }

    #[test]
    fn the_list_follows_its_page_and_a_lost_one_falls_back_to_the_only_list() {
        use crate::shelf::fsutil::track_renames;
        let (tmp, id, _) = akte();
        let r = tmp.path();
        set_list(r, &id, Some("Vorgaben/01 K/01 Liste.md")).unwrap();
        let (moved, log) = track_renames(|| crate::shelf::ops::rename_entry(r, "Vorgaben/01 K/01 Liste.md", "BAföG"));
        let moved = moved.unwrap();
        lists_after_renames(r, &log);
        assert_eq!(list_of(r, &id).unwrap().page_id, moved);
        // renamed outside Folio: the stored page is gone, the only list is taken
        fs::rename(r.join(&moved), r.join("Vorgaben/01 K/01 Neu.md")).unwrap();
        assert_eq!(list_of(r, &id).unwrap().page_id, "Vorgaben/01 K/01 Neu.md");
    }

    #[test]
    fn the_list_of_an_akte_can_be_chosen() {
        let (tmp, id, _) = akte();
        let r = tmp.path();
        write(r, "Vorgaben/01 K/02 Andere.md", "---\nart: dokumentliste\n---\n| Nr | Bezeichnung |\n|--|--|\n| 1 | X |\n");
        // made while only one list existed: it got that one
        assert_ne!(list_of(r, &id).map(|l| l.title), Some("Andere".to_string()));
        set_list(r, &id, Some("Vorgaben/01 K/02 Andere.md")).unwrap();
        assert_eq!(list_of(r, &id).unwrap().title, "Andere");
        assert!(set_list(r, &id, Some("Vorgaben/01 K/99 Weg.md")).is_err());
    }

    #[test]
    fn moving_never_replaces_a_file() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        write(r, "a.pdf", "a");
        write(r, "b.pdf", "b");
        let err = move_new(&r.join("a.pdf"), &r.join("b.pdf")).unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(r.join("b.pdf")).unwrap(), "b");
        move_new(&r.join("a.pdf"), &r.join("c.pdf")).unwrap();
        assert!(!r.join("a.pdf").exists());
        assert_eq!(fs::read_to_string(r.join("c.pdf")).unwrap(), "a");
    }

    #[test]
    fn a_file_still_being_copied_is_not_filed() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        write(r, &format!("{id}/neu.pdf"), "halb");
        assert!(view(r, &id).unwrap().loose[0].settling);
        let err = assign(r, &id, "neu.pdf", "Erstantrag").unwrap_err().to_string();
        assert!(err.contains("wird noch kopiert"), "{err}");
        assert!(names(&ch).is_empty());
        age(&r.join(&id).join("neu.pdf"));
        assert!(!view(r, &id).unwrap().loose[0].settling);
    }

    #[test]
    fn names_from_outside_stay_inside_the_akte() {
        let (tmp, id, _) = akte();
        let r = tmp.path();
        put(r, "geheim.pdf", "x");
        for bad in ["../../geheim.pdf", "D:/geheim.pdf", "C:geheim.pdf", "01 Akte/x/y.pdf", "Andere/x.pdf"] {
            assert!(assign(r, &id, bad, "Erstantrag").is_err(), "{bad}");
        }
        assert!(import_loose(r, "../x", "a.pdf", b"x").is_err());
        assert!(import_loose(r, "2025", "a.pdf", b"x").is_err(), "a Regal is no Akte");
        assert!(view(r, "../x").is_err());
    }

    #[test]
    fn refiled_documents_take_a_free_number() {
        let (tmp, id, ch) = akte();
        let r = tmp.path();
        for f in ["a.pdf", "b.pdf"] {
            put(r, &format!("{id}/{f}"), f);
        }
        assign(r, &id, "a.pdf", "Erstantrag").unwrap();
        assign(r, &id, "b.pdf", "Erstantrag").unwrap();
        unassign(r, &format!("{id}/01 Akte/01 Erstantrag.pdf")).unwrap();
        age(&r.join(&id).join("Erstantrag.pdf"));
        let page = assign(r, &id, "Erstantrag.pdf", "Erstantrag").unwrap();
        assert_eq!(names(&ch), ["01 Erstantrag.pdf", "02 Erstantrag (2).pdf"]);
        assert_eq!(page, format!("{id}/01 Akte/01 Erstantrag.pdf"), "the file just filed");
        assert_eq!(fs::read_to_string(ch.join("01 Erstantrag.pdf")).unwrap(), "a.pdf");
    }

    #[test]
    fn system_files_in_any_letter_case_are_no_documents() {
        let (tmp, id, _) = akte();
        let r = tmp.path();
        for f in ["Cover.JPG", "Desktop.ini", "THUMBS.DB", "__buchapp_tmp_x_0", "~$Antrag.docx", "echt.pdf"] {
            put(r, &format!("{id}/{f}"), "x");
        }
        let v = view(r, &id).unwrap();
        assert_eq!(v.loose.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(), ["echt.pdf"]);
    }

    #[test]
    fn a_half_adopted_year_can_be_finished() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        write(r, "2025/regal.json", "{}");
        write(r, "2025/A/buch.json", "{\"art\":\"akte\"}");
        write(r, "2025/A/a.pdf", "a");
        write(r, "2025/B/b.pdf", "b");
        assert_eq!(adoptable(r, "2025"), 1);
        assert_eq!(adopt(r, "2025", None).unwrap(), ["2025/B"]);
        assert_eq!(adoptable(r, "2025"), 0);
    }
}
