//! Chapters and pages.

use super::*;

#[test]
fn create_page_after_renumbers() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 K/01 a.md", "A");
    write(tmp.path(), "B/01 K/02 b.md", "B");
    let page = create_page(tmp.path(), "B/01 K", "x", Some("B/01 K/01 a.md"), "neu").unwrap();
    assert_eq!(page.id, "B/01 K/02 x.md");
    assert_eq!(page.title, "x");
    assert_eq!(list(tmp.path(), "B/01 K"), ["01 a.md", "02 x.md", "03 b.md"]);
    assert_eq!(read_page(tmp.path(), "B/01 K/02 x.md").unwrap(), "neu");
    assert_eq!(read_page(tmp.path(), "B/01 K/03 b.md").unwrap(), "B");
}

#[test]
fn create_page_appends_with_digit_title_and_empty_content() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 K/01 a.md", "A");
    let page = create_page(tmp.path(), "B/01 K", "2026 Pläne", None, "").unwrap();
    assert_eq!(page.id, "B/01 K/02 2026 Pläne.md");
    assert_eq!(read_page(tmp.path(), &page.id).unwrap(), "");
    let err = create_page(tmp.path(), "B/01 K", "y", Some("B/01 K/09 nope.md"), "").unwrap_err();
    assert!(matches!(err, ShelfError::NotFound(_)));
    assert_eq!(list(tmp.path(), "B/01 K"), ["01 a.md", "02 2026 Pläne.md"]);
}

#[test]
fn create_chapter_appends_and_renumbers() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 A/01 p.md", "");
    write(tmp.path(), "B/Lose/01 p.md", "");
    let ch = create_chapter(tmp.path(), "B", "Neu").unwrap();
    assert_eq!(ch.id, "B/03 Neu");
    assert_eq!(ch.title, "Neu");
    assert_eq!(list(tmp.path(), "B"), ["01 A", "02 Lose", "03 Neu"]);
}

#[test]
fn reorder_chapters_swaps_without_collision() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 A/01 p.md", "in A");
    write(tmp.path(), "B/02 B/01 p.md", "in B");
    let book = reorder_chapters(tmp.path(), "B", &["B/02 B".into(), "B/01 A".into()]).unwrap();
    assert_eq!(list(tmp.path(), "B"), ["01 B", "02 A"]);
    assert_eq!(fs::read_to_string(tmp.path().join("B/01 B/01 p.md")).unwrap(), "in B");
    assert_eq!(fs::read_to_string(tmp.path().join("B/02 A/01 p.md")).unwrap(), "in A");
    assert_eq!(book.chapters[0].id, "B/01 B");
    // a list that does not match the book is refused
    assert!(reorder_chapters(tmp.path(), "B", &["B/01 B".into()]).is_err());
    assert!(reorder_chapters(tmp.path(), "B", &["B/01 B".into(), "B/01 B".into()]).is_err());
}

#[test]
fn move_page_across_chapters_keeps_image_link() {
    let tmp = TempDir::new().unwrap();
    let body = "![x](../bilder/p.png)";
    write(tmp.path(), "B/01 K1/01 a.md", "a");
    write(tmp.path(), "B/01 K1/02 p.md", body);
    write(tmp.path(), "B/02 K2/01 z.md", "z");
    let book = move_page(tmp.path(), "B/01 K1/02 p.md", "B/02 K2", 0).unwrap();
    assert_eq!(list(tmp.path(), "B/01 K1"), ["01 a.md"]);
    assert_eq!(list(tmp.path(), "B/02 K2"), ["01 p.md", "02 z.md"]);
    assert_eq!(read_page(tmp.path(), "B/02 K2/01 p.md").unwrap(), body);
    assert_eq!(book.chapters[1].pages[0].id, "B/02 K2/01 p.md");
    // other books are off limits
    write(tmp.path(), "C/01 K/01 q.md", "");
    assert!(move_page(tmp.path(), "B/02 K2/01 p.md", "C/01 K", 0).is_err());
}

#[test]
fn move_page_within_chapter_and_closes_gap() {
    let tmp = TempDir::new().unwrap();
    for (n, c) in [("01 a.md", "a"), ("02 b.md", "b"), ("03 c.md", "c")] {
        write(tmp.path(), &format!("B/01 K/{n}"), c);
    }
    move_page(tmp.path(), "B/01 K/03 c.md", "B/01 K", 0).unwrap();
    assert_eq!(read_page(tmp.path(), "B/01 K/01 c.md").unwrap(), "c");
    assert_eq!(read_page(tmp.path(), "B/01 K/03 b.md").unwrap(), "b");
    write(tmp.path(), "B/02 L/01 z.md", "z");
    move_page(tmp.path(), "B/01 K/01 c.md", "B/02 L", 99).unwrap();
    assert_eq!(list(tmp.path(), "B/01 K"), ["01 a.md", "02 b.md"]);
    assert_eq!(list(tmp.path(), "B/02 L"), ["01 z.md", "02 c.md"]);
}

#[test]
fn rename_keeps_prefix_and_ext() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 K/02 alt.md", "x");
    write(tmp.path(), "B/01 K/Lose.pdf", "p");
    let id = rename_entry(tmp.path(), "B/01 K/02 alt.md", "neu").unwrap();
    assert_eq!(id, "B/01 K/02 neu.md");
    let id = rename_entry(tmp.path(), "B/01 K/Lose.pdf", "a/b").unwrap();
    assert_eq!(id, "B/01 K/a-b.pdf");
    let id = rename_entry(tmp.path(), "B/01 K", "Kapitel").unwrap();
    assert_eq!(id, "B/01 Kapitel");
    assert!(tmp.path().join("B/01 Kapitel/02 neu.md").is_file());
    // case-only change keeps the same file
    let id = rename_entry(tmp.path(), "B/01 Kapitel/02 neu.md", "NEU").unwrap();
    assert_eq!(id, "B/01 Kapitel/02 NEU.md");
    // books are renamed via update_book
    assert!(matches!(rename_entry(tmp.path(), "B", "X"), Err(ShelfError::Invalid(_))));
}

#[test]
fn untouched_folder_not_renumbered() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 K1/01 a.md", "");
    write(tmp.path(), "B/02 K2/Notizen.md", "");
    create_page(tmp.path(), "B/01 K1", "x", None, "").unwrap();
    assert_eq!(list(tmp.path(), "B/02 K2"), ["Notizen.md"]);
}

#[test]
fn non_entries_are_never_touched() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/buch.json", "{}");
    write(tmp.path(), "B/bilder/a.png", "img");
    write(tmp.path(), "B/01 K/01 p.md", "p");
    write(tmp.path(), "B/01 K/x.txt", "t");
    write(tmp.path(), "B/01 K/sub/y.md", "y");
    for id in ["B/bilder", "B/buch.json", "B/01 K/x.txt", "B/01 K/sub", "B/bilder/a.png"] {
        assert!(rename_entry(tmp.path(), id, "x").is_err(), "rename {id}");
        assert!(delete_entry(tmp.path(), id).is_err(), "delete {id}");
        assert!(move_page(tmp.path(), id, "B/01 K", 0).is_err(), "move {id}");
    }
    assert!(move_page(tmp.path(), "B/01 K/01 p.md", "B/bilder", 0).is_err());
    assert!(create_page(tmp.path(), "B/bilder", "x", None, "").is_err());
    assert!(create_page(tmp.path(), "B/01 K", "x", Some("B/01 K/x.txt"), "").is_err());
    assert!(read_page(tmp.path(), "B/01 K/x.txt").is_err());
    assert_eq!(list(tmp.path(), "B"), ["01 K", "bilder", "buch.json"]);
    assert_eq!(list(tmp.path(), "B/01 K"), ["01 p.md", "sub", "x.txt"]);
    assert_eq!(list(tmp.path(), "B/bilder"), ["a.png"]);
}

#[test]
fn atomic_write_leaves_no_tmp() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 K/01 a.md", "alt");
    write_page(tmp.path(), "B/01 K/01 a.md", "neu").unwrap();
    assert_eq!(read_page(tmp.path(), "B/01 K/01 a.md").unwrap(), "neu");
    assert!(list(tmp.path(), "B/01 K").iter().all(|n| !n.ends_with(".buchapp-tmp")));
    assert!(matches!(
        write_page(tmp.path(), "B/01 K/09 fehlt.md", "x"),
        Err(ShelfError::NotFound(_))
    ));
}

#[test]
fn ids_outside_root_rejected() {
    let tmp = TempDir::new().unwrap();
    for bad in ["../x.md", "/etc/x.md", "B/../../x.md", "C:x.md"] {
        assert!(matches!(read_page(tmp.path(), bad), Err(ShelfError::Invalid(_))), "{bad}");
    }
    assert!(matches!(delete_entry(tmp.path(), "../B"), Err(ShelfError::Invalid(_))));
    assert!(matches!(load_book(tmp.path(), "a/b"), Err(ShelfError::Invalid(_))));
}

#[test]
#[ignore = "moves files to the real recycle bin"]
fn delete_page_renumbers_rest() {
    let tmp = TempDir::new().unwrap();
    for (n, c) in [("01 a.md", "a"), ("02 b.md", "b"), ("03 c.md", "c")] {
        write(tmp.path(), &format!("B/01 K/{n}"), c);
    }
    delete_entry(tmp.path(), "B/01 K/02 b.md").unwrap();
    assert_eq!(list(tmp.path(), "B/01 K"), ["01 a.md", "02 c.md"]);
}

#[test]
fn an_epub_put_into_a_chapter_is_an_epub_page() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let book = create_book(root, "Lesen").unwrap();
    let chapter = create_chapter(root, &book.id, "Romane").unwrap();
    let page = import_bytes_into_chapter(root, &chapter.id, "Der Roman.epub", b"PK").unwrap();
    assert_eq!(page.kind, PageKind::Epub);
    assert_eq!(page.title, "Der Roman");
}
