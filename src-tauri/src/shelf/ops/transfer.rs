//! Moving pages between books and books or pages to the other shelf (area).

use super::*;

/// Moves a page into a chapter of another book (at its end). Pictures and files it
/// uses are copied into the other book, so both books keep working. Returns the new id.
pub fn move_page_to_book(root: &Path, page_id: &str, target_chapter_id: &str) -> Result<String> {
    let page_path = existing(root, page_id, 3)?;
    let target_dir = existing_dir(root, target_chapter_id, 2)?;
    let from_book = regal::book_of_page(page_id);
    let to_book = regal::book_of_chapter(target_chapter_id);
    if from_book == to_book {
        let book = move_page(root, page_id, target_chapter_id, usize::MAX)?;
        let name = file_name(&page_path);
        let (_, title) = split_prefix(&name);
        return book
            .chapters
            .iter()
            .find(|c| c.id == target_chapter_id)
            .and_then(|c| c.pages.iter().rev().find(|p| p.id.ends_with(title)).map(|p| p.id.clone()))
            .ok_or_else(|| ShelfError::NotFound(page_id.to_string()));
    }
    let name = file_name(&page_path);
    // Markdown pages: copy the pictures and files they use, and point to the copies.
    if name.to_lowercase().ends_with(".md") {
        let md = fs::read_to_string(&page_path)?;
        let copied = copy_media(&root.join(from_book), &root.join(to_book), &md)?;
        if copied != md {
            atomic_write(&page_path, copied.as_bytes())?;
        }
    }
    let source_dir = page_path.parent().ok_or_else(|| invalid("id", page_id))?.to_path_buf();
    let (stem, ext) = name.rsplit_once('.').map_or((name.clone(), String::new()), |(s, e)| (s.to_string(), e.to_string()));
    let title = split_prefix(&stem).1.to_string();
    let placeholder = unique_name(&target_dir, &format!("{PLACEHOLDER_PREFIX}{title}"), &ext);
    // A tracked rename: references to the page and inside it are rewritten afterwards.
    fsutil::rename(&page_path, &target_dir.join(&placeholder))?;
    let remaining = page_names(&source_dir)?;
    renumber(&source_dir, &remaining)?;
    let names: Vec<String> = page_names(&target_dir)?.into_iter().filter(|n| *n != placeholder).collect();
    let final_name = insert_and_renumber(&target_dir, names, usize::MAX, &placeholder)?;
    Ok(format!("{target_chapter_id}/{final_name}"))
}

/// Moves a book into another shelf (the team's or the own one): it is copied
/// there under a free name, then the original goes to the trash. Returns the new id.
pub fn move_book_to_shelf(root: &Path, book_id: &str, other: &Path) -> Result<String> {
    let src = existing(root, book_id, 1)?;
    if !other.is_dir() {
        return Err(ShelfError::NotFound(other.to_string_lossy().into_owned()));
    }
    // A book in a Regal lands in the Regal of the same name over there; one without in the standard Regal.
    let own = regal::regal_of(book_id);
    if let Some(r) = own {
        regal::ensure_marker(root, r);
    }
    // Without a Regal folder: its older mark's Regal, else the standard one.
    let mark = if own.is_none() { summary(root, book_id).ok().and_then(|b| b.regal) } else { None };
    let into = own.or(mark.as_deref()).or(standard_regal_usable(other).then_some(DEFAULT_REGAL));
    let target = match into {
        Some(r) => ensure_regal(other, r)?,
        None => other.to_path_buf(),
    };
    let regal = into.map(|r| target.file_name().and_then(|n| n.to_str()).unwrap_or(r));
    let folder = book_id.rsplit('/').next().unwrap_or(book_id);
    let name = unique_name(&target, folder, "");
    // Copy under a hidden name first, so the other side never sees half a book.
    let part = target.join(format!("{name}.buchapp-tmp"));
    if let Err(e) = copy_dir(&src, &part) {
        let _ = fs::remove_dir_all(&part);
        return Err(e);
    }
    fs::rename(&part, target.join(&name))?;
    to_trash(&src)?;
    Ok(match regal {
        Some(r) => format!("{r}/{name}"),
        None => name,
    })
}

fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)? {
        let e = e?;
        let target = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_dir(&e.path(), &target)?;
        } else {
            fs::copy(e.path(), target)?;
        }
    }
    Ok(())
}

/// Moves a page into a chapter of a book in another shelf (at its end), with the
/// pictures and files it uses. The original goes to the trash. Returns the new id.
pub fn move_page_to_shelf(root: &Path, page_id: &str, other: &Path, target_chapter_id: &str) -> Result<String> {
    let page_path = existing(root, page_id, 3)?;
    let target_dir = existing_dir(other, target_chapter_id, 2)?;
    let from_book = regal::book_of_page(page_id);
    let to_book = regal::book_of_chapter(target_chapter_id);
    let name = file_name(&page_path);
    let (stem, ext) = name.rsplit_once('.').map_or((name.clone(), String::new()), |(s, e)| (s.to_string(), e.to_string()));
    let title = split_prefix(&stem).1.to_string();
    let placeholder = unique_name(&target_dir, &format!("{PLACEHOLDER_PREFIX}{title}"), &ext);
    if name.to_lowercase().ends_with(".md") {
        let md = fs::read_to_string(&page_path)?;
        let copied = copy_media(&root.join(from_book), &other.join(to_book), &md)?;
        atomic_write(&target_dir.join(&placeholder), copied.as_bytes())?;
    } else {
        fs::copy(&page_path, target_dir.join(&placeholder))?;
    }
    let names: Vec<String> = page_names(&target_dir)?.into_iter().filter(|n| *n != placeholder).collect();
    let final_name = insert_and_renumber(&target_dir, names, usize::MAX, &placeholder)?;
    let source_dir = page_path.parent().ok_or_else(|| invalid("id", page_id))?.to_path_buf();
    to_trash(&page_path)?;
    let remaining = page_names(&source_dir)?;
    renumber(&source_dir, &remaining)?;
    Ok(format!("{target_chapter_id}/{final_name}"))
}

/// Copies `../bilder/…` and `../dateien/…` files used in `md` from one book to another
/// (under a free name) and returns the text pointing to the copies.
fn copy_media(from_book: &Path, to_book: &Path, md: &str) -> Result<String> {
    let mut out = String::with_capacity(md.len());
    let mut last = 0;
    for range in crate::shelf::links::find_links(md) {
        let raw = &md[range.clone()];
        let inner = raw.strip_prefix('<').and_then(|r| r.strip_suffix('>')).unwrap_or(raw);
        let decoded = crate::shelf::links::decode(inner);
        let Some((folder, file)) = ["bilder", "dateien"]
            .iter()
            .find_map(|f| decoded.strip_prefix(&format!("../{f}/")).map(|rest| (*f, rest.to_string())))
        else {
            continue;
        };
        if file.contains('/') || file.contains('\\') || file.starts_with('.') {
            continue;
        }
        let src = from_book.join(folder).join(&file);
        if !src.is_file() {
            continue;
        }
        let dest_dir = to_book.join(folder);
        fs::create_dir_all(&dest_dir)?;
        let (stem, ext) = file.rsplit_once('.').unwrap_or((file.as_str(), ""));
        let new_name = unique_name(&dest_dir, stem, ext);
        fs::copy(&src, dest_dir.join(&new_name))?;
        let dest = format!("../{folder}/{new_name}");
        out.push_str(&md[last..range.start]);
        if new_name.contains([' ', '(', ')', '<', '>']) {
            out.push_str(&format!("<{dest}>"));
        } else {
            out.push_str(&dest);
        }
        last = range.end;
    }
    out.push_str(&md[last..]);
    Ok(out)
}
