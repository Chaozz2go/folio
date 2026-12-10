//! Images and files.

use super::*;

#[test]
fn save_file_puts_images_in_bilder_and_everything_else_in_dateien() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "B").unwrap();
    assert_eq!(save_file(tmp.path(), "B", "Foto.PNG", b"i").unwrap(), "../bilder/Foto.png");
    assert_eq!(save_file(tmp.path(), "B", "Mein Lied.mp3", b"a").unwrap(), "../dateien/Mein-Lied.mp3");
    assert_eq!(save_file(tmp.path(), "B", "Mein Lied.mp3", b"b").unwrap(), "../dateien/Mein-Lied-2.mp3");
    assert_eq!(fs::read(tmp.path().join("B/dateien/Mein-Lied.mp3")).unwrap(), b"a");
    // The files folder is not a chapter.
    assert_eq!(load_book(tmp.path(), "B").unwrap().chapters.len(), 1);
}

#[test]
fn import_file_copies_any_file_into_the_book() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "B").unwrap();
    let src = tmp.path().join("handbuch.zip");
    fs::write(&src, b"zip").unwrap();
    assert_eq!(import_file(tmp.path(), "B", &src).unwrap(), "../dateien/handbuch.zip");
    assert_eq!(fs::read(tmp.path().join("B/dateien/handbuch.zip")).unwrap(), b"zip");
    assert!(src.exists(), "the original stays where it was");
}

#[test]
fn attachment_path_only_reaches_the_books_own_files() {
    let tmp = TempDir::new().unwrap();
    create_book(tmp.path(), "B").unwrap();
    save_file(tmp.path(), "B", "a b.pdf", b"x").unwrap();
    let ok = attachment_path(tmp.path(), "B", "../dateien/a-b.pdf").unwrap();
    assert_eq!(ok, tmp.path().join("B").join("dateien").join("a-b.pdf"));
    assert!(attachment_path(tmp.path(), "B", "<../dateien/a-b.pdf>").is_ok());
    for bad in ["../dateien/../buch.json", "../../B/dateien/a-b.pdf", "../dateien/x/y", "../dateien/fehlt.pdf", "C:/Windows/notepad.exe", "../01 Kapitel 1/01 Seite 1.md"] {
        assert!(attachment_path(tmp.path(), "B", bad).is_err(), "{bad}");
    }
}

#[test]
fn save_image_unique() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/buch.json", "{}");
    assert_eq!(save_image(tmp.path(), "B", "a.png", b"1").unwrap(), "../bilder/a.png");
    assert_eq!(save_image(tmp.path(), "B", "a.png", b"2").unwrap(), "../bilder/a-2.png");
    assert_eq!(save_image(tmp.path(), "B", "A.PNG", b"3").unwrap(), "../bilder/A-3.png");
    assert_eq!(save_image(tmp.path(), "B", "..\\x/b:c.jpg", b"4").unwrap(), "../bilder/b-c.jpg");
    assert_eq!(fs::read(tmp.path().join("B/bilder/a-2.png")).unwrap(), b"2");
    assert_eq!(list(tmp.path(), "B/bilder").len(), 4);
}

#[test]
fn save_image_names_are_link_safe() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/buch.json", "{}");
    let cases = [
        ("Bildschirmfoto 2026-11-29 (2).PNG", "../bilder/Bildschirmfoto-2026-11-29-2.png"),
        ("image (2).png", "../bilder/image-2.png"),
        ("Über  uns!.jpg", "../bilder/ber-uns.jpg"),
        ("äöü.webp", "../bilder/bild.webp"),
        ("noext", "../bilder/noext"),
        (".png", "../bilder/png"),
    ];
    for (input, expected) in cases {
        assert_eq!(save_image(tmp.path(), "B", input, b"x").unwrap(), expected, "{input}");
    }
    for name in list(tmp.path(), "B/bilder") {
        assert!(
            name.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)),
            "{name}"
        );
    }
}

#[test]
fn import_image_sanitizes_name() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/buch.json", "{}");
    write(tmp.path(), "src/Mein Foto (1).JPG", "img");
    let rel = import_image(tmp.path(), "B", &tmp.path().join("src/Mein Foto (1).JPG")).unwrap();
    assert_eq!(rel, "../bilder/Mein-Foto-1.jpg");
}

#[test]
fn import_image_copies_file() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/buch.json", "{}");
    write(tmp.path(), "src/Foto.png", "img");
    let rel = import_image(tmp.path(), "B", &tmp.path().join("src/Foto.png")).unwrap();
    assert_eq!(rel, "../bilder/Foto.png");
    assert_eq!(fs::read_to_string(tmp.path().join("B/bilder/Foto.png")).unwrap(), "img");
    assert!(import_image(tmp.path(), "B", &tmp.path().join("src/fehlt.png")).is_err());
    write(tmp.path(), "src/x.txt", "");
    assert!(import_image(tmp.path(), "B", &tmp.path().join("src/x.txt")).is_err());
}

#[test]
fn import_pdf_appends_copy() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 K/01 a.md", "");
    write(tmp.path(), "src/Skript v2.pdf", "pdf");
    let page = import_pdf(tmp.path(), "B/01 K", &tmp.path().join("src/Skript v2.pdf")).unwrap();
    assert_eq!(page.id, "B/01 K/02 Skript v2.pdf");
    assert_eq!(page.kind, PageKind::Pdf);
    assert!(tmp.path().join("src/Skript v2.pdf").is_file());
}

#[test]
fn import_pdf_bytes_appends_and_rejects_non_pdf() {
    let tmp = TempDir::new().unwrap();
    write(tmp.path(), "B/01 K/01 a.md", "");
    let page = import_pdf_bytes(tmp.path(), "B/01 K", "C:\\x\\Skript v2.PDF", b"%PDF").unwrap();
    assert_eq!(page.id, "B/01 K/02 Skript v2.pdf");
    assert_eq!(page.title, "Skript v2");
    assert_eq!(fs::read(tmp.path().join("B/01 K/02 Skript v2.pdf")).unwrap(), b"%PDF");
    assert!(import_pdf_bytes(tmp.path(), "B/01 K", "x.txt", b"1").is_err());
    assert_eq!(list(tmp.path(), "B/01 K").len(), 2);
}

#[test]
fn any_file_can_live_in_a_chapter() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let book = create_book(root, "Ablage").unwrap();
    let chapter = load_book(root, &book.id).unwrap().chapters[0].id.clone();
    let src = root.join("Angebot Q4.xlsx");
    fs::write(&src, "xlsx").unwrap();
    let page = import_into_chapter(root, &chapter, &src).unwrap();
    assert_eq!(page.kind, PageKind::File);
    assert_eq!(page.title, "Angebot Q4");
    assert!(page.id.ends_with("/02 Angebot Q4.xlsx"), "{}", page.id);
    let zip = import_bytes_into_chapter(root, &chapter, "C:\\Temp\\03 Backup.zip", b"zip").unwrap();
    assert!(zip.id.ends_with("/03 Backup.zip"), "{}", zip.id);
    let pdf = import_bytes_into_chapter(root, &chapter, "Handbuch.pdf", b"%PDF").unwrap();
    assert_eq!(pdf.kind, PageKind::Pdf);
    let noext = import_bytes_into_chapter(root, &chapter, "Makefile", b"all:").unwrap();
    assert!(noext.id.ends_with("/05 Makefile"), "{}", noext.id);
    // junk and files copied in by hand (without a number) are not listed
    let dir = root.join(&chapter);
    fs::write(dir.join("~$Angebot Q4.xlsx"), "").unwrap();
    fs::write(dir.join("Thumbs.db"), "").unwrap();
    fs::write(dir.join("notiz.txt"), "").unwrap();
    let loaded = load_book(root, &book.id).unwrap();
    let kinds: Vec<(String, PageKind)> = loaded.chapters[0].pages.iter().map(|p| (p.title.clone(), p.kind)).collect();
    assert_eq!(
        kinds,
        [
            ("Seite 1".to_string(), PageKind::Markdown),
            ("Angebot Q4".to_string(), PageKind::File),
            ("Backup".to_string(), PageKind::File),
            ("Handbuch".to_string(), PageKind::Pdf),
            ("Makefile".to_string(), PageKind::File),
        ]
    );
    // renaming keeps the extension, deleting renumbers like pages
    let renamed = rename_entry(root, &page.id, "Angebot 2027").unwrap();
    assert!(renamed.ends_with("/02 Angebot 2027.xlsx"));
}

#[test]
fn programs_are_recognized_also_with_odd_spelling() {
    for name in ["setup.exe", "SETUP.EXE", "run.bat", "x.ps1", "Link.lnk", "x.exe.", "x.exe . ", "a.b.vbs"] {
        assert!(is_program(Path::new(name)), "{name}");
    }
    for name in ["handbuch.pdf", "core.pcap", "notes.txt", "exe", "archiv.zip", "bild.png", "x.exe.txt"] {
        assert!(!is_program(Path::new(name)), "{name}");
    }
}
