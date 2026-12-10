//! Lesekopie (Notfall-Export): the shelf as plain HTML pages that any browser opens, without
//! Folio, for the day the PC, the network drive or Folio itself is gone.
//!
//! The copy mirrors the shelf: every Markdown page becomes an `.html` file at the same place,
//! pictures, PDFs and attachments are copied beside them (only when changed), so the links
//! and pictures of a page keep working. `index.html` lists the books and searches all pages
//! (the search data lies in `suche.js`, which a browser also loads from a USB stick).
//! Books kept out of the backups (Hefte, by default) stay out of it too.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use pulldown_cmark::{CowStr, Event, Options, Parser, Tag};
use serde::Serialize;

use crate::shelf::incident::front_matter;
use crate::shelf::scan::{load_book, scan_shelf};
use crate::shelf::{Book, PageKind};

/// Marks a folder as a Lesekopie: only such a folder is ever cleaned up.
pub const MARKER: &str = ".folio-lesekopie";
/// The Lesekopie's folder in a backup folder (renewed with every backup).
pub const IN_BACKUPS: &str = "Lesekopie";
/// Most characters of a page's text kept for the search.
const SEARCH_CHARS: usize = 20_000;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Made {
    pub books: usize,
    pub pages: usize,
    /// The start page (`index.html`).
    pub index: String,
}

#[derive(Serialize)]
struct SearchEntry {
    /// Page title.
    t: String,
    /// Book title.
    b: String,
    /// Link from the start page.
    u: String,
    /// The page's text.
    x: String,
}

/// Escapes text for HTML.
pub fn esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

/// A relative path as a link (characters a URL cannot hold as they are, encoded).
pub fn href(rel: &str) -> String {
    let mut out = String::with_capacity(rel.len());
    for c in rel.chars() {
        match c {
            ' ' | '%' | '#' | '?' | '"' | '<' | '>' | '\\' | '[' | ']' => {
                let mut buf = [0u8; 4];
                for b in c.encode_utf8(&mut buf).bytes() {
                    out.push_str(&format!("%{b:02X}"));
                }
            }
            c => out.push(c),
        }
    }
    out
}

/// `../` once per folder of `rel` (from a file there back to the copy's top).
fn up(rel: &str) -> String {
    "../".repeat(rel.matches('/').count())
}

/// `Book/01 K/01 S.md` → `Book/01 K/01 S.html`.
pub fn html_name(rel: &str) -> String {
    match rel.rsplit_once('.') {
        Some((stem, ext)) if ext.eq_ignore_ascii_case("md") => format!("{stem}.html"),
        _ => rel.to_string(),
    }
}

/// A link written in a page: one to another page (`….md`, maybe with `#…`) now goes to its
/// `.html`; web links and others stay.
pub fn page_link(dest: &str) -> Option<String> {
    if dest.contains("://") || dest.starts_with("mailto:") || dest.starts_with('#') {
        return None;
    }
    let (path, frag) = match dest.split_once('#') {
        Some((p, f)) => (p, Some(f)),
        None => (dest, None),
    };
    let lower = path.to_ascii_lowercase();
    let stem = lower.strip_suffix(".md").map(|_| &path[..path.len() - 3])?;
    Some(match frag {
        Some(f) => format!("{stem}.html#{f}"),
        None => format!("{stem}.html"),
    })
}

/// The body of a page (without its front matter) as HTML, and as plain text for the search.
/// HTML written into the Markdown is shown as text: the copy runs no foreign markup.
pub fn render(md: &str) -> (String, String) {
    let body = strip_front_matter(md);
    let mut text = String::new();
    let events = Parser::new_ext(&body, Options::ENABLE_GFM | Options::ENABLE_TABLES | Options::ENABLE_TASKLISTS | Options::ENABLE_STRIKETHROUGH)
        .map(|e| match e {
            Event::Html(s) | Event::InlineHtml(s) => Event::Text(s),
            Event::Start(Tag::Link { link_type, dest_url, title, id }) => {
                let dest_url = page_link(&dest_url).map(CowStr::from).unwrap_or(dest_url);
                Event::Start(Tag::Link { link_type, dest_url, title, id })
            }
            e => e,
        })
        .inspect(|e| match e {
            Event::Text(s) | Event::Code(s) => {
                if text.len() < SEARCH_CHARS {
                    text.push_str(s);
                }
            }
            Event::SoftBreak | Event::HardBreak | Event::End(_) => text.push(' '),
            _ => {}
        });
    let mut html = String::new();
    pulldown_cmark::html::push_html(&mut html, events);
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (html, text)
}

fn strip_front_matter(md: &str) -> String {
    let md = md.strip_prefix('\u{feff}').unwrap_or(md).replace("\r\n", "\n");
    if let Some(rest) = md.strip_prefix("---\n")
        && let Some(end) = rest.find("\n---")
    {
        let after = &rest[end + 4..];
        return after.strip_prefix('\n').unwrap_or(after).to_string();
    }
    md
}

/// The fields of a page's front matter as a small table (an incident's status, a runbook's systems …).
fn fields_table(md: &str) -> String {
    let fields: Vec<(String, String)> = front_matter(&md.replace("\r\n", "\n")).into_iter().filter(|(_, v)| !v.is_empty()).collect();
    if fields.is_empty() {
        return String::new();
    }
    let rows: String = fields
        .iter()
        .map(|(k, v)| format!("<tr><th>{}</th><td>{}</td></tr>", esc(&k.replace('_', " ")), esc(v)))
        .collect();
    format!("<table class=\"fields\">{rows}</table>\n")
}

const CSS: &str = include_str!("lesekopie/folio.css");
const SEARCH_JS: &str = include_str!("lesekopie/suche-ui.js");

fn head(title: &str, up: &str) -> String {
    format!(
        "<!doctype html>\n<html lang=\"de\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>{}</title>\n<link rel=\"stylesheet\" href=\"{up}folio.css\">\n</head>\n",
        esc(title)
    )
}

/// The book's table of contents, linked from a file at `from` (relative to the copy).
fn toc(book: &Book, from: &str, current: Option<&str>) -> String {
    let up = up(from);
    let mut out = String::from("<ol class=\"toc\">\n");
    for chapter in &book.chapters {
        out.push_str(&format!("<li><span class=\"chapter\">{}</span><ol>\n", esc(&chapter.title)));
        for page in &chapter.pages {
            let target = html_name(&page.id);
            let mark = if current == Some(page.id.as_str()) { " class=\"here\" aria-current=\"page\"" } else { "" };
            let note = match page.kind {
                PageKind::Pdf => " <small>PDF</small>",
                PageKind::Epub => " <small>E-Book</small>",
                PageKind::File => " <small>Datei</small>",
                PageKind::Markdown => "",
            };
            out.push_str(&format!("<li><a{mark} href=\"{up}{}\">{}</a>{note}</li>\n", href(&target), esc(&page.title)));
        }
        out.push_str("</ol></li>\n");
    }
    out.push_str("</ol>\n");
    out
}

fn footer(stamp: &str) -> String {
    format!("<footer>Lesekopie aus Folio, Stand {}. Änderungen bitte in Folio machen, nicht hier.</footer>\n", esc(stamp))
}

/// Writes `bytes` unless the file already holds exactly them.
fn write_if_changed(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if fs::read(path).is_ok_and(|old| old == bytes) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(path, bytes)
}

/// Copies `from` unless `to` is already the same size and age.
fn copy_if_changed(from: &Path, to: &Path) -> io::Result<()> {
    let src = fs::metadata(from)?;
    if let Ok(dst) = fs::metadata(to)
        && dst.len() == src.len()
        && dst.modified().ok() == src.modified().ok()
    {
        return Ok(());
    }
    if let Some(dir) = to.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::copy(from, to)?;
    if let Ok(t) = src.modified() {
        let _ = fs::File::options().write(true).open(to).and_then(|f| f.set_modified(t));
    }
    Ok(())
}

/// Every file of a book folder (relative to it), without hidden ones and `buch.json`.
fn files_of(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in fs::read_dir(&d).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || name.ends_with(".buchapp-tmp") || name.starts_with("__buchapp_tmp_") {
                continue;
            }
            let path = e.path();
            match e.file_type() {
                Ok(t) if t.is_dir() => stack.push(path),
                Ok(t) if t.is_file() && !(d == dir && name == "buch.json") => {
                    if let Ok(rel) = path.strip_prefix(dir) {
                        out.push(rel.to_path_buf());
                    }
                }
                _ => {}
            }
        }
    }
    out.sort();
    out
}

/// Whether `out` may be written: a Lesekopie already, or empty, or not there yet.
fn usable(out: &Path) -> bool {
    out.join(MARKER).is_file() || fs::read_dir(out).map(|mut rd| rd.next().is_none()).unwrap_or(true)
}

/// Writes (or brings up to date) the Lesekopie of the shelf `root` in `out`. `title` names the
/// shelf on the start page ("Meine Bücher", "Team"), `stamp` is shown as the time it was made.
pub fn export(root: &Path, out: &Path, title: &str, stamp: &str) -> io::Result<Made> {
    if crate::backup::inside_each_other(root, out) {
        return Err(io::Error::other("Die Lesekopie darf nicht im Regal liegen (und das Regal nicht in ihr)."));
    }
    if !usable(out) {
        return Err(io::Error::other(format!(
            "Im Ordner {} liegen schon andere Dateien. Bitte einen leeren Ordner wählen.",
            out.display()
        )));
    }
    fs::create_dir_all(out)?;
    fs::write(out.join(MARKER), b"Von Folio angelegt: eine Lesekopie, die Folio bei jedem Export ersetzt.\n")?;

    let mut made: HashSet<PathBuf> = HashSet::new();
    made.insert(PathBuf::from(MARKER));
    let mut search = Vec::new();
    let mut shelf_list: Vec<(Option<String>, String, String, usize)> = Vec::new();
    let mut pages = 0;

    let summaries = scan_shelf(root).map_err(|e| io::Error::other(e.to_string()))?;
    for summary in &summaries {
        let dir = root.join(&summary.id);
        if crate::backup::kept_out(&dir) {
            continue;
        }
        let Ok(book) = load_book(root, &summary.id) else { continue };
        let titles: std::collections::HashMap<&str, &str> =
            book.chapters.iter().flat_map(|c| &c.pages).map(|p| (p.id.as_str(), p.title.as_str())).collect();
        let chapter_of: std::collections::HashMap<&str, &str> = book
            .chapters
            .iter()
            .flat_map(|c| c.pages.iter().map(move |p| (p.id.as_str(), c.title.as_str())))
            .collect();
        let order: Vec<&str> = book.chapters.iter().flat_map(|c| &c.pages).map(|p| p.id.as_str()).collect();
        let mut count = 0;

        for file in files_of(&dir) {
            let rel = format!("{}/{}", summary.id, file.to_string_lossy().replace('\\', "/"));
            let src = dir.join(&file);
            let is_md = rel.to_ascii_lowercase().ends_with(".md");
            if !is_md {
                copy_if_changed(&src, &out.join(&rel))?;
                made.insert(PathBuf::from(&rel));
                continue;
            }
            let Ok(md) = fs::read_to_string(&src) else { continue };
            let target = html_name(&rel);
            let page_title = titles.get(rel.as_str()).copied().unwrap_or_else(|| {
                let name = rel.rsplit('/').next().unwrap_or(&rel);
                name.strip_suffix(".md").unwrap_or(name)
            });
            let (body, text) = render(&md);
            let up = up(&target);
            let at = order.iter().position(|id| *id == rel);
            let nav = |i: Option<usize>, label: &str, class: &str| -> String {
                i.and_then(|i| order.get(i))
                    .map(|id| {
                        format!(
                            "<a class=\"{class}\" href=\"{up}{}\">{label} {}</a>",
                            href(&html_name(id)),
                            esc(titles.get(id).copied().unwrap_or(id))
                        )
                    })
                    .unwrap_or_default()
            };
            let prev = nav(at.and_then(|i| i.checked_sub(1)), "←", "prev");
            let next = nav(at.map(|i| i + 1), "", "next");
            let html = format!(
                "{}<body>\n<nav class=\"side\">\n<a class=\"home\" href=\"{up}index.html\">← Alle Bücher und Suche</a>\n<h2><a href=\"{up}{}\">{}</a></h2>\n{}</nav>\n<main>\n<p class=\"crumbs\">{} › {}</p>\n<h1 class=\"page-title\">{}</h1>\n{}{}<nav class=\"turn\">{prev}{next}</nav>\n{}</main>\n</body>\n</html>\n",
                head(&format!("{page_title} – {}", summary.title), &up),
                href(&format!("{}/index.html", summary.id)),
                esc(&summary.title),
                toc(&book, &target, Some(&rel)),
                esc(&summary.title),
                esc(chapter_of.get(rel.as_str()).copied().unwrap_or("")),
                esc(page_title),
                fields_table(&md),
                body,
                footer(stamp),
            );
            write_if_changed(&out.join(&target), html.as_bytes())?;
            made.insert(PathBuf::from(&target));
            search.push(SearchEntry { t: page_title.to_string(), b: summary.title.clone(), u: href(&target), x: text });
            count += 1;
        }

        // The book's own page: its table of contents.
        let index = format!("{}/index.html", summary.id);
        let up_b = up(&index);
        let first = order.first().map(|id| format!("<p><a class=\"start\" href=\"{up_b}{}\">Lesen beginnen →</a></p>\n", href(&html_name(id)))).unwrap_or_default();
        let html = format!(
            "{}<body>\n<main class=\"wide\">\n<p class=\"crumbs\"><a href=\"{up_b}index.html\">← Alle Bücher und Suche</a></p>\n<h1>{}</h1>\n{}{}{}{}</main>\n</body>\n</html>\n",
            head(&summary.title, &up_b),
            esc(&summary.title),
            summary.subtitle.as_deref().map(|s| format!("<p class=\"subtitle\">{}</p>\n", esc(s))).unwrap_or_default(),
            first,
            toc(&book, &index, None),
            footer(stamp),
        );
        write_if_changed(&out.join(&index), html.as_bytes())?;
        made.insert(PathBuf::from(&index));
        shelf_list.push((summary.regal.clone(), summary.title.clone(), summary.id.clone(), count));
        pages += count;
    }

    // The start page: the books by Regal, and the search.
    let mut regale: Vec<Option<String>> = shelf_list.iter().map(|(r, ..)| r.clone()).collect();
    regale.sort();
    regale.dedup();
    let mut books_html = String::new();
    for regal in &regale {
        if regale.len() > 1 || regal.is_some() {
            books_html.push_str(&format!("<h2>{}</h2>\n", esc(regal.as_deref().unwrap_or("Ohne Regal"))));
        }
        books_html.push_str("<ul class=\"books\">\n");
        for (_, title, id, count) in shelf_list.iter().filter(|(r, ..)| r == regal) {
            books_html.push_str(&format!(
                "<li><a href=\"{}\">{}</a> <small>{} {}</small></li>\n",
                href(&format!("{id}/index.html")),
                esc(title),
                count,
                if *count == 1 { "Seite" } else { "Seiten" }
            ));
        }
        books_html.push_str("</ul>\n");
    }
    let index = format!(
        "{}<body>\n<main class=\"wide\">\n<h1>{}</h1>\n<p class=\"subtitle\">Lesekopie aus Folio, Stand {}. Sie braucht kein Folio und kein Netzwerk: nur einen Browser.</p>\n<input id=\"q\" type=\"search\" placeholder=\"In allen Seiten suchen …\" autofocus aria-label=\"Suchen\">\n<ol id=\"hits\" class=\"hits\"></ol>\n<div id=\"books\">\n{}</div>\n{}</main>\n<script src=\"suche.js\"></script>\n<script>\n{}</script>\n</body>\n</html>\n",
        head(&format!("{title} – Folio Lesekopie"), ""),
        esc(title),
        esc(stamp),
        books_html,
        footer(stamp),
        SEARCH_JS,
    );
    write_if_changed(&out.join("index.html"), index.as_bytes())?;
    write_if_changed(&out.join("folio.css"), CSS.as_bytes())?;
    let data = serde_json::to_string(&search).map_err(io::Error::other)?;
    // `</script>` in a page's text must not end anything: the JSON is a plain script file anyway.
    write_if_changed(&out.join("suche.js"), format!("window.FOLIO_SUCHE = {data};\n").as_bytes())?;
    for f in ["index.html", "folio.css", "suche.js"] {
        made.insert(PathBuf::from(f));
    }

    remove_stale(out, &made);
    Ok(Made { books: shelf_list.len(), pages, index: out.join("index.html").to_string_lossy().into_owned() })
}

/// Removes what an earlier export wrote and this one did not (deleted pages and books).
fn remove_stale(out: &Path, made: &HashSet<PathBuf>) {
    let mut dirs = Vec::new();
    let mut stack = vec![out.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in fs::read_dir(&d).into_iter().flatten().flatten() {
            let path = e.path();
            let Ok(rel) = path.strip_prefix(out) else { continue };
            match e.file_type() {
                Ok(t) if t.is_dir() => {
                    dirs.push(path.clone());
                    stack.push(path);
                }
                Ok(_) if !made.contains(rel) => {
                    let _ = fs::remove_file(&path);
                }
                _ => {}
            }
        }
    }
    // Deepest first: a folder left empty goes too.
    dirs.sort_by_key(|d| std::cmp::Reverse(d.components().count()));
    for d in dirs {
        let _ = fs::remove_dir(&d);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, rel: &str, bytes: &[u8]) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, bytes).unwrap();
    }

    #[test]
    fn links_to_pages_go_to_their_html() {
        assert_eq!(page_link("../02%20Netz/01%20VPN.md").as_deref(), Some("../02%20Netz/01%20VPN.html"));
        assert_eq!(page_link("01 VPN.MD#einwahl").as_deref(), Some("01 VPN.html#einwahl"));
        assert_eq!(page_link("https://example.org/a.md"), None);
        assert_eq!(page_link("../dateien/plan.pdf"), None);
        assert_eq!(html_name("B/01 K/01 S.md"), "B/01 K/01 S.html");
        assert_eq!(href("B/01 K/S #1?.html"), "B/01%20K/S%20%231%3F.html");
    }

    #[test]
    fn renders_markdown_safely() {
        let (html, text) = render("---\nart: runbook\n---\n# VPN\n\n> [!WARNING]\n> Nicht neu starten\n\n- [x] erledigt\n\n<script>alert(1)</script>\n\n[Netz](../01%20Netz/01%20Plan.md)\n");
        assert!(html.contains("<h1>VPN</h1>"));
        assert!(html.contains("markdown-alert-warning"));
        assert!(html.contains("checkbox"));
        assert!(!html.contains("<script>"));
        assert!(html.contains("&lt;script&gt;"));
        assert!(html.contains("href=\"../01%20Netz/01%20Plan.html\""));
        assert!(!html.contains("art: runbook"));
        assert!(text.contains("VPN") && text.contains("Nicht neu starten"));
    }

    #[test]
    fn exports_books_with_their_files_and_cleans_up_later() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("Regal");
        let out = tmp.path().join("Kopie");
        write(&root, "IT-Handbuch/buch.json", br#"{"titel":"IT-Handbuch"}"#);
        write(&root, "IT-Handbuch/01 Netz/01 VPN.md", b"# VPN\n\n![Plan](../bilder/plan.png)\n\nSiehe [WLAN](02%20WLAN.md)\n");
        write(&root, "IT-Handbuch/01 Netz/02 WLAN.md", b"---\nverantwortlich: Chris\n---\n# WLAN\nKennung **Firma**\n");
        write(&root, "IT-Handbuch/01 Netz/03 Netzplan.pdf", b"%PDF-1.4");
        write(&root, "IT-Handbuch/bilder/plan.png", b"png");
        write(&root, "Hefte/buch.json", br#"{"titel":"Hefte","sicherung":false}"#);
        write(&root, "Hefte/01 2026/01 ct.md", b"# ct\n");

        let made = export(&root, &out, "Meine Bücher", "10.12.2026 16:00").unwrap();
        assert_eq!((made.books, made.pages), (1, 2));
        let vpn = fs::read_to_string(out.join("IT-Handbuch/01 Netz/01 VPN.html")).unwrap();
        assert!(vpn.contains("href=\"02%20WLAN.html\""));
        assert!(vpn.contains("../../folio.css"));
        assert!(vpn.contains("class=\"here\""));
        assert!(vpn.contains("class=\"next\""));
        assert!(out.join("IT-Handbuch/bilder/plan.png").is_file());
        assert!(out.join("IT-Handbuch/01 Netz/03 Netzplan.pdf").is_file());
        assert!(fs::read_to_string(out.join("IT-Handbuch/01 Netz/02 WLAN.html")).unwrap().contains("<th>verantwortlich</th><td>Chris</td>"));
        assert!(!out.join("Hefte").exists());
        assert!(!out.join("IT-Handbuch/buch.json").exists());
        let search = fs::read_to_string(out.join("suche.js")).unwrap();
        assert!(search.contains("Kennung Firma"));
        assert!(fs::read_to_string(out.join("index.html")).unwrap().contains("IT-Handbuch/index.html"));

        // A deleted page leaves the copy with the next export; an empty chapter folder too.
        fs::remove_file(root.join("IT-Handbuch/01 Netz/02 WLAN.md")).unwrap();
        fs::remove_file(root.join("IT-Handbuch/bilder/plan.png")).unwrap();
        export(&root, &out, "Meine Bücher", "11.12.2026 16:00").unwrap();
        assert!(!out.join("IT-Handbuch/01 Netz/02 WLAN.html").exists());
        assert!(!out.join("IT-Handbuch/bilder").exists());
        assert!(out.join("IT-Handbuch/01 Netz/01 VPN.html").is_file());
    }

    #[test]
    fn never_writes_into_a_foreign_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("Regal");
        fs::create_dir_all(&root).unwrap();
        let out = tmp.path().join("Dokumente");
        write(&out, "wichtig.txt", b"x");
        assert!(export(&root, &out, "T", "s").is_err());
        assert!(out.join("wichtig.txt").is_file());
        assert!(export(&root, &root.join("Kopie"), "T", "s").is_err());
    }
}
