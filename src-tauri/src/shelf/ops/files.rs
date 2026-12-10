//! Images, attachments and imported files (PDF, EPUB, any file) in a book.

use super::*;

/// Stores an image in `<book>/bilder/` and returns the markdown link target
/// (relative to a page): `../bilder/<unique name>`. The name is reduced to
/// link-safe characters (see [`unique_image_name`]).
pub fn save_image(root: &Path, book_id: &str, file_name: &str, bytes: &[u8]) -> Result<String> {
    let book_dir = existing_dir(root, book_id, 1)?;
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    let (stem, ext) = match leaf.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, ext),
        _ => (leaf, ""),
    };
    let images = book_dir.join(IMAGES_DIR);
    fs::create_dir_all(&images)?;
    let name = unique_image_name(&images, stem, ext);
    atomic_write(&images.join(&name), bytes)?;
    Ok(format!("../{IMAGES_DIR}/{name}"))
}

/// Copies the image file `src` into `<book>/bilder/` (see [`save_image`]).
pub fn import_image(root: &Path, book_id: &str, src: &Path) -> Result<String> {
    let ext = src.extension().map(|e| e.to_string_lossy().to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("png" | "jpg" | "jpeg" | "gif" | "webp")) {
        return Err(invalid("image file", &src.to_string_lossy()));
    }
    let bytes = fs::read(src)?;
    let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    save_image(root, book_id, &name, &bytes)
}

/// A free, link-safe name for `file_name` in `<book>/<folder>/` (created if missing).
fn free_slot(root: &Path, book_id: &str, folder: &str, file_name: &str) -> Result<(PathBuf, String)> {
    let dir = existing_dir(root, book_id, 1)?.join(folder);
    fs::create_dir_all(&dir)?;
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    let (stem, ext) = match leaf.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, ext),
        _ => (leaf, ""),
    };
    let name = unique_image_name(&dir, stem, ext);
    Ok((dir.join(&name), format!("../{folder}/{name}")))
}

/// Stores any file in the book: images in `bilder/`, everything else in
/// `dateien/`. Returns the destination to write into a page.
pub fn save_file(root: &Path, book_id: &str, file_name: &str, bytes: &[u8]) -> Result<String> {
    if is_image_name(file_name) {
        return save_image(root, book_id, file_name, bytes);
    }
    let (path, dest) = free_slot(root, book_id, FILES_DIR, file_name)?;
    atomic_write(&path, bytes)?;
    Ok(dest)
}

/// Copies the file `src` into the book (see [`save_file`]) without loading it
/// into memory, so large videos are fine. The original stays untouched.
pub fn import_file(root: &Path, book_id: &str, src: &Path) -> Result<String> {
    let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if is_image_name(&name) {
        return import_image(root, book_id, src);
    }
    if !src.is_file() {
        return Err(invalid("file", &src.to_string_lossy()));
    }
    let (path, dest) = free_slot(root, book_id, FILES_DIR, &name)?;
    let tmp = path.with_file_name(format!("{}.buchapp-tmp", file_name(&path)));
    if let Err(e) = fs::copy(src, &tmp).and_then(|_| fs::rename(&tmp, &path)) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(dest)
}

/// File types Windows runs as a program (or that run one) when opened. Opening such an
/// attachment needs the user's yes first: in a team folder anybody can put one there.
pub const PROGRAM_EXTENSIONS: &[&str] = &[
    "exe", "com", "scr", "pif", "cpl", "msi", "msp", "msix", "appx", "appinstaller", "application",
    "appref-ms", "bat", "cmd", "ps1", "psm1", "psd1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta",
    "jar", "lnk", "url", "scf", "reg", "inf", "msc", "chm", "gadget", "xll", "iso", "img", "vhd", "vhdx",
    "sh", "py", "pyw",
];

/// Whether opening `path` would start a program (see [`PROGRAM_EXTENSIONS`]).
pub fn is_program(path: &Path) -> bool {
    // Windows ignores dots and spaces at the end of a name: "x.exe. " runs as "x.exe".
    let name = path.file_name().map(|n| n.to_string_lossy().trim_end_matches(['.', ' ']).to_ascii_lowercase());
    name.as_deref()
        .and_then(|n| n.rsplit_once('.'))
        .is_some_and(|(_, ext)| PROGRAM_EXTENSIONS.contains(&ext))
}

/// The file a page destination like `../dateien/x.zip` refers to. Only files
/// directly in the book's own `bilder/` or `dateien/` folder qualify.
pub fn attachment_path(root: &Path, book_id: &str, dest: &str) -> Result<PathBuf> {
    let bad = || invalid("attachment", dest);
    let inner = dest.trim();
    let inner = inner.strip_prefix('<').and_then(|r| r.strip_suffix('>')).unwrap_or(inner);
    let decoded = crate::shelf::links::decode(inner);
    let rest = decoded.strip_prefix("../").ok_or_else(bad)?;
    let (folder, name) = rest.split_once('/').ok_or_else(bad)?;
    let plain = !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\\', ':']);
    if !(folder == IMAGES_DIR || folder == FILES_DIR) || !plain {
        return Err(bad());
    }
    let path = existing_dir(root, book_id, 1)?.join(folder).join(name);
    if !path.is_file() {
        return Err(ShelfError::NotFound(dest.to_string()));
    }
    Ok(path)
}

pub fn import_pdf(root: &Path, chapter_id: &str, src: &Path) -> Result<Page> {
    let is_pdf = src.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    if !is_pdf || !src.is_file() {
        return Err(invalid("pdf file", &src.to_string_lossy()));
    }
    let stem = src.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    append_pdf(root, chapter_id, &stem, |path| fs::copy(src, path).map(|_| ()))
}

/// Like `import_pdf`, for a file that has no path (e.g. dropped from the file manager).
pub fn import_pdf_bytes(root: &Path, chapter_id: &str, file_name: &str, bytes: &[u8]) -> Result<Page> {
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    let stem = match leaf.rsplit_once('.') {
        Some((stem, ext)) if ext.eq_ignore_ascii_case("pdf") && !stem.is_empty() => stem,
        _ => return Err(invalid("pdf file", file_name)),
    };
    append_pdf(root, chapter_id, stem, |path| fs::write(path, bytes))
}

/// Writes a new PDF page (via `write`) at the end of the chapter and renumbers.
fn append_pdf(
    root: &Path,
    chapter_id: &str,
    stem: &str,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<Page> {
    append_entry(root, chapter_id, stem, "pdf", PageKind::Pdf, write)
}

/// Puts any file into a chapter (at its end): it shows in the chapter tree and opens
/// with its program. PDFs become PDF pages.
pub fn import_into_chapter(root: &Path, chapter_id: &str, src: &Path) -> Result<Page> {
    if !src.is_file() {
        return Err(invalid("file", &src.to_string_lossy()));
    }
    let name = src.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let (stem, ext) = split_file_name(&name);
    append_entry(root, chapter_id, &stem, &ext, kind_of(&ext), |path| fs::copy(src, path).map(|_| ()))
}

/// Like `import_into_chapter`, for a file without a path (dropped from the file manager).
pub fn import_bytes_into_chapter(root: &Path, chapter_id: &str, file_name: &str, bytes: &[u8]) -> Result<Page> {
    let leaf = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    if leaf.is_empty() {
        return Err(invalid("file", file_name));
    }
    let (stem, ext) = split_file_name(leaf);
    append_entry(root, chapter_id, &stem, &ext, kind_of(&ext), |path| fs::write(path, bytes))
}

fn split_file_name(name: &str) -> (String, String) {
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem.to_string(), ext.to_string()),
        _ => (name.to_string(), String::new()),
    }
}

pub(crate) fn kind_of(ext: &str) -> PageKind {
    match ext.to_lowercase().as_str() {
        "md" => PageKind::Markdown,
        "pdf" => PageKind::Pdf,
        "epub" => PageKind::Epub,
        _ => PageKind::File,
    }
}

/// Writes a new entry (via `write`) at the end of the chapter and renumbers.
fn append_entry(
    root: &Path,
    chapter_id: &str,
    stem: &str,
    ext: &str,
    kind: PageKind,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<Page> {
    insert_entry(root, chapter_id, stem, None, ext, kind, usize::MAX, write)
}

/// The title a file gets as a page: without an order number ("03 Angebot" → "Angebot").
pub fn entry_title(stem: &str) -> String {
    sanitize_name(split_prefix(stem).1)
}

/// Writes a new entry (via `write`) at position `index` of the chapter and renumbers. `title`:
/// the page's title as it is (else the file's name without an order number).
#[allow(clippy::too_many_arguments)]
pub(crate) fn insert_entry(
    root: &Path,
    chapter_id: &str,
    stem: &str,
    title: Option<&str>,
    ext: &str,
    kind: PageKind,
    index: usize,
    write: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<Page> {
    let dir = existing_dir(root, chapter_id, 2)?;
    // An existing order number of the file ("03 Angebot.xlsx") is not part of its title.
    let title = title.map_or_else(|| entry_title(stem), str::to_string);
    let names = page_names(&dir)?;
    let ext = if ext.trim().is_empty() { String::new() } else { sanitize_name(ext).replace(' ', "") };
    let placeholder = unique_name(&dir, &format!("{PLACEHOLDER_PREFIX}{title}"), &ext);
    let path = dir.join(&placeholder);
    if let Err(e) = write(&path) {
        let _ = fs::remove_file(&path);
        return Err(e.into());
    }
    match insert_and_renumber(&dir, names, index, &placeholder) {
        Ok(name) => Ok(Page {
            id: format!("{chapter_id}/{name}"),
            title,
            kind,
            modified: None,
        }),
        Err(e) => {
            let _ = fs::remove_file(path);
            Err(e)
        }
    }
}
