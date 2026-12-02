//! Akten ("art": "akte" in buch.json): files sorted by a document list.
//! The list is a page with `art: dokumentliste` whose first table holds the kinds
//! of documents ("Nr", "Bezeichnung"); its row order is the order in every Akte.

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use super::incident::{field, front_matter};
use super::links::markdown_pages;
use super::ops::{create_book, create_chapter, create_page, rename_entry, set_meta_key};
use super::scan::{load_book, scan_shelf};
use super::{BookSummary, Result};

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
}
