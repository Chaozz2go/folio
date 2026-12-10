//! Chapters and pages: create, rename, reorder, move, read and write.

use super::*;

pub fn create_chapter(root: &Path, book_id: &str, title: &str) -> Result<Chapter> {
    let book_dir = existing_dir(root, book_id, 1)?;
    let title = sanitize_name(title);
    let names = chapter_names(&book_dir)?;
    let placeholder = unique_name(&book_dir, &format!("{PLACEHOLDER_PREFIX}{title}"), "");
    fs::create_dir(book_dir.join(&placeholder))?;
    match insert_and_renumber(&book_dir, names, usize::MAX, &placeholder) {
        Ok(name) => Ok(Chapter { id: format!("{book_id}/{name}"), title, pages: Vec::new() }),
        Err(e) => {
            let _ = fs::remove_dir(book_dir.join(&placeholder));
            Err(e)
        }
    }
}

pub fn create_page(
    root: &Path,
    chapter_id: &str,
    title: &str,
    after: Option<&str>,
    content: &str,
) -> Result<Page> {
    let dir = existing_dir(root, chapter_id, 2)?;
    let title = sanitize_name(title);
    let names = page_names(&dir)?;
    let index = match after {
        None => names.len(),
        Some(after_id) => {
            let name = after_id.rsplit_once('/').map(|(_, n)| n);
            let position = name
                .filter(|_| parent_id(after_id) == chapter_id)
                .and_then(|n| names.iter().position(|x| x == n));
            position.ok_or_else(|| ShelfError::NotFound(after_id.to_string()))? + 1
        }
    };
    let placeholder = unique_name(&dir, &format!("{PLACEHOLDER_PREFIX}{title}"), "md");
    let path = dir.join(&placeholder);
    atomic_write(&path, content.as_bytes())?;
    match insert_and_renumber(&dir, names, index, &placeholder) {
        Ok(name) => Ok(Page {
            id: format!("{chapter_id}/{name}"),
            title,
            kind: PageKind::Markdown,
            modified: None,
        }),
        Err(e) => {
            let _ = fs::remove_file(path);
            Err(e)
        }
    }
}

/// Renames a chapter or page, keeping its order prefix and extension.
/// Returns the new id.
pub fn rename_entry(root: &Path, id: &str, title: &str) -> Result<String> {
    let depth = regal::level_no(root, id).unwrap_or(0);
    if !(2..=3).contains(&depth) {
        return Err(invalid("only chapters and pages can be renamed", id));
    }
    let path = existing(root, id, depth)?;
    let dir = path.parent().ok_or_else(|| invalid("id", id))?;
    let old = file_name(&path);
    let (_, rest) = split_prefix(&old);
    let prefix = &old[..old.len() - rest.len()];
    let ext = if depth == 3 { dotted_ext(&old) } else { String::new() };
    let base = format!("{prefix}{}", sanitize_name(title));

    let new = if format!("{base}{ext}").to_lowercase() == old.to_lowercase() {
        format!("{base}{ext}") // same name, possibly different case
    } else {
        unique_name(dir, &base, &ext)
    };
    if new != old {
        fsutil::rename(&path, &dir.join(&new))?;
    }
    Ok(format!("{}/{new}", parent_id(id)))
}

pub fn reorder_chapters(root: &Path, book_id: &str, ordered: &[String]) -> Result<Book> {
    let dir = existing_dir(root, book_id, 1)?;
    let names = chapter_names(&dir)?;
    let wanted: Vec<String> = ordered
        .iter()
        .map(|id| {
            id.strip_prefix(book_id)
                .and_then(|r| r.strip_prefix('/'))
                .map(str::to_string)
                .ok_or_else(|| invalid("chapter id", id))
        })
        .collect::<Result<_>>()?;
    let mut sorted_wanted = wanted.clone();
    let mut sorted_names = names;
    sorted_wanted.sort();
    sorted_names.sort();
    if sorted_wanted != sorted_names {
        return Err(ShelfError::Invalid("chapter list does not match the book".into()));
    }
    renumber(&dir, &wanted)?;
    load_book(root, book_id)
}

pub fn move_page(
    root: &Path,
    page_id: &str,
    target_chapter_id: &str,
    index: usize,
) -> Result<Book> {
    let page_path = existing(root, page_id, 3)?;
    let target_dir = existing_dir(root, target_chapter_id, 2)?;
    let book_id = regal::book_of_page(page_id);
    if regal::book_of_chapter(target_chapter_id) != book_id {
        // Images are referenced relative to the book, so pages stay in their book.
        return Err(invalid("target chapter is in another book", target_chapter_id));
    }
    let source_dir = page_path.parent().ok_or_else(|| invalid("id", page_id))?.to_path_buf();
    let name = file_name(&page_path);

    if source_dir == target_dir {
        let mut ordered = page_names(&source_dir)?;
        ordered.retain(|n| *n != name);
        ordered.insert(index.min(ordered.len()), name);
        renumber(&source_dir, &ordered)?;
        return load_book(root, book_id);
    }

    let (_, rest) = split_prefix(&name);
    let (stem, ext) = rest.rsplit_once('.').unwrap_or((rest, ""));
    let placeholder = unique_name(&target_dir, &format!("{PLACEHOLDER_PREFIX}{stem}"), ext);
    let moved = target_dir.join(&placeholder);
    fsutil::rename(&page_path, &moved)?;

    let target_names = page_names(&target_dir)?
        .into_iter()
        .filter(|n| *n != placeholder)
        .collect();
    if let Err(e) = insert_and_renumber(&target_dir, target_names, index, &placeholder) {
        let _ = fsutil::rename(&moved, &page_path);
        return Err(e);
    }
    // The page has arrived; a failure here leaves the source folder merely
    // unrenumbered (gaps in the order), never lost files.
    renumber(&source_dir, &page_names(&source_dir)?)?;
    load_book(root, book_id)
}

pub fn read_page(root: &Path, page_id: &str) -> Result<String> {
    Ok(fs::read_to_string(existing_markdown(root, page_id)?)?)
}

pub fn write_page(root: &Path, page_id: &str, content: &str) -> Result<()> {
    atomic_write(&existing_markdown(root, page_id)?, content.as_bytes())
}
