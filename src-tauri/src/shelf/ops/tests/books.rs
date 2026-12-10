//! Books.

use super::*;

#[test]
fn create_book_keeps_title_and_makes_unique() {
    let tmp = TempDir::new().unwrap();
    let a = create_book(tmp.path(), "Kochen").unwrap();
    let b = create_book(tmp.path(), "Kochen").unwrap();
    assert_eq!((a.id.as_str(), b.id.as_str()), ("Kochen", "Kochen (2)"));
    assert_eq!((a.title.as_str(), b.title.as_str()), ("Kochen", "Kochen"));
    assert_eq!(a.color, PALETTE[0]);
    assert_eq!(b.color, PALETTE[1]);
    assert_eq!(list(tmp.path(), ""), ["Kochen", "Kochen (2)"]);
}

#[test]
fn create_book_starts_with_an_empty_first_page() {
    let tmp = TempDir::new().unwrap();
    let b = create_book(tmp.path(), "Kochen").unwrap();
    assert_eq!((b.chapter_count, b.page_count), (1, 1));
    let book = load_book(tmp.path(), "Kochen").unwrap();
    assert_eq!(book.chapters[0].title, "Kapitel 1");
    let page = &book.chapters[0].pages[0];
    assert_eq!(page.title, "Seite 1");
    assert_eq!(read_page(tmp.path(), &page.id).unwrap(), "");
}

#[test]
fn favorite_is_stored_in_buch_json() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "Rust").unwrap();
    assert!(!scan_shelf(tmp.path()).unwrap()[0].favorite);
    assert!(set_favorite(tmp.path(), "Rust", true).unwrap().favorite);
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
    assert_eq!(v["favorit"], true);
    assert!(!set_favorite(tmp.path(), "Rust", false).unwrap().favorite);
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
    assert!(v.get("favorit").is_none());
}

#[test]
fn a_book_can_be_locked_against_changes_by_mistake() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "Vorgaben").unwrap();
    assert!(!scan_shelf(tmp.path()).unwrap()[0].locked);
    assert!(set_book_locked(tmp.path(), "Vorgaben", true).unwrap().locked);
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Vorgaben/buch.json")).unwrap()).unwrap();
    assert_eq!(v["gesperrt"], true);
    assert!(!set_book_locked(tmp.path(), "Vorgaben", false).unwrap().locked);
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Vorgaben/buch.json")).unwrap()).unwrap();
    assert!(v.get("gesperrt").is_none());
}

#[test]
fn a_book_can_be_kept_out_of_the_backups() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "Hefte").unwrap();
    assert!(scan_shelf(tmp.path()).unwrap()[0].backup);
    assert!(!set_book_backup(tmp.path(), "Hefte", false).unwrap().backup);
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Hefte/buch.json")).unwrap()).unwrap();
    assert_eq!(v["sicherung"], false);
    assert!(crate::backup::kept_out(&tmp.path().join("Hefte")));
    assert!(set_book_backup(tmp.path(), "Hefte", true).unwrap().backup);
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Hefte/buch.json")).unwrap()).unwrap();
    assert!(v.get("sicherung").is_none());
}

#[test]
fn bookmarks_are_stored_relative_to_the_book() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "Rust").unwrap();
    let page = "Rust/01 Kapitel 1/01 Seite 1.md";
    assert_eq!(set_bookmark(tmp.path(), page, true).unwrap(), vec![page.to_string()]);
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
    assert_eq!(v["lesezeichen"], serde_json::json!(["01 Kapitel 1/01 Seite 1.md"]));
    assert_eq!(load_book(tmp.path(), "Rust").unwrap().bookmarks, vec![page.to_string()]);
    assert!(set_bookmark(tmp.path(), page, false).unwrap().is_empty());
    assert!(set_bookmark(tmp.path(), "Rust/01 Kapitel 1/fehlt.md", true).is_err());
}

#[test]
fn bookmarks_follow_renames_and_renumbering() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    set_bookmark(root, "Rust/01 Kapitel 1/01 Seite 1.md", true).unwrap();
    let with_log = |f: &dyn Fn()| {
        let ((), log) = fsutil::track_renames(f);
        bookmarks_after_renames(root, &log);
    };
    // A page moved in front of it renumbers it to 02.
    let neu = create_page(root, "Rust/01 Kapitel 1", "Neu", None, "").unwrap();
    with_log(&|| {
        move_page(root, &neu.id, "Rust/01 Kapitel 1", 0).unwrap();
    });
    let book = load_book(root, "Rust").unwrap();
    assert_eq!(book.bookmarks, vec!["Rust/01 Kapitel 1/02 Seite 1.md".to_string()]);
    // Renaming the chapter and the book keeps it too.
    with_log(&|| {
        rename_entry(root, "Rust/01 Kapitel 1", "Grundlagen").unwrap();
    });
    with_log(&|| {
        update_book(root, "Rust", Some("Rust Buch"), None).unwrap();
    });
    let book = load_book(root, "Rust Buch").unwrap();
    assert_eq!(book.bookmarks.len(), 1);
    assert!(book.bookmarks[0].starts_with("Rust Buch/01 Grundlagen/"), "{:?}", book.bookmarks);
}

#[test]
fn book_style_is_stored_in_buch_json_and_keeps_other_keys() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "Rust").unwrap();
    set_meta_key(tmp.path(), "Rust", "regal", Value::String("Code".into())).unwrap();
    let b = set_book_style(tmp.path(), "Rust", Some(" Sicher und schnell "), Some("terminal")).unwrap();
    assert_eq!(b.subtitle.as_deref(), Some("Sicher und schnell"));
    assert_eq!(b.icon.as_deref(), Some("terminal"));
    assert_eq!(b.regal.as_deref(), Some("Code"));
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
    assert_eq!(v["untertitel"], "Sicher und schnell");
    assert_eq!(v["symbol"], "terminal");

    let b = set_book_style(tmp.path(), "Rust", Some(""), None).unwrap();
    assert_eq!((b.subtitle, b.icon), (None, None));
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Rust/buch.json")).unwrap()).unwrap();
    assert!(v.get("untertitel").is_none() && v.get("symbol").is_none());
    assert_eq!(v["regal"], "Code");

    assert!(set_book_style(tmp.path(), "Rust", None, Some("../x")).is_err());
    assert!(set_book_style(tmp.path(), "Rust", Some(&"x".repeat(121)), None).is_err());
}

#[test]
fn create_book_with_colon_title() {
    let tmp = TempDir::new().unwrap();
    let b = create_book(tmp.path(), "Notizen: 2026").unwrap();
    assert_eq!(b.id, "Notizen- 2026");
    assert_eq!(titel(tmp.path(), "Notizen- 2026"), "Notizen: 2026");
    assert_eq!(b.title, "Notizen: 2026");
}

#[test]
fn update_book_renames_folder_and_keeps_unknown_keys() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "Alt/buch.json", r##"{"titel":"Alt","farbe":"#111111","extra":1}"##);
    write(tmp.path(), "Alt/01 K/01 p.md", "x");
    let b = update_book(tmp.path(), "Alt", Some("Neu: Titel"), Some("#abcdef")).unwrap();
    assert_eq!((b.id.as_str(), b.title.as_str(), b.color.as_str()), ("Neu- Titel", "Neu: Titel", "#abcdef"));
    assert_eq!(list(tmp.path(), ""), ["Neu- Titel"]);
    let text = fs::read_to_string(tmp.path().join("Neu- Titel/buch.json")).unwrap();
    assert!(text.contains("\"extra\": 1"));
    // color only: folder stays
    let b = update_book(tmp.path(), "Neu- Titel", None, Some("#000000")).unwrap();
    assert_eq!(b.id, "Neu- Titel");
    assert!(update_book(tmp.path(), "Neu- Titel", None, Some("red")).is_err());
    // same title: unchanged id
    let b = update_book(tmp.path(), "Neu- Titel", Some("Neu- Titel"), None).unwrap();
    assert_eq!(b.id, "Neu- Titel");
}

#[test]
fn update_book_refuses_to_overwrite_broken_buch_json() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "Alt/buch.json", "{ kaputt");
    let err = update_book(tmp.path(), "Alt", Some("Neu"), Some("#abcdef")).unwrap_err();
    assert!(matches!(&err, ShelfError::Invalid(m) if m.contains("buch.json ist beschädigt")), "{err}");
    assert_eq!(list(tmp.path(), ""), ["Alt"]);
    assert_eq!(fs::read_to_string(tmp.path().join("Alt/buch.json")).unwrap(), "{ kaputt");
    // a missing buch.json is created
    write(tmp.path(), "Ohne/01 K/01 p.md", "");
    let b = update_book(tmp.path(), "Ohne", None, Some("#123456")).unwrap();
    assert_eq!(b.color, "#123456");
}

#[test]
fn set_cover_copies_new_cover() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/buch.json", "{}");
    write(tmp.path(), "src/neu.PNG", "new");
    let s = set_cover(tmp.path(), "B", &tmp.path().join("src/neu.PNG")).unwrap();
    assert_eq!(fs::read_to_string(tmp.path().join("B/cover.png")).unwrap(), "new");
    assert!(s.cover.unwrap().ends_with("cover.png"));
    write(tmp.path(), "src/x.gif", "");
    assert!(set_cover(tmp.path(), "B", &tmp.path().join("src/x.gif")).is_err());
}

#[test]
#[ignore = "moves files to the real recycle bin"]
fn set_cover_replaces_other_ext() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/cover.jpg", "old");
    write(tmp.path(), "src/neu.png", "new");
    set_cover(tmp.path(), "B", &tmp.path().join("src/neu.png")).unwrap();
    assert_eq!(list(tmp.path(), "B"), ["cover.png"]);
    let s = remove_cover(tmp.path(), "B").unwrap();
    assert!(s.cover.is_none());
    assert!(list(tmp.path(), "B").is_empty());
}

#[test]
fn update_book_keeps_uniquified_folder_when_title_unchanged() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "Kochen").unwrap();
    create_book(tmp.path(), "Kochen").unwrap();
    let b = update_book(tmp.path(), "Kochen (2)", Some("Kochen"), None).unwrap();
    assert_eq!((b.id.as_str(), b.title.as_str()), ("Kochen (2)", "Kochen"));
    let b = update_book(tmp.path(), "Kochen (2)", Some("Kochen"), Some("#123456")).unwrap();
    assert_eq!((b.id.as_str(), b.color.as_str()), ("Kochen (2)", "#123456"));
    assert_eq!(list(tmp.path(), ""), ["Kochen", "Kochen (2)"]);
}
