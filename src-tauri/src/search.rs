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
    /// Every word was found as typed (false: some only similar, or missing).
    pub exact: bool,
    /// The query's words as found on the page, in query order: as typed, or the
    /// similar word that stands for it; words not found are left out.
    pub words: Vec<String>,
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
    /// Distinct folded words of titles and body (for typo-tolerant matching).
    vocab: Vec<Vec<char>>,
    /// Schlagwörter (`#vpn`) of a Markdown page, lower case.
    tags: Vec<String>,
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
            // A whole Regal (renamed in the Explorer): every book in it.
            let books = match crate::shelf::regal::book_of(root, id) {
                Some(b) => vec![b],
                None => crate::shelf::regal::book_dirs(root)
                    .into_iter()
                    .map(|(b, _)| b)
                    .filter(|b| b.starts_with(&below))
                    .collect(),
            };
            for book_id in books {
                if let Ok(book) = scan::load_book(root, &book_id) {
                    self.entries.extend(book_entries(root, &book, Some(id)));
                }
            }
        }
    }

    pub fn query(&self, q: &str, limit: usize) -> Vec<SearchHit> {
        // `#vpn`: the pages with this Schlagwort, by book and title.
        if let Some(tag) = crate::tags::normalize(q) {
            return self.tagged(&tag, limit);
        }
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
        let mut scored: Vec<(Rank, &Entry)> = self
            .entries
            .iter()
            .filter_map(|e| rank(e, &terms, &term_chars).map(|r| (r, e)))
            .collect();
        scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.page_id.cmp(&b.1.page_id)));
        scored
            .into_iter()
            .take(limit)
            .map(|(r, e)| hit(e, &terms, &term_chars, r.all_exact))
            .collect()
    }
}

impl SearchIndex {
    /// Every Schlagwort of the shelf and on how many pages it stands, most used first.
    pub fn tags(&self) -> Vec<TagCount> {
        let mut counts: std::collections::BTreeMap<&str, usize> = std::collections::BTreeMap::new();
        for e in &self.entries {
            for t in &e.tags {
                *counts.entry(t).or_default() += 1;
            }
        }
        let mut out: Vec<TagCount> = counts.into_iter().map(|(tag, pages)| TagCount { tag: tag.to_string(), pages }).collect();
        out.sort_by(|a, b| b.pages.cmp(&a.pages).then_with(|| a.tag.cmp(&b.tag)));
        out
    }

    fn tagged(&self, tag: &str, limit: usize) -> Vec<SearchHit> {
        let mut found: Vec<&Entry> = self.entries.iter().filter(|e| e.tags.iter().any(|t| t == tag)).collect();
        found.sort_by(|a, b| a.book_title.cmp(&b.book_title).then_with(|| a.page_id.cmp(&b.page_id)));
        let needle = format!("#{tag}");
        let terms = [needle.as_str()];
        let term_chars: Vec<Vec<char>> = vec![needle.chars().collect()];
        found.into_iter().take(limit).map(|e| hit(e, &terms, &term_chars, true)).collect()
    }
}

/// A Schlagwort and on how many pages it stands.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct TagCount {
    pub tag: String,
    pub pages: usize,
}

/// Sort key of a hit, best first (field order matters).
#[derive(PartialEq, Eq, PartialOrd, Ord)]
struct Rank {
    /// Every word found as typed: these come before the merely similar hits.
    all_exact: bool,
    /// The words as one run (the typed sentence).
    phrase: bool,
    /// Most different words found close together (a sentence with a wrong word).
    cluster: usize,
    /// Words found (as typed or similar).
    matched: usize,
    /// Words found as typed.
    exact: usize,
    /// 2: in the page title, 1: in the book title, 0: elsewhere.
    tier: u8,
    count: usize,
}

/// How many of `n` words must be found: all of one or two, about 60% of a sentence.
fn needed(n: usize) -> usize {
    if n <= 2 { n } else { (3 * n).div_ceil(5) }
}

/// Typos allowed in a word: none in short words (they would match too much).
fn max_typos(len: usize) -> usize {
    match len {
        0..=3 => 0,
        4..=7 => 1,
        _ => 2,
    }
}

/// Whether the edit distance of `a` and `b` is at most `max` (stops early).
fn within(a: &[char], b: &[char], max: usize) -> bool {
    if a.len().abs_diff(b.len()) > max {
        return false;
    }
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut cur = vec![i; b.len() + 1];
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            cur[j] = (prev[j] + 1).min(cur[j - 1] + 1).min(prev[j - 1] + cost);
        }
        if cur.iter().min().is_some_and(|&m| m > max) {
            return false;
        }
        prev = cur;
    }
    prev[b.len()] <= max
}

/// Words of the entry close to `term` (a typo or another word form).
fn similar<'a>(e: &'a Entry, term: &[char]) -> Vec<&'a [char]> {
    let max = max_typos(term.len());
    if max == 0 {
        return Vec::new();
    }
    e.vocab
        .iter()
        .filter(|w| within(w, term, max))
        .map(Vec::as_slice)
        .collect()
}

/// For each query word, what stands for it on the page: the word itself if it
/// occurs (as typed), else the similar words; empty when it is missing.
/// The flag says whether it was found as typed.
fn needles(e: &Entry, terms: &[&str], term_chars: &[Vec<char>]) -> Vec<(bool, Vec<Vec<char>>)> {
    terms
        .iter()
        .zip(term_chars)
        .map(|(term, chars)| {
            let in_text = [&e.page_title_f, &e.book_title_f, &e.chapter_title_f, &e.body_f]
                .iter()
                .any(|t| t.contains(term));
            if in_text {
                (true, vec![chars.clone()])
            } else {
                (false, similar(e, chars).into_iter().map(<[char]>::to_vec).collect())
            }
        })
        .collect()
}

fn rank(e: &Entry, terms: &[&str], term_chars: &[Vec<char>]) -> Option<Rank> {
    let found = needles(e, terms, term_chars);
    let matched = found.iter().filter(|(_, n)| !n.is_empty()).count();
    if matched < needed(terms.len()) {
        return None;
    }
    let exact = found.iter().filter(|(x, _)| *x).count();
    let (mut count, mut in_page_title, mut in_book_title) = (0, false, false);
    for (term, (is_exact, n)) in terms.iter().zip(&found) {
        if *is_exact {
            let counts = [
                e.page_title_f.matches(term).count(),
                e.book_title_f.matches(term).count(),
                e.chapter_title_f.matches(term).count(),
                e.body_f.matches(term).count(),
            ];
            count += counts.iter().sum::<usize>();
            in_page_title |= counts[0] > 0;
            in_book_title |= counts[1] > 0;
        } else if !n.is_empty() {
            count += 1;
        }
    }
    let (phrase, cluster) = if terms.len() > 1 {
        let folded: Vec<char> = e.body_f.chars().collect();
        let phrase = phrase_at(&folded, term_chars).is_some();
        let cluster = if phrase { terms.len() } else { best_cluster(&folded, &found).map_or(0, |c| c.0) };
        (phrase, cluster)
    } else {
        (false, 0)
    };
    let tier = if in_page_title { 2 } else { u8::from(in_book_title) };
    Some(Rank { all_exact: exact == terms.len(), phrase, cluster, matched, exact, tier, count })
}

/// Word spans (char offsets) of folded text.
fn word_spans(folded: &[char]) -> Vec<(usize, usize)> {
    let mut words = Vec::new();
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
    words
}

/// The stretch of the text where the most different query words stand close
/// together: `(how many, start offset of its first matching word)`.
fn best_cluster(folded: &[char], found: &[(bool, Vec<Vec<char>>)]) -> Option<(usize, usize)> {
    let words = word_spans(folded);
    // Which query words (bit per word, at most 64) each text word stands for.
    let masks: Vec<u64> = words
        .iter()
        .map(|&(a, b)| {
            let word = &folded[a..b];
            found.iter().take(64).enumerate().fold(0u64, |m, (j, (_, ns))| {
                let hit = ns.iter().any(|n| word.windows(n.len()).any(|w| w == n.as_slice()));
                if hit { m | (1 << j) } else { m }
            })
        })
        .collect();
    let span = found.len() + 4;
    let mut best: Option<(usize, usize)> = None;
    for i in 0..masks.len() {
        if masks[i] == 0 {
            continue;
        }
        let mask = masks[i..(i + span).min(masks.len())].iter().fold(0, |m, x| m | x);
        let n = mask.count_ones() as usize;
        if best.is_none_or(|(b, _)| n > b) {
            best = Some((n, words[i].0));
        }
    }
    best
}

fn hit(e: &Entry, terms: &[&str], term_chars: &[Vec<char>], exact: bool) -> SearchHit {
    let body: Vec<char> = e.body.chars().collect();
    let folded: Vec<char> = e.body_f.chars().collect();
    // What to look for in the text: each word as typed, or the similar words for it.
    let found = needles(e, terms, term_chars);
    let needles: Vec<Vec<char>> = found.iter().flat_map(|(_, n)| n.iter().cloned()).collect();
    let words: Vec<String> = found
        .iter()
        .filter_map(|(_, n)| n.first().map(|w| w.iter().collect()))
        .collect();

    // Show the typed sentence if the page has it, else where most of its words
    // stand together, else the first word found.
    let first = phrase_at(&folded, term_chars)
        .or_else(|| (terms.len() > 1).then(|| best_cluster(&folded, &found)).flatten().map(|c| c.1))
        .or_else(|| {
            needles
                .iter()
                .filter_map(|t| find_from(&folded, t, 0))
                .min()
        });
    let start = first.map_or(0, |p| p.saturating_sub(SNIPPET_LEAD));
    let end = (start + SNIPPET_LEN).min(body.len());

    let window = &folded[start..end];
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for t in &needles {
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

    SearchHit {
        page_id: e.page_id.clone(),
        book_id: e.book_id.clone(),
        book_title: e.book_title.clone(),
        chapter_title: e.chapter_title.clone(),
        page_title: e.page_title.clone(),
        snippet: body[start..end].iter().collect(),
        ranges: merged,
        exact,
        words,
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
            if let Some(prefix) = only
                && page.id != *prefix && !page.id.starts_with(&format!("{prefix}/")) {
                    continue;
                }
            let mut tags = Vec::new();
            let body = match page.kind {
                PageKind::Markdown => resolve(root, &page.id)
                    .ok()
                    .and_then(|p| fs::read_to_string(p).ok())
                    .map(|s| {
                        tags = crate::tags::tags_of(&s);
                        strip_markdown(&s)
                    }),
                PageKind::Pdf | PageKind::Epub => read_pdf_text(root, &page.id),
                // Files are found by their name (the title, below); scanned pictures also by
                // their recognised text.
                PageKind::File => {
                    let name = page.id.rsplit('/').next().unwrap_or_default().to_string();
                    match is_ocr_image(&page.id).then(|| read_pdf_text(root, &page.id)).flatten() {
                        Some(text) => Some(format!("{name}\n{text}")),
                        None => Some(name),
                    }
                }
            }
            .unwrap_or_default();
            let title = &book.summary.title;
            let vocab = vocabulary(&[&page.title, title, &chapter.title, &body]);
            out.push(Entry {
                vocab,
                tags,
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

/// Distinct folded words (letters and digits) of `texts`.
fn vocabulary(texts: &[&str]) -> Vec<Vec<char>> {
    let mut words: Vec<Vec<char>> = texts
        .iter()
        .flat_map(|t| t.split(|c: char| !c.is_alphanumeric()))
        .filter(|w| !w.is_empty())
        .map(|w| fold(w).chars().collect())
        .collect();
    words.sort_unstable();
    words.dedup();
    words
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
        if digits > 0
            && let Some(rest) = l[digits..].strip_prefix(". ") {
                l = rest;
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
        if chars[open] == '['
            && let Some(close) = chars[open..]
                .iter()
                .position(|&c| c == ']')
                .map(|p| p + open)
                && chars.get(close + 1) == Some(&'(')
                    && let Some(end) = chars[close + 2..]
                        .iter()
                        .position(|&c| c == ')')
                        .map(|p| p + close + 2)
                    {
                        out.extend(&chars[open + 1..close]);
                        i = end + 1;
                        continue;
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

/// Where the text of a PDF or EPUB is kept: by its place without the order numbers
/// ("B/K/doc.pdf"), so a page put before it or a chapter moved does not lose it.
fn cache_path(root: &Path, page_id: &str) -> PathBuf {
    let steady: Vec<&str> = page_id.split('/').map(|part| crate::shelf::names::split_prefix(part).1).collect();
    root.join(CACHE_DIR)
        .join(format!("{:016x}.txt", fnv1a(&steady.join("/"))))
}

/// Where earlier versions kept it (by the page id with its numbers).
fn old_cache_path(root: &Path, page_id: &str) -> PathBuf {
    root.join(CACHE_DIR)
        .join(format!("{:016x}.txt", fnv1a(page_id)))
}

fn mtime_millis(path: &Path) -> Option<u128> {
    let modified = fs::metadata(path).ok()?.modified().ok()?;
    Some(modified.duration_since(UNIX_EPOCH).ok()?.as_millis())
}

/// Pictures whose text is recognised (scans saved as images).
const OCR_IMAGES: &[&str] = &["png", "jpg", "jpeg"];

fn ext_of(page_id: &str) -> String {
    page_id.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default()
}

fn is_ocr_image(page_id: &str) -> bool {
    OCR_IMAGES.contains(&ext_of(page_id).as_str())
}

/// The cache of a page's text: (text, whether scanned pages were recognised), unless missing
/// or recorded for another mtime. The first line is `<mtime>` or `<mtime> ocr`.
fn read_text_cache(root: &Path, page_id: &str) -> Option<(String, bool)> {
    let current = mtime_millis(&resolve(root, page_id).ok()?)?;
    let cached = fs::read_to_string(cache_path(root, page_id))
        .or_else(|_| fs::read_to_string(old_cache_path(root, page_id)))
        .ok()?;
    let (first, text) = cached.split_once('\n')?;
    let mut head = first.split_whitespace();
    let mtime = head.next()?.parse::<u128>().ok()?;
    let ocr = head.next() == Some("ocr");
    (mtime == current).then(|| (text.to_string(), ocr))
}

/// Cached text of a PDF page, unless missing or recorded for another mtime.
fn read_pdf_text(root: &Path, page_id: &str) -> Option<String> {
    read_text_cache(root, page_id).map(|(text, _)| text)
}

/// Stores extracted text of a PDF, EPUB or scanned picture; the first line records its mtime
/// (ms) and, with `ocr`, that scanned pages were recognised (so they are not tried again).
pub fn store_pdf_text(root: &Path, page_id: &str, text: &str, ocr: bool) -> Result<()> {
    let pdf = resolve(root, page_id)?;
    let ext = ext_of(page_id);
    let known = ext == "pdf" || ext == "epub" || is_ocr_image(page_id);
    if !known || !pdf.is_file() {
        return Err(ShelfError::NotFound(page_id.to_string()));
    }
    let mtime = mtime_millis(&pdf).ok_or_else(|| ShelfError::NotFound(page_id.to_string()))?;
    let path = cache_path(root, page_id);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let mark = if ocr { " ocr" } else { "" };
    atomic_write(&path, format!("{mtime}{mark}\n{text}").as_bytes())
}

/// Fewer letters than this per page and a PDF counts as scanned (as `SCAN_CHARS` in the frontend).
const SCAN_CHARS: usize = 25;

/// Whether a PDF's stored text looks like scans that were never recognised: read before Folio
/// could recognise text, with hardly any letters for its pages.
fn unrecognised_scan(text: &str) -> bool {
    let pages = text.split("\n\n").count().max(1);
    text.chars().filter(|c| !c.is_whitespace()).count() < SCAN_CHARS * pages
}

/// Pages whose text is still to be read for the search: PDFs and EPUBs without a valid text
/// cache, PDFs that look scanned and were never recognised, and pictures to recognise.
pub fn pdfs_missing_text(root: &Path) -> Vec<String> {
    let Ok(books) = scan::scan_shelf(root) else {
        return Vec::new();
    };
    books
        .iter()
        .filter_map(|b| scan::load_book(root, &b.id).ok())
        .flat_map(|b| b.chapters)
        .flat_map(|c| c.pages)
        .filter(|p| match p.kind {
            PageKind::Pdf => match read_text_cache(root, &p.id) {
                None => true,
                Some((text, ocr)) => !ocr && unrecognised_scan(&text),
            },
            PageKind::Epub => read_pdf_text(root, &p.id).is_none(),
            PageKind::File => is_ocr_image(&p.id) && read_pdf_text(root, &p.id).is_none(),
            PageKind::Markdown => false,
        })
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

    fn marked(h: &SearchHit) -> Vec<String> {
        let chars: Vec<char> = h.snippet.chars().collect();
        h.ranges.iter().map(|&(a, b)| chars[a..b].iter().collect()).collect()
    }

    #[test]
    fn tolerates_typos_and_word_forms() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 a.md", "Jedes Tattoo ist eine Körperverletzung. Kein Gewerbe nötig.");
        let idx = index(tmp.path());
        for q in ["Körperverletzng", "Koerperverletzung", "Gewerbes", "Tatoo"] {
            let hits = idx.query(q, 50);
            assert_eq!(ids(&hits), ["B/01 K/01 a.md"], "query {q}");
            assert!(!hits[0].exact, "query {q}");
        }
        let h = &idx.query("Körperverletzng", 50)[0];
        assert_eq!(marked(h), ["Körperverletzung"]);
        assert!(idx.query("Körperverletzung", 50)[0].exact);
    }

    #[test]
    fn short_words_need_an_exact_match() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 a.md", "ob das geht");
        assert!(index(tmp.path()).query("ab", 50).is_empty());
        assert!(index(tmp.path()).query("dass", 50).len() == 1); // "dass" -> "das" (4 letters: one typo allowed)
    }

    #[test]
    fn a_sentence_with_one_wrong_word_still_finds_the_page() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 a.md", "Wenn sie gleich bleiben, ermüden sie.");
        put(tmp.path(), "B/01 K/02 b.md", "Wenn sie gleich bleiben, langweilen sie.");
        put(tmp.path(), "B/01 K/03 c.md", "Ganz anderer Text ohne die Wörter.");
        let hits = index(tmp.path()).query("Wenn sie gleich bleiben, langweilen sie", 50);
        assert_eq!(ids(&hits), ["B/01 K/02 b.md", "B/01 K/01 a.md"]);
        assert!(hits[0].exact);
        assert!(!hits[1].exact);
    }

    #[test]
    fn a_nearly_matching_sentence_is_shown_and_ranked_first() {
        let tmp = TempDir::new().unwrap();
        let body = format!(
            "Ob sie wenn kommt. {} Wenn sie gleich bleiben, ermüden sie. Ende.",
            "Fülltext ohne Treffer. ".repeat(30)
        );
        put(tmp.path(), "B/01 K/01 a.md", &body);
        put(tmp.path(), "B/01 K/02 b.md", "sie gleich. Viel später: wenn. Noch später: bleiben sie.");
        let hits = index(tmp.path()).query("Wenn sie gleich bleiben, langweilen sie", 50);
        assert_eq!(ids(&hits), ["B/01 K/01 a.md", "B/01 K/02 b.md"]);
        assert!(hits[0].snippet.contains("Wenn sie gleich bleiben, ermüden sie"), "{}", hits[0].snippet);
        assert_eq!(hits[0].words, ["wenn", "sie", "gleich", "bleiben", "sie"]);
    }

    #[test]
    fn words_name_the_similar_word_found() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 a.md", "Das Kurzfazit steht oben.");
        let h = &index(tmp.path()).query("Kurzfazt oben", 50)[0];
        assert_eq!(h.words, ["kurzfazit", "oben"]);
    }

    #[test]
    fn exact_hits_come_before_similar_ones() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 a.md", "Ein Hund bellt.");
        put(tmp.path(), "B/01 K/02 b.md", "Ein Hand winkt.");
        let hits = index(tmp.path()).query("Hund", 50);
        assert_eq!(ids(&hits), ["B/01 K/01 a.md", "B/01 K/02 b.md"]);
        assert_eq!([hits[0].exact, hits[1].exact], [true, false]);
        assert!(index(tmp.path()).query("Hand Katze", 50).is_empty()); // two words: both needed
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
    fn finds_pages_by_schlagwort() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "IT/01 Netz/01 VPN.md", "# VPN\n\nEinwahl für Außendienst #VPN #netz\n");
        put(tmp.path(), "IT/01 Netz/02 WLAN.md", "# WLAN\n\nGäste-WLAN #netz\n\n```\n#vpn im Code\n```\n");
        put(tmp.path(), "IT/01 Netz/03 Notiz.md", "Das VPN ist langsam\n");
        let idx = index(tmp.path());
        assert_eq!(
            idx.tags(),
            [TagCount { tag: "netz".into(), pages: 2 }, TagCount { tag: "vpn".into(), pages: 1 }]
        );
        let hits = idx.query("#vpn", 50);
        assert_eq!(ids(&hits), ["IT/01 Netz/01 VPN.md"]);
        assert!(hits[0].snippet.contains("#VPN"));
        assert!(!hits[0].ranges.is_empty());
        assert_eq!(ids(&idx.query("#Netz", 50)), ["IT/01 Netz/01 VPN.md", "IT/01 Netz/02 WLAN.md"]);
        // Without "#" it is the ordinary search (also the code block).
        assert_eq!(idx.query("vpn", 50).len(), 3);
    }

    #[test]
    fn pdf_text_searchable() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 doc.pdf", "%PDF-1.4");
        let id = "B/01 K/01 doc.pdf";
        assert_eq!(pdfs_missing_text(tmp.path()), [id]);
        assert!(index(tmp.path()).query("zebra", 50).is_empty());
        store_pdf_text(tmp.path(), id, "A zebra crossing", true).unwrap();
        assert!(pdfs_missing_text(tmp.path()).is_empty());
        let hits = index(tmp.path()).query("zebra", 50);
        assert_eq!(ids(&hits), [id]);
        assert!(hits[0].snippet.contains("zebra"));
        assert_eq!(index(tmp.path()).query("doc", 50).len(), 1);
    }

    #[test]
    fn scanned_pdfs_read_before_recognition_are_read_again_once() {
        let tmp = TempDir::new().unwrap();
        let id = "A/01 Akte/03 Bescheid.pdf";
        put(tmp.path(), id, "%PDF-1.4");
        // Read by an older Folio: two pages without text.
        store_pdf_text(tmp.path(), id, "\n\n", false).unwrap();
        assert_eq!(pdfs_missing_text(tmp.path()), [id]);
        // A PDF with real text is left alone.
        store_pdf_text(tmp.path(), id, "Sehr geehrte Damen und Herren, anbei der Bescheid über die Förderung.", false).unwrap();
        assert!(pdfs_missing_text(tmp.path()).is_empty());
        // Recognised (even if hardly anything was found): not again.
        store_pdf_text(tmp.path(), id, "Stempel", true).unwrap();
        assert!(pdfs_missing_text(tmp.path()).is_empty());
        assert_eq!(ids(&index(tmp.path()).query("stempel", 50)), [id]);
    }

    #[test]
    fn scanned_pictures_are_found_by_their_text() {
        let tmp = TempDir::new().unwrap();
        let id = "A/01 Akte/04 Ausweis.JPG";
        put(tmp.path(), id, "jpg");
        put(tmp.path(), "A/01 Akte/05 Liste.xlsx", "xlsx");
        assert_eq!(pdfs_missing_text(tmp.path()), [id]);
        store_pdf_text(tmp.path(), id, "Personalausweis Bundesrepublik", true).unwrap();
        assert!(pdfs_missing_text(tmp.path()).is_empty());
        assert_eq!(ids(&index(tmp.path()).query("personalausweis", 50)), [id]);
        // Still found by its name, too.
        assert_eq!(ids(&index(tmp.path()).query("ausweis", 50)), [id]);
        assert!(store_pdf_text(tmp.path(), "A/01 Akte/05 Liste.xlsx", "x", true).is_err());
    }

    #[test]
    fn epub_text_searchable_like_pdf_text() {
        let tmp = TempDir::new().unwrap();
        let id = "B/01 K/01 roman.epub";
        put(tmp.path(), id, "PK");
        assert_eq!(pdfs_missing_text(tmp.path()), [id]);
        store_pdf_text(tmp.path(), id, "Ein Zebra im Kapitel eins", false).unwrap();
        assert!(pdfs_missing_text(tmp.path()).is_empty());
        assert_eq!(ids(&index(tmp.path()).query("zebra", 50)), [id]);
    }

    #[test]
    fn pdf_text_survives_renumbering() {
        let tmp = TempDir::new().unwrap();
        put(tmp.path(), "B/01 K/01 doc.pdf", "%PDF-1.4");
        store_pdf_text(tmp.path(), "B/01 K/01 doc.pdf", "zebra", true).unwrap();
        // A page was put before it and the chapter moved down: the same file, new numbers.
        fs::create_dir_all(tmp.path().join("B/02 K")).unwrap();
        fs::rename(tmp.path().join("B/01 K/01 doc.pdf"), tmp.path().join("B/02 K/03 doc.pdf")).unwrap();
        fs::remove_dir(tmp.path().join("B/01 K")).unwrap();
        assert!(pdfs_missing_text(tmp.path()).is_empty());
        assert_eq!(ids(&index(tmp.path()).query("zebra", 50)), ["B/02 K/03 doc.pdf"]);
    }

    #[test]
    fn stale_pdf_text_reported() {
        let tmp = TempDir::new().unwrap();
        let id = "B/01 K/01 doc.pdf";
        put(tmp.path(), id, "%PDF-1.4");
        store_pdf_text(tmp.path(), id, "zebra", true).unwrap();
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

    #[test]
    fn finds_pages_of_books_in_regale_and_updates_them() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        for (rel, text) in [("2025/regal.json", "{}"), ("2025/Max/01 K/01 S.md", "Zebrastreifen")] {
            let p = r.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, text).unwrap();
        }
        let mut idx = SearchIndex::default();
        idx.rebuild(r).unwrap();
        assert_eq!(idx.query("Zebrastreifen", 5)[0].page_id, "2025/Max/01 K/01 S.md");
        std::fs::write(r.join("2025/Max/01 K/01 S.md"), "Giraffenhals").unwrap();
        idx.update(r, &["2025/Max/01 K/01 S.md".to_string()]);
        assert_eq!(idx.query("Giraffenhals", 5).len(), 1);
        idx.update(r, &["2025".to_string()]);
        assert_eq!(idx.query("Giraffenhals", 5).len(), 1, "a whole Regal reported as changed");
    }
}
