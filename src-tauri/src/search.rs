//! In-memory full-text search over page titles and bodies.
//!
//! Matching is done on a "folded" form of the text (every char lowercased
//! one-to-one, so char offsets stay aligned with the original text).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::shelf::fsutil::{atomic_write, resolve};
use crate::shelf::{Book, PageKind, Result, ShelfError, scan};

const SNIPPET_LEN: usize = 160;
const SNIPPET_LEAD: usize = 40;
const CACHE_DIR: &str = ".buchapp/pdftext";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub page_id: String,
    pub book_id: String,
    pub book_title: String,
    pub chapter_title: String,
    pub page_title: String,
    pub snippet: String,
    /// Char offsets (start, end) into `snippet`.
    pub ranges: Vec<(usize, usize)>,
}

struct Entry {
    page_id: String,
    book_id: String,
    book_title: String,
    chapter_title: String,
    page_title: String,
    /// Plain body text (markdown syntax stripped, lines joined by spaces).
    body: String,
    page_title_f: String,
    book_title_f: String,
    chapter_title_f: String,
    body_f: String,
}

#[derive(Default)]
pub struct SearchIndex {
    entries: Vec<Entry>,
}

impl SearchIndex {
    /// Reads the whole shelf from disk.
    pub fn rebuild(&mut self, root: &Path) -> Result<()> {
        let mut entries = Vec::new();
        for summary in scan::scan_shelf(root)? {
            if let Ok(book) = scan::load_book(root, &summary.id) {
                entries.extend(book_entries(root, &book, None));
            }
        }
        self.entries = entries;
        Ok(())
    }

    /// Each id is a prefix (book, chapter or page): drops everything at or
    /// below it, then re-reads whatever still exists on disk.
    pub fn update(&mut self, root: &Path, ids: &[String]) {
        for id in ids {
            let below = format!("{id}/");
            self.entries
                .retain(|e| e.page_id != *id && !e.page_id.starts_with(&below));
            let book_id = id.split('/').next().unwrap_or(id);
            if let Ok(book) = scan::load_book(root, book_id) {
                self.entries.extend(book_entries(root, &book, Some(id)));
            }
        }
    }

    pub fn query(&self, q: &str, limit: usize) -> Vec<SearchHit> {
        let folded = fold(q);
        // Only words count: punctuation and quotes typed with a sentence
        // ("Ton.", „laut“) must not have to match the page's punctuation.
        let terms: Vec<&str> = folded
            .split(|c: char| !c.is_alphanumeric())
            .filter(|t| !t.is_empty())
            .collect();
        if terms.is_empty() {
            return Vec::new();
        }
        let term_chars: Vec<Vec<char>> = terms.iter().map(|t| t.chars().collect()).collect();
        // Pages containing the words as one run (the typed sentence) come first.
        let mut scored: Vec<((bool, u8, usize), &Entry)> = self
            .entries
            .iter()
            .filter_map(|e| {
                let (tier, count) = score(e, &terms)?;
                let phrase = terms.len() > 1
                    && phrase_at(&e.body_f.chars().collect::<Vec<_>>(), &term_chars).is_some();
                Some(((phrase, tier, count), e))
            })
            .collect();
        scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.page_id.cmp(&b.1.page_id)));
        scored
            .into_iter()
            .take(limit)
            .map(|(_, e)| hit(e, &terms))
            .collect()
    }
}

/// `(tier, hit count)` when every term occurs somewhere in the entry.
fn score(e: &Entry, terms: &[&str]) -> Option<(u8, usize)> {
    let mut count = 0;
    let (mut in_page_title, mut in_book_title) = (false, false);
    for term in terms {
        let counts = [
            e.page_title_f.matches(term).count(),
            e.book_title_f.matches(term).count(),
            e.chapter_title_f.matches(term).count(),
            e.body_f.matches(term).count(),
        ];
        let total: usize = counts.iter().sum();
        if total == 0 {
            return None;
        }
        in_page_title |= counts[0] > 0;
        in_book_title |= counts[1] > 0;
        count += total;
    }
    let tier = if in_page_title {
        2
    } else {
        u8::from(in_book_title)
    };
    Some((tier, count))
}

fn hit(e: &Entry, terms: &[&str]) -> SearchHit {
    let body: Vec<char> = e.body.chars().collect();
    let folded: Vec<char> = e.body_f.chars().collect();
    let term_chars: Vec<Vec<char>> = terms.iter().map(|t| t.chars().collect()).collect();

    // Show the typed sentence if the page has it, otherwise the first word found.
    let first = phrase_at(&folded, &term_chars).or_else(|| {
        term_chars
            .iter()
            .filter_map(|t| find_from(&folded, t, 0))
            .min()
    });
    let start = first.map_or(0, |p| p.saturating_sub(SNIPPET_LEAD));
    let end = (start + SNIPPET_LEN).min(body.len());

    let window = &folded[start..end];
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for t in &term_chars {
        let mut from = 0;
        while let Some(p) = find_from(window, t, from) {
            ranges.push((p, p + t.len()));
            from = p + t.len();
        }
    }
    ranges.sort_unstable();
    // Repeated or nested words must not mark the same text twice.
    let mut merged: Vec<(usize, usize)> = Vec::new();
    for (a, b) in ranges {
        match merged.last_mut() {
            Some(last) if a <= last.1 => last.1 = last.1.max(b),
            _ => merged.push((a, b)),
        }
    }
    let ranges = merged;

    SearchHit {
        page_id: e.page_id.clone(),
        book_id: e.book_id.clone(),
        book_title: e.book_title.clone(),
        chapter_title: e.chapter_title.clone(),
        page_title: e.page_title.clone(),
        snippet: body[start..end].iter().collect(),
        ranges,
    }
}

/// Char offset where `terms` occur as consecutive words of `folded`, with only
/// punctuation or spaces between them (the first may end a word, the last may
/// start one). `None` for fewer than two terms.
fn phrase_at(folded: &[char], terms: &[Vec<char>]) -> Option<usize> {
    let n = terms.len();
    if n < 2 {
        return None;
    }
    let mut words: Vec<(usize, usize)> = Vec::new();
    let mut i = 0;
    while i < folded.len() {
        if folded[i].is_alphanumeric() {
            let s = i;
            while i < folded.len() && folded[i].is_alphanumeric() {
                i += 1;
            }
            words.push((s, i));
        } else {
            i += 1;
        }
    }
    if words.len() < n {
        return None;
    }
    (0..=words.len() - n).find_map(|w| {
        let fits = terms.iter().enumerate().all(|(j, t)| {
            let (a, b) = words[w + j];
            let word = &folded[a..b];
            if j == 0 {
                word.ends_with(t)
            } else if j == n - 1 {
                word.starts_with(t)
            } else {
                word == t.as_slice()
            }
        });
        fits.then(|| {
            let (a, b) = words[w];
            b - terms[0].len().min(b - a)
        })
    })
}

fn find_from(hay: &[char], needle: &[char], from: usize) -> Option<usize> {
    if needle.is_empty() || hay.len() < needle.len() {
        return None;
    }
    (from..=hay.len() - needle.len()).find(|&i| hay[i..i + needle.len()] == *needle)
}

/// Lowercases char by char, so the result has the same char count.
fn fold(s: &str) -> String {
    s.chars()
        .map(|c| c.to_lowercase().next().unwrap_or(c))
        .collect()
}

/// Entries for the pages of `book`; `only` restricts them to an id prefix.
fn book_entries(root: &Path, book: &Book, only: Option<&String>) -> Vec<Entry> {
    let mut out = Vec::new();
    for chapter in &book.chapters {
        for page in &chapter.pages {
            if let Some(prefix) = only {
                if page.id != *prefix && !page.id.starts_with(&format!("{prefix}/")) {
                    continue;
                }
            }
            let body = match page.kind {
                PageKind::Markdown => resolve(root, &page.id)
                    .ok()
                    .and_then(|p| fs::read_to_string(p).ok())
                    .map(|s| strip_markdown(&s)),
                PageKind::Pdf => read_pdf_text(root, &page.id),
            }
            .unwrap_or_default();
            let title = &book.summary.title;
            out.push(Entry {
                page_id: page.id.clone(),
                book_id: book.summary.id.clone(),
                book_title: title.clone(),
                chapter_title: chapter.title.clone(),
                page_title: page.title.clone(),
                page_title_f: fold(&page.title),
                book_title_f: fold(title),
                chapter_title_f: fold(&chapter.title),
                body_f: fold(&body),
                body,
            });
        }
    }
    out
}

/// Plain text of markdown: block and inline syntax removed, lines joined by spaces.
fn strip_markdown(src: &str) -> String {
    let lines: Vec<String> = src
        .lines()
        .map(strip_line)
        .filter(|l| !l.trim().is_empty())
        .collect();
    lines.join(" ")
}

fn strip_line(line: &str) -> String {
    let mut l = line.trim_start();
    l = l.trim_start_matches('#').trim_start();
    while let Some(rest) = l.strip_prefix('>') {
        l = rest.trim_start();
    }
    if let Some(rest) = ["- ", "* ", "+ "].iter().find_map(|m| l.strip_prefix(m)) {
        l = rest;
    } else {
        let digits = l.chars().take_while(char::is_ascii_digit).count();
        if digits > 0 {
            if let Some(rest) = l[digits..].strip_prefix(". ") {
                l = rest;
            }
        }
    }
    if let Some(rest) = ["[ ] ", "[x] ", "[X] "]
        .iter()
        .find_map(|m| l.strip_prefix(m))
    {
        l = rest;
    }
    strip_links(l)
        .replace("~~", "")
        .replace("</u>", "")
        .replace("<u>", "")
        .chars()
        .filter(|c| !matches!(c, '*' | '_' | '`'))
        .collect()
}

/// `![alt](target)` -> alt, `[text](target)` -> text.
fn strip_links(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        let open = if chars[i] == '!' && chars.get(i + 1) == Some(&'[') {
            i + 1
        } else {
            i
        };
        if chars[open] == '[' {
            if let Some(close) = chars[open..]
                .iter()
                .position(|&c| c == ']')
                .map(|p| p + open)
            {
                if chars.get(close + 1) == Some(&'(') {
                    if let Some(end) = chars[close + 2..]
                        .iter()
                        .position(|&c| c == ')')
                        .map(|p| p + close + 2)
                    {
                        out.extend(&chars[open + 1..close]);
                        i = end + 1;
                        continue;
                    }
                }
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

// ---- PDF text cache -------------------------------------------------------

fn fnv1a(s: &str) -> u64 {
    s.bytes().fold(0xcbf29ce484222325, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x100000001b3)
    })
}

fn cache_path(root: &Path, page_id: &str) -> PathBuf {
    root.join(CACHE_DIR)
        .join(format!("{:016x}.txt", fnv1a(page_id)))
}

fn mtime_millis(path: &Path) -> Option<u128> {
    let modified = fs::metadata(path).ok()?.modified().ok()?;
    Some(modified.duration_since(UNIX_EPOCH).ok()?.as_millis())
}

/// Cached text of a PDF page, unless missing or recorded for another mtime.
fn read_pdf_text(root: &Path, page_id: &str) -> Option<String> {
    let current = mtime_millis(&resolve(root, page_id).ok()?)?;
    let cached = fs::read_to_string(cache_path(root, page_id)).ok()?;
    let (first, text) = cached.split_once('\n')?;
    (first.trim().parse::<u128>().ok()? == current).then(|| text.to_string())
}

/// Stores extracted PDF text; the first line records the PDF's mtime (ms).
pub fn store_pdf_text(root: &Path, page_id: &str, text: &str) -> Result<()> {
    let pdf = resolve(root, page_id)?;
    let is_pdf = pdf
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    if !is_pdf || !pdf.is_file() {
        return Err(ShelfError::NotFound(page_id.to_string()));
    }
    let mtime = mtime_millis(&pdf).ok_or_else(|| ShelfError::NotFound(page_id.to_string()))?;
    let path = cache_path(root, page_id);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    atomic_write(&path, format!("{mtime}\n{text}").as_bytes())
}

/// PDF pages without a valid text cache.
pub fn pdfs_missing_text(root: &Path) -> Vec<String> {
    let Ok(books) = scan::scan_shelf(root) else {
        return Vec::new();
    };
    books
        .iter()
        .filter_map(|b| scan::load_book(root, &b.id).ok())
        .flat_map(|b| b.chapters)
        .flat_map(|c| c.pages)
        .filter(|p| p.kind == PageKind::Pdf && read_pdf_text(root, &p.id).is_none())
        .map(|p| p.id)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};
    use tempfile::TempDir;

    fn put(root: &Path, rel: &str, content: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, content).unwrap();
    }

    fn index(root: &Path) -> SearchIndex {
        let mut idx = SearchIndex::default();
        idx.rebuild(root).unwrap();
        idx
    }

    fn ids(hits: &[SearchHit]) -> Vec<&str> {
        hits.iter().map(|h| h.page_id.as_str()).collect()
    }

    #[test]
    fn finds_umlauts_case_insensitive() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 Maße.md", "Größe der Ärmel");
        let idx = index(tmp.path());
        for q in ["größe", "GRÖßE", "ärmel", "ÄRMEL"] {
            assert_eq!(idx.query(q, 50).len(), 1, "query {q}");
        }
        assert!(idx.query("grosse", 50).is_empty());
    }

    #[test]
    fn and_semantics() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 a.md", "rust install guide");
        put(tmp.path(), "B/01 K/02 b.md", "rust only");
        put(tmp.path(), "B/01 K/03 c.md", "install only");
        let hits = index(tmp.path()).query("rust install", 50);
        assert_eq!(ids(&hits), ["B/01 K/01 a.md"]);
    }

    #[test]
    fn sentence_with_punctuation_finds_page() {
        let tmp = TempDir::new().unwrap();
        put(
            tmp.path(),
            "B/01 K/01 a.md",
            "Rechtlich ist jedes Tattoo eine Körperverletzung, die nur durch\nEinwilligung erlaubt ist. Der Kiosk sagt „Fein schlägt laut“.",
        );
        let idx = index(tmp.path());
        for q in [
            "Rechtlich ist jedes Tattoo eine Körperverletzung.",
            "Einwilligung erlaubt ist!",
            "\"Fein schlägt laut\"",
            "Kiosk: Fein, schlägt laut?",
        ] {
            assert_eq!(ids(&idx.query(q, 50)), ["B/01 K/01 a.md"], "query {q}");
        }
        let hits = idx.query("Körperverletzung.", 50);
        let chars: Vec<char> = hits[0].snippet.chars().collect();
        let (a, b) = hits[0].ranges[0];
        assert_eq!(chars[a..b].iter().collect::<String>(), "Körperverletzung");
        assert!(idx.query("?!. „“", 50).is_empty());
    }

    #[test]
    fn snippet_shows_the_sentence() {
        let tmp = TempDir::new().unwrap();
        let body = format!(
            "Damit du sie in Word findest. {} Wenn sie gleich bleiben, ermüden sie. Danach mehr.",
            "Fülltext ohne Treffer. ".repeat(30)
        );
        put(tmp.path(), "B/01 K/01 a.md", &body);
        let hits = index(tmp.path()).query("Wenn sie gleich bleiben, ermüden sie", 50);
        let h = &hits[0];
        assert!(h.snippet.contains("Wenn sie gleich bleiben, ermüden sie"), "{}", h.snippet);
        let chars: Vec<char> = h.snippet.chars().collect();
        let marked: Vec<String> = h
            .ranges
            .iter()
            .map(|&(a, b)| chars[a..b].iter().collect())
            .collect();
        assert!(marked.contains(&"ermüden".to_string()), "{marked:?}");
    }

    #[test]
    fn page_with_the_sentence_ranks_first() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 a.md", "gleich und bleiben sie ermüden wenn sie wenn wenn");
        put(tmp.path(), "B/01 K/02 b.md", "Wenn sie gleich bleiben, ermüden sie.");
        let hits = index(tmp.path()).query("wenn sie gleich bleiben ermüden sie", 50);
        assert_eq!(ids(&hits), ["B/01 K/02 b.md", "B/01 K/01 a.md"]);
    }

    #[test]
    fn title_ranks_first() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 body.md", "wasm wasm wasm wasm");
        put(tmp.path(), "B/01 K/02 Wasm.md", "nothing");
        put(tmp.path(), "Wasm Book/01 K/01 x.md", "text");
        let hits = index(tmp.path()).query("wasm", 50);
        assert_eq!(
            ids(&hits),
            [
                "B/01 K/02 Wasm.md",
                "Wasm Book/01 K/01 x.md",
                "B/01 K/01 body.md"
            ]
        );
        assert_eq!(index(tmp.path()).query("wasm", 1).len(), 1);
    }

    #[test]
    fn pdf_text_searchable() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 doc.pdf", "%PDF-1.4");
        let id = "B/01 K/01 doc.pdf";
        assert_eq!(pdfs_missing_text(tmp.path()), [id]);
        assert!(index(tmp.path()).query("zebra", 50).is_empty());
        store_pdf_text(tmp.path(), id, "A zebra crossing").unwrap();
        assert!(pdfs_missing_text(tmp.path()).is_empty());
        let hits = index(tmp.path()).query("zebra", 50);
        assert_eq!(ids(&hits), [id]);
        assert!(hits[0].snippet.contains("zebra"));
        assert_eq!(index(tmp.path()).query("doc", 50).len(), 1);
    }

    #[test]
    fn stale_pdf_text_reported() {
        let tmp = TempDir::new().unwrap();
        let id = "B/01 K/01 doc.pdf";
        put(tmp.path(), id, "%PDF-1.4");
        store_pdf_text(tmp.path(), id, "zebra").unwrap();
        assert!(pdfs_missing_text(tmp.path()).is_empty());
        let f = fs::File::options()
            .write(true)
            .open(tmp.path().join(id))
            .unwrap();
        f.set_modified(SystemTime::now() + Duration::from_secs(3600))
            .unwrap();
        drop(f);
        assert_eq!(pdfs_missing_text(tmp.path()), [id]);
        assert!(index(tmp.path()).query("zebra", 50).is_empty());
    }

    #[test]
    fn snippet_on_char_boundary() {
        let tmp = TempDir::new().unwrap();
        let text = format!(
            "{}Ünïcödé 日本語 needle{}",
            "äöü日本".repeat(60),
            "ßé€".repeat(60)
        );
        put(tmp.path(), "B/01 K/01 u.md", &text);
        let hits = index(tmp.path()).query("needle", 50);
        let h = &hits[0];
        assert!(h.snippet.chars().count() <= 170);
        let chars: Vec<char> = h.snippet.chars().collect();
        let (a, b) = h.ranges[0];
        assert_eq!(chars[a..b].iter().collect::<String>(), "needle");
    }

    #[test]
    fn markdown_syntax_not_in_snippet() {
        let tmp = TempDir::new().unwrap();
        put(
            tmp.path(),
            "B/01 K/01 m.md",
            "# Kopf\n\n- [x] **fett** und _kursiv_ `code` <u>unter</u>\n\n![Alt Text](../bilder/a.png) [Link Text](http://x.y/z)\n",
        );
        let hits = index(tmp.path()).query("kursiv", 50);
        let s = &hits[0].snippet;
        assert_eq!(s, "Kopf fett und kursiv code unter Alt Text Link Text");
        assert!(index(tmp.path()).query("bilder", 50).is_empty());
        assert!(index(tmp.path()).query("http", 50).is_empty());
    }

    #[test]
    fn update_drops_and_readds_by_prefix() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 a.md", "alpha");
        put(tmp.path(), "B/01 K/02 b.md", "alpha");
        let mut idx = index(tmp.path());
        fs::remove_file(tmp.path().join("B/01 K/01 a.md")).unwrap();
        put(tmp.path(), "B/01 K/02 b.md", "beta");
        put(tmp.path(), "B/01 K/notes.txt", "alpha");
        idx.update(tmp.path(), &["B/01 K".to_string()]);
        assert!(idx.query("alpha", 50).is_empty());
        assert_eq!(idx.query("beta", 50).len(), 1);
        fs::remove_dir_all(tmp.path().join("B")).unwrap();
        idx.update(tmp.path(), &["B".to_string()]);
        assert!(idx.query("beta", 50).is_empty());
    }
}
