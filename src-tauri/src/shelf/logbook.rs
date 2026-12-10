//! The server logbook: a book with one page per server; each page has a "Logbuch" list,
//! newest entry first: "- **04.12.2026 13:10** Chris · Wartung: Updates eingespielt".

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use super::incident::entry_text;
use super::ops::{create_book, create_chapter, create_page, read_page, rename_entry, set_book_style, set_meta_key};
use super::scan::{load_book, scan_shelf};
use super::{BookSummary, Result, ShelfError};

/// `"art"` in a server logbook's buch.json.
pub const KIND: &str = "logbuch";
/// The chapter with a page per server.
pub const SERVERS: &str = "Server";
/// The section of a server page with its entries.
pub const SECTION: &str = "Logbuch";
/// The section of a server page with its recurring maintenance ("- [ ] Updates monatlich bis …").
pub const PLAN: &str = "Wartung";

/// A new server logbook: a chapter "Server", no pages yet.
pub fn create_logbook(root: &Path, title: &str) -> Result<BookSummary> {
    let book = create_book(root, title)?;
    set_meta_key(root, &book.id, "art", Value::String(KIND.into()))?;
    set_meta_key(root, &book.id, "farbe", Value::String("#2f5f7a".into()))?;
    let _ = set_book_style(root, &book.id, Some("Was an welchem Server wann gemacht wurde"), Some("server"));
    // The empty "Kapitel 1 / Seite 1" of a new book becomes "Server".
    match load_book(root, &book.id)?.chapters.first() {
        Some(chapter) => {
            for page in &chapter.pages {
                let _ = fs::remove_file(root.join(&page.id));
            }
            rename_entry(root, &chapter.id, SERVERS)?;
        }
        None => {
            create_chapter(root, &book.id, SERVERS)?;
        }
    }
    super::ops::summary(root, &book.id)
}

/// A page for the server `name` (in the chapter "Server"); returns its id.
pub fn add_server(root: &Path, book_id: &str, name: &str) -> Result<String> {
    // The name as it can stand in a folder (no / \\ : …, no trailing dot): checked and written so.
    if name.trim().is_empty() {
        return Err(ShelfError::Invalid("Bitte einen Namen für den Server angeben.".into()));
    }
    let clean = super::names::sanitize_name(name.trim());
    let name = clean.trim();
    if name.trim_matches(['-', '_', '.']).is_empty() {
        return Err(ShelfError::Invalid("Bitte einen Namen für den Server angeben.".into()));
    }
    let book = load_book(root, book_id)?;
    if book.chapters.iter().flat_map(|c| &c.pages).any(|p| p.title.eq_ignore_ascii_case(name)) {
        return Err(ShelfError::Invalid(format!("„{name}“ steht schon im Logbuch.")));
    }
    let chapter = match book.chapters.iter().find(|c| c.title == SERVERS) {
        Some(c) => c.id.clone(),
        None => create_chapter(root, book_id, SERVERS)?.id,
    };
    Ok(create_page(root, &chapter, name, None, &format!("# {name}\n\n## {SECTION}\n\n"))?.id)
}

/// "**04.12.2026 13:10** Chris · Wartung: text" (the kind's label, `now` as dd.mm.yyyy HH:MM).
pub fn log_line(user: &str, text: &str, kind: Option<&str>, now: &str) -> String {
    let who = match kind.map(str::trim).filter(|k| !k.is_empty()) {
        Some(k) => format!("{user} · {k}"),
        None => user.to_string(),
    };
    format!("**{now}** {who}: {text}")
}

fn is_heading(line: &str) -> bool {
    let hashes = line.chars().take_while(|&c| c == '#').count();
    (1..=6).contains(&hashes) && line[hashes..].chars().next().is_none_or(char::is_whitespace)
}

fn is_section(line: &str) -> bool {
    is_titled(line, SECTION)
}

fn is_titled(line: &str, title: &str) -> bool {
    line.starts_with("##") && line.trim_start_matches('#').trim().eq_ignore_ascii_case(title)
}

/// The lines (indices) of the page's "Wartung" section, without its heading.
fn plan_range(lines: &[&str]) -> Option<std::ops::Range<usize>> {
    let head = lines.iter().position(|l| is_titled(l.trim_end_matches('\r'), PLAN))?;
    let end = lines[head + 1..].iter().position(|l| is_heading(l.trim_end_matches('\r'))).map_or(lines.len(), |i| head + 1 + i);
    Some(head + 1..end)
}

/// The open task of a "- [ ] text" line (top level only), or None.
fn open_task(line: &str) -> Option<&str> {
    let l = line.trim_end_matches('\r');
    l.strip_prefix("- [ ] ").or_else(|| l.strip_prefix("* [ ] ")).map(str::trim)
}

/// The line of the open maintenance task `text` (at `line` or, if the page changed, looked up).
pub fn plan_task_at(md: &str, line: usize, text: &str) -> Option<usize> {
    let lines: Vec<&str> = md.split('\n').collect();
    let range = plan_range(&lines)?;
    let is_it = |i: usize| open_task(lines[i]) == Some(text.trim());
    if range.contains(&line) && is_it(line) {
        return Some(line);
    }
    range.clone().find(|&i| is_it(i))
}

/// A maintenance task done: its line takes the next turn (or goes, if it does not recur), so
/// the plan stays short, and `log` goes at the top of the logbook. None if the task is not
/// (any longer) in the section "Wartung".
pub fn maintenance_done(md: &str, line: usize, text: &str, next: Option<&str>, log: &str) -> Option<String> {
    let crlf = md.contains("\r\n");
    let md = md.replace("\r\n", "\n");
    let at = plan_task_at(&md, line, text)?;
    let mut lines: Vec<String> = md.split('\n').map(str::to_string).collect();
    let bullet = &lines[at][..1];
    match next.map(str::trim).filter(|n| !n.is_empty() && !n.contains('\n')) {
        Some(n) => lines[at] = format!("{bullet} [ ] {n}"),
        None => {
            lines.remove(at);
        }
    }
    let out = add_log_line(&lines.join("\n"), log);
    Some(if crlf { out.replace('\n', "\r\n") } else { out })
}

/// Puts a maintenance task at the end of the page's "Wartung" list (the section goes above the
/// logbook, or at the end, when there is none yet).
pub fn add_plan_task(md: &str, task: &str) -> String {
    let item = format!("- [ ] {}", task.split_whitespace().collect::<Vec<_>>().join(" "));
    let lines: Vec<&str> = md.split('\n').collect();
    let mut out: Vec<String> = lines.iter().map(|s| s.to_string()).collect();
    match plan_range(&lines) {
        Some(range) => {
            let last = range.clone().rev().find(|&i| !lines[i].trim().is_empty());
            match last {
                Some(i) => out.insert(i + 1, item),
                None => {
                    let at = range.start;
                    out.splice(at..range.end, [String::new(), item, String::new()]);
                }
            }
        }
        None => {
            let block = [format!("## {PLAN}"), String::new(), item, String::new()];
            match lines.iter().position(|l| is_section(l.trim_end_matches('\r'))) {
                Some(head) => {
                    out.splice(head..head, block);
                }
                None => {
                    let mut text = md.trim_end_matches('\n').to_string();
                    text.push_str(&format!("\n\n{}\n", block[..3].join("\n")));
                    return text;
                }
            }
        }
    }
    out.join("\n")
}

/// Puts `line` as the first entry of the page's "Logbuch" (creating the section at the end).
pub fn add_log_line(md: &str, line: &str) -> String {
    let entry = format!("- {}", entry_text(line));
    let lines: Vec<&str> = md.split('\n').collect();
    let Some(head) = lines.iter().position(|l| is_section(l)) else {
        let mut out = md.trim_end_matches('\n').to_string();
        out.push_str(&format!("\n\n## {SECTION}\n\n{entry}\n"));
        return out;
    };
    let end = lines[head + 1..].iter().position(|l| is_heading(l)).map_or(lines.len(), |i| head + 1 + i);
    let first = (head + 1..end).find(|&i| lines[i].starts_with("- "));
    let mut out: Vec<String> = lines.iter().map(|s| s.to_string()).collect();
    match first {
        Some(i) => out.insert(i, entry),
        None => {
            // An empty section: the list goes right below the heading.
            let at = head + 1;
            let mut add = vec![String::new(), entry];
            if out.get(at).is_some_and(|l| !l.trim().is_empty()) {
                add.push(String::new());
            }
            // The blank lines already there after the heading stay below.
            while out.get(at).is_some_and(|l| l.trim().is_empty()) && out.len() > at + 1 && out[at + 1].trim().is_empty() {
                out.remove(at);
            }
            if out.get(at).is_some_and(|l| l.trim().is_empty()) {
                out.remove(at);
            }
            for (k, l) in add.into_iter().enumerate() {
                out.insert(at + k, l);
            }
            if out.len() == at + 2 || out.get(at + 2).is_some_and(|l| !l.trim().is_empty()) {
                out.insert(at + 2, String::new());
            }
        }
    }
    out.join("\n")
}

/// An entry of a server's logbook.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub book_id: String,
    pub page_id: String,
    pub server: String,
    /// As written: dd.mm.yyyy HH:MM
    pub time: String,
    /// yyyy-mm-dd HH:MM, for sorting.
    pub at: String,
    pub user: String,
    /// The kind's label (Wartung, Änderung, Störung, Notiz) or none.
    pub kind: Option<String>,
    /// The entry's first line, without pictures and links.
    pub text: String,
    /// Pictures or files come with it.
    pub attachments: bool,
}

/// A server page with its entries.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerLog {
    pub book_id: String,
    pub page_id: String,
    pub title: String,
    pub count: usize,
    pub last: Option<LogEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogbookRef {
    pub id: String,
    pub title: String,
}

/// Everything for the overview of all server logbooks of a shelf.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub books: Vec<LogbookRef>,
    /// By name.
    pub servers: Vec<ServerLog>,
    /// The newest entries of all servers, newest first.
    pub recent: Vec<LogEntry>,
    /// The open tasks of all servers' "Wartung", by server.
    pub maintenance: Vec<Maintenance>,
}

/// An open task in a server's "Wartung".
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Maintenance {
    pub book_id: String,
    pub page_id: String,
    pub server: String,
    /// Its line in the file (0-based).
    pub line: usize,
    /// As written, without "- [ ] ".
    pub text: String,
}

fn plan_of(md: &str, book_id: &str, page_id: &str, server: &str) -> Vec<Maintenance> {
    let lines: Vec<&str> = md.split('\n').collect();
    let Some(range) = plan_range(&lines) else { return Vec::new() };
    range
        .filter_map(|i| {
            open_task(lines[i]).filter(|t| !t.is_empty()).map(|t| Maintenance {
                book_id: book_id.to_string(),
                page_id: page_id.to_string(),
                server: server.to_string(),
                line: i,
                text: t.to_string(),
            })
        })
        .collect()
}

/// How many entries the overview lists.
const RECENT: usize = 100;

fn sortable(time: &str) -> String {
    // dd.mm.yyyy HH:MM -> yyyy-mm-dd HH:MM; anything else sorts last.
    let (date, clock) = time.split_once(' ').unwrap_or((time, ""));
    let digits = |s: &str, n: std::ops::RangeInclusive<usize>| n.contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit());
    let parts: Vec<&str> = date.split('.').collect();
    match parts.as_slice() {
        [d, m, y] if digits(d, 1..=2) && digits(m, 1..=2) && digits(y, 4..=4) => {
            let clock = if (4..=5).contains(&clock.len()) && clock.bytes().all(|b| b.is_ascii_digit() || b == b':') { clock } else { "00:00" };
            format!("{y}-{m:0>2}-{d:0>2} {clock:0>5}")
        }
        _ => "0000-00-00 00:00".to_string(),
    }
}

/// The first line of an entry's text, without pictures and file links.
fn plain_first(text: &str) -> (String, bool) {
    let line = text.lines().next().unwrap_or("").trim_end_matches(['\\', ' ']);
    let mut out = String::new();
    let mut attachments = text.contains("](");
    let mut rest = line;
    while let Some(i) = rest.find("![").or_else(|| rest.find("[📎")) {
        out.push_str(&rest[..i]);
        attachments = true;
        match rest[i..].find(')') {
            Some(j) => rest = &rest[i + j + 1..],
            None => {
                rest = "";
            }
        }
    }
    out.push_str(rest);
    (out.split_whitespace().collect::<Vec<_>>().join(" "), attachments)
}

/// The entries of a server page, as written (newest first).
fn entries_of(md: &str, book_id: &str, page_id: &str, server: &str) -> Vec<LogEntry> {
    let lines: Vec<&str> = md.split('\n').collect();
    let Some(head) = lines.iter().position(|l| is_section(l.trim_end_matches('\r'))) else { return Vec::new() };
    let mut out = Vec::new();
    for (i, raw) in lines.iter().enumerate().skip(head + 1) {
        let l = raw.trim_end_matches('\r');
        if is_heading(l) {
            break;
        }
        let Some(rest) = l.strip_prefix("- **") else { continue };
        let Some((time, after)) = rest.split_once("** ") else { continue };
        let Some((who, text)) = after.split_once(": ") else { continue };
        let mut parts = who.split(" · ");
        let user = parts.next().unwrap_or("").trim().to_string();
        let kind = parts.next().map(|k| k.trim().to_string());
        // The text goes on in the next lines up to the next entry.
        let mut full = text.to_string();
        for more in lines[i + 1..].iter().map(|m| m.trim_end_matches('\r')) {
            if more.starts_with("- **") || is_heading(more) {
                break;
            }
            full.push('\n');
            full.push_str(more.trim());
        }
        let (text, attachments) = plain_first(&full);
        out.push(LogEntry {
            book_id: book_id.to_string(),
            page_id: page_id.to_string(),
            server: server.to_string(),
            time: time.to_string(),
            at: sortable(time),
            user,
            kind,
            text,
            attachments,
        });
    }
    out
}

/// All server logbooks of the shelf: each server with its last entry, and the newest entries.
pub fn overview(root: &Path) -> Overview {
    overview_since(root, None)
}

/// At most this many entries for a period (a guard, far above a working period).
const PERIOD_MAX: usize = 5000;

/// The overview; with `since` ("yyyy-mm-dd HH:MM"), every entry from then on instead of the
/// newest hundred: "what changed since yesterday" must not miss one.
pub fn overview_since(root: &Path, since: Option<&str>) -> Overview {
    let mut books = Vec::new();
    let mut servers = Vec::new();
    let mut recent = Vec::new();
    let mut maintenance = Vec::new();
    for summary in scan_shelf(root).unwrap_or_default().into_iter().filter(|b| b.kind.as_deref() == Some(KIND)) {
        let Ok(book) = load_book(root, &summary.id) else { continue };
        books.push(LogbookRef { id: summary.id.clone(), title: summary.title.clone() });
        for page in book.chapters.iter().flat_map(|c| &c.pages).filter(|p| p.id.ends_with(".md")) {
            let md = read_page(root, &page.id).unwrap_or_default();
            maintenance.extend(plan_of(&md, &summary.id, &page.id, &page.title));
            let mut entries = entries_of(&md, &summary.id, &page.id, &page.title);
            entries.sort_by(|a, b| b.at.cmp(&a.at));
            servers.push(ServerLog {
                book_id: summary.id.clone(),
                page_id: page.id.clone(),
                title: page.title.clone(),
                count: entries.len(),
                last: entries.first().cloned(),
            });
            recent.extend(entries);
        }
    }
    servers.sort_by_key(|s| s.title.to_lowercase());
    recent.sort_by(|a, b| b.at.cmp(&a.at));
    match since {
        Some(from) => {
            recent.retain(|e| e.at.as_str() >= from);
            recent.truncate(PERIOD_MAX);
        }
        None => recent.truncate(RECENT),
    }
    maintenance.sort_by_key(|m| m.server.to_lowercase());
    Overview { books, servers, recent, maintenance }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn a_new_logbook_has_a_chapter_for_its_servers() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let book = create_logbook(root, "Server-Logbuch").unwrap();
        assert_eq!(book.kind.as_deref(), Some(KIND));
        assert_eq!(book.icon.as_deref(), Some("server"));
        let chapters = load_book(root, &book.id).unwrap().chapters;
        assert_eq!(chapters.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(), [SERVERS]);
        assert!(chapters[0].pages.is_empty());
        let dc = add_server(root, &book.id, "DC01").unwrap();
        assert_eq!(read_page(root, &dc).unwrap(), "# DC01\n\n## Logbuch\n\n");
        assert!(add_server(root, &book.id, "DC01").is_err(), "one page per server");
        assert!(add_server(root, &book.id, "  ").is_err());
        // The name as it can stand in a folder, also for the check and the heading.
        assert!(add_server(root, &book.id, "DC01.").is_err(), "the same as DC01");
        let odd = add_server(root, &book.id, "a/b").unwrap();
        assert!(read_page(root, &odd).unwrap().starts_with("# a-b\n"), "{}", read_page(root, &odd).unwrap());
    }

    #[test]
    fn a_date_that_is_none_sorts_last() {
        assert_eq!(sortable("04.12.2026 13:10"), "2026-12-04 13:10");
        assert!(sortable("x.y.z 1") < sortable("01.01.2000 00:00"));
        assert!(sortable("04.12.26 13:10") < sortable("01.01.2000 00:00"), "no year of four digits");
    }

    #[test]
    fn the_newest_entry_comes_first() {
        let md = "# DC01\n\nWindows Server 2022\n\n## Logbuch\n\n";
        let one = add_log_line(md, &log_line("Chris", "Updates eingespielt", Some("Wartung"), "01.12.2026 09:00"));
        assert_eq!(one, "# DC01\n\nWindows Server 2022\n\n## Logbuch\n\n- **01.12.2026 09:00** Chris · Wartung: Updates eingespielt\n");
        let two = add_log_line(&one, &log_line("Anna", "Neustart\n- Dienst A\n- Dienst B", None, "02.12.2026 10:15"));
        assert_eq!(
            two,
            "# DC01\n\nWindows Server 2022\n\n## Logbuch\n\n- **02.12.2026 10:15** Anna: Neustart\n\n  - Dienst A\n  - Dienst B\n- **01.12.2026 09:00** Chris · Wartung: Updates eingespielt\n"
        );
        // No section yet (a page written by hand): it comes at the end.
        assert_eq!(add_log_line("# FS01\n\nNotiz", "**x** y: z"), "# FS01\n\nNotiz\n\n## Logbuch\n\n- **x** y: z\n");
        // A following section stays after the list.
        assert_eq!(
            add_log_line("# A\n\n## Logbuch\n\n- **1** a\n\n## Zugang\n\nRDP\n", "**2** b"),
            "# A\n\n## Logbuch\n\n- **2** b\n- **1** a\n\n## Zugang\n\nRDP\n"
        );
    }

    #[test]
    fn the_overview_shows_each_server_with_its_last_entry_and_the_newest_of_all() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let book = create_logbook(root, "Server-Logbuch").unwrap();
        let dc = add_server(root, &book.id, "DC01").unwrap();
        let fs1 = add_server(root, &book.id, "FS01").unwrap();
        add_server(root, &book.id, "Leer").unwrap();
        let write = |page: &str, line: String| {
            let md = read_page(root, page).unwrap();
            crate::shelf::ops::write_page(root, page, &add_log_line(&md, &line)).unwrap();
        };
        write(&dc, log_line("Chris", "Updates", Some("Wartung"), "01.12.2026 09:00"));
        write(&fs1, log_line("Anna", "Platte voll ![x](../bilder/x.png)", Some("Störung"), "03.12.2026 08:30"));
        write(&dc, log_line("Anna", "Neustart\nweiter", None, "02.12.2026 10:15"));
        let o = overview(root);
        assert_eq!(o.books.len(), 1);
        let names: Vec<_> = o.servers.iter().map(|s| (s.title.as_str(), s.count)).collect();
        assert_eq!(names, [("DC01", 2), ("FS01", 1), ("Leer", 0)]);
        let last = o.servers[0].last.as_ref().unwrap();
        assert_eq!((last.time.as_str(), last.user.as_str(), last.kind.as_deref(), last.text.as_str()), ("02.12.2026 10:15", "Anna", None, "Neustart"));
        let recent: Vec<_> = o.recent.iter().map(|e| (e.server.as_str(), e.time.as_str())).collect();
        assert_eq!(recent, [("FS01", "03.12.2026 08:30"), ("DC01", "02.12.2026 10:15"), ("DC01", "01.12.2026 09:00")]);
        assert_eq!(o.recent[0].kind.as_deref(), Some("Störung"));
        assert_eq!(o.recent[0].text, "Platte voll");
        assert!(o.recent[0].attachments);
    }

    #[test]
    fn a_period_brings_every_entry_in_it_not_only_the_newest_hundred() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let book = create_logbook(root, "Server-Logbuch").unwrap();
        let dc = add_server(root, &book.id, "DC01").unwrap();
        let mut md = read_page(root, &dc).unwrap();
        for i in 0..150 {
            md = add_log_line(&md, &log_line("Chris", &format!("Eintrag {i}"), None, &format!("04.12.2026 {:02}:{:02}", i / 60, i % 60)));
        }
        md = add_log_line(&md, &log_line("Chris", "alt", None, "01.11.2026 09:00"));
        crate::shelf::ops::write_page(root, &dc, &md).unwrap();
        assert_eq!(overview(root).recent.len(), 100);
        let day = overview_since(root, Some("2026-12-04 00:00"));
        assert_eq!(day.recent.len(), 150);
        assert!(day.recent.iter().all(|e| e.at.as_str() >= "2026-12-04 00:00"));
        assert_eq!(overview_since(root, Some("0000")).recent.len(), 151);
    }

    #[test]
    fn maintenance_is_planned_above_the_logbook_and_done_into_it() {
        let md = "# DC01\n\nWindows Server 2022\n\n## Logbuch\n\n- **01.12.2026 09:00** Chris: alt\n";
        let one = add_plan_task(md, "Updates einspielen  monatlich bis 15.12.2026");
        assert_eq!(
            one,
            "# DC01\n\nWindows Server 2022\n\n## Wartung\n\n- [ ] Updates einspielen monatlich bis 15.12.2026\n\n## Logbuch\n\n- **01.12.2026 09:00** Chris: alt\n"
        );
        let two = add_plan_task(&one, "Zertifikat erneuern jährlich bis 01.03.2027");
        assert!(two.contains("- [ ] Updates einspielen monatlich bis 15.12.2026\n- [ ] Zertifikat erneuern jährlich bis 01.03.2027\n\n## Logbuch"), "{two}");
        // No logbook section: at the end.
        assert_eq!(add_plan_task("# FS01", "Backup prüfen"), "# FS01\n\n## Wartung\n\n- [ ] Backup prüfen\n");
        // An empty section gets its list.
        assert_eq!(add_plan_task("# A\n\n## Wartung\n\n## Logbuch\n", "x"), "# A\n\n## Wartung\n\n- [ ] x\n\n## Logbuch\n");

        let line = two.split('\n').position(|l| l.contains("Updates")).unwrap();
        let done = maintenance_done(
            &two,
            line,
            "Updates einspielen monatlich bis 15.12.2026",
            Some("Updates einspielen monatlich bis 15.01.2027"),
            &log_line("Anna", "Updates einspielen", Some("Wartung"), "15.12.2026 10:00"),
        )
        .unwrap();
        assert_eq!(
            done,
            "# DC01\n\nWindows Server 2022\n\n## Wartung\n\n- [ ] Updates einspielen monatlich bis 15.01.2027\n- [ ] Zertifikat erneuern jährlich bis 01.03.2027\n\n## Logbuch\n\n- **15.12.2026 10:00** Anna · Wartung: Updates einspielen\n- **01.12.2026 09:00** Chris: alt\n"
        );
        // Looked up by its text when the line moved; a task elsewhere is no maintenance.
        assert!(maintenance_done(&two, 0, "Zertifikat erneuern jährlich bis 01.03.2027", None, "**x** y: z").unwrap().contains("## Wartung\n\n- [ ] Updates"));
        assert!(maintenance_done("# A\n\n- [ ] x\n", 2, "x", None, "**x** y: z").is_none());
        assert!(plan_task_at(&two, 0, "gibt es nicht").is_none());
    }

    #[test]
    fn the_overview_lists_the_open_maintenance() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        let book = create_logbook(root, "Server-Logbuch").unwrap();
        let dc = add_server(root, &book.id, "DC01").unwrap();
        let md = add_plan_task(&read_page(root, &dc).unwrap(), "Updates monatlich bis 15.12.2026");
        let md = md.replace("## Wartung\n\n", "## Wartung\n\n- [x] schon erledigt\n");
        crate::shelf::ops::write_page(root, &dc, &md).unwrap();
        let o = overview(root);
        assert_eq!(o.maintenance.len(), 1);
        let m = &o.maintenance[0];
        assert_eq!((m.server.as_str(), m.text.as_str()), ("DC01", "Updates monatlich bis 15.12.2026"));
        assert_eq!(md.split('\n').nth(m.line), Some("- [ ] Updates monatlich bis 15.12.2026"));
    }

    #[test]
    fn a_date_without_time_counts_from_the_start_of_that_day() {
        assert_eq!(sortable("04.12.2026"), "2026-12-04 00:00");
        assert!(sortable("04.12.2026").as_str() >= "2026-12-04 00:00");
    }
}
