//! Moves between books and shelves.

use super::*;

#[test]
fn a_page_moves_to_another_book_with_its_pictures() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "A").unwrap();
    create_book(root, "B").unwrap();
    fs::create_dir_all(root.join("A/bilder")).unwrap();
    fs::write(root.join("A/bilder/foto.png"), b"png").unwrap();
    fs::create_dir_all(root.join("B/bilder")).unwrap();
    fs::write(root.join("B/bilder/foto.png"), b"other").unwrap();
    let page = create_page(root, "A/01 Kapitel 1", "Mit Bild", None, "Text ![x](../bilder/foto.png) und ![y](https://example.com/a.png)\n").unwrap();
    let ((), log) = {
        let (r, log) = fsutil::track_renames(|| move_page_to_book(root, &page.id, "B/01 Kapitel 1"));
        let id = r.unwrap();
        assert_eq!(id, "B/01 Kapitel 1/02 Mit Bild.md");
        ((), log)
    };
    assert!(!log.is_empty());
    let md = fs::read_to_string(root.join("B/01 Kapitel 1/02 Mit Bild.md")).unwrap();
    assert_eq!(md, "Text ![x](<../bilder/foto (2).png>) und ![y](https://example.com/a.png)\n");
    assert_eq!(fs::read(root.join("B/bilder/foto (2).png")).unwrap(), b"png");
    // The original picture stays for the pages left in A.
    assert!(root.join("A/bilder/foto.png").is_file());
    assert_eq!(page_names(&root.join("A/01 Kapitel 1")).unwrap(), ["01 Seite 1.md"]);
}

#[test]
fn books_and_pages_move_between_shelves() {
    let own = tempfile::tempdir().unwrap();
    let team = tempfile::tempdir().unwrap();
    let (a, b) = (own.path(), team.path());
    let book = create_book(a, "Netz").unwrap();
    let ch = create_chapter(a, &book.id, "Router").unwrap();
    let page = create_page(a, &ch.id, "Fritzbox", None, "![Bild](../bilder/fritz.png)\n").unwrap();
    create_page(a, &ch.id, "Zweite", None, "").unwrap();
    fs::create_dir_all(a.join("Netz/bilder")).unwrap();
    fs::write(a.join("Netz/bilder/fritz.png"), "png").unwrap();
    // a book with the same name is in the team shelf's standard Regal already
    create_book_in(b, "Netz", Some(DEFAULT_REGAL)).unwrap();
    let target = create_book(b, "Team").unwrap();
    let tch = create_chapter(b, &target.id, "Allgemein").unwrap();

    let moved = move_page_to_shelf(a, &page.id, b, &tch.id).unwrap();
    assert!(moved.starts_with("Team/02 Allgemein/"), "{moved}");
    assert!(fs::read_to_string(b.join(&moved)).unwrap().contains("../bilder/fritz.png"));
    assert_eq!(fs::read(b.join("Team/bilder/fritz.png")).unwrap(), b"png");
    // the rest of the chapter is renumbered
    let left = crate::shelf::scan::load_book(a, &book.id).unwrap();
    let router = left.chapters.iter().find(|c| c.title == "Router").unwrap();
    assert_eq!(router.pages.len(), 1);
    assert!(router.pages[0].id.ends_with("/01 Zweite.md"));

    let id = move_book_to_shelf(a, &book.id, b).unwrap();
    assert_eq!(id, "Allgemein/Netz (2)");
    assert!(b.join(format!("Allgemein/Netz (2)/{}", router.pages[0].id.split_once('/').unwrap().1)).is_file());
    assert!(!a.join("Netz").exists());
    assert!(fs::read_dir(b).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().ends_with(".buchapp-tmp")));
}
