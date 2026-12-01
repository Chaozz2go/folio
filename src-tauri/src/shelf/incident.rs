//! Incident books ("art": "incident" in buch.json): every page is one incident
//! with its fields in the front matter, a fixed outline and a timeline.

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use super::ops::{create_book, create_chapter, create_page, rename_entry, set_book_style, set_meta_key};
use super::scan::load_book;
use super::{BookSummary, Chapter, Result, ShelfError};

pub const KIND: &str = "incident";
/// Statuses in their order; the last two count as done.
pub const STATUSES: [&str; 4] = ["offen", "in Bearbeitung", "gelöst", "geschlossen"];
pub const PRIORITIES: [&str; 4] = ["P1", "P2", "P3", "P4"];
const TIMELINE: &str = "Zeitlinie";
const CLAIMS: &str = ".buchapp/incidents";

/// One incident, as the overview shows it.
#[derive(Serialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Incident {
    pub page_id: String,
    pub number: String,
    pub title: String,
    pub status: String,
    pub priority: String,
    pub systems: String,
    pub start: String,
    pub end: String,
    pub owner: String,
    pub modified: Option<u64>,
}

/// The `key: value` lines of a leading front matter block.
pub fn front_matter(md: &str) -> Vec<(String, String)> {
    let md = md.strip_prefix('\u{feff}').unwrap_or(md);
    let Some(rest) = md.strip_prefix("---\n") else { return vec![] };
    let Some(end) = rest.find("\n---") else { return vec![] };
    rest[..end]
        .lines()
        .filter_map(|l| l.split_once(':'))
        .map(|(k, v)| (k.trim().to_string(), unquote(v.trim()).to_string()))
        .collect()
}

fn unquote(v: &str) -> &str {
    v.strip_prefix('"').and_then(|v| v.strip_suffix('"')).unwrap_or(v)
}

fn field<'a>(fm: &'a [(String, String)], key: &str) -> &'a str {
    fm.iter().find(|(k, _)| k == key).map_or("", |(_, v)| v.as_str())
}

pub fn is_open(status: &str) -> bool {
    !matches!(status, "gelöst" | "geschlossen")
}

/// Open incidents of an incident book (`dir` is the book folder).
pub fn count_open(dir: &Path, chapters: &[Chapter]) -> usize {
    let Some(root) = dir.parent() else { return 0 };
    chapters
        .iter()
        .flat_map(|c| &c.pages)
        .filter(|p| p.id.ends_with(".md"))
        .filter_map(|p| fs::read_to_string(root.join(&p.id)).ok())
        .filter(|md| {
            let fm = front_matter(md);
            !field(&fm, "nummer").is_empty() && is_open(field(&fm, "status"))
        })
        .count()
}

/// Every incident of the book, newest number first.
pub fn list(root: &Path, book_id: &str) -> Result<Vec<Incident>> {
    let book = load_book(root, book_id)?;
    let mut out: Vec<Incident> = book
        .chapters
        .iter()
        .flat_map(|c| &c.pages)
        .filter(|p| p.id.ends_with(".md"))
        .filter_map(|p| {
            let md = fs::read_to_string(root.join(&p.id)).ok()?;
            let fm = front_matter(&md);
            let number = field(&fm, "nummer").to_string();
            if number.is_empty() {
                return None;
            }
            let title = p.title.strip_prefix(&number).map(str::trim).unwrap_or(&p.title).to_string();
            Some(Incident {
                page_id: p.id.clone(),
                title,
                status: field(&fm, "status").to_string(),
                priority: field(&fm, "prioritaet").to_string(),
                systems: field(&fm, "systeme").to_string(),
                start: field(&fm, "beginn").to_string(),
                end: field(&fm, "ende").to_string(),
                owner: field(&fm, "verantwortlich").to_string(),
                modified: p.modified,
                number,
            })
        })
        .collect();
    out.sort_by(|a, b| b.number.cmp(&a.number));
    Ok(out)
}

/// A new incident book with a chapter for the current year.
pub fn create_book_for_incidents(root: &Path, title: &str, year: &str) -> Result<BookSummary> {
    let book = create_book(root, title)?;
    set_meta_key(root, &book.id, "art", Value::String(KIND.into()))?;
    set_meta_key(root, &book.id, "farbe", Value::String("#9b3b34".into()))?;
    let _ = set_book_style(root, &book.id, Some("Störungen, Maßnahmen und Ursachen"), Some("siren"));
    // The empty "Kapitel 1 / Seite 1" of a new book becomes the year's chapter.
    let fresh = load_book(root, &book.id)?;
    if let Some(chapter) = fresh.chapters.first() {
        for page in &chapter.pages {
            // the fresh, empty "Seite 1"
            let _ = fs::remove_file(root.join(&page.id));
        }
        rename_entry(root, &chapter.id, year)?;
    }
    super::ops::summary(root, &book.id)
}

/// What a new incident starts with.
pub struct NewIncident<'a> {
    pub title: &'a str,
    pub priority: &'a str,
    pub systems: &'a str,
    pub owner: &'a str,
    /// Local time as `YYYY-MM-DD HH:MM`.
    pub now: &'a str,
    /// The first timeline line (already formatted, see the frontend).
    pub opened_line: &'a str,
}

fn clean(s: &str) -> String {
    s.replace(['\n', '\r'], " ").trim().to_string()
}

/// Creates the incident page (in the year's chapter) with the next free number;
/// returns its id.
pub fn create(root: &Path, book_id: &str, new: &NewIncident) -> Result<String> {
    let year = new.now.get(..4).filter(|y| y.bytes().all(|b| b.is_ascii_digit())).ok_or_else(|| {
        ShelfError::Invalid(format!("time: {}", new.now))
    })?;
    let book = load_book(root, book_id)?;
    let chapter_id = match book.chapters.iter().find(|c| c.title == year) {
        Some(c) => c.id.clone(),
        None => create_chapter(root, book_id, year)?.id,
    };
    let number = claim_number(root, book_id, year)?;
    let priority = if PRIORITIES.contains(&new.priority) { new.priority } else { "P3" };
    let title = clean(new.title);
    let title = if title.is_empty() { "Neuer Incident".to_string() } else { title };
    let md = format!(
        "---\nnummer: {number}\nstatus: offen\nprioritaet: {priority}\nsysteme: {}\nbeginn: {}\nende: \nverantwortlich: {}\n---\n\
         # {number} {title}\n\n\
         ## Zusammenfassung\n\nWas ist passiert?\n\n\
         ## Auswirkung\n\nWer oder was ist betroffen?\n\n\
         ## {TIMELINE}\n\n- {}\n\n\
         ## Maßnahmen\n\n- [ ] \n\n\
         ## Ursache\n\nNoch unbekannt.\n\n\
         ## Lessons Learned\n\nWas machen wir künftig anders?\n",
        clean(new.systems),
        clean(new.now),
        clean(new.owner),
        clean(new.opened_line),
    );
    Ok(create_page(root, &chapter_id, &format!("{number} {title}"), None, &md)?.id)
}

/// The next number `INC-<year>-NNNN` of the book. Two people creating an incident at
/// the same moment get different numbers: each number is claimed with a file that
/// only one of them can create.
fn claim_number(root: &Path, book_id: &str, year: &str) -> Result<String> {
    let prefix = format!("INC-{year}-");
    let highest = list(root, book_id)?
        .iter()
        .filter_map(|i| i.number.strip_prefix(&prefix)?.parse::<u32>().ok())
        .max()
        .unwrap_or(0);
    let dir = root.join(CLAIMS).join(super::names::sanitize_name(book_id));
    fs::create_dir_all(&dir)?;
    for n in highest + 1..highest + 1000 {
        let number = format!("{prefix}{n:04}");
        match fs::OpenOptions::new().write(true).create_new(true).open(dir.join(&number)) {
            Ok(_) => return Ok(number),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        }
    }
    Err(ShelfError::Invalid("Keine freie Incident-Nummer".into()))
}

/// Adds `line` as the last entry of the timeline (creating the section if needed).
pub fn add_timeline_line(md: &str, line: &str) -> String {
    let entry = format!("- {}", clean(line));
    let lines: Vec<&str> = md.split('\n').collect();
    let is_heading = |l: &str| l.starts_with('#');
    let Some(head) = lines.iter().position(|l| {
        l.starts_with("##") && l.trim_start_matches('#').trim().eq_ignore_ascii_case(TIMELINE)
    }) else {
        let mut out = md.trim_end_matches('\n').to_string();
        out.push_str(&format!("\n\n## {TIMELINE}\n\n{entry}\n"));
        return out;
    };
    let end = lines[head + 1..].iter().position(|l| is_heading(l)).map_or(lines.len(), |i| head + 1 + i);
    // After the last list line of the section (items and their indented continuations).
    let last_item = (head + 1..end).rev().find(|&i| lines[i].starts_with("- ") || (lines[i].starts_with("  ") && !lines[i].trim().is_empty()));
    let mut out: Vec<String> = lines.iter().map(|s| s.to_string()).collect();
    match last_item {
        Some(i) => out.insert(i + 1, entry),
        None => {
            // An empty section: the list goes right below the heading.
            out.insert(head + 1, String::new());
            out.insert(head + 2, entry);
            if head + 3 < out.len() && !out[head + 3].is_empty() {
                out.insert(head + 3, String::new());
            }
        }
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new<'a>(title: &'a str, now: &'a str) -> NewIncident<'a> {
        NewIncident { title, priority: "P2", systems: "Exchange", owner: "Anna", now, opened_line: "**01.12. 14:02** Anna: Incident eröffnet" }
    }

    #[test]
    fn incidents_get_numbers_fields_and_an_outline() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book_for_incidents(root, "Incidents", "2026").unwrap();
        assert_eq!(book.kind.as_deref(), Some(KIND));
        assert_eq!(book.open_incidents, Some(0));
        let loaded = load_book(root, &book.id).unwrap();
        assert_eq!(loaded.chapters.len(), 1);
        assert_eq!(loaded.chapters[0].title, "2026");
        assert!(loaded.chapters[0].pages.is_empty());

        let a = create(root, &book.id, &new("Mail weg", "2026-12-01 14:02")).unwrap();
        let b = create(root, &book.id, &new("VPN langsam", "2026-12-01 15:00")).unwrap();
        let c = create(root, &book.id, &new("Neujahr", "2027-01-01 00:10")).unwrap();
        assert!(a.ends_with("/01 INC-2026-0001 Mail weg.md"), "{a}");
        assert!(b.contains("INC-2026-0002"));
        assert!(c.contains("/02 2027/") && c.contains("INC-2027-0001"), "{c}");

        let md = fs::read_to_string(root.join(&a)).unwrap();
        let fm = front_matter(&md);
        assert_eq!(field(&fm, "status"), "offen");
        assert_eq!(field(&fm, "prioritaet"), "P2");
        assert!(md.contains("## Zeitlinie\n\n- **01.12. 14:02** Anna: Incident eröffnet\n"));

        let all = list(root, &book.id).unwrap();
        assert_eq!(all.iter().map(|i| i.number.as_str()).collect::<Vec<_>>(), ["INC-2027-0001", "INC-2026-0002", "INC-2026-0001"]);
        assert_eq!(all[2].title, "Mail weg");
        assert_eq!(all[2].owner, "Anna");

        fs::write(root.join(&a), md.replace("status: offen", "status: gelöst")).unwrap();
        let summary = crate::shelf::ops::summary(root, &book.id).unwrap();
        assert_eq!(summary.open_incidents, Some(2));
    }

    #[test]
    fn a_number_already_claimed_is_skipped() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book_for_incidents(root, "Incidents", "2026").unwrap();
        // someone else claimed 0001 a moment ago, the page is not there yet
        let dir = root.join(CLAIMS).join(&book.id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("INC-2026-0001"), "").unwrap();
        let id = create(root, &book.id, &new("X", "2026-03-04 10:00")).unwrap();
        assert!(id.contains("INC-2026-0002"));
    }

    #[test]
    fn timeline_lines_go_to_the_end_of_the_timeline() {
        let md = "# T\n\n## Zeitlinie\n\n- **1** a\n- **2** b\n\n## Maßnahmen\n\n- [ ] x\n";
        assert_eq!(
            add_timeline_line(md, "**3** c"),
            "# T\n\n## Zeitlinie\n\n- **1** a\n- **2** b\n- **3** c\n\n## Maßnahmen\n\n- [ ] x\n"
        );
        // empty section
        assert_eq!(
            add_timeline_line("## Zeitlinie\n\n## Ursache\n", "x"),
            "## Zeitlinie\n\n- x\n\n## Ursache\n"
        );
        // no section at all; line breaks are flattened
        assert_eq!(add_timeline_line("# T\n", "a\nb"), "# T\n\n## Zeitlinie\n\n- a b\n");
        // the section is last
        assert_eq!(add_timeline_line("## Zeitlinie\n\n- a\n", "b"), "## Zeitlinie\n\n- a\n- b\n");
    }
}
