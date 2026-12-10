//! Notes from elsewhere as a book: a Markdown folder such as an Obsidian vault, a Joplin
//! export ("Markdown + Front Matter") or any folder of `.md` files.
//!
//! Each folder becomes a chapter (Folio has no chapters in chapters, so deeper folders are
//! named by their path: "Projekte – Kunde A"), each note a page. `[[Wikilinks]]` and relative
//! links between notes become Folio references, pictures go into the book's `bilder/`, other
//! attachments into `dateien/`, tags from the front matter become `#Schlagwörter`.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::shelf::links::{find_links, href_between};
use crate::shelf::ops::{create_chapter, create_page, import_file, import_into_chapter, rename_entry, write_page};
use crate::shelf::scan::load_book;
use crate::shelf::{Result, ShelfError};

/// Where the notes came from (for the message after the import).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub enum Source {
    Obsidian,
    Joplin,
    Markdown,
}

/// What came over.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub book_id: String,
    pub source: Source,
    pub chapters: usize,
    pub pages: usize,
    /// Pictures and attachments copied into the book.
    pub files: usize,
    /// Links and attachments that point to nothing in the folder (the first few).
    pub missing: Vec<String>,
}

/// More notes than this are refused (a wrongly chosen folder, e.g. the whole drive).
const MAX_NOTES: usize = 5000;
/// How many missing targets the report names.
const MAX_MISSING: usize = 20;
/// Folders that hold no notes of their own.
const SKIP: &[&str] = &[".obsidian", ".trash", ".git", "node_modules", "_resources", "@eaDir"];
/// Files without a note around them that still come over (into their folder's chapter).
const DOCUMENTS: &[&str] = &["pdf", "docx", "xlsx", "pptx", "doc", "xls", "odt", "ods", "txt", "csv"];
/// The chapter for notes at the top of the folder.
const TOP: &str = "Notizen";

/// What kind of folder this is.
pub fn detect(src: &Path) -> Source {
    if src.join(".obsidian").is_dir() {
        Source::Obsidian
    } else if src.join("_resources").is_dir() {
        Source::Joplin
    } else {
        Source::Markdown
    }
}

fn is_note(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("markdown"))
}

fn ext_of(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

/// Every file below `src` (relative, with "/"), without hidden folders and the ones in `SKIP`.
fn walk(src: &Path) -> Result<Vec<String>> {
    let mut out = Vec::new();
    let mut stack = vec![PathBuf::new()];
    while let Some(rel) = stack.pop() {
        let Ok(dir) = fs::read_dir(src.join(&rel)) else { continue };
        for entry in dir.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') && name != ".obsidian" {
                continue;
            }
            let Ok(kind) = entry.file_type() else { continue };
            let path = rel.join(&name);
            if kind.is_dir() {
                if !SKIP.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
                    stack.push(path);
                }
            } else if kind.is_file() {
                out.push(path.to_string_lossy().replace('\\', "/"));
                if out.len() > MAX_NOTES * 4 {
                    return Err(ShelfError::Invalid("Der Ordner enthält zu viele Dateien. Bitte den Ordner mit den Notizen wählen.".into()));
                }
            }
        }
    }
    Ok(out)
}

/// The folder part of a relative path ("" at the top).
fn folder_of(rel: &str) -> &str {
    rel.rsplit_once('/').map_or("", |(d, _)| d)
}

fn stem_of(rel: &str) -> &str {
    let leaf = rel.rsplit('/').next().unwrap_or(rel);
    leaf.rsplit_once('.').map_or(leaf, |(s, _)| s)
}

/// "Projekte/Kunde A" → "Projekte – Kunde A"; the top → "Notizen".
fn chapter_title(folder: &str) -> String {
    if folder.is_empty() { TOP.to_string() } else { folder.split('/').collect::<Vec<_>>().join(" – ") }
}

/// Front matter ("---" … "---") split off: its `title` and `tags`, and the rest of the note.
fn front_matter(md: &str) -> (Option<String>, Vec<String>, &str) {
    let Some(rest) = md.strip_prefix("---\n").or_else(|| md.strip_prefix("---\r\n")) else { return (None, Vec::new(), md) };
    let Some(end) = rest.find("\n---").filter(|&i| rest[i + 4..].starts_with('\n') || rest[i + 4..].starts_with("\r\n") || rest.len() == i + 4)
    else {
        return (None, Vec::new(), md);
    };
    let head = &rest[..end];
    let body = rest[end + 4..].trim_start_matches(['\r', '\n']);
    let mut title = None;
    let mut tags = Vec::new();
    let mut in_tags = false;
    for line in head.lines() {
        let line = line.trim_end();
        if in_tags {
            if let Some(t) = line.trim_start().strip_prefix("- ") {
                tags.push(t.trim().to_string());
                continue;
            }
            in_tags = false;
        }
        let Some((key, value)) = line.split_once(':') else { continue };
        let value = value.trim().trim_matches(['"', '\'']);
        match key.trim().to_ascii_lowercase().as_str() {
            "title" if !value.is_empty() => title = Some(value.to_string()),
            "tags" | "tag" | "schlagwörter" => {
                if value.is_empty() {
                    in_tags = true;
                } else {
                    tags.extend(value.trim_matches(['[', ']']).split([',', ' ']).map(str::trim).filter(|t| !t.is_empty()).map(str::to_string));
                }
            }
            _ => {}
        }
    }
    let tags = tags
        .into_iter()
        .map(|t| t.trim_matches(['"', '\'']).trim_start_matches('#').replace(' ', "-"))
        .filter(|t| !t.is_empty())
        .collect();
    (title, tags, body)
}

/// Everything needed to rewrite the links of one note.
struct Links<'a> {
    src: &'a Path,
    root: &'a Path,
    book_id: &'a str,
    /// Relative path of each note → its page id.
    pages: &'a HashMap<String, String>,
    /// A note's name (lower case) → its page id, for `[[Name]]` (the first of equal names wins).
    names: &'a HashMap<String, String>,
    /// Every file by its name (lower case) → its relative path, for `![[bild.png]]`.
    files: &'a HashMap<String, String>,
}

/// Copies done once per file, and what went missing.
#[derive(Default)]
struct Copies {
    done: HashMap<String, String>,
    missing: Vec<String>,
}

impl Copies {
    fn miss(&mut self, what: &str) {
        if self.missing.len() < MAX_MISSING && !self.missing.iter().any(|m| m == what) {
            self.missing.push(what.to_string());
        }
    }
}

impl Links<'_> {
    /// The book's own copy of the file `rel` ("../bilder/x.png"), copied the first time.
    fn copy(&self, rel: &str, copies: &mut Copies) -> Option<String> {
        if let Some(dest) = copies.done.get(rel) {
            return Some(dest.clone());
        }
        let dest = import_file(self.root, self.book_id, &self.src.join(rel)).ok()?;
        copies.done.insert(rel.to_string(), dest.clone());
        Some(dest)
    }

    /// A relative destination on the note `from` as a path below the folder (None: outside, a URL …).
    fn relative(&self, from: &str, raw: &str) -> Option<String> {
        let raw = raw.trim().trim_start_matches('<').trim_end_matches('>');
        let path = raw.split(['#', '?']).next().unwrap_or("");
        if path.is_empty() || path.starts_with('/') || path.split('/').next().is_some_and(|p| p.contains(':')) {
            return None;
        }
        let mut parts: Vec<String> = folder_of(from).split('/').filter(|p| !p.is_empty()).map(str::to_string).collect();
        for seg in crate::shelf::links::decode(path).split('/') {
            match seg {
                "" | "." => {}
                ".." => {
                    parts.pop()?;
                }
                s => parts.push(s.to_string()),
            }
        }
        Some(parts.join("/"))
    }

    /// The page id of a note named in `[[…]]`: by its path, else by its name.
    fn note(&self, from: &str, target: &str) -> Option<&String> {
        let target = target.trim().trim_end_matches(".md");
        let with_ext = format!("{target}.md");
        let near = if folder_of(from).is_empty() { with_ext.clone() } else { format!("{}/{with_ext}", folder_of(from)) };
        self.pages
            .get(&near)
            .or_else(|| self.pages.get(&with_ext))
            .or_else(|| self.names.get(&target.rsplit('/').next().unwrap_or(target).to_lowercase()))
    }

    /// A file named in `![[…]]`: by its path, else by its name anywhere in the folder.
    fn file(&self, from: &str, target: &str) -> Option<String> {
        let target = target.trim();
        let near = if folder_of(from).is_empty() { target.to_string() } else { format!("{}/{target}", folder_of(from)) };
        [near, target.to_string()]
            .into_iter()
            .find(|p| self.src.join(p).is_file())
            .or_else(|| self.files.get(&target.rsplit('/').next().unwrap_or(target).to_lowercase()).cloned())
    }

    /// `[[Note]]`, `[[Note|Text]]`, `[[Note#Abschnitt]]`, `![[bild.png]]`, `![[datei.pdf]]`.
    fn wikilink(&self, from: &str, page_id: &str, embed: bool, inner: &str, copies: &mut Copies) -> String {
        let (target, alias) = match inner.split_once('|') {
            Some((t, a)) => (t, Some(a.trim())),
            None => (inner, None),
        };
        let (name, _anchor) = target.split_once('#').unwrap_or((target, ""));
        let name = name.trim();
        let shown = alias.filter(|a| !a.is_empty()).unwrap_or(if name.is_empty() { target.trim() } else { name });
        if name.is_empty() {
            // [[#Abschnitt]]: a heading of the same note.
            return shown.trim_start_matches('#').to_string();
        }
        let note = |copies: &mut Copies| match self.note(from, name) {
            Some(id) => format!("[{}]({})", escape(shown), href_between(page_id, id, false)),
            None => {
                copies.miss(name);
                shown.to_string()
            }
        };
        // A name with a dot may still be a note ("Version 1.2").
        if !name.contains('.') || name.to_ascii_lowercase().ends_with(".md") {
            return note(copies);
        }
        match self.file(from, name).and_then(|rel| self.copy(&rel, copies)) {
            Some(dest) if embed && dest.contains("/bilder/") => format!("![{}]({dest})", escape(alias.unwrap_or(""))),
            Some(dest) => format!("[📎 {}]({dest})", escape(shown)),
            None => note(copies),
        }
    }

    /// The note `rel` as Folio writes it on `page_id`.
    fn convert(&self, rel: &str, page_id: &str, title: &str, md: &str, copies: &mut Copies) -> String {
        let md = md.replace("\r\n", "\n");
        let (fm_title, tags, body) = front_matter(&md);
        // Plain links first: what the wikilinks become is Folio's already.
        let body = self.rewrite_links(rel, page_id, body, copies);
        let body = self.rewrite_wikilinks(rel, page_id, &body, copies);
        let mut out = String::new();
        let has_title = body.trim_start().starts_with("# ");
        if !has_title {
            out.push_str(&format!("# {}\n\n", fm_title.as_deref().unwrap_or(title)));
        }
        let body = body.trim_start_matches('\n');
        if tags.is_empty() {
            out.push_str(body);
        } else {
            let line = tags.iter().map(|t| format!("#{t}")).collect::<Vec<_>>().join(" ");
            // Right below the title.
            match (has_title, body.split_once('\n')) {
                (true, Some((h1, rest))) => out.push_str(&format!("{h1}\n\n{line}\n\n{}", rest.trim_start_matches('\n'))),
                (true, None) => out.push_str(&format!("{body}\n\n{line}\n")),
                (false, _) => out.push_str(&format!("{line}\n\n{body}")),
            }
        }
        if !out.ends_with('\n') {
            out.push('\n');
        }
        out
    }

    /// `[[…]]` outside code.
    fn rewrite_wikilinks(&self, rel: &str, page_id: &str, md: &str, copies: &mut Copies) -> String {
        let mut out = String::with_capacity(md.len());
        let mut fence: Option<&str> = None;
        for line in md.split_inclusive('\n') {
            let t = line.trim_start();
            let marker = if t.starts_with("```") { Some("```") } else if t.starts_with("~~~") { Some("~~~") } else { None };
            if let Some(f) = fence {
                if marker == Some(f) {
                    fence = None;
                }
                out.push_str(line);
                continue;
            }
            if marker.is_some() {
                fence = marker;
                out.push_str(line);
                continue;
            }
            // Odd parts between backticks are code.
            for (i, part) in line.split('`').enumerate() {
                if i > 0 {
                    out.push('`');
                }
                if i % 2 == 1 {
                    out.push_str(part);
                    continue;
                }
                let mut rest = part;
                while let Some(open) = rest.find("[[") {
                    let Some(close) = rest[open + 2..].find("]]") else { break };
                    let embed = open > 0 && rest.as_bytes()[open - 1] == b'!';
                    out.push_str(&rest[..if embed { open - 1 } else { open }]);
                    out.push_str(&self.wikilink(rel, page_id, embed, &rest[open + 2..open + 2 + close], copies));
                    rest = &rest[open + 2 + close + 2..];
                }
                out.push_str(rest);
            }
        }
        out
    }

    /// Relative `[text](ziel)` and `![bild](ziel)`: notes become references, files are copied.
    fn rewrite_links(&self, rel: &str, page_id: &str, md: &str, copies: &mut Copies) -> String {
        let mut out = md.to_string();
        for range in find_links(md).into_iter().rev() {
            let raw = &md[range.clone()];
            let Some(target) = self.relative(rel, raw) else { continue };
            let dest = if let Some(id) = self.pages.get(&target) {
                Some(href_between(page_id, id, false))
            } else if self.src.join(&target).is_file() {
                self.copy(&target, copies)
            } else {
                copies.miss(&target);
                None
            };
            if let Some(dest) = dest {
                out.replace_range(range, &dest);
            }
        }
        out
    }
}

/// `[`, `]` in a link's text would end it.
fn escape(text: &str) -> String {
    text.replace('[', "\\[").replace(']', "\\]")
}

/// Natural order: "2 b" before "10 a".
fn natural(a: &str, b: &str) -> std::cmp::Ordering {
    let key = |s: &str| {
        let digits: String = s.chars().take_while(char::is_ascii_digit).collect();
        (digits.parse::<u64>().unwrap_or(u64::MAX), s.to_lowercase())
    };
    key(a).cmp(&key(b))
}

/// Brings the notes in `src` into the (new, empty) book `book_id`.
pub fn import_folder(root: &Path, book_id: &str, src: &Path) -> Result<ImportReport> {
    if !src.is_dir() {
        return Err(ShelfError::Invalid("Bitte einen Ordner wählen.".into()));
    }
    let source = detect(src);
    let all = walk(src)?;
    let notes: Vec<&String> = all.iter().filter(|r| is_note(Path::new(r))).collect();
    if notes.is_empty() {
        return Err(ShelfError::Invalid("In diesem Ordner liegen keine Markdown-Notizen (.md).".into()));
    }
    if notes.len() > MAX_NOTES {
        return Err(ShelfError::Invalid(format!("Mehr als {MAX_NOTES} Notizen: bitte einen kleineren Ordner wählen.")));
    }
    // Folder → its notes, the top first, then by name.
    let mut by_folder: BTreeMap<(bool, String), Vec<&String>> = BTreeMap::new();
    for rel in &notes {
        let folder = folder_of(rel);
        by_folder.entry((!folder.is_empty(), folder.to_lowercase())).or_default().push(rel);
    }

    // The new book's "Kapitel 1 / Seite 1" makes room.
    let book = load_book(root, book_id)?;
    let mut first = book.chapters.first().map(|c| c.id.clone());
    if let Some(chapter) = book.chapters.first() {
        for page in &chapter.pages {
            let _ = fs::remove_file(root.join(&page.id));
        }
    }

    // First the chapters and (empty) pages, so every note knows where the others went.
    let mut placed: Vec<(String, String)> = Vec::new(); // (note, page title)
    let mut chapter_of_folder: HashMap<String, String> = HashMap::new();
    for ((_, _), mut rels) in by_folder {
        rels.sort_by(|a, b| natural(stem_of(a), stem_of(b)));
        let folder = folder_of(rels[0]).to_string();
        let title = chapter_title(&folder);
        let chapter = match first.take() {
            Some(id) => rename_entry(root, &id, &title)?,
            None => create_chapter(root, book_id, &title)?.id,
        };
        for rel in rels {
            create_page(root, &chapter, stem_of(rel), None, "")?;
            placed.push((rel.clone(), stem_of(rel).to_string()));
        }
        chapter_of_folder.insert(folder, chapter);
    }
    // The ids as they are now (numbered), in the order they were made.
    let book = load_book(root, book_id)?;
    let ids: Vec<(String, String)> =
        book.chapters.iter().flat_map(|c| c.pages.iter().map(move |p| (c.id.clone(), p.id.clone()))).collect();
    let chapter_ids: HashMap<String, String> = book.chapters.iter().map(|c| (c.title.clone(), c.id.clone())).collect();
    let mut pages = HashMap::new();
    let mut names = HashMap::new();
    for ((rel, _), (_, id)) in placed.iter().zip(&ids) {
        pages.insert(rel.clone(), id.clone());
        names.entry(stem_of(rel).to_lowercase()).or_insert_with(|| id.clone());
    }
    let mut files = HashMap::new();
    for rel in all.iter().filter(|r| !is_note(Path::new(r))) {
        files.entry(rel.rsplit('/').next().unwrap_or(rel).to_lowercase()).or_insert_with(|| rel.clone());
    }
    let links = Links { src, root, book_id, pages: &pages, names: &names, files: &files };
    let mut copies = Copies::default();
    for (rel, title) in &placed {
        let id = &pages[rel];
        let md = fs::read(src.join(rel)).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
        let md = md.trim_start_matches('\u{feff}');
        write_page(root, id, &links.convert(rel, id, title, md, &mut copies))?;
    }
    // Documents no note points to: as files in their folder's chapter.
    let mut extra = 0;
    for rel in all.iter().filter(|r| DOCUMENTS.contains(&ext_of(Path::new(r)).as_str()) && !copies.done.contains_key(r.as_str())) {
        let chapter = match chapter_of_folder.get(folder_of(rel)) {
            Some(c) => c.clone(),
            None => {
                let title = chapter_title(folder_of(rel));
                let id = match chapter_ids.get(&title) {
                    Some(id) => id.clone(),
                    None => create_chapter(root, book_id, &title)?.id,
                };
                chapter_of_folder.insert(folder_of(rel).to_string(), id.clone());
                id
            }
        };
        if import_into_chapter(root, &chapter, &src.join(rel)).is_ok() {
            extra += 1;
        }
    }
    let book = load_book(root, book_id)?;
    Ok(ImportReport {
        book_id: book_id.to_string(),
        source,
        chapters: book.chapters.len(),
        pages: placed.len(),
        files: copies.done.len() + extra,
        missing: copies.missing,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shelf::ops::{create_book, read_page};
    use tempfile::TempDir;

    fn write(dir: &Path, rel: &str, content: &[u8]) {
        let path = dir.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn page(root: &Path, book: &crate::shelf::Book, chapter: &str, title: &str) -> String {
        let c = book.chapters.iter().find(|c| c.title == chapter).unwrap_or_else(|| panic!("no chapter {chapter}"));
        let p = c.pages.iter().find(|p| p.title == title).unwrap_or_else(|| panic!("no page {title}"));
        read_page(root, &p.id).unwrap()
    }

    #[test]
    fn an_obsidian_vault_becomes_a_book() {
        let vault = TempDir::new().unwrap();
        let v = vault.path();
        write(v, ".obsidian/app.json", b"{}");
        write(v, ".trash/alt.md", b"# alt");
        write(v, "Start.md", b"Siehe [[VPN Setup|das VPN]] und [[Drucker#Treiber]].\n\n![[netz.png]]\n\n![[handbuch.pdf]]\n\n`[[kein Link]]`\n");
        write(v, "Netzwerk/VPN Setup.md", b"---\ntags: [vpn, netzwerk]\naliases: x\n---\n# VPN einrichten\n\nZurueck zu [Start](../Start.md) und [[Fehlt]].\n");
        write(v, "Netzwerk/Drucker.md", b"\xef\xbb\xbf## Treiber\n\n```\n[[im Code]]\n```\n");
        write(v, "Netzwerk/Router/Fritz.md", b"Bild: ![](../../anhaenge/netz.png)\n");
        write(v, "anhaenge/netz.png", b"\x89PNG");
        write(v, "anhaenge/handbuch.pdf", b"%PDF-1.4");
        write(v, "Netzwerk/Plan.pdf", b"%PDF-1.4");

        let shelf = TempDir::new().unwrap();
        let root = shelf.path();
        let book = create_book(root, "Vault").unwrap();
        let report = import_folder(root, &book.id, v).unwrap();
        assert_eq!(report.source, Source::Obsidian);
        assert_eq!(report.pages, 4);
        assert_eq!(report.missing, ["Fehlt"]);
        let b = load_book(root, &book.id).unwrap();
        let chapters: Vec<_> = b.chapters.iter().map(|c| c.title.as_str()).collect();
        assert_eq!(chapters, ["Notizen", "Netzwerk", "Netzwerk – Router"]);

        let start = page(root, &b, "Notizen", "Start");
        assert!(start.starts_with("# Start\n\nSiehe [das VPN](../../Vault/02%20Netzwerk/02%20VPN%20Setup.md) und [Drucker](../../Vault/02%20Netzwerk/01%20Drucker.md)."), "{start}");
        assert!(start.contains("![](../bilder/netz.png)"), "{start}");
        assert!(start.contains("[📎 handbuch.pdf](../dateien/handbuch.pdf)"), "{start}");
        assert!(start.contains("`[[kein Link]]`"));

        let vpn = page(root, &b, "Netzwerk", "VPN Setup");
        assert_eq!(vpn, "# VPN einrichten\n\n#vpn #netzwerk\n\nZurueck zu [Start](../../Vault/01%20Notizen/01%20Start.md) und Fehlt.\n");
        let drucker = page(root, &b, "Netzwerk", "Drucker");
        assert_eq!(drucker, "# Drucker\n\n## Treiber\n\n```\n[[im Code]]\n```\n");
        // The same picture is copied once.
        assert!(page(root, &b, "Netzwerk – Router", "Fritz").contains("![](../bilder/netz.png)"));
        assert!(root.join("Vault/bilder/netz.png").is_file());
        assert!(!root.join("Vault/bilder/netz-1.png").exists());
        // A document nobody links to comes along as a file in its folder's chapter.
        let netz = b.chapters.iter().find(|c| c.title == "Netzwerk").unwrap();
        assert!(netz.pages.iter().any(|p| p.title == "Plan"), "{:?}", netz.pages.iter().map(|p| &p.title).collect::<Vec<_>>());
        assert_eq!(report.files, 3);
    }

    #[test]
    fn a_joplin_export_keeps_its_titles_and_resources() {
        let export = TempDir::new().unwrap();
        let e = export.path();
        write(e, "_resources/abc123.png", b"\x89PNG");
        write(e, "Arbeit/Notiz ohne Titel.md", b"---\ntitle: Backup-Konzept\ntags:\n  - backup\n  - \"server raum\"\ncreated: 2024-01-01\n---\n\nText ![](../_resources/abc123.png)\n");
        let shelf = TempDir::new().unwrap();
        let root = shelf.path();
        let book = create_book(root, "Joplin").unwrap();
        let report = import_folder(root, &book.id, e).unwrap();
        assert_eq!(report.source, Source::Joplin);
        let b = load_book(root, &book.id).unwrap();
        assert_eq!(b.chapters.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(), ["Arbeit"]);
        assert_eq!(page(root, &b, "Arbeit", "Notiz ohne Titel"), "# Backup-Konzept\n\n#backup #server-raum\n\nText ![](../bilder/abc123.png)\n");
    }

    #[test]
    fn refuses_a_folder_without_notes() {
        let empty = TempDir::new().unwrap();
        write(empty.path(), "bild.png", b"x");
        let shelf = TempDir::new().unwrap();
        let book = create_book(shelf.path(), "Leer").unwrap();
        assert!(import_folder(shelf.path(), &book.id, empty.path()).is_err());
        assert!(import_folder(shelf.path(), &book.id, &empty.path().join("gibt es nicht")).is_err());
    }
}
