//! Incident books ("art": "incident" in buch.json): every page is one incident
//! with its fields in the front matter, a fixed outline and a timeline.
//!
//! The chapter "Vorgaben" holds what the team maintains itself: a checklist per
//! priority ("Checkliste P1" …) and the list of systems ("Systeme") with links to
//! their runbooks.

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use super::ops::{create_book, create_chapter, create_page, rename_entry, set_book_style, set_meta_key};
use super::scan::load_book;
use super::{Book, BookSummary, Chapter, Result, ShelfError};

pub const KIND: &str = "incident";
pub const PRESETS: &str = "Vorgaben";
pub const SYSTEMS_PAGE: &str = "Systeme";
pub const PRIORITIES: [&str; 4] = ["P1", "P2", "P3", "P4"];
const TIMELINE: &str = "Zeitlinie";
const CLAIMS: &str = ".buchapp/incidents";

/// The phase of an incident; older books used "offen", "in Bearbeitung", "gelöst"
/// and "geschlossen", and until 0.11 "behoben" (now part of "beobachten").
pub fn phase(status: &str) -> &'static str {
    match status.trim().to_lowercase().as_str() {
        "behoben" | "gelöst" | "beobachten" => "beobachten",
        "nachbereitung" => "nachbereitung",
        "abgeschlossen" | "geschlossen" => "abgeschlossen",
        _ => "untersuchen",
    }
}

/// Still being worked on (the disturbance is not fixed yet).
pub fn is_open(status: &str) -> bool {
    phase(status) == "untersuchen"
}

/// A follow-up task of an incident (`- [ ] text — Name bis 15.12.2026`).
#[derive(Serialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct FollowUp {
    pub text: String,
    pub owner: String,
    /// `DD.MM.YYYY` as written, or empty.
    pub due: String,
}

/// One incident, as the overview shows it.
#[derive(Serialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Incident {
    pub page_id: String,
    pub number: String,
    pub title: String,
    /// The phase (see [`phase`]).
    pub status: String,
    pub priority: String,
    pub systems: String,
    pub start: String,
    /// When it was fixed (`YYYY-MM-DD HH:MM`), or empty.
    pub resolved: String,
    pub lead: String,
    pub tech: String,
    pub comms: String,
    /// Open follow-up tasks.
    pub follow_ups: Vec<FollowUp>,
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

pub(crate) fn field<'a>(fm: &'a [(String, String)], key: &str) -> &'a str {
    fm.iter().find(|(k, _)| k == key).map_or("", |(_, v)| v.as_str())
}

/// The lines of the `## title` section (without the heading).
fn section<'a>(md: &'a str, title: &str) -> Vec<&'a str> {
    let mut out = Vec::new();
    let mut inside = false;
    for line in md.lines() {
        if is_heading(line) {
            inside = line.starts_with("##") && line.trim_start_matches('#').trim().eq_ignore_ascii_case(title);
            continue;
        }
        if inside {
            out.push(line);
        }
    }
    out
}

/// Open tasks of the "Folgeaufgaben" section.
pub fn follow_ups(md: &str) -> Vec<FollowUp> {
    section(md, "Folgeaufgaben")
        .into_iter()
        .filter_map(|l| l.trim_start().strip_prefix("- [ ]").map(str::trim))
        .filter(|t| !t.is_empty())
        .map(|t| {
            // "text — Anna bis 15.12.2026" (owner and date are optional)
            let (text, rest) = t.split_once(" — ").or_else(|| t.split_once(" -- ")).unwrap_or((t, ""));
            let (owner, due) = match rest.rsplit_once(" bis ") {
                Some((o, d)) => (o.trim(), d.trim()),
                None if rest.trim().starts_with("bis ") => ("", rest.trim()[4..].trim()),
                None => (rest.trim(), ""),
            };
            FollowUp { text: text.trim().to_string(), owner: owner.trim_start_matches('@').to_string(), due: due.to_string() }
        })
        .collect()
}

/// Open incidents of an incident book (`dir` is the folder of the book `book_id`).
pub fn count_open(dir: &Path, book_id: &str, chapters: &[Chapter]) -> usize {
    chapters
        .iter()
        .flat_map(|c| &c.pages)
        .filter(|p| p.id.ends_with(".md"))
        .filter_map(|p| p.id.strip_prefix(book_id).map(|rest| dir.join(rest.trim_start_matches('/'))))
        // From the cache while unchanged: this runs on every scan of the shelf.
        .filter_map(|path| crate::textcache::read(&path))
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
            let md = crate::textcache::read(&root.join(&p.id))?.replace("\r\n", "\n");
            let fm = front_matter(&md);
            let number = field(&fm, "nummer").to_string();
            if number.is_empty() {
                return None;
            }
            let title = p.title.strip_prefix(&number).map(str::trim).unwrap_or(&p.title).to_string();
            let or = |a: &str, b: &str| if a.is_empty() { b.to_string() } else { a.to_string() };
            Some(Incident {
                page_id: p.id.clone(),
                title,
                status: phase(field(&fm, "status")).to_string(),
                priority: field(&fm, "prioritaet").to_string(),
                systems: field(&fm, "systeme").to_string(),
                start: field(&fm, "beginn").to_string(),
                resolved: or(field(&fm, "behoben"), field(&fm, "ende")),
                lead: or(field(&fm, "leitung"), field(&fm, "verantwortlich")),
                tech: field(&fm, "technik").to_string(),
                comms: field(&fm, "kommunikation").to_string(),
                follow_ups: follow_ups(&md),
                modified: p.modified,
                number,
            })
        })
        .collect();
    out.sort_by(|a, b| b.number.cmp(&a.number));
    Ok(out)
}

const CHECKLISTS: [(&str, &str); 4] = [
    (
        "P1",
        "Kritisch: viele betroffen, sofort handeln.\n\n- [ ] Leitung festlegen\n- [ ] Statusmeldung an alle Betroffenen\n- [ ] Geschäftsführung informieren\n- [ ] Dienstleister oder Hersteller einbinden, falls nötig\n- [ ] Alle 30 Minuten eine neue Statusmeldung\n- [ ] Nachbereitung innerhalb von 5 Arbeitstagen\n",
    ),
    (
        "P2",
        "Hoch: ein wichtiger Dienst ist gestört.\n\n- [ ] Leitung festlegen\n- [ ] Betroffene informieren\n- [ ] Jede Stunde eine neue Statusmeldung\n- [ ] Nachbereitung planen\n",
    ),
    ("P3", "Mittel: eingeschränkt, eine Umgehung ist möglich.\n\n- [ ] Betroffene informieren\n- [ ] Umgehung dokumentieren\n"),
    ("P4", "Niedrig: kleine Störung.\n\n- [ ] Lösung dokumentieren\n"),
];

const SYSTEMS_TEXT: &str = "Die Systeme, die bei Incidents zur Auswahl stehen. Ein Runbook dazu ist eine Seite im Handbuch: rechte Maustaste auf die Seite, „Als Runbook markieren“, System eintragen.\n\n- Exchange\n- VPN\n- Firewall\n- Fileserver\n- Drucker\n";

fn presets_chapter(book: &Book) -> Option<&Chapter> {
    book.chapters.iter().find(|c| c.title == PRESETS)
}

fn write_presets(root: &Path, chapter_id: &str) -> Result<()> {
    for (prio, text) in CHECKLISTS {
        create_page(root, chapter_id, &format!("Checkliste {prio}"), None, &format!("# Checkliste {prio}\n\n{text}"))?;
    }
    create_page(root, chapter_id, SYSTEMS_PAGE, None, &format!("# {SYSTEMS_PAGE}\n\n{SYSTEMS_TEXT}"))?;
    Ok(())
}

/// Creates the chapter "Vorgaben" (checklists, systems) unless the book has it.
pub fn ensure_presets(root: &Path, book_id: &str) -> Result<()> {
    let book = load_book(root, book_id)?;
    if presets_chapter(&book).is_some() {
        return Ok(());
    }
    let chapter = create_chapter(root, book_id, PRESETS)?;
    write_presets(root, &chapter.id)
}

/// The tasks of the checklist for `priority` (`- [ ] …` lines).
pub fn checklist(root: &Path, book_id: &str, priority: &str) -> Vec<String> {
    let Ok(book) = load_book(root, book_id) else { return vec![] };
    let Some(page) = presets_chapter(&book)
        .and_then(|c| c.pages.iter().find(|p| p.title == format!("Checkliste {priority}")))
    else {
        return vec![];
    };
    fs::read_to_string(root.join(&page.id))
        .unwrap_or_default()
        .lines()
        .map(str::trim_end)
        .filter(|l| l.starts_with("- [ ] ") && l.len() > 6)
        .map(str::to_string)
        .collect()
}

/// A new incident book: the chapter "Vorgaben" and one for the current year.
pub fn create_book_for_incidents(root: &Path, title: &str, year: &str) -> Result<BookSummary> {
    let book = create_book(root, title)?;
    set_meta_key(root, &book.id, "art", Value::String(KIND.into()))?;
    set_meta_key(root, &book.id, "farbe", Value::String("#9b3b34".into()))?;
    let _ = set_book_style(root, &book.id, Some("Störungen, Maßnahmen und Ursachen"), Some("siren"));
    // The empty "Kapitel 1 / Seite 1" of a new book becomes "Vorgaben".
    let fresh = load_book(root, &book.id)?;
    match fresh.chapters.first() {
        Some(chapter) => {
            for page in &chapter.pages {
                // the fresh, empty "Seite 1"
                let _ = fs::remove_file(root.join(&page.id));
            }
            let presets = rename_entry(root, &chapter.id, PRESETS)?;
            write_presets(root, &presets)?;
        }
        None => ensure_presets(root, &book.id)?,
    }
    create_chapter(root, &book.id, year)?;
    super::ops::summary(root, &book.id)
}

/// What a new incident starts with.
pub struct NewIncident<'a> {
    pub title: &'a str,
    pub priority: &'a str,
    pub systems: &'a str,
    /// Who opens it: the first lead.
    pub owner: &'a str,
    /// Local time as `YYYY-MM-DD HH:MM`.
    pub now: &'a str,
    /// The first timeline line (already formatted, see the frontend).
    pub opened_line: &'a str,
}

fn clean(s: &str) -> String {
    s.replace(['\n', '\r'], " ").trim().to_string()
}

/// Creates the incident page (in the year's chapter) with the next free number and
/// the checklist of its priority; returns its id.
pub fn create(root: &Path, book_id: &str, new: &NewIncident) -> Result<String> {
    let year = new.now.get(..4).filter(|y| y.bytes().all(|b| b.is_ascii_digit())).ok_or_else(|| {
        ShelfError::Invalid(format!("time: {}", new.now))
    })?;
    ensure_presets(root, book_id)?;
    let book = load_book(root, book_id)?;
    let chapter_id = match book.chapters.iter().find(|c| c.title == year) {
        Some(c) => c.id.clone(),
        None => create_chapter(root, book_id, year)?.id,
    };
    let number = claim_number(root, book_id, year)?;
    let priority = if PRIORITIES.contains(&new.priority) { new.priority } else { "P3" };
    let title = clean(new.title);
    let title = if title.is_empty() { "Neuer Incident".to_string() } else { title };
    let mut tasks = checklist(root, book_id, priority);
    if tasks.is_empty() {
        tasks.push("- [ ] ".to_string());
    }
    let md = format!(
        "---\nnummer: {number}\nstatus: untersuchen\nprioritaet: {priority}\nsysteme: {}\nbeginn: {}\nbehoben: \n\
         leitung: {}\ntechnik: \nkommunikation: \n---\n\
         # {number} {title}\n\n\
         ## Zusammenfassung\n\nWas ist passiert?\n\n\
         ## Auswirkung\n\nWer oder was ist betroffen?\n\n\
         ## {TIMELINE}\n\n- {}\n\n\
         ## Maßnahmen\n\n{}\n\n\
         ## Ursache\n\nNoch unbekannt.\n\n\
         ## Lessons Learned\n\nWas machen wir künftig anders?\n\n\
         ## Folgeaufgaben\n\n- [ ] \n",
        clean(new.systems),
        clean(new.now),
        clean(new.owner),
        clean(new.opened_line),
        tasks.join("\n"),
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

/// The text of a timeline entry as one list item: further lines become line breaks inside it
/// (indented, blank lines dropped), and a line that would start Markdown of its own is kept as text.
pub fn entry_text(text: &str) -> String {
    #[derive(PartialEq)]
    enum Last {
        Start,
        Text,
        List,
        Image,
    }
    let mut out = String::new();
    let mut last = Last::Start;
    for raw in text.split('\n').map(|l| l.trim_end_matches('\r')) {
        if raw.trim().is_empty() {
            continue;
        }
        if let Some((level, md)) = list_line(raw) {
            out.push_str(if last == Last::List { "\n" } else { "\n\n" });
            out.push_str(&format!("  {}{md}", "  ".repeat(level)));
            last = Last::List;
            continue;
        }
        let l = raw.trim();
        let image = l.starts_with("![");
        if last == Last::Start {
            out.push_str(l);
        } else {
            out.push_str(if image || last == Last::List { "\n\n  " } else { "  \n  " });
            out.push_str(&keep_as_text(l));
        }
        last = if image { Last::Image } else { Last::Text };
    }
    out
}

/// A list line as written or pasted ("- x", "* x", "• x", "1. x", "2) x"; from Word also
/// "o<Tab>x" and "§<Tab>x" one level down): its level and Markdown (same as the editor's `listLine`).
fn list_line(raw: &str) -> Option<(usize, String)> {
    let body = raw.trim_start_matches([' ', '\t']);
    let indent: usize = raw[..raw.len() - body.len()].chars().map(|c| if c == '\t' { 2 } else { 1 }).sum();
    let gap = |rest: &str, tab_only: bool| {
        let after = rest.trim_start_matches(if tab_only { &['\t'][..] } else { &[' ', '\t'][..] });
        (after.len() < rest.len() && !after.trim().is_empty()).then(|| after.trim().to_string())
    };
    let mut chars = body.chars();
    let first = chars.next()?;
    let rest = chars.as_str();
    if "-*+•·▪◦‣".contains(first) {
        return gap(rest, false).map(|t| (indent / 2, format!("- {t}")));
    }
    if first == 'o' || first == '§' {
        let word = if first == 'o' { 1 } else { 2 };
        // After a tab or several spaces ("o weiter" stays text).
        let spaced = rest.starts_with("  ").then(|| rest.trim().to_string()).filter(|t| !t.is_empty());
        return gap(rest, true).or(spaced).map(|t| ((indent / 2).max(word), format!("- {t}")));
    }
    let digits = body.chars().take_while(char::is_ascii_digit).count();
    if (1..=3).contains(&digits) {
        let after = &body[digits..];
        if let Some(rest) = after.strip_prefix('.').or_else(|| after.strip_prefix(')')) {
            return gap(rest, false).map(|t| (indent / 2, format!("{}. {t}", &body[..digits])));
        }
    }
    None
}

/// Escapes what would make a line a list item, heading, quote, numbered item, code fence or
/// heading underline of its own (same rules as the editor's `keepLineAsText`).
fn keep_as_text(line: &str) -> String {
    let rest_is_gap = |rest: &str| rest.is_empty() || rest.starts_with(char::is_whitespace);
    // "- x", "* x", "+ x", "> x", "# x" … "###### x"
    if let Some(c) = line.chars().next()
        && "-*+>".contains(c)
        && rest_is_gap(&line[1..])
    {
        return format!("\\{line}");
    }
    let hashes = line.chars().take_while(|&c| c == '#').count();
    if (1..=6).contains(&hashes) && rest_is_gap(&line[hashes..]) {
        return format!("\\{line}");
    }
    // "1. x" / "2) x"
    let digits = line.chars().take_while(char::is_ascii_digit).count();
    if digits > 0 && line[digits..].starts_with(['.', ')']) && rest_is_gap(&line[digits + 1..]) {
        return format!("{}\\{}", &line[..digits], &line[digits..]);
    }
    // a code fence, or a line only of - or = (a heading underline / rule)
    if line.starts_with("```") || line.starts_with("~~~") {
        return format!("\\{line}");
    }
    let bare = line.trim_end();
    if bare.len() >= 2 && (bare.chars().all(|c| c == '-') || bare.chars().all(|c| c == '=')) {
        return format!("\\{line}");
    }
    line.to_string()
}

/// A Markdown heading line ("## Zeitlinie"); "#4711" in an entry's text is none.
fn is_heading(line: &str) -> bool {
    let hashes = line.chars().take_while(|&c| c == '#').count();
    (1..=6).contains(&hashes) && line[hashes..].chars().next().is_none_or(char::is_whitespace)
}

/// Adds `line` as the last entry of the timeline (creating the section if needed).
pub fn add_timeline_line(md: &str, line: &str) -> String {
    let entry = format!("- {}", entry_text(line));
    let lines: Vec<&str> = md.split('\n').collect();
    let Some(head) = lines.iter().position(|l| {
        l.starts_with("##") && l.trim_start_matches('#').trim().eq_ignore_ascii_case(TIMELINE)
    }) else {
        let mut out = md.trim_end_matches('\n').to_string();
        out.push_str(&format!("\n\n## {TIMELINE}\n\n{entry}\n"));
        return out;
    };
    let end = lines[head + 1..].iter().position(|l| is_heading(l)).map_or(lines.len(), |i| head + 1 + i);
    // After the last entry of the section's list with the lines continuing it (the editor writes
    // them without indent after a line break), up to the first blank line.
    let last_item = (head + 1..end).rev().find(|&i| lines[i].starts_with("- ")).map(|first| {
        let mut i = first;
        while i + 1 < end {
            let next = lines[i + 1];
            if next.starts_with("- ") { break; }
            if next.trim().is_empty() {
                // A picture, list or paragraph of the same entry (indented) after a blank line.
                if i + 2 < end && lines[i + 2].starts_with("  ") && !lines[i + 2].trim().is_empty() {
                    i += 1;
                    continue;
                }
                break;
            }
            i += 1;
        }
        i
    });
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

    fn new<'a>(title: &'a str, prio: &'a str, now: &'a str) -> NewIncident<'a> {
        NewIncident { title, priority: prio, systems: "Exchange", owner: "Anna", now, opened_line: "**01.12. 14:02** Anna: Incident eröffnet" }
    }

    #[test]
    fn incidents_get_numbers_fields_checklists_and_an_outline() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book_for_incidents(root, "Incidents", "2026").unwrap();
        assert_eq!(book.kind.as_deref(), Some(KIND));
        assert_eq!(book.open_incidents, Some(0));
        let loaded = load_book(root, &book.id).unwrap();
        assert_eq!(loaded.chapters.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(), [PRESETS, "2026"]);
        assert_eq!(loaded.chapters[0].pages.len(), 5);
        assert!(loaded.chapters[1].pages.is_empty());

        let a = create(root, &book.id, &new("Mail weg", "P1", "2026-12-01 14:02")).unwrap();
        let b = create(root, &book.id, &new("VPN langsam", "P4", "2026-12-01 15:00")).unwrap();
        let c = create(root, &book.id, &new("Neujahr", "P3", "2027-01-01 00:10")).unwrap();
        assert!(a.ends_with("/01 INC-2026-0001 Mail weg.md"), "{a}");
        assert!(b.contains("INC-2026-0002"));
        assert!(c.contains("/03 2027/") && c.contains("INC-2027-0001"), "{c}");

        let md = fs::read_to_string(root.join(&a)).unwrap();
        let fm = front_matter(&md);
        assert_eq!(field(&fm, "status"), "untersuchen");
        assert_eq!(field(&fm, "leitung"), "Anna");
        assert!(md.contains("## Zeitlinie\n\n- **01.12. 14:02** Anna: Incident eröffnet\n"));
        assert!(md.contains("## Maßnahmen\n\n- [ ] Leitung festlegen\n"), "P1 checklist");
        assert!(md.contains("- [ ] Geschäftsführung informieren\n"));
        let p4 = fs::read_to_string(root.join(&b)).unwrap();
        assert!(p4.contains("## Maßnahmen\n\n- [ ] Lösung dokumentieren\n\n"));

        let all = list(root, &book.id).unwrap();
        assert_eq!(all.iter().map(|i| i.number.as_str()).collect::<Vec<_>>(), ["INC-2027-0001", "INC-2026-0002", "INC-2026-0001"]);
        assert_eq!(all[2].title, "Mail weg");
        assert_eq!(all[2].lead, "Anna");

        fs::write(root.join(&a), md.replace("status: untersuchen", "status: behoben")).unwrap();
        let summary = crate::shelf::ops::summary(root, &book.id).unwrap();
        assert_eq!(summary.open_incidents, Some(2));
    }

    #[test]
    fn old_books_get_their_presets_and_old_states_are_understood() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book(root, "Alt").unwrap();
        set_meta_key(root, &book.id, "art", Value::String(KIND.into())).unwrap();
        create(root, &book.id, &new("X", "P2", "2026-03-04 10:00")).unwrap();
        let loaded = load_book(root, &book.id).unwrap();
        assert!(loaded.chapters.iter().any(|c| c.title == PRESETS));
        assert_eq!(phase("gelöst"), "beobachten");
        assert_eq!(phase("behoben"), "beobachten");
        assert_eq!(phase("geschlossen"), "abgeschlossen");
        assert_eq!(phase("in Bearbeitung"), "untersuchen");
        assert!(is_open("offen") && !is_open("beobachten"));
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
        let id = create(root, &book.id, &new("X", "P3", "2026-03-04 10:00")).unwrap();
        assert!(id.contains("INC-2026-0002"));
    }

    #[test]
    fn open_follow_ups_with_owner_and_date() {
        let md = "# T\n\n## Folgeaufgaben\n\n- [ ] Vier-Augen-Prinzip — Anna bis 15.12.2026\n- [x] Erledigt — Tom\n- [ ] Nur Text\n- [ ] Doku — @Max\n- [ ] \n\n## Anderes\n\n- [ ] gehört nicht dazu\n";
        assert_eq!(
            follow_ups(md),
            [
                FollowUp { text: "Vier-Augen-Prinzip".into(), owner: "Anna".into(), due: "15.12.2026".into() },
                FollowUp { text: "Nur Text".into(), owner: "".into(), due: "".into() },
                FollowUp { text: "Doku".into(), owner: "Max".into(), due: "".into() },
            ]
        );
    }

    #[test]
    fn a_timeline_entry_keeps_its_lines_and_stays_one_entry() {
        assert_eq!(entry_text("Kopf: erste\r\n\n- zweite\n# drei\n2) vier\n![Bild](../bilder/s.png)"), "Kopf: erste\n\n  - zweite\n\n  \\# drei\n\n  2. vier\n\n  ![Bild](../bilder/s.png)");
        // only what really starts Markdown (same rules as the editor)
        assert_eq!(entry_text("a\n**Ursache:** DNS\n-> weiter\n#3 offen\n+1\n```\n---"), "a  \n  **Ursache:** DNS  \n  -> weiter  \n  #3 offen  \n  +1  \n  \\```  \n  \\---");
        // a line "#4711 …" in an entry does not end the timeline
        let md = "## Zeitlinie\n\n- **1** a  \n#4711 eröffnet\n- **2** b\n\n## Ursache\n";
        assert_eq!(add_timeline_line(md, "**3** c"), "## Zeitlinie\n\n- **1** a  \n#4711 eröffnet\n- **2** b\n- **3** c\n\n## Ursache\n");
        // text after the list stays after the new entry
        let md = "## Zeitlinie\n\n- **1** a\n\nNachtrag\n";
        assert_eq!(add_timeline_line(md, "**2** b"), "## Zeitlinie\n\n- **1** a\n- **2** b\n\nNachtrag\n");
        // after an entry whose second line the editor wrote without indent
        let md = "## Zeitlinie\n\n- **1** a  \nzweite Zeile  \n![x](../bilder/x.png)\n\n## Ursache\n";
        assert_eq!(
            add_timeline_line(md, "**2** b"),
            "## Zeitlinie\n\n- **1** a  \nzweite Zeile  \n![x](../bilder/x.png)\n- **2** b\n\n## Ursache\n"
        );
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
        // no section at all; further lines stay inside the entry
        assert_eq!(add_timeline_line("# T\n", "a\nb"), "# T\n\n## Zeitlinie\n\n- a  \n  b\n");
        // A list inside an entry stays a list; the next entry comes after it.
        let pasted = "Geprüft:\n•\tFirewall\no\tRegel 12\n•\tDNS\n  - Forwarder\nDanach neu gestartet\n1) eins\n2) zwei";
        assert_eq!(
            entry_text(pasted),
            "Geprüft:\n\n  - Firewall\n    - Regel 12\n  - DNS\n    - Forwarder\n\n  Danach neu gestartet\n\n  1. eins\n  2. zwei"
        );
        assert_eq!(entry_text("a\no weiter\n-> x\n+1\n# Titel"), "a  \n  o weiter  \n  -> x  \n  +1  \n  \\# Titel");
        assert_eq!(entry_text("- a\n- b"), "\n\n  - a\n  - b");
        let md = add_timeline_line("## Zeitlinie\n\n- **1** a\n\n## Ursache\n", "**2** b\n- x\n- y\ndanach");
        assert_eq!(md, "## Zeitlinie\n\n- **1** a\n- **2** b\n\n  - x\n  - y\n\n  danach\n\n## Ursache\n");
        assert_eq!(
            add_timeline_line(&md, "**3** c"),
            "## Zeitlinie\n\n- **1** a\n- **2** b\n\n  - x\n  - y\n\n  danach\n- **3** c\n\n## Ursache\n"
        );
        // the section is last
        assert_eq!(add_timeline_line("## Zeitlinie\n\n- a\n", "b"), "## Zeitlinie\n\n- a\n- b\n");
    }

    #[test]
    fn counts_open_incidents_of_a_book_in_a_regal() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        std::fs::create_dir_all(r.join("2025")).unwrap();
        std::fs::write(r.join("2025/regal.json"), "{}").unwrap();
        let book = create_book_for_incidents(r, "Incidents", "2026").unwrap();
        std::fs::rename(r.join(&book.id), r.join("2025").join(&book.id)).unwrap();
        let id = format!("2025/{}", book.id);
        create(r, &id, &new("X", "P2", "2026-03-04 10:00")).unwrap();
        let summary = crate::shelf::ops::summary(r, &id).unwrap();
        assert_eq!(summary.open_incidents, Some(1));
    }
}
