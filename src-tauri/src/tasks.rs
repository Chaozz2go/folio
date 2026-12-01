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
        for marker in ["@", "— ", "-- "] {
            let needle = format!("{marker}{name}");
            let mut from = 0;
            while let Some(i) = line[from..].find(&needle) {
                let end = from + i + needle.len();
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
            let Ok(md) = fs::read_to_string(root.join(&page.id)) else { continue };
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

/// Ticks the task off: `- [ ]` at `line` becomes `- [x]`. When the page changed since,
/// the task is looked up by its text. Returns the new page content.
pub fn complete(md: &str, line: usize, text: &str) -> Result<String> {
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
    lines[at] = lines[at].replacen("[ ]", "[x]", 1);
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

        let done = complete(md, 2, &mine[0].text).unwrap();
        assert!(done.contains("- [x] Router tauschen"));
        // the page changed meanwhile: found by its text
        let moved = format!("Neu oben\n{md}");
        assert!(complete(&moved, 2, &mine[0].text).unwrap().contains("- [x] Router tauschen"));
        assert!(complete(md, 2, "gibt es nicht").is_err());
        let _ = page;
    }
}
