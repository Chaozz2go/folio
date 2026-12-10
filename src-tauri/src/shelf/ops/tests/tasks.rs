//! Inbox and tasks.

use super::*;

#[test]
fn quick_notes_go_into_the_inbox() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    let first = quick_note(root, "Notiz 1", "08:00").unwrap();
    // Every book stands in a Regal: the inbox in the standard one.
    assert_eq!(first, "Allgemein/Eingang/01 Notizen/01 Notiz 1.md");
    let inbox = load_book(root, "Allgemein/Eingang").unwrap();
    assert_eq!(inbox.summary.icon.as_deref(), Some("inbox"));
    assert_eq!(inbox.chapters[0].pages.len(), 1);
    let second = quick_note(root, "Notiz 2", "09:30").unwrap();
    assert_eq!(second, "Allgemein/Eingang/01 Notizen/02 Notiz 2.md");
    assert_eq!(fs::read_to_string(root.join(&second)).unwrap(), "## 09:30\n\n");
}

#[test]
fn one_note_page_a_day_gets_a_heading_per_click() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let first = quick_note(root, "Notizen 03.12.2026", "08:15").unwrap();
    write_page(root, &first, "## 08:15\n\nDrucker spinnt").unwrap();
    let again = quick_note(root, "Notizen 03.12.2026", "11:40").unwrap();
    assert_eq!(again, first);
    assert_eq!(fs::read_to_string(root.join(&first)).unwrap(), "## 08:15\n\nDrucker spinnt\n\n## 11:40\n\n");
    // the next day: a new page
    let next = quick_note(root, "Notizen 04.12.2026", "07:50").unwrap();
    assert_ne!(next, first);
    // a page already ending in the heading of this minute gets no second one
    assert_eq!(quick_note(root, "Notizen 04.12.2026", "07:50").unwrap(), next);
    assert_eq!(fs::read_to_string(root.join(&next)).unwrap(), "## 07:50\n\n");
}

#[test]
fn a_task_without_a_book_goes_to_its_own_page() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let first = add_task(root, INBOX, "Backup-Band wechseln @Chris jeden Montag bis 07.12.2026").unwrap();
    let again = add_task(root, INBOX, "Toner bestellen @Chris").unwrap();
    assert_eq!(first, again, "one page for all of them");
    assert!(first.ends_with("Aufgaben/01 Aufgaben.md"), "{first}");
    assert_eq!(
        read_page(root, &first).unwrap(),
        "# Aufgaben\n\n- [ ] Backup-Band wechseln @Chris jeden Montag bis 07.12.2026\n- [ ] Toner bestellen @Chris\n"
    );
    // The book "Eingang" with its notes gets a chapter of its own for them.
    let note = quick_note(root, "Notizen 03.12.2026", "21:00").unwrap();
    assert!(note.contains(" Notizen/"), "notes keep their own chapter: {note}");
    let book = scan_shelf(root).unwrap().into_iter().find(|b| b.title == INBOX).unwrap();
    let chapters: Vec<String> = load_book(root, &book.id).unwrap().chapters.into_iter().map(|c| c.title).collect();
    assert!(chapters.contains(&"Aufgaben".to_string()), "{chapters:?}");
    assert!(add_task(root, INBOX, "zwei\n- [ ] Zeilen").is_err());
    assert!(add_task(root, INBOX, "  ").is_err());
}
