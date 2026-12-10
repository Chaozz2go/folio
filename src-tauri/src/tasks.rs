//! "Meine Aufgaben": open checkboxes that name the user (`@Anna`, `— Anna`) or,
//! in the own books, carry a date (`bis 15.12.2026`).

use crate::shelf::scan::{load_book, scan_shelf};
use crate::shelf::{Result, ShelfError};
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub page_id: String,
    pub book_id: String,
    pub book_title: String,
    pub page_title: String,
    /// Line of the checkbox in the file (0-based), to tick it off.
    pub line: usize,
    /// The text after `- [ ] `.
    pub text: String,
    /// `DD.MM.YYYY` (year added when missing), or empty.
    pub due: String,
    /// The task names the user.
    pub mine: bool,
}

/// Whether `line` names `user` as `@Name`, `@Vorname`, `— Name` or `— Vorname`.
pub fn names(line: &str, user: &str) -> bool {
    names_with(line, user, &["@", "— ", "-- "])
}

/// Whether `line` mentions `user` with `@Name` or `@Vorname`.
pub fn mentioned(line: &str, user: &str) -> bool {
    names_with(line, user, &["@"])
}

fn names_with(line: &str, user: &str, markers: &[&str]) -> bool {
    let line = line.to_lowercase();
    let user = user.trim().to_lowercase();
    if user.is_empty() {
        return false;
    }
    let first = user.split_whitespace().next().unwrap_or(&user).to_string();
    let mut candidates = vec![user.clone()];
    if first != user {
        candidates.push(first);
    }
    for name in candidates {
        for marker in markers {
            let needle = format!("{marker}{name}");
            let mut from = 0;
            while let Some(i) = line[from..].find(&needle) {
                let start = from + i;
                let end = start + needle.len();
                // "admin@chris…" is a mail address, not a mention
                if *marker == "@" && line[..start].chars().next_back().is_some_and(|c| c.is_alphanumeric() || c == '.') {
                    from = end;
                    continue;
                }
                // the name must end there ("@Chris" is not "@Christine")
                if !line[end..].chars().next().is_some_and(char::is_alphanumeric) {
                    return true;
                }
                from = end;
            }
        }
    }
    false
}

/// The due date of a task: `bis 15.12.2026`, `bis 15.12.` (this year) or any `15.12.2026`.
pub fn due_date(text: &str, this_year: i32) -> String {
    let bytes = text.as_bytes();
    let mut i = 0;
    let mut best: Option<String> = None;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() && (i == 0 || !bytes[i - 1].is_ascii_digit()) {
            let rest = &text[i..];
            let parts: Vec<&str> = rest.splitn(3, '.').collect();
            if parts.len() >= 2 {
                let d = parts[0];
                let m = parts[1];
                let year: String = parts.get(2).map(|y| y.chars().take_while(char::is_ascii_digit).collect()).unwrap_or_default();
                let ok_dm = (1..=2).contains(&d.len())
                    && d.bytes().all(|b| b.is_ascii_digit())
                    && (1..=2).contains(&m.len())
                    && m.bytes().all(|b| b.is_ascii_digit());
                if ok_dm {
                    let (dn, mn): (u32, u32) = (d.parse().unwrap_or(0), m.parse().unwrap_or(0));
                    let after_bis = text[..i].trim_end().to_lowercase().ends_with("bis");
                    let has_year = year.len() == 4;
                    if (1..=31).contains(&dn) && (1..=12).contains(&mn) && (has_year || (after_bis && parts.len() == 3)) {
                        let y = if has_year { year } else { this_year.to_string() };
                        let found = format!("{dn:02}.{mn:02}.{y}");
                        if after_bis {
                            return found;
                        }
                        best.get_or_insert(found);
                    }
                }
            }
        }
        i += 1;
    }
    best.unwrap_or_default()
}

/// The open tasks of a page: (line, text).
pub fn open_tasks(md: &str) -> Vec<(usize, String)> {
    let mut out = Vec::new();
    let mut code = false;
    for (n, line) in md.lines().enumerate() {
        let t = line.trim_start();
        if t.starts_with("```") {
            code = !code;
            continue;
        }
        if code {
            continue;
        }
        if let Some(text) = t.strip_prefix("- [ ] ").or_else(|| t.strip_prefix("* [ ] ")) {
            let text = text.trim();
            if !text.is_empty() {
                out.push((n, text.to_string()));
            }
        }
    }
    out
}

/// Every open task of the shelf that names `user`; with `dated`, also those with a date.
pub fn find(root: &Path, user: &str, dated: bool, this_year: i32) -> Result<Vec<Task>> {
    let mut out = Vec::new();
    for summary in scan_shelf(root)? {
        let Ok(book) = load_book(root, &summary.id) else { continue };
        for page in book.chapters.iter().flat_map(|c| &c.pages) {
            if !page.id.to_lowercase().ends_with(".md") {
                continue;
            }
            // Unchanged pages come from the cache (no reading on a network drive).
            let Some(md) = crate::textcache::read(&root.join(&page.id)) else { continue };
            for (line, text) in open_tasks(&md.replace("\r\n", "\n")) {
                let mine = names(&text, user);
                let due = due_date(&text, this_year);
                if mine || (dated && !due.is_empty()) {
                    out.push(Task {
                        page_id: page.id.clone(),
                        book_id: summary.id.clone(),
                        book_title: summary.title.clone(),
                        page_title: page.title.clone(),
                        line,
                        text,
                        due,
                        mine,
                    });
                }
            }
        }
    }
    Ok(out)
}

/// Where someone mentions the user (`@Name`) outside a task: in a page's text (also its timeline)
/// or in an open comment.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Mention {
    pub page_id: String,
    pub book_id: String,
    pub book_title: String,
    pub page_title: String,
    /// Line in the page (0-based); 0 for a comment.
    pub line: usize,
    /// The line (or comment) as plain text.
    pub text: String,
    /// The comment's id, when the mention is in a comment.
    pub comment: Option<String>,
    /// Who wrote the comment ("" for the page's text).
    pub by: String,
    /// When the comment was written (ms; 0 for the page's text).
    pub at: u64,
    /// A line of text (no comment, no incident's timeline) that may leave the page when done.
    pub removable: bool,
}

/// A line of Markdown as plain text: without list, quote and heading marks and emphasis.
fn plain_line(line: &str) -> String {
    let mut t = line.trim();
    for prefix in ["- ", "* ", "+ ", "> "] {
        if let Some(rest) = t.strip_prefix(prefix) {
            t = rest.trim_start();
        }
    }
    let t = t.trim_start_matches('#').trim_start();
    let t: String = t.replace("**", "").replace("__", "").replace('`', "");
    let t = t.trim_end_matches('\\').trim();
    t.chars().take(200).collect()
}

/// The ids of the pages that have a comment folder.
fn commented_pages(root: &Path) -> std::collections::HashSet<String> {
    fn walk(dir: &Path, rel: &str, out: &mut std::collections::HashSet<String>) {
        let Ok(entries) = fs::read_dir(dir) else { return };
        for e in entries.flatten() {
            if !e.path().is_dir() {
                continue;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            let id = if rel.is_empty() { name } else { format!("{rel}/{name}") };
            // A page's folder holds its comments (.json); a book's or chapter's holds folders.
            let has_comments = fs::read_dir(e.path())
                .map(|it| it.flatten().any(|f| f.path().extension().is_some_and(|x| x == "json")))
                .unwrap_or(false);
            if has_comments {
                out.insert(id);
            } else {
                walk(&e.path(), &id, out);
            }
        }
    }
    let mut out = std::collections::HashSet::new();
    walk(&root.join(crate::comments::DIR), "", &mut out);
    out
}

/// Every mention of `user` in the shelf's pages (not in tasks or code) and open comments.
pub fn mentions(root: &Path, user: &str) -> Result<Vec<Mention>> {
    let mut out = Vec::new();
    // The pages that have comments at all: one walk instead of a look per page (network drives).
    let commented = commented_pages(root);
    for summary in scan_shelf(root)? {
        let Ok(book) = load_book(root, &summary.id) else { continue };
        for page in book.chapters.iter().flat_map(|c| &c.pages) {
            // Text pages are read for mentions; any page (PDFs too) may have comments.
            let text_page = page.id.to_lowercase().ends_with(".md");
            if !text_page && !commented.contains(&page.id) {
                continue;
            }
            let incident = summary.kind.as_deref() == Some(crate::shelf::incident::KIND);
            let mention = |line: usize, text: String, comment: Option<String>, by: String, at: u64, removable: bool| Mention {
                removable: removable && comment.is_none() && !incident,
                page_id: page.id.clone(),
                book_id: summary.id.clone(),
                book_title: summary.title.clone(),
                page_title: page.title.clone(),
                line,
                text,
                comment,
                by,
                at,
            };
            if let Some(md) = text_page.then(|| crate::textcache::read(&root.join(&page.id))).flatten() {
                let mut code = false;
                let unix = md.replace("\r\n", "\n");
                let all: Vec<&str> = unix.split('\n').collect();
                for (n, line) in unix.lines().enumerate() {
                    let t = line.trim_start();
                    if t.starts_with("```") {
                        code = !code;
                        continue;
                    }
                    let task = ["- [ ] ", "* [ ] ", "- [x] ", "* [x] ", "- [X] ", "* [X] "].iter().any(|p| t.starts_with(p));
                    if code || task || !mentioned(line, user) {
                        continue;
                    }
                    out.push(mention(n, plain_line(line), None, String::new(), 0, removable_at(&all, n)));
                }
            }
            if !commented.contains(&page.id) {
                continue;
            }
            for c in crate::comments::list(root, &page.id).unwrap_or_default() {
                if !c.resolved && mentioned(&c.text, user) {
                    out.push(mention(0, c.text.chars().take(200).collect(), Some(c.id.clone()), c.user.clone(), c.at, false));
                }
            }
        }
    }
    Ok(out)
}

/// The text without `code` spans and links (an @ there names nobody: `@media`, …/@user).
fn without_code_and_links(text: &str) -> String {
    let mut out = String::new();
    for (i, part) in text.split('`').enumerate() {
        if i % 2 == 0 {
            out.push_str(part);
        }
    }
    out.split_whitespace()
        .filter(|w| !w.contains("://") && !w.starts_with("www."))
        .collect::<Vec<_>>()
        .join(" ")
}

/// How many people the text names with `@` (not a mail address like admin@firma.de).
fn mention_count(text: &str) -> usize {
    let t = without_code_and_links(text);
    t.char_indices()
        .filter(|&(i, c)| {
            c == '@'
                && t[i + 1..].chars().next().is_some_and(char::is_alphabetic)
                && !t[..i].chars().next_back().is_some_and(|p| p.is_alphanumeric() || ".-_/".contains(p))
        })
        .count()
}

/// Whether the text names someone with `@`.
pub fn has_mention(text: &str) -> bool {
    mention_count(text) > 0
}

/// Whether line `n` may leave the page when its mention is done: a line of its own (a
/// paragraph of one line, or a list item without subitems) for exactly one person, not a
/// heading, table row, quote or task. (Code is left out by the caller.)
pub fn removable_at(lines: &[&str], n: usize) -> bool {
    let Some(line) = lines.get(n) else { return false };
    let t = line.trim_start();
    if t.is_empty() || ["#", "|", ">", "```", "~~~"].iter().any(|p| t.starts_with(p)) || mention_count(line) != 1 {
        return false;
    }
    let indent = |l: &str| l.chars().take_while(|c| c.is_whitespace()).count();
    let item = ["- ", "* ", "+ "].iter().any(|p| t.starts_with(p));
    if item {
        if ["[ ]", "[x]", "[X]"].iter().any(|b| t[2..].starts_with(b)) {
            return false;
        }
        // No subitems that would lose their place.
        return lines.get(n + 1).is_none_or(|next| next.trim().is_empty() || indent(next) <= indent(line));
    }
    // A paragraph of this one line.
    let blank = |i: Option<usize>| i.and_then(|i| lines.get(i)).is_none_or(|l| l.trim().is_empty());
    blank(n.checked_sub(1)) && blank(Some(n + 1))
}

/// The lines outside code blocks.
fn outside_code(lines: &[&str]) -> Vec<bool> {
    let mut code = false;
    lines
        .iter()
        .map(|l| {
            let t = l.trim_start();
            if t.starts_with("```") || t.starts_with("~~~") {
                code = !code;
                return false;
            }
            !code
        })
        .collect()
}

/// A plain line that mentions someone is done: it leaves the page. `text` is the line as the
/// mention list shows it (see `plain_line`); looked up by it when the page changed since.
pub fn finish_mention(md: &str, line: usize, text: &str) -> Result<String> {
    let crlf = md.contains("\r\n");
    let unix = md.replace("\r\n", "\n");
    let view: Vec<&str> = unix.split('\n').collect();
    let free = outside_code(&view);
    let matches = |i: usize| free[i] && !view[i].trim().is_empty() && plain_line(view[i]) == text.trim();
    let at = if line < view.len() && matches(line) {
        line
    } else {
        (0..view.len()).find(|&i| matches(i)).ok_or_else(|| ShelfError::NotFound(format!("Erwähnung „{text}“")))?
    };
    if !removable_at(&view, at) {
        return Err(ShelfError::Invalid("Diese Zeile steht nicht für sich allein; bitte auf der Seite selbst ändern.".into()));
    }
    let mut lines: Vec<String> = view.iter().map(|l| l.to_string()).collect();
    lines.remove(at);
    // No double blank line where it stood.
    if at > 0 && lines.get(at - 1).is_some_and(|l| l.trim().is_empty()) && lines.get(at).is_some_and(|l| l.trim().is_empty()) {
        lines.remove(at);
    }
    let out = lines.join("\n");
    Ok(if crlf { out.replace('\n', "\r\n") } else { out })
}

/// Whether the page lies in an incident book (its tasks stay on record when ticked off).
pub fn in_incident_book(root: &Path, page_id: &str) -> bool {
    in_book_of_kind(root, page_id, crate::shelf::incident::KIND)
}

/// The page is in a server logbook.
pub fn in_logbook(root: &Path, page_id: &str) -> bool {
    in_book_of_kind(root, page_id, crate::shelf::logbook::KIND)
}

fn in_book_of_kind(root: &Path, page_id: &str, kind: &str) -> bool {
    let Some(book) = crate::shelf::regal::book_of(root, page_id) else { return false };
    fs::read_to_string(root.join(book).join("buch.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .is_some_and(|v| v["art"].as_str().map(str::trim) == Some(kind))
}

/// Ticks the task off: `- [ ]` at `line` becomes `- [x]`. When the page changed since,
/// the task is looked up by its text. Returns the new page content.
/// A recurring task's `next` turn goes in right below, as an open task.
/// `keep`: the line stays, ticked off, even when it names someone (an incident's record).
pub fn complete(md: &str, line: usize, text: &str, next: Option<&str>, keep: bool) -> Result<String> {
    if next.is_some_and(|n| n.contains(['\n', '\r']) || n.trim().is_empty()) {
        return Err(ShelfError::Invalid("Die nächste Aufgabe muss eine Zeile sein.".into()));
    }
    let crlf = md.contains("\r\n");
    let mut lines: Vec<String> = md.replace("\r\n", "\n").split('\n').map(str::to_string).collect();
    let matches = |l: &str| {
        let t = l.trim_start();
        (t.starts_with("- [ ] ") || t.starts_with("* [ ] ")) && t[6..].trim() == text
    };
    let at = if lines.get(line).is_some_and(|l| matches(l)) {
        line
    } else {
        lines.iter().position(|l| matches(l)).ok_or_else(|| ShelfError::NotFound(format!("Aufgabe „{text}“")))?
    };
    let indent: String = lines[at].chars().take_while(|c| c.is_whitespace()).collect();
    let bullet = if lines[at].trim_start().starts_with('*') { '*' } else { '-' };
    // The task's own subtasks: the lines below indented deeper.
    let deeper = |l: &str| !l.trim().is_empty() && l.chars().take_while(|c| c.is_whitespace()).count() > indent.len();
    let below = lines[at + 1..].iter().take_while(|l| deeper(l)).count();
    let next = next.map(|n| format!("{indent}{bullet} [ ] {}", n.trim()));
    if !keep && has_mention(text) && below == 0 {
        // A task for someone ("@Patrick …") goes once it is done; its next turn takes its place.
        match next {
            Some(n) => lines[at] = n,
            None => {
                lines.remove(at);
            }
        }
    } else {
        lines[at] = lines[at].replacen("[ ]", "[x]", 1);
        if let Some(n) = next {
            // Below its subtasks, which stay with it.
            lines.insert(at + 1 + below, n);
        }
    }
    let out = lines.join("\n");
    Ok(if crlf { out.replace('\n', "\r\n") } else { out })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shelf::ops::{create_book, create_chapter, create_page};

    #[test]
    fn who_is_named() {
        assert!(names("Doku — Chris bis 15.12.2026", "Chris Müller"));
        assert!(names("@chris müller bitte prüfen", "Chris Müller"));
        assert!(names("frag @Chris.", "Chris"));
        assert!(!names("frag @Christine", "Chris"));
        assert!(!names("Chris macht das", "Chris"), "a plain mention is no assignment");
        assert!(!names("@Anna", ""));
    }

    #[test]
    fn finds_where_someone_mentions_me_in_text_timelines_and_comments() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book(root, "Netz").unwrap();
        let ch = create_chapter(root, &book.id, "Router").unwrap();
        let md = "# Router\n\n@Chris kannst du dir das ansehen?\n\n- **01.12. 09:05** Anna: Rückfrage an **@Chris Müller**\n- [ ] Aufgabe @Chris\n- Liste @Christine\n\n```\n@Chris im Code\n```\n";
        let page = create_page(root, &ch.id, "Fritzbox", None, md).unwrap();
        crate::comments::add(root, &page.id, "Router", "@Chris schau mal", None, "Anna", 5, "a").unwrap();
        let done = crate::comments::add(root, &page.id, "", "@Chris erledigt", None, "Max", 6, "b").unwrap();
        crate::comments::resolve_comment(root, &page.id, &done.id, true, "Max").unwrap();
        let found = mentions(root, "Chris Müller").unwrap();
        let texts: Vec<&str> = found.iter().map(|m| m.text.as_str()).collect();
        assert_eq!(texts, ["@Chris kannst du dir das ansehen?", "01.12. 09:05 Anna: Rückfrage an @Chris Müller", "@Chris schau mal"]);
        assert_eq!(found[0].line, 2);
        assert_eq!(found[0].page_title, "Fritzbox");
        assert_eq!(found[0].book_title, "Netz");
        assert_eq!(found[2].by, "Anna");
        assert!(found[2].comment.is_some());
        assert!(found[..2].iter().all(|m| m.comment.is_none()));
        // a plain "Chris" or "— Chris" (an assignment of a task) is no mention
        assert!(mentions(root, "Max").unwrap().is_empty());
    }

    #[test]
    fn a_comment_on_a_pdf_mentions_me_too() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book(root, "Akte Meier").unwrap();
        let ch = create_chapter(root, &book.id, "Akte").unwrap();
        let pdf = crate::shelf::ops::import_pdf_bytes(root, &ch.id, "Bescheid.pdf", b"%PDF-1.4").unwrap();
        crate::comments::add(root, &pdf.id, "", "@Chris fehlt hier die Unterschrift?", None, "Anna", 5, "a").unwrap();
        let found = mentions(root, "Chris").unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].page_id, pdf.id);
        assert_eq!(found[0].by, "Anna");
        assert!(found[0].comment.is_some());
    }

    #[test]
    fn a_mail_address_or_a_done_task_is_no_mention() {
        assert!(!mentioned("Mail an admin@chris-server.de", "Chris"));
        assert!(mentioned("(@Chris) bitte", "Chris"));
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book(root, "B").unwrap();
        let ch = create_chapter(root, &book.id, "K").unwrap();
        create_page(root, &ch.id, "S", None, "* [X] erledigt @Chris\n").unwrap();
        assert!(mentions(root, "Chris").unwrap().is_empty());
    }

    #[test]
    fn a_recurring_task_comes_back_below_with_its_next_date() {
        let md = "# Woche\r\n\r\n  - [ ] Band wechseln jeden Montag bis 07.12.2026\r\n  - [ ] Anderes\r\n";
        let done = complete(md, 2, "Band wechseln jeden Montag bis 07.12.2026", Some("Band wechseln jeden Montag bis 14.12.2026"), false).unwrap();
        assert_eq!(
            done,
            "# Woche\r\n\r\n  - [x] Band wechseln jeden Montag bis 07.12.2026\r\n  - [ ] Band wechseln jeden Montag bis 14.12.2026\r\n  - [ ] Anderes\r\n"
        );
        // Below its own subtasks, which stay with it.
        let nested = "- [ ] Server patchen monatlich\n  - [ ] DC01\n  - [ ] DC02\n- [ ] Anderes\n";
        assert_eq!(
            complete(nested, 0, "Server patchen monatlich", Some("Server patchen monatlich bis 03.01.2027"), false).unwrap(),
            "- [x] Server patchen monatlich\n  - [ ] DC01\n  - [ ] DC02\n- [ ] Server patchen monatlich bis 03.01.2027\n- [ ] Anderes\n"
        );
        // Only a single line of text is taken in.
        assert!(complete(md, 2, "Band wechseln jeden Montag bis 07.12.2026", Some("a\n- [ ] b"), false).is_err());
    }

    #[test]
    fn a_task_for_someone_goes_when_it_is_ticked_off() {
        let md = "# Woche\n\n- [ ] @Patrick Drucker tauschen\n- [ ] Checkliste ohne Namen\n- [ ] Firewall prüfen — Anna bis 15.12.2026\n";
        let done = complete(md, 2, "@Patrick Drucker tauschen", None, false).unwrap();
        assert_eq!(done, "# Woche\n\n- [ ] Checkliste ohne Namen\n- [ ] Firewall prüfen — Anna bis 15.12.2026\n");
        // Without @ it stays, ticked off (checklists, an incident's follow-ups).
        assert!(complete(md, 3, "Checkliste ohne Namen", None, false).unwrap().contains("- [x] Checkliste ohne Namen"));
        assert!(complete(md, 4, "Firewall prüfen — Anna bis 15.12.2026", None, false).unwrap().contains("- [x] Firewall"));
        // A recurring one: the next turn takes its place.
        let weekly = "- [ ] Band wechseln @Chris jeden Montag bis 07.12.2026\n";
        assert_eq!(
            complete(weekly, 0, "Band wechseln @Chris jeden Montag bis 07.12.2026", Some("Band wechseln @Chris jeden Montag bis 14.12.2026"), false).unwrap(),
            "- [ ] Band wechseln @Chris jeden Montag bis 14.12.2026\n"
        );
        // With subtasks it stays (they would lose their place), and a mail address is no mention.
        let nested = "- [ ] @Patrick Server patchen\n  - [ ] DC01\n";
        assert!(complete(nested, 0, "@Patrick Server patchen", None, false).unwrap().starts_with("- [x] @Patrick"));
        assert!(complete("- [ ] Mail an admin@firma.de\n", 0, "Mail an admin@firma.de", None, false).unwrap().contains("[x]"));
        // In an incident book everything stays on record.
        assert!(complete(md, 2, "@Patrick Drucker tauschen", None, true).unwrap().contains("- [x] @Patrick Drucker tauschen"));
        // @ in code or a link names nobody.
        for t in ["CSS `@media` anpassen", "Feed https://social.example/@folio prüfen", "@ allein"] {
            assert!(!has_mention(t), "{t}");
        }
        assert!(has_mention("bitte @Anna"));
    }

    #[test]
    fn a_plain_mention_goes_when_it_is_done() {
        let md = "# Notizen\n\nBitte prüfen:\n\n@Patrick mach das und das bitte\n\nDanke!\n";
        assert_eq!(finish_mention(md, 4, "@Patrick mach das und das bitte").unwrap(), "# Notizen\n\nBitte prüfen:\n\nDanke!\n");
        // Moved meanwhile: found by its text; gone already: an error.
        let moved = format!("Neu\n{md}");
        assert!(!finish_mention(&moved, 4, "@Patrick mach das und das bitte").unwrap().contains("@Patrick"));
        assert!(finish_mention(md, 4, "gibt es nicht").is_err());
        // A list item and formatting as the mention list shows it.
        let list = "- **@Patrick** Drucker *bitte*\n- anderes\n";
        assert_eq!(finish_mention(list, 0, "@Patrick Drucker *bitte*").unwrap(), "- anderes\n");
    }

    #[test]
    fn knows_an_incident_book() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        create_book(root, "Incidents").unwrap();
        create_book(root, "Notizen").unwrap();
        fs::write(root.join("Incidents/buch.json"), r#"{"art":"incident"}"#).unwrap();
        assert!(in_incident_book(root, "Incidents/01 Kapitel 1/01 Seite 1.md"));
        assert!(!in_incident_book(root, "Notizen/01 Kapitel 1/01 Seite 1.md"));
    }

    #[test]
    fn only_a_line_of_its_own_for_one_person_may_go() {
        let md = "# @Patrick Überschrift\n\n| Wer | Was |\n|---|---|\n| @Patrick | Drucker |\n\nEin Absatz, der weitergeht\n@Patrick mitten drin\nund hier endet.\n\n- @Patrick mit Unterpunkt\n  - Detail\n\n@Patrick @Anna bitte beide\n\n> @Patrick im Zitat\n\n```\n@Patrick im Code\n```\n\n@Patrick allein\n";
        let lines: Vec<&str> = md.lines().collect();
        let ok: Vec<usize> = (0..lines.len()).filter(|&n| removable_at(&lines, n)).collect();
        assert_eq!(ok.iter().map(|&n| lines[n]).collect::<Vec<_>>(), ["@Patrick allein"]);
        assert!(finish_mention(md, 4, "| @Patrick | Drucker |").is_err());
        // The same text in a code block is not taken instead.
        let fenced = "```\n@Patrick allein\n```\n\n@Patrick allein\n";
        assert_eq!(finish_mention(fenced, 9, "@Patrick allein").unwrap(), "```\n@Patrick allein\n```\n");
    }

    #[test]
    fn due_dates() {
        assert_eq!(due_date("Firewall — Anna bis 15.12.2026", 2026), "15.12.2026");
        assert_eq!(due_date("Update bis 3.1.", 2027), "03.01.2027");
        assert_eq!(due_date("am 01.02.2026 besprochen, bis 05.03.2026 fertig", 2026), "05.03.2026");
        assert_eq!(due_date("Version 1.2.3 einspielen", 2026), "");
        assert_eq!(due_date("Termin 31.13.2026", 2026), "");
    }

    #[test]
    fn finds_my_tasks_and_ticks_them_off() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let book = create_book(root, "Team").unwrap();
        let ch = create_chapter(root, &book.id, "Besprechungen").unwrap();
        let md = "# Montag\n\n- [ ] Router tauschen — Chris bis 15.12.2026\n- [x] Erledigt — Chris\n- [ ] Doku @Anna\n- [ ] Backup prüfen bis 20.12.2026\n\n```\n- [ ] @Chris im Code\n```\n";
        let page = create_page(root, &ch.id, "Montag", None, md).unwrap();
        let mine = find(root, "Chris", false, 2026).unwrap();
        assert_eq!(mine.len(), 1);
        assert_eq!(mine[0].text, "Router tauschen — Chris bis 15.12.2026");
        assert_eq!(mine[0].due, "15.12.2026");
        assert_eq!(mine[0].line, 2);
        assert_eq!(mine[0].book_title, "Team");
        // in the own books also dated tasks of nobody in particular
        let with_dated = find(root, "Chris", true, 2026).unwrap();
        assert_eq!(with_dated.iter().map(|t| t.mine).collect::<Vec<_>>(), [true, false]);

        let done = complete(md, 2, &mine[0].text, None, false).unwrap();
        assert!(done.contains("- [x] Router tauschen"));
        // the page changed meanwhile: found by its text
        let moved = format!("Neu oben\n{md}");
        assert!(complete(&moved, 2, &mine[0].text, None, false).unwrap().contains("- [x] Router tauschen"));
        assert!(complete(md, 2, "gibt es nicht", None, false).is_err());
        let _ = page;
    }

    #[test]
    fn reads_unchanged_pages_only_once_for_tasks_and_mentions() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("B/01 K")).unwrap();
        fs::write(root.join("B/buch.json"), "{}").unwrap();
        let page = root.join("B/01 K/01 Seite.md");
        fs::write(&page, "- [ ] @Anna Server prüfen\nHallo @Anna\n").unwrap();
        assert_eq!(find(root, "Anna", false, 2026).unwrap().len(), 1);
        assert_eq!(mentions(root, "Anna").unwrap().len(), 1);
        assert_eq!(find(root, "Anna", false, 2026).unwrap().len(), 1);
        assert_eq!(crate::textcache::reads_of(&page), 1, "read once for all three");
        fs::write(&page, "- [ ] @Anna Server prüfen\n- [ ] @Anna Backup testen\n").unwrap();
        assert_eq!(find(root, "Anna", false, 2026).unwrap().len(), 2, "a change is seen");
    }
}
