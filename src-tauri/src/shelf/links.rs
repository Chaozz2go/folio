//! References between pages: plain relative Markdown links such as
//! `[Installation](../../Linux/01%20Grundlagen/02%20Installation.md)`.
//!
//! Every page lies exactly two folders below the shelf (book/chapter/page), so a
//! reference written by the app always starts with `../../` and stays valid when
//! the referring page moves inside its book. When the app renames entries it
//! rewrites the references to them (see [`IdMap`] and [`rewrite`]).

use std::collections::HashMap;
use std::ops::Range;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::Book;
use super::scan::{load_book, scan_shelf};

/// Characters that would end or confuse a link destination; everything else
/// (umlauts included) stays readable in the file.
const ENCODED: &[char] = &[' ', '%', '(', ')', '<', '>', '[', ']', '#', '?', '\\'];

fn encode(id: &str) -> String {
    let mut out = String::with_capacity(id.len());
    for c in id.chars() {
        if ENCODED.contains(&c) || c.is_control() {
            let mut buf = [0u8; 4];
            for b in c.encode_utf8(&mut buf).bytes() {
                out.push_str(&format!("%{b:02X}"));
            }
        } else {
            out.push(c);
        }
    }
    out
}

pub(crate) fn decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |j: usize| bytes.get(j).and_then(|b| (*b as char).to_digit(16));
        if bytes[i] == b'%' {
            if let (Some(h), Some(l)) = (hex(i + 1), hex(i + 2)) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| s.to_string())
}

/// The destination the app writes on the page `from_page` for a reference to `to`
/// (books and chapters are folders): up to the shelf folder, then down to the target.
pub fn href_between(from_page: &str, to: &str, is_dir: bool) -> String {
    let up = from_page.split('/').count().saturating_sub(1);
    let mut href = format!("{}{}", "../".repeat(up), encode(to));
    if is_dir {
        href.push('/');
    }
    href
}

/// Splits a raw destination into its path and its `#anchor` / `?query` suffix.
fn split_dest(raw: &str) -> (&str, &str) {
    let inner = raw.strip_prefix('<').and_then(|r| r.strip_suffix('>')).unwrap_or(raw);
    let cut = inner.find(['#', '?']).unwrap_or(inner.len());
    inner.split_at(cut)
}

/// The shelf id a link destination on `page_id` points to; `None` for external
/// links, absolute paths, pure anchors and paths leaving the shelf.
pub fn resolve(page_id: &str, raw: &str) -> Option<String> {
    let (path, _) = split_dest(raw.trim());
    if path.is_empty() || path.starts_with('/') || path.starts_with('\\') {
        return None;
    }
    // A scheme (http:, mailto:, C:) before the first slash: not a shelf link.
    if path.split('/').next().is_some_and(|first| first.contains(':')) {
        return None;
    }
    let mut parts: Vec<String> = page_id.split('/').map(str::to_string).collect();
    parts.pop(); // the page file itself
    for seg in decode(path).split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            s => parts.push(s.to_string()),
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Byte ranges of all inline link and image destinations, outside code.
pub fn find_links(md: &str) -> Vec<Range<usize>> {
    let mut found = Vec::new();
    let mut fence: Option<(u8, usize)> = None;
    let mut offset = 0;
    for line in md.split_inclusive('\n') {
        let start = offset;
        offset += line.len();
        let trimmed = line.trim_start_matches(' ');
        let opener = (line.len() - trimmed.len() <= 3)
            .then(|| {
                let b = *trimmed.as_bytes().first()?;
                let n = trimmed.bytes().take_while(|&c| c == b).count();
                ((b == b'`' || b == b'~') && n >= 3).then_some((b, n))
            })
            .flatten();
        if let Some((b, n)) = fence {
            if opener.is_some_and(|(ob, on)| ob == b && on >= n) {
                fence = None;
            }
            continue;
        }
        if opener.is_some() {
            fence = opener;
            continue;
        }
        scan_line(line, start, &mut found);
    }
    found
}

fn scan_line(line: &str, base: usize, found: &mut Vec<Range<usize>>) {
    let b = line.as_bytes();
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'\\' => i += 2,
            b'`' => {
                // Skip an inline code span: the next run of exactly as many backticks.
                let n = b[i..].iter().take_while(|&&c| c == b'`').count();
                let mut j = i + n;
                let mut closed = None;
                while j < b.len() {
                    if b[j] == b'`' {
                        let m = b[j..].iter().take_while(|&&c| c == b'`').count();
                        if m == n {
                            closed = Some(j + m);
                            break;
                        }
                        j += m;
                    } else {
                        j += 1;
                    }
                }
                i = closed.unwrap_or(i + n);
            }
            b']' if b.get(i + 1) == Some(&b'(') => {
                let mut s = i + 2;
                while s < b.len() && (b[s] == b' ' || b[s] == b'\t') {
                    s += 1;
                }
                let end = if b.get(s) == Some(&b'<') {
                    b[s..].iter().position(|&c| c == b'>' || c == b'\n').and_then(|p| {
                        (b[s + p] == b'>').then_some(s + p + 1)
                    })
                } else {
                    let mut depth = 0usize;
                    let mut e = s;
                    while e < b.len() {
                        match b[e] {
                            b'\\' => e += 1,
                            b'(' => depth += 1,
                            b')' if depth == 0 => break,
                            b')' => depth -= 1,
                            c if c.is_ascii_whitespace() => break,
                            _ => {}
                        }
                        e += 1;
                    }
                    Some(e.min(b.len()))
                };
                match end {
                    Some(e) if e > s => {
                        found.push(base + s..base + e);
                        i = e;
                    }
                    _ => i += 2,
                }
            }
            _ => i += 1,
        }
    }
}

/// Old id → new id for everything an operation renamed. Entries are prefixes:
/// a renamed chapter also maps every page inside it.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct IdMap(Vec<(String, String)>);

fn under<'a>(id: &'a str, prefix: &str) -> Option<&'a str> {
    if id == prefix {
        return Some("");
    }
    id.strip_prefix(prefix).filter(|r| r.starts_with('/'))
}

fn apply(entries: &[(String, String)], id: &str, forward: bool) -> Option<String> {
    entries
        .iter()
        .filter_map(|(old, new)| {
            let (from, to) = if forward { (old, new) } else { (new, old) };
            under(id, from).map(|rest| (from.len(), format!("{to}{rest}")))
        })
        .max_by_key(|(len, _)| *len)
        .map(|(_, id)| id)
}

impl IdMap {
    pub fn new(entries: Vec<(String, String)>) -> Self {
        IdMap(entries)
    }

    /// Composes the renames of one operation (shelf-relative ids, in order).
    /// Chains through temporary names collapse; undone renames disappear.
    pub fn from_renames(renames: &[(String, String)]) -> Self {
        let mut entries: Vec<(String, String)> = Vec::new();
        for (from, to) in renames {
            let below = format!("{from}/");
            for (_, cur) in entries.iter_mut() {
                if let Some(rest) = cur.strip_prefix(&below) {
                    *cur = format!("{to}/{rest}");
                }
            }
            if let Some(e) = entries.iter_mut().find(|(_, cur)| cur == from) {
                e.1 = to.clone();
            } else {
                let orig = apply(&entries, from, false).unwrap_or_else(|| from.clone());
                entries.push((orig, to.clone()));
            }
        }
        entries.retain(|(o, n)| o != n);
        IdMap(entries)
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Where `old` lives now, if it was renamed.
    pub fn forward(&self, old: &str) -> Option<String> {
        apply(&self.0, old, true)
    }

    /// Where `new` lived before the operation, if it was renamed.
    pub fn backward(&self, new: &str) -> Option<String> {
        apply(&self.0, new, false)
    }
}

/// Rewrites the references in `md` (the page that was `old_page` and is now
/// `new_page`) so they still reach their targets. `None` if nothing changed;
/// otherwise only the affected destinations differ.
pub fn rewrite(md: &str, old_page: &str, new_page: &str, map: &IdMap) -> Option<String> {
    let mut out = String::with_capacity(md.len());
    let mut last = 0;
    let mut changed = false;
    for range in find_links(md) {
        let raw = &md[range.clone()];
        let Some(old_target) = resolve(old_page, raw) else { continue };
        let new_target = map.forward(&old_target).unwrap_or(old_target);
        if resolve(new_page, raw).as_deref() == Some(new_target.as_str()) {
            continue;
        }
        let (path, suffix) = split_dest(raw);
        out.push_str(&md[last..range.start]);
        out.push_str(&href_between(new_page, &new_target, path.ends_with('/')));
        out.push_str(suffix);
        last = range.end;
        changed = true;
    }
    changed.then(|| {
        out.push_str(&md[last..]);
        out
    })
}

/// Shelf-relative id of `path`, with forward slashes.
pub fn id_of(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let parts: Option<Vec<&str>> = rel.components().map(|c| c.as_os_str().to_str()).collect();
    Some(parts?.join("/"))
}

/// All Markdown pages of the shelf as (id, path).
pub fn markdown_pages(root: &Path) -> Vec<(String, PathBuf)> {
    let mut pages = Vec::new();
    let dirs = |p: &Path| -> Vec<PathBuf> {
        std::fs::read_dir(p)
            .map(|rd| {
                rd.flatten()
                    .map(|e| e.path())
                    .filter(|p| p.is_dir())
                    .filter(|p| {
                        p.file_name().and_then(|n| n.to_str()).is_some_and(|n| !n.starts_with('.'))
                    })
                    .collect()
            })
            .unwrap_or_default()
    };
    for (_, book) in super::regal::book_dirs(root) {
        for chapter in dirs(&book) {
            let Ok(rd) = std::fs::read_dir(&chapter) else { continue };
            for e in rd.flatten() {
                let p = e.path();
                let is_md = p.extension().is_some_and(|x| x.eq_ignore_ascii_case("md"));
                if is_md && p.is_file() {
                    if let Some(id) = id_of(root, &p) {
                        pages.push((id, p));
                    }
                }
            }
        }
    }
    pages
}

/// Rewrites references in every Markdown page after `map`'s renames; returns
/// the ids of the pages that were written.
pub fn rewrite_shelf(root: &Path, map: &IdMap) -> Vec<String> {
    if map.is_empty() {
        return Vec::new();
    }
    let mut written = Vec::new();
    for (id, path) in markdown_pages(root) {
        let Ok(md) = std::fs::read_to_string(&path) else { continue };
        let old = map.backward(&id).unwrap_or_else(|| id.clone());
        if let Some(new_md) = rewrite(&md, &old, &id, map) {
            if super::fsutil::atomic_write(&path, new_md.as_bytes()).is_ok() {
                written.push(id);
            }
        }
    }
    written
}

/// Rewrites references after an operation's renames (absolute paths, in the
/// order they happened); returns the ids of the pages that were written.
pub fn after_renames(root: &Path, log: &[(PathBuf, PathBuf)]) -> Vec<String> {
    let ids: Vec<(String, String)> =
        log.iter().filter_map(|(a, b)| Some((id_of(root, a)?, id_of(root, b)?))).collect();
    rewrite_shelf(root, &IdMap::from_renames(&ids))
}

/// Something a reference can point to, for the link picker.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinkTarget {
    /// "book", "chapter" or "page".
    pub kind: &'static str,
    pub id: String,
    /// "Buch › Kapitel › Seite".
    pub label: String,
    pub href: String,
}

/// Where a reference leads.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedLink {
    pub kind: &'static str,
    pub book_id: String,
    /// The page to open: the target page, or the first page of a book or chapter.
    pub page_id: Option<String>,
}

/// A page that references another one.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    pub page_id: String,
    pub book_id: String,
    pub label: String,
}

fn label(parts: &[&str]) -> String {
    parts.join(" › ")
}

fn books(root: &Path) -> Vec<Book> {
    scan_shelf(root)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|b| load_book(root, &b.id).ok())
        .collect()
}

/// Every book, chapter and page of the shelf, in shelf order, with the destinations
/// to write on the page `from_page`.
pub fn link_targets(root: &Path, from_page: &str) -> Vec<LinkTarget> {
    let mut out = Vec::new();
    for book in books(root) {
        let bt = book.summary.title.as_str();
        out.push(LinkTarget {
            kind: "book",
            id: book.summary.id.clone(),
            label: bt.to_string(),
            href: href_between(from_page, &book.summary.id, true),
        });
        for ch in &book.chapters {
            out.push(LinkTarget {
                kind: "chapter",
                id: ch.id.clone(),
                label: label(&[bt, &ch.title]),
                href: href_between(from_page, &ch.id, true),
            });
            for p in &ch.pages {
                out.push(LinkTarget {
                    kind: "page",
                    id: p.id.clone(),
                    label: label(&[bt, &ch.title, &p.title]),
                    href: href_between(from_page, &p.id, false),
                });
            }
        }
    }
    out
}

/// What the reference `href` on `page_id` leads to, if it still exists.
pub fn resolve_link(root: &Path, page_id: &str, href: &str) -> Option<ResolvedLink> {
    let target = resolve(page_id, href)?;
    let book_id = super::regal::book_of(root, &target)?;
    let book = load_book(root, &book_id).ok()?;
    let first = |pages: &[super::Page]| pages.first().map(|p| p.id.clone());
    let (kind, page_id) = match super::regal::level(root, &target)? {
        super::regal::Level::Book => ("book", book.chapters.iter().find_map(|c| first(&c.pages))),
        super::regal::Level::Chapter => ("chapter", first(&book.chapters.iter().find(|c| c.id == target)?.pages)),
        super::regal::Level::Page => {
            let page = book.chapters.iter().flat_map(|c| &c.pages).find(|p| p.id == target)?;
            ("page", Some(page.id.clone()))
        }
        super::regal::Level::Regal => return None,
    };
    Some(ResolvedLink { kind, book_id, page_id })
}

/// Pages that reference `page_id`, its chapter or its book (never itself).
pub fn backlinks(root: &Path, page_id: &str) -> Vec<Backlink> {
    let mut wanted = vec![page_id.to_string()];
    let mut parent = page_id;
    while let Some((up, _)) = parent.rsplit_once('/') {
        wanted.push(up.to_string());
        parent = up;
    }
    let mut labels: HashMap<String, (String, String)> = HashMap::new();
    for book in books(root) {
        for ch in &book.chapters {
            for p in &ch.pages {
                let l = label(&[&book.summary.title, &ch.title, &p.title]);
                labels.insert(p.id.clone(), (book.summary.id.clone(), l));
            }
        }
    }
    let mut out: Vec<Backlink> = markdown_pages(root)
        .into_iter()
        .filter(|(id, _)| id != page_id)
        .filter(|(id, path)| {
            let Ok(md) = std::fs::read_to_string(path) else { return false };
            find_links(&md)
                .into_iter()
                .filter_map(|r| resolve(id, &md[r]))
                .any(|t| wanted.contains(&t))
        })
        .filter_map(|(id, _)| {
            let (book_id, label) = labels.get(&id)?.clone();
            Some(Backlink { page_id: id, book_id, label })
        })
        .collect();
    out.sort_by(|a, b| a.label.cmp(&b.label).then_with(|| a.page_id.cmp(&b.page_id)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const P: &str = "Linux/01 Grundlagen/02 Installation.md";

    fn map(pairs: &[(&str, &str)]) -> IdMap {
        IdMap::new(pairs.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect())
    }

    #[test]
    fn href_encodes_only_link_breaking_characters() {
        assert_eq!(href_between("X/01 K/01 S.md", "Mein Buch/01 K/02 S.md", false), "../../Mein%20Buch/01%20K/02%20S.md");
        assert_eq!(href_between("X/01 K/01 S.md", "Bücher (alt)", true), "../../Bücher%20%28alt%29/");
        assert_eq!(href_between("X/01 K/01 S.md", "A#1/x?.md", false), "../../A%231/x%3F.md");
    }

    #[test]
    fn hrefs_climb_out_of_a_regal() {
        assert_eq!(href_between("2025/Max/01 K/01 S.md", "IT/01 K/02 T.md", false), "../../../IT/01%20K/02%20T.md");
        assert_eq!(href_between("IT/01 K/02 T.md", "2025/Max/01 K/01 S.md", false), "../../2025/Max/01%20K/01%20S.md");
        assert_eq!(href_between("2025/A/01 K/01 S.md", "2025/B", true), "../../../2025/B/");
    }

    #[test]
    fn links_survive_moving_a_book_into_a_regal() {
        use crate::shelf::fsutil::{rename, track_renames};
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        for (rel, text) in [
            ("2025/regal.json", "{}"),
            ("IT/01 K/02 T.md", "[Max](../../Max/01%20K/01%20S.md)"),
            ("Max/01 K/01 S.md", "[IT](../../IT/01%20K/02%20T.md) [selbst](../01%20K/01%20S.md)"),
        ] {
            let p = r.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, text).unwrap();
        }
        let ((), log) = track_renames(|| rename(&r.join("Max"), &r.join("2025/Max")).unwrap());
        after_renames(r, &log);
        let it = std::fs::read_to_string(r.join("IT/01 K/02 T.md")).unwrap();
        let max = std::fs::read_to_string(r.join("2025/Max/01 K/01 S.md")).unwrap();
        let target = |page: &str, md: &str| find_links(md).into_iter().map(|rg| resolve(page, &md[rg])).collect::<Vec<_>>();
        assert_eq!(target("IT/01 K/02 T.md", &it), [Some("2025/Max/01 K/01 S.md".to_string())]);
        assert_eq!(
            target("2025/Max/01 K/01 S.md", &max),
            [Some("IT/01 K/02 T.md".to_string()), Some("2025/Max/01 K/01 S.md".to_string())]
        );
        assert!(max.contains("(../01%20K/01%20S.md)"), "links inside the book stay as they were");
    }

    #[test]
    fn resolves_links_from_a_regal_page() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        for rel in ["2025/regal.json", "2025/Max/01 K/01 S.md", "IT/01 K/02 T.md"] {
            let p = r.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, "x").unwrap();
        }
        let hit = resolve_link(r, "2025/Max/01 K/01 S.md", "../../../IT/01%20K/").unwrap();
        assert_eq!((hit.kind, hit.book_id.as_str()), ("chapter", "IT"));
        let back = resolve_link(r, "IT/01 K/02 T.md", "../../2025/Max/").unwrap();
        assert_eq!((back.kind, back.book_id.as_str()), ("book", "2025/Max"));
        let targets = link_targets(r, "2025/Max/01 K/01 S.md");
        let it_page = targets.iter().find(|t| t.id == "IT/01 K/02 T.md").unwrap();
        assert_eq!(it_page.href, "../../../IT/01%20K/02%20T.md");
    }

    #[test]
    fn resolves_relative_destinations() {
        assert_eq!(resolve(P, "../../Rust/01%20K/01%20S.md").as_deref(), Some("Rust/01 K/01 S.md"));
        assert_eq!(resolve(P, "<../../Rust/01 K/>").as_deref(), Some("Rust/01 K"));
        assert_eq!(resolve(P, "../02 Netz/01 A.md#teil").as_deref(), Some("Linux/02 Netz/01 A.md"));
        assert_eq!(resolve(P, "./03 B.md?x=1").as_deref(), Some("Linux/01 Grundlagen/03 B.md"));
        assert_eq!(resolve(P, "../../Rust/").as_deref(), Some("Rust"));
        assert_eq!(resolve(P, "../../../draußen.md"), None);
        assert_eq!(resolve(P, "https://example.com/a"), None);
        assert_eq!(resolve(P, "mailto:a@b.de"), None);
        assert_eq!(resolve(P, "#anker"), None);
        assert_eq!(resolve(P, "/abs/x.md"), None);
    }

    #[test]
    fn finds_links_and_images_but_not_in_code() {
        let md = "a [x](../../A/) b ![i](../bilder/p.png \"t\")\n`[c](../../C/)`\n```\n[d](../../D/)\n```\n[e](<../../E F/>)\n";
        let got: Vec<&str> = find_links(md).into_iter().map(|r| &md[r]).collect();
        assert_eq!(got, ["../../A/", "../bilder/p.png", "<../../E F/>"]);
    }

    #[test]
    fn rewrite_keeps_anchor_and_title() {
        let md = "[a](../../B/01%20K/02%20S.md#teil \"Titel\") und [b](https://x.de)\n";
        let m = map(&[("B/01 K", "B/02 K")]);
        assert_eq!(
            rewrite(md, P, P, &m).unwrap(),
            "[a](../../B/02%20K/02%20S.md#teil \"Titel\") und [b](https://x.de)\n"
        );
    }

    #[test]
    fn rewrite_returns_none_when_nothing_changed() {
        let md = "[a](../../B/01%20K/) ![i](../bilder/p.png)\n";
        assert_eq!(rewrite(md, P, P, &map(&[("Andere", "Neu")])), None);
    }

    #[test]
    fn book_rename_leaves_book_relative_links_alone() {
        // The page itself moved with its book: ../bilder still works, the ../../ link must change.
        let md = "![i](../bilder/p.png) [s](../../Linux/02%20Netz/)\n";
        let m = map(&[("Linux", "GNU Linux")]);
        let new_page = "GNU Linux/01 Grundlagen/02 Installation.md";
        assert_eq!(
            rewrite(md, P, new_page, &m).unwrap(),
            "![i](../bilder/p.png) [s](../../GNU%20Linux/02%20Netz/)\n"
        );
    }

    #[test]
    fn renames_compose_through_temporary_names() {
        let r = |a: &str, b: &str| (a.to_string(), b.to_string());
        let m = IdMap::from_renames(&[
            r("B/1 K", "B/__tmp_0"),
            r("B/__tmp_0", "B/01 K"),
            r("B/01 K/1 S.md", "B/01 K/01 S.md"),
        ]);
        assert_eq!(m.forward("B/1 K/1 S.md").as_deref(), Some("B/01 K/01 S.md"));
        assert_eq!(m.forward("B/1 K/2 T.md").as_deref(), Some("B/01 K/2 T.md"));
        assert_eq!(m.backward("B/01 K/01 S.md").as_deref(), Some("B/1 K/1 S.md"));
        assert_eq!(m.forward("B/Anderes"), None);
    }

    #[test]
    fn undone_renames_leave_an_empty_map() {
        let r = |a: &str, b: &str| (a.to_string(), b.to_string());
        assert!(IdMap::from_renames(&[r("B/1 K", "B/tmp"), r("B/tmp", "B/1 K")]).is_empty());
    }

    mod on_disk {
        use super::super::*;
        use crate::shelf::fsutil::track_renames;
        use crate::shelf::ops;
        use crate::shelf::scan::load_book;
        use std::fs;
        use tempfile::TempDir;

        /// A second book with one page that references `target` (a page id).
        fn referrer(root: &Path, target: &str) -> String {
            let b = ops::create_book(root, "Quelle").unwrap();
            let page = load_book(root, &b.id).unwrap().chapters[0].pages[0].id.clone();
            let md = format!("Siehe [Ziel]({}).
", href_between("X/01 K/01 S.md", target, false));
            fs::write(root.join(&page), md).unwrap();
            page
        }

        fn link_target(root: &Path, page: &str) -> String {
            let md = fs::read_to_string(root.join(page)).unwrap();
            let r = find_links(&md).remove(0);
            resolve(page, &md[r]).unwrap()
        }

        fn first_page(root: &Path, book: &str) -> String {
            load_book(root, book).unwrap().chapters[0].pages[0].id.clone()
        }

        #[test]
        fn widening_the_numbering_keeps_references_valid() {
            let tmp = TempDir::new().unwrap();
            let root = tmp.path();
            let ziel = ops::create_book(root, "Ziel").unwrap();
            let chapter = load_book(root, &ziel.id).unwrap().chapters[0].id.clone();
            for i in 2..=99 {
                ops::create_page(root, &chapter, &format!("Seite {i}"), None, "").unwrap();
            }
            let target = first_page(root, &ziel.id);
            let src = referrer(root, &target);
            let (res, log) = track_renames(|| ops::create_page(root, &chapter, "Seite 100", None, ""));
            res.unwrap();
            assert_eq!(after_renames(root, &log), [src.clone()]);
            assert_ne!(first_page(root, &ziel.id), target, "numbering should have widened");
            assert_eq!(link_target(root, &src), first_page(root, &ziel.id));
        }

        #[test]
        fn renaming_a_chapter_or_book_updates_references_into_it() {
            let tmp = TempDir::new().unwrap();
            let root = tmp.path();
            let ziel = ops::create_book(root, "Ziel").unwrap();
            let src = referrer(root, &first_page(root, &ziel.id));
            let chapter = load_book(root, &ziel.id).unwrap().chapters[0].id.clone();

            let (res, log) = track_renames(|| ops::rename_entry(root, &chapter, "Grundlagen"));
            res.unwrap();
            after_renames(root, &log);
            assert_eq!(link_target(root, &src), first_page(root, &ziel.id));

            let (res, log) = track_renames(|| ops::update_book(root, &ziel.id, Some("Neues Ziel"), None));
            let renamed = res.unwrap();
            after_renames(root, &log);
            assert_eq!(link_target(root, &src), first_page(root, &renamed.id));
        }

        #[test]
        fn targets_list_books_chapters_and_pages_with_hrefs() {
            let tmp = TempDir::new().unwrap();
            let root = tmp.path();
            ops::create_book(root, "Ziel").unwrap();
            let page = first_page(root, "Ziel");
            let t = link_targets(root, "X/01 K/01 S.md");
            let labels: Vec<(&str, &str)> = t.iter().map(|x| (x.kind, x.label.as_str())).collect();
            assert_eq!(
                labels,
                [("book", "Ziel"), ("chapter", "Ziel › Kapitel 1"), ("page", "Ziel › Kapitel 1 › Seite 1")]
            );
            assert_eq!(t[2].href, href_between("X/01 K/01 S.md", &page, false));
            assert!(t[0].href.ends_with('/'));
        }

        #[test]
        fn resolving_opens_the_first_page_of_books_and_chapters() {
            let tmp = TempDir::new().unwrap();
            let root = tmp.path();
            ops::create_book(root, "Ziel").unwrap();
            let page = first_page(root, "Ziel");
            let from = "X/01 K/01 S.md";
            let book = resolve_link(root, from, "../../Ziel/").unwrap();
            assert_eq!((book.kind, book.book_id.as_str(), book.page_id.as_deref()), ("book", "Ziel", Some(page.as_str())));
            let chapter = page.rsplit_once('/').unwrap().0;
            let c = resolve_link(root, from, &href_between("X/01 K/01 S.md", chapter, true)).unwrap();
            assert_eq!((c.kind, c.page_id.as_deref()), ("chapter", Some(page.as_str())));
            let p = resolve_link(root, from, &href_between("X/01 K/01 S.md", &page, false)).unwrap();
            assert_eq!((p.kind, p.page_id.as_deref()), ("page", Some(page.as_str())));
            assert!(resolve_link(root, from, "../../Ziel/99%20Weg.md").is_none());
            assert!(resolve_link(root, from, "../../Gibtsnicht/").is_none());
        }

        #[test]
        fn backlinks_cover_page_chapter_and_book_but_not_the_page_itself() {
            let tmp = TempDir::new().unwrap();
            let root = tmp.path();
            ops::create_book(root, "Ziel").unwrap();
            let page = first_page(root, "Ziel");
            let chapter = page.rsplit_once('/').unwrap().0.to_string();
            fs::write(root.join(&page), format!("[ich]({})
", href_between("X/01 K/01 S.md", &page, false))).unwrap();
            let a = referrer(root, &page);
            let b = ops::create_book(root, "Zweite").unwrap();
            let bp = first_page(root, &b.id);
            fs::write(root.join(&bp), format!("[k]({}) [b](../../Ziel/)
", href_between("X/01 K/01 S.md", &chapter, true))).unwrap();
            ops::create_book(root, "Fremd").unwrap();
            let got: Vec<(String, String)> =
                backlinks(root, &page).into_iter().map(|b| (b.page_id, b.label)).collect();
            assert_eq!(
                got,
                [(a, "Quelle › Kapitel 1 › Seite 1".to_string()), (bp, "Zweite › Kapitel 1 › Seite 1".to_string())]
            );
        }

        #[test]
        fn operations_without_renames_write_nothing() {
            let tmp = TempDir::new().unwrap();
            let root = tmp.path();
            let ziel = ops::create_book(root, "Ziel").unwrap();
            referrer(root, &first_page(root, &ziel.id));
            let (_, log) = track_renames(|| ops::update_book(root, &ziel.id, None, Some("#123456")));
            assert!(after_renames(root, &log).is_empty());
        }
    }

    #[test]
    fn markdown_pages_include_books_in_regale() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        for rel in ["2025/regal.json", "2025/Max/01 K/01 S.md", "IT/01 K/01 T.md"] {
            let p = r.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, "x").unwrap();
        }
        let mut ids: Vec<String> = markdown_pages(r).into_iter().map(|(id, _)| id).collect();
        ids.sort();
        assert_eq!(ids, ["2025/Max/01 K/01 S.md", "IT/01 K/01 T.md"]);
    }
}
