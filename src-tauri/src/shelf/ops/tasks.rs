//! The inbox: quick notes and task pages.

use super::*;

/// Title of the book quick notes go into.
pub const INBOX: &str = "Eingang";
/// The team's book for tasks that belong in no other book.
pub const TEAM_TASKS: &str = "Aufgaben";
const TASKS: &str = "Aufgaben";

/// A task that belongs in no particular book ("Neue Aufgabe" under Meine Aufgaben): it goes
/// at the end of the page "Aufgaben" in the book `book_title` (all made on first use).
/// Returns the page id.
pub fn add_task(root: &Path, book_title: &str, line: &str) -> Result<String> {
    check_task_line(line)?;
    let page_id = task_page(root, book_title)?;
    append_task(root, &page_id, line)?;
    Ok(page_id)
}

fn check_task_line(line: &str) -> Result<()> {
    let line = line.trim();
    if line.is_empty() || line.contains(['\n', '\r']) {
        return Err(ShelfError::Invalid("Eine Aufgabe ist eine Zeile Text.".into()));
    }
    Ok(())
}

/// The page "Aufgaben" in the book `book_title` (made on first use, see [`add_task`]).
pub fn task_page(root: &Path, book_title: &str) -> Result<String> {
    let book_id = match scan_shelf(root)?.into_iter().find(|b| b.title == book_title) {
        Some(b) => b.id,
        None => {
            let book = create_book_standard(root, book_title)?;
            let _ = set_book_style(root, &book.id, Some("Aufgaben, die in kein anderes Buch gehören"), Some("list-checks"));
            // Its "Kapitel 1" with "Seite 1" become "Aufgaben".
            if let Some(chapter) = load_book(root, &book.id)?.chapters.first() {
                rename_entry(root, &chapter.id, TASKS)?;
            }
            if let Some(page) = load_book(root, &book.id)?.chapters.first().and_then(|c| c.pages.first()) {
                let id = rename_entry(root, &page.id, TASKS)?;
                write_page(root, &id, &format!("# {TASKS}\n\n"))?;
            }
            book.id
        }
    };
    let book = load_book(root, &book_id)?;
    let chapter_id = match book.chapters.iter().find(|c| c.title == TASKS) {
        Some(c) => c.id.clone(),
        None => create_chapter(root, &book_id, TASKS)?.id,
    };
    let chapter = load_book(root, &book_id)?.chapters.into_iter().find(|c| c.id == chapter_id).ok_or(ShelfError::NotFound(chapter_id.clone()))?;
    let page_id = match chapter.pages.iter().find(|p| p.title == TASKS && p.id.ends_with(".md")) {
        Some(p) => p.id.clone(),
        None => create_page(root, &chapter_id, TASKS, None, &format!("# {TASKS}\n\n"))?.id,
    };
    Ok(page_id)
}

/// The page `md` with `- [ ] line` added at its end.
pub fn with_task(md: &str, line: &str) -> Result<String> {
    check_task_line(line)?;
    let mut md = md.to_string();
    if !md.is_empty() && !md.ends_with('\n') {
        md.push('\n');
    }
    md.push_str(&format!("- [ ] {}\n", line.trim()));
    Ok(md)
}

/// Adds `- [ ] line` at the end of the page.
pub fn append_task(root: &Path, page_id: &str, line: &str) -> Result<()> {
    let md = with_task(&read_page(root, page_id)?, line)?;
    write_page(root, page_id, &md)
}

/// A new, empty note page in the book "Eingang" (created on first use, with a
/// chapter "Notizen"). Returns the page id.
pub fn quick_note(root: &Path, title: &str, time: &str) -> Result<String> {
    let inbox = scan_shelf(root)?.into_iter().find(|b| b.title == INBOX);
    let book_id = match inbox {
        Some(b) => b.id,
        None => {
            // A new book comes with "Kapitel 1" and an empty "Seite 1": that page is the first note.
            let book = create_book_standard(root, INBOX)?;
            let _ = set_book_style(root, &book.id, Some("Schnelle Notizen, später einsortieren"), Some("inbox"));
            let fresh = load_book(root, &book.id)?;
            if let Some(chapter) = fresh.chapters.first() {
                let chapter_id = rename_entry(root, &chapter.id, "Notizen")?;
                if let Some(page) = load_book(root, &book.id)?.chapters[0].pages.first() {
                    let id = rename_entry(root, &page.id, title)?;
                    note_time(root, &id, time)?;
                    return Ok(id);
                }
                return Ok(create_page(root, &chapter_id, title, None, &format!("## {time}\n\n"))?.id);
            }
            book.id
        }
    };
    let book = load_book(root, &book_id)?;
    // Not into the tasks' chapter (see `add_task`).
    let chapter = match book.chapters.iter().find(|c| c.title != TASKS) {
        Some(c) => c.clone(),
        None => {
            let id = create_chapter(root, &book_id, "Notizen")?.id;
            let found = load_book(root, &book_id)?.chapters.into_iter().find(|c| c.id == id);
            found.ok_or(ShelfError::NotFound(id))?
        }
    };
    // One page a day: the day's page again, with a heading for this time.
    if let Some(page) = chapter.pages.iter().find(|p| p.title == title && p.id.ends_with(".md")) {
        note_time(root, &page.id, time)?;
        return Ok(page.id.clone());
    }
    Ok(create_page(root, &chapter.id, title, None, &format!("## {time}\n\n"))?.id)
}

/// Adds a heading `## time` at the end of a note page (not twice for the same minute).
fn note_time(root: &Path, page_id: &str, time: &str) -> Result<()> {
    let old = read_page(root, page_id)?;
    let heading = format!("## {time}");
    if old.trim_end().ends_with(&heading) {
        return Ok(());
    }
    let body = old.trim_end();
    let new = if body.is_empty() { format!("{heading}\n\n") } else { format!("{body}\n\n{heading}\n\n") };
    write_page(root, page_id, &new)
}
