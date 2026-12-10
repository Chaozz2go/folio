//! The bin.

use super::*;

#[test]
fn a_deleted_page_comes_back_to_its_place() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    create_page(root, "Rust/01 Kapitel 1", "Zwei", None, "zwei").unwrap();
    create_page(root, "Rust/01 Kapitel 1", "Drei", None, "drei").unwrap();
    let token = delete_entry_undoable(root, "Rust/01 Kapitel 1/02 Zwei.md").unwrap();
    // Gone from the book, the rest renumbered, the book still scans.
    assert_eq!(page_names(&root.join("Rust/01 Kapitel 1")).unwrap(), ["01 Seite 1.md", "02 Drei.md"]);
    assert_eq!(scan_shelf(root).unwrap().len(), 1);
    let id = restore_deleted(root, &token).unwrap();
    assert_eq!(id, "Rust/01 Kapitel 1/02 Zwei.md");
    assert_eq!(page_names(&root.join("Rust/01 Kapitel 1")).unwrap(), ["01 Seite 1.md", "02 Zwei.md", "03 Drei.md"]);
    assert_eq!(fs::read_to_string(root.join(&id)).unwrap(), "zwei");
    assert!(restore_deleted(root, &token).is_err(), "only once");
}

#[test]
fn deleted_chapters_and_books_come_back_too() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    create_chapter(root, "Rust", "Zwei").unwrap();
    let token = delete_entry_undoable(root, "Rust/01 Kapitel 1").unwrap();
    assert_eq!(chapter_names(&root.join("Rust")).unwrap(), ["01 Zwei"]);
    assert_eq!(restore_deleted(root, &token).unwrap(), "Rust/01 Kapitel 1");
    assert_eq!(chapter_names(&root.join("Rust")).unwrap(), ["01 Kapitel 1", "02 Zwei"]);

    let token = delete_entry_undoable(root, "Rust").unwrap();
    assert!(scan_shelf(root).unwrap().is_empty());
    assert_eq!(restore_deleted(root, &token).unwrap(), "Rust");
    assert_eq!(load_book(root, "Rust").unwrap().chapters.len(), 2);
}

#[test]
fn a_page_cannot_come_back_without_its_chapter_and_tokens_are_checked() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    create_chapter(root, "Rust", "Zwei").unwrap();
    let page = delete_entry_undoable(root, "Rust/01 Kapitel 1/01 Seite 1.md").unwrap();
    let chapter = delete_entry_undoable(root, "Rust/01 Kapitel 1").unwrap();
    assert!(restore_deleted(root, &page).is_err());
    assert!(restore_deleted(root, &chapter).is_ok());
    assert!(restore_deleted(root, "../../etc").is_err());
    assert!(purge_deleted(root, "zz").is_err());
}

#[test]
fn the_bin_lists_what_was_deleted_newest_first() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    create_page(root, "Rust/01 Kapitel 1", "Zwei", None, "zwei").unwrap();
    let page = delete_kept(root, "Rust/01 Kapitel 1/02 Zwei.md", "Chris", 1_000).unwrap();
    let book = delete_kept(root, "Rust", "Sam", 2_000).unwrap();
    let bin = list_deleted(root);
    assert_eq!(bin.len(), 2);
    assert_eq!((bin[0].token.as_str(), bin[0].title.as_str(), bin[0].level, bin[0].by.as_str(), bin[0].deleted_ms), (book.as_str(), "Rust", 1, "Sam", 2_000));
    assert_eq!((bin[1].token.as_str(), bin[1].title.as_str(), bin[1].level, bin[1].place.as_str()), (page.as_str(), "Zwei", 3, "Rust › Kapitel 1"));
    // Kept, not sent on: the undo time no longer matters.
    assert_eq!(restore_deleted(root, &book).unwrap(), "Rust");
    assert_eq!(list_deleted(root).len(), 1);
}

#[test]
fn the_bin_forgets_after_thirty_days_and_can_be_emptied() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Alt").unwrap();
    create_book(root, "Neu").unwrap();
    create_book(root, "Mittel").unwrap();
    let day = 24 * 60 * 60 * 1000;
    let now = crate::locks::now_ms();
    delete_kept(root, "Alt", "Chris", now - 31 * day).unwrap();
    let neu = delete_kept(root, "Neu", "Chris", now - day).unwrap();
    let mittel = delete_kept(root, "Mittel", "Chris", now - 2 * day).unwrap();
    purge_old_deleted(root, now);
    let left: Vec<String> = list_deleted(root).into_iter().map(|d| d.title).collect();
    assert_eq!(left, ["Neu", "Mittel"]);
    purge_deleted(root, &neu).unwrap();
    assert_eq!(list_deleted(root).len(), 1);
    assert!(restore_deleted(root, &neu).is_err());
    empty_deleted(root).unwrap();
    assert!(list_deleted(root).is_empty());
    assert!(restore_deleted(root, &mittel).is_err());
    assert!(scan_shelf(root).unwrap().is_empty());
}

#[test]
fn a_computer_with_a_wrong_clock_deletes_nothing_for_good() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    let day = 24 * 60 * 60 * 1000;
    let now = crate::locks::now_ms();
    delete_kept(root, "Rust", "Chris", now).unwrap();
    // This computer thinks it is two months later than the folder does.
    purge_old_deleted(root, now + 60 * day);
    assert_eq!(list_deleted(root).len(), 1);
}

#[test]
fn what_an_older_folio_held_moves_into_the_bin_where_it_leaves_it_alone() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    let old = root.join(".buchapp/geloescht/ab12");
    fs::create_dir_all(&old).unwrap();
    fs::write(old.join("info.json"), r#"{"id":"Rust/01 Kapitel 1/01 Seite 1.md","index":0,"level":3}"#).unwrap();
    fs::rename(root.join("Rust/01 Kapitel 1/01 Seite 1.md"), old.join("01 Seite 1.md")).unwrap();
    adopt_old_holds(root, std::time::Duration::ZERO);
    assert!(!old.exists());
    assert_ne!(HELD_DIR, ".buchapp/geloescht", "older versions empty that folder");
    let bin = list_deleted(root);
    assert_eq!((bin.len(), bin[0].title.as_str()), (1, "Seite 1"));
    assert_eq!(restore_deleted(root, "ab12").unwrap(), "Rust/01 Kapitel 1/01 Seite 1.md");
}

#[test]
fn a_page_finds_its_chapter_again_after_the_chapters_were_renumbered() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    create_page(root, "Rust/01 Kapitel 1", "Zwei", None, "zwei").unwrap();
    let token = delete_entry_undoable(root, "Rust/01 Kapitel 1/02 Zwei.md").unwrap();
    // Later a chapter is put in front: "Kapitel 1" is now number 02.
    create_chapter(root, "Rust", "Vorne").unwrap();
    reorder_chapters(root, "Rust", &["Rust/02 Vorne".to_string(), "Rust/01 Kapitel 1".to_string()]).unwrap();
    assert_eq!(chapter_names(&root.join("Rust")).unwrap(), ["01 Vorne", "02 Kapitel 1"]);
    assert_eq!(restore_deleted(root, &token).unwrap(), "Rust/02 Kapitel 1/02 Zwei.md");
}

#[test]
fn entries_held_by_an_older_folio_count_from_their_folder_time() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    let token = delete_entry_undoable(root, "Rust").unwrap();
    // An older Folio wrote no time: the hold is as old as its folder (just now).
    let info = root.join(HELD_DIR).join(&token).join("info.json");
    fs::write(&info, r#"{"id":"Rust","index":0,"level":1}"#).unwrap();
    purge_old_deleted(root, crate::locks::now_ms());
    let bin = list_deleted(root);
    assert_eq!(bin.len(), 1);
    assert!(bin[0].deleted_ms > 0);
}
