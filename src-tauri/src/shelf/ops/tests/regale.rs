//! Regale.

use super::*;

#[test]
fn regal_is_a_folder_and_buch_json_keeps_its_other_keys() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "Rust").unwrap();
    let b = set_regal(tmp.path(), "Rust", Some("  Programmieren ")).unwrap();
    assert_eq!((b.id.as_str(), b.regal.as_deref()), ("Programmieren/Rust", Some("Programmieren")));
    let v: Value = serde_json::from_str(&fs::read_to_string(tmp.path().join("Programmieren/Rust/buch.json")).unwrap()).unwrap();
    assert!(v.get("regal").is_none());
    assert_eq!(v["titel"], "Rust");
    assert_eq!(set_regal(tmp.path(), "Programmieren/Rust", Some("")).unwrap().regal, None);
    assert!(tmp.path().join("Rust/buch.json").is_file());
}

#[test]
fn loose_books_go_into_the_standard_regal() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    create_book_in(root, "Go", Some("Code")).unwrap();
    let result = shelve_loose(root).unwrap();
    assert_eq!(result.moved, vec![("Rust".to_string(), "Allgemein/Rust".to_string())]);
    assert!(result.skipped.is_empty());
    assert!(regal::is_regal(root, DEFAULT_REGAL));
    assert!(root.join("Code/Go").is_dir());
    assert!(root.join("Allgemein/Rust/buch.json").is_file());
    // nothing is left on the top level, and the second run has nothing to do
    assert!(shelve_loose(root).unwrap().moved.is_empty());
}

#[test]
fn folders_that_are_no_books_stay_where_they_are() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    fs::create_dir_all(root.join("Scans")).unwrap();
    fs::write(root.join("Scans/scan.pdf"), "pdf").unwrap();
    fs::create_dir_all(root.join("Leer")).unwrap();
    // a book made in the Explorer: numbered chapters, no buch.json
    fs::create_dir_all(root.join("Handmade/01 Kapitel")).unwrap();
    let result = shelve_loose(root).unwrap();
    assert_eq!(result.moved, vec![("Handmade".to_string(), "Allgemein/Handmade".to_string())]);
    assert!(root.join("Scans/scan.pdf").is_file());
    assert!(root.join("Leer").is_dir());
    assert!(result.skipped.iter().any(|(id, why)| id == "Scans" && why.contains("kein Folio-Buch")));
}

#[test]
fn a_moved_book_counts_as_moved_even_if_tidying_up_fails() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Rust").unwrap();
    fs::write(root.join("Rust/buch.json"), "{ kaputt").unwrap();
    let result = shelve_loose(root).unwrap();
    assert_eq!(result.moved, vec![("Rust".to_string(), "Allgemein/Rust".to_string())]);
    assert!(result.skipped.is_empty());
}

#[test]
fn marked_books_wait_until_the_loose_ones_made_room() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let a = create_book(root, "Aaa").unwrap();
    set_meta_key(root, &a.id, "regal", Value::String("IT".into())).unwrap();
    create_book(root, "IT").unwrap();
    let result = shelve_loose(root).unwrap();
    assert!(result.skipped.is_empty(), "{:?}", result.skipped);
    assert!(root.join("IT/Aaa").is_dir());
    assert!(root.join("Allgemein/IT").is_dir());
}

#[test]
fn a_book_marked_with_its_own_name_goes_to_the_standard_regal() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let b = create_book(root, "IT").unwrap();
    set_meta_key(root, &b.id, "regal", Value::String("IT".into())).unwrap();
    let result = shelve_loose(root).unwrap();
    assert_eq!(result.moved, vec![("IT".to_string(), "Allgemein/IT".to_string())]);
}

#[test]
fn a_marked_book_moved_to_the_other_area_lands_in_its_regal() {
    let tmp = TempDir::new().unwrap();
    let other = TempDir::new().unwrap();
    let b = create_book(tmp.path(), "Linux").unwrap();
    set_meta_key(tmp.path(), &b.id, "regal", Value::String("IT".into())).unwrap();
    assert_eq!(move_book_to_shelf(tmp.path(), "Linux", other.path()).unwrap(), "IT/Linux");
}

#[test]
fn a_book_called_allgemein_does_not_block_new_notes_or_moves() {
    let tmp = TempDir::new().unwrap();
    let other = TempDir::new().unwrap();
    create_book(tmp.path(), "Allgemein").unwrap();
    create_book(other.path(), "Allgemein").unwrap();
    assert!(!standard_regal_usable(tmp.path()));
    assert_eq!(quick_note(tmp.path(), "Notiz", "08:00").unwrap(), "Eingang/01 Notizen/01 Notiz.md");
    create_book(tmp.path(), "Rust").unwrap();
    assert_eq!(move_book_to_shelf(tmp.path(), "Rust", other.path()).unwrap(), "Rust");
    let fresh = TempDir::new().unwrap();
    assert!(standard_regal_usable(fresh.path()));
}

#[test]
fn a_loose_book_keeps_its_older_regal_mark() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let b = create_book(root, "Linux").unwrap();
    set_meta_key(root, &b.id, "regal", Value::String("IT".into())).unwrap();
    let result = shelve_loose(root).unwrap();
    assert_eq!(result.moved, vec![("Linux".to_string(), "IT/Linux".to_string())]);
}

#[test]
fn a_book_called_like_the_standard_regal_is_named_clearly() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    create_book(root, "Allgemein").unwrap();
    create_book(root, "Rust").unwrap();
    let result = shelve_loose(root).unwrap();
    assert!(result.moved.is_empty());
    let why = |id: &str| result.skipped.iter().find(|(i, _)| i == id).map(|(_, w)| w.clone()).unwrap_or_default();
    assert!(why("Allgemein").contains("umbenennen"), "{}", why("Allgemein"));
    assert!(why("Rust").contains("Buch „Allgemein“") && why("Rust").contains("umbenennen"), "{}", why("Rust"));
    assert!(root.join("Rust").is_dir());
}

#[test]
fn a_loose_book_moved_to_the_other_area_lands_in_the_standard_regal() {
    let tmp = TempDir::new().unwrap();
    let other = TempDir::new().unwrap();
    create_book(tmp.path(), "Rust").unwrap();
    let id = move_book_to_shelf(tmp.path(), "Rust", other.path()).unwrap();
    assert_eq!(id, "Allgemein/Rust");
    assert!(regal::is_regal(other.path(), "Allgemein"));
    assert!(!tmp.path().join("Allgemein").exists());
}

#[test]
fn renaming_a_regal_moves_all_its_books() {
    let tmp = TempDir::new().unwrap();
    for t in ["A", "B", "C"] {
        create_book(tmp.path(), t).unwrap();
    }
    set_regal(tmp.path(), "A", Some("Alt")).unwrap();
    set_regal(tmp.path(), "B", Some("Alt")).unwrap();
    set_regal(tmp.path(), "C", Some("Anders")).unwrap();
    let changed = rename_regal(tmp.path(), "Alt", "Neu").unwrap();
    assert_eq!(changed.len(), 2);
    let regale: Vec<Option<String>> = scan_shelf(tmp.path()).unwrap().into_iter().map(|b| b.regal).collect();
    assert_eq!(regale, [Some("Neu".into()), Some("Neu".into()), Some("Anders".into())]);
}

/// A Regal `2025` with the book `Max` (one chapter, one page).
fn regal_shelf() -> TempDir {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    write(r, "2025/regal.json", "{}");
    write(r, "2025/Max/buch.json", r#"{"titel":"Max"}"#);
    write(r, "2025/Max/01 Akte/01 Antrag.md", "# Antrag");
    tmp
}

#[test]
fn everything_works_inside_a_regal() {
    let tmp = regal_shelf();
    let r = tmp.path();
    let books = scan_shelf(r).unwrap();
    assert_eq!(books.len(), 1);
    assert_eq!(books[0].id, "2025/Max");
    assert_eq!(books[0].regal.as_deref(), Some("2025"));
    assert!(books[0].regal_folder);
    let book = load_book(r, "2025/Max").unwrap();
    assert_eq!(book.chapters[0].pages[0].id, "2025/Max/01 Akte/01 Antrag.md");

    let ch = create_chapter(r, "2025/Max", "Nachweise").unwrap();
    assert_eq!(ch.id, "2025/Max/02 Nachweise");
    let p = create_page(r, &ch.id, "Einkommen", None, "x").unwrap();
    assert_eq!(p.id, "2025/Max/02 Nachweise/01 Einkommen.md");
    let renamed = rename_entry(r, &p.id, "Einkommen Eltern").unwrap();
    assert_eq!(renamed, "2025/Max/02 Nachweise/01 Einkommen Eltern.md");
    let moved = move_page(r, &renamed, "2025/Max/01 Akte", 0).unwrap();
    assert_eq!(moved.chapters[0].pages[0].id, "2025/Max/01 Akte/01 Einkommen Eltern.md");
    let reordered = reorder_chapters(r, "2025/Max", &["2025/Max/02 Nachweise".into(), "2025/Max/01 Akte".into()]).unwrap();
    assert_eq!(reordered.chapters[0].id, "2025/Max/01 Nachweise");
    assert_eq!(read_page(r, "2025/Max/02 Akte/02 Antrag.md").unwrap(), "# Antrag");

    let token = delete_entry_undoable(r, "2025/Max").unwrap();
    assert!(scan_shelf(r).unwrap().is_empty());
    assert_eq!(restore_deleted(r, &token).unwrap(), "2025/Max");
    let token = delete_entry_undoable(r, "2025/Max/02 Akte/02 Antrag.md").unwrap();
    assert_eq!(restore_deleted(r, &token).unwrap(), "2025/Max/02 Akte/02 Antrag.md");
}

#[test]
fn bookmarks_work_in_a_regal() {
    let tmp = regal_shelf();
    let r = tmp.path();
    let marks = set_bookmark(r, "2025/Max/01 Akte/01 Antrag.md", true).unwrap();
    assert_eq!(marks, ["2025/Max/01 Akte/01 Antrag.md"]);
}

#[test]
fn a_hand_made_regal_keeps_being_one_after_its_last_book_left() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    write(r, "2026/Anna/buch.json", "{}");
    let token = delete_entry_undoable(r, "2026/Anna").unwrap();
    assert!(r.join("2026/regal.json").is_file(), "Folio marks the Regal before it empties");
    assert_eq!(restore_deleted(r, &token).unwrap(), "2026/Anna");
}

#[test]
fn ids_with_too_many_parts_are_refused() {
    let tmp = regal_shelf();
    assert!(load_book(tmp.path(), "2025/Max/01 Akte").is_err());
    assert!(load_book(tmp.path(), "Max").is_err());
    assert!(read_page(tmp.path(), "2025/Max/01 Akte/01 Antrag.md/x").is_err());
}

#[test]
fn set_regal_moves_the_folder() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    let max = create_book(r, "Max").unwrap();
    let moved = set_regal(r, &max.id, Some("2025")).unwrap();
    assert_eq!(moved.id, "2025/Max");
    assert!(moved.regal_folder);
    assert!(r.join("2025/regal.json").is_file());
    assert!(r.join("2025/Max/buch.json").is_file());
    assert!(!r.join("Max").exists());
    let back = set_regal(r, "2025/Max", None).unwrap();
    assert_eq!(back.id, "Max");
    assert!(!back.regal_folder && back.regal.is_none());
    assert!(r.join("2025").is_dir(), "an empty Regal stays");
    assert_eq!(super::regal::regale(r), ["2025"]);
}

#[test]
fn same_name_in_target_gets_a_number() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    let a = create_book(r, "Max").unwrap();
    set_regal(r, &a.id, Some("2025")).unwrap();
    let b = create_book(r, "Max").unwrap();
    assert_eq!(set_regal(r, &b.id, Some("2025")).unwrap().id, "2025/Max (2)");
}

#[test]
fn regal_and_book_names_do_not_clash() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    create_book(r, "IT").unwrap();
    let max = create_book(r, "Max").unwrap();
    let err = set_regal(r, &max.id, Some("IT")).unwrap_err().to_string();
    assert!(err.contains("Es gibt schon ein Buch „IT“ ohne Regal"), "{err}");
    assert!(r.join("Max/buch.json").is_file(), "nothing moved");
    set_regal(r, &max.id, Some("2025")).unwrap();
    let err = rename_regal(r, "2025", "IT").unwrap_err().to_string();
    assert!(err.contains("Es gibt schon ein Buch „IT“ ohne Regal"), "{err}");
}

#[test]
fn rename_and_remove_regal() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    let max = create_book(r, "Max").unwrap();
    set_regal(r, &max.id, Some("2025")).unwrap();
    let changed = rename_regal(r, "2025", "Jahr 2025").unwrap();
    assert_eq!(changed[0].id, "Jahr 2025/Max");
    assert!(r.join("Jahr 2025/regal.json").is_file());
    let err = remove_regal(r, "Jahr 2025").unwrap_err().to_string();
    assert!(err.contains("Das Regal „Jahr 2025“ ist nicht leer"), "{err}");
    set_regal(r, "Jahr 2025/Max", None).unwrap();
    remove_regal(r, "Jahr 2025").unwrap();
    assert!(!r.join("Jahr 2025").exists());
    assert!(remove_regal(r, "Max").is_err(), "a book is no Regal");
}

#[test]
fn migrate_turns_labels_into_folders() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    for t in ["Linux", "Windows", "Notizen"] {
        create_book(r, t).unwrap();
    }
    for t in ["Linux", "Windows"] {
        set_meta_key(r, t, "regal", Value::String("Handbücher".into())).unwrap();
    }
    let result = migrate_regale(r).unwrap();
    assert_eq!(
        result.moved,
        [("Linux".to_string(), "Handbücher/Linux".to_string()), ("Windows".to_string(), "Handbücher/Windows".to_string())]
    );
    assert!(result.skipped.is_empty());
    let meta = fs::read_to_string(r.join("Handbücher/Linux/buch.json")).unwrap();
    assert!(!meta.contains("regal"), "{meta}");
    assert!(r.join("Notizen/buch.json").is_file());
    assert!(migrate_regale(r).unwrap().moved.is_empty(), "nothing left to do");
}

#[test]
fn moves_keep_their_regal() {
    let own = tempfile::tempdir().unwrap();
    let team = tempfile::tempdir().unwrap();
    let (a, b) = (own.path(), team.path());
    let book = create_book(a, "Max").unwrap();
    let book = set_regal(a, &book.id, Some("2025")).unwrap();
    let id = move_book_to_shelf(a, &book.id, b).unwrap();
    assert_eq!(id, "2025/Max");
    assert!(b.join("2025/regal.json").is_file());
    assert!(b.join("2025/Max/buch.json").is_file());
    assert!(!a.join("2025/Max").exists());
    assert!(a.join("2025").is_dir(), "the emptied Regal stays at home");
}

#[test]
fn page_into_regal_book_of_other_shelf() {
    let own = tempfile::tempdir().unwrap();
    let team = tempfile::tempdir().unwrap();
    let (a, b) = (own.path(), team.path());
    let src = create_book(a, "Netz").unwrap();
    let ch = create_chapter(a, &src.id, "Router").unwrap();
    let page = create_page(a, &ch.id, "Fritzbox", None, "![Bild](../bilder/fritz.png)\n").unwrap();
    fs::create_dir_all(a.join("Netz/bilder")).unwrap();
    fs::write(a.join("Netz/bilder/fritz.png"), "png").unwrap();
    let max = create_book(b, "Max").unwrap();
    let max = set_regal(b, &max.id, Some("2025")).unwrap();
    let chapter = load_book(b, &max.id).unwrap().chapters[0].id.clone();
    let moved = move_page_to_shelf(a, &page.id, b, &chapter).unwrap();
    assert!(moved.starts_with("2025/Max/01 Kapitel 1/"), "{moved}");
    assert_eq!(fs::read(b.join("2025/Max/bilder/fritz.png")).unwrap(), b"png");
}

#[test]
fn a_new_title_keeps_the_book_in_its_regal() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    let max = create_book(r, "Max").unwrap();
    set_regal(r, &max.id, Some("2025")).unwrap();
    assert_eq!(update_book(r, "2025/Max", Some("Max"), None).unwrap().id, "2025/Max");
    let renamed = update_book(r, "2025/Max", Some("Moritz"), None).unwrap();
    assert_eq!(renamed.id, "2025/Moritz");
    assert!(r.join("2025/Moritz/buch.json").is_file());
    create_book(r, "Anna").unwrap();
    assert_eq!(update_book(r, "2025/Moritz", Some("Anna"), None).unwrap().id, "2025/Anna", "names clash only within the Regal");
}

#[test]
fn a_regal_name_in_other_letters_means_the_same_regal() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    let a = create_book(r, "A").unwrap();
    set_regal(r, &a.id, Some("Programmieren")).unwrap();
    let b = create_book(r, "B").unwrap();
    assert_eq!(set_regal(r, &b.id, Some("programmieren")).unwrap().id, "Programmieren/B");
}

#[test]
fn migrate_names_what_it_had_to_leave() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    create_book(r, "IT").unwrap();
    create_book(r, "Linux").unwrap();
    set_meta_key(r, "Linux", "regal", Value::String("IT".into())).unwrap();
    let result = migrate_regale(r).unwrap();
    assert!(result.moved.is_empty());
    assert_eq!(result.skipped.len(), 1);
    assert_eq!(result.skipped[0].0, "Linux");
    assert!(result.skipped[0].1.contains("Es gibt schon ein Buch „IT“"), "{:?}", result.skipped);
}

#[test]
fn a_new_book_for_a_refused_regal_is_not_left_behind() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    create_book(r, "IT").unwrap();
    assert!(create_book_in(r, "Neu", Some("IT")).is_err());
    assert!(!r.join("Neu").exists());
    assert_eq!(create_book_in(r, "Neu", Some("2025")).unwrap().id, "2025/Neu");
    assert_eq!(create_book_in(r, "Lose", None).unwrap().id, "Lose");
}

#[test]
fn a_book_whose_regal_became_a_book_comes_back_on_top() {
    let tmp = TempDir::new().unwrap();
    let r = tmp.path();
    let max = create_book(r, "Max").unwrap();
    set_regal(r, &max.id, Some("2025")).unwrap();
    let token = delete_entry_undoable(r, "2025/Max").unwrap();
    remove_regal(r, "2025").unwrap();
    create_book(r, "2025").unwrap();
    assert_eq!(restore_deleted(r, &token).unwrap(), "Max");
    assert!(!r.join("2025/regal.json").exists(), "the book stays a book");
}
