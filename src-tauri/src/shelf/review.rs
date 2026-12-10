//! Prüfdatum: a page that should be looked over now and then, so that a guide does not
//! quietly go out of date. All of it lives in the page's front matter:
//!
//! ```text
//! ---
//! pruefen_alle: 12 Monate
//! pruefen_bis: 2027-06-30
//! verantwortlich: Chris
//! zuletzt_geprueft: 2026-06-30
//! geprueft_von: Chris
//! ---
//! ```

use std::path::Path;

use chrono::{Months, NaiveDate};
use serde::Serialize;

use super::incident::{field, front_matter};
use super::runbook::{remove_fields, set_fields};
use super::scan::{load_book, scan_shelf};
use super::Result;

pub const EVERY: &str = "pruefen_alle";
pub const DUE: &str = "pruefen_bis";
pub const OWNER: &str = "verantwortlich";
pub const CHECKED: &str = "zuletzt_geprueft";
pub const CHECKED_BY: &str = "geprueft_von";

/// Months between two checks when the page names none.
pub const DEFAULT_MONTHS: u32 = 12;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewPage {
    pub page_id: String,
    pub book_id: String,
    pub book_title: String,
    pub page_title: String,
    /// `YYYY-MM-DD`.
    pub due: String,
    /// Months between two checks.
    pub months: u32,
    /// Who looks after the page, or empty.
    pub owner: String,
    /// When it was last checked (`YYYY-MM-DD`), or empty.
    pub checked: String,
    pub checked_by: String,
}

/// `12 Monate` / `12` → 12; nothing sensible → the default.
pub fn months_of(s: &str) -> u32 {
    s.trim()
        .split(|c: char| !c.is_ascii_digit())
        .next()
        .and_then(|n| n.parse().ok())
        .filter(|n| (1..=120).contains(n))
        .unwrap_or(DEFAULT_MONTHS)
}

/// `n Monate` as written into the page.
pub fn months_text(n: u32) -> String {
    if n == 1 { "1 Monat".into() } else { format!("{n} Monate") }
}

/// `from` plus `months` (the 31st becomes the last day of a shorter month).
pub fn add_months(from: NaiveDate, months: u32) -> NaiveDate {
    from.checked_add_months(Months::new(months)).unwrap_or(from)
}

fn ymd(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

/// Gives the page a check every `months` (due `months` from `today`, unless it already has a
/// date), looked after by `owner`. `None` takes the check away again.
pub fn set(md: &str, months: Option<u32>, owner: &str, today: NaiveDate) -> String {
    let Some(months) = months else {
        return remove_fields(md, &[EVERY, DUE]);
    };
    let fm = front_matter(&md.replace("\r\n", "\n"));
    let had = NaiveDate::parse_from_str(field(&fm, DUE), "%Y-%m-%d").ok();
    let changed = months_of(field(&fm, EVERY)) != months || field(&fm, EVERY).is_empty();
    // A new rhythm counts from the last check (or from today), a kept one keeps its date.
    let due = match (had, changed) {
        (Some(d), false) => d,
        _ => {
            let from = NaiveDate::parse_from_str(field(&fm, CHECKED), "%Y-%m-%d").unwrap_or(today);
            add_months(from, months)
        }
    };
    let every = months_text(months);
    let due = ymd(due);
    let owner = owner.trim();
    let mut fields = vec![(EVERY, every.as_str()), (DUE, due.as_str())];
    if !owner.is_empty() {
        fields.push((OWNER, owner));
    }
    let out = set_fields(md, &fields);
    if owner.is_empty() { remove_fields(&out, &[OWNER]) } else { out }
}

/// Notes that `user` looked the page over `today`; the next check is due one rhythm later.
pub fn mark_checked(md: &str, user: &str, today: NaiveDate) -> String {
    let fm = front_matter(&md.replace("\r\n", "\n"));
    let months = months_of(field(&fm, EVERY));
    let every = months_text(months);
    let due = ymd(add_months(today, months));
    let today = ymd(today);
    let mut fields = vec![(EVERY, every.as_str()), (DUE, due.as_str()), (CHECKED, today.as_str())];
    if !user.trim().is_empty() {
        fields.push((CHECKED_BY, user.trim()));
    }
    set_fields(md, &fields)
}

/// Every page of the shelf that has a Prüfdatum, soonest first.
pub fn list(root: &Path) -> Result<Vec<ReviewPage>> {
    let mut out = Vec::new();
    for summary in scan_shelf(root)? {
        let Ok(book) = load_book(root, &summary.id) else { continue };
        for page in book.chapters.iter().flat_map(|c| &c.pages) {
            if !page.id.to_lowercase().ends_with(".md") {
                continue;
            }
            let Some(md) = crate::textcache::read(&root.join(&page.id)) else { continue };
            if !md.trim_start_matches('\u{feff}').starts_with("---") {
                continue;
            }
            let fm = front_matter(&md.replace("\r\n", "\n"));
            let due = field(&fm, DUE);
            if NaiveDate::parse_from_str(due, "%Y-%m-%d").is_err() {
                continue;
            }
            out.push(ReviewPage {
                page_id: page.id.clone(),
                book_id: summary.id.clone(),
                book_title: summary.title.clone(),
                page_title: page.title.clone(),
                due: due.to_string(),
                months: months_of(field(&fm, EVERY)),
                owner: field(&fm, OWNER).to_string(),
                checked: field(&fm, CHECKED).to_string(),
                checked_by: field(&fm, CHECKED_BY).to_string(),
            });
        }
    }
    out.sort_by(|a, b| a.due.cmp(&b.due).then_with(|| a.page_title.to_lowercase().cmp(&b.page_title.to_lowercase())));
    Ok(out)
}

/// Whether the page is the user's to check: it names them as responsible (full name or
/// first name), or nobody.
pub fn is_mine(owner: &str, user: &str) -> bool {
    let owner = owner.trim().to_lowercase();
    if owner.is_empty() {
        return true;
    }
    let user = user.trim().to_lowercase();
    if user.is_empty() {
        return false;
    }
    let first = |s: &str| s.split_whitespace().next().unwrap_or("").to_string();
    owner == user || owner == first(&user) || first(&owner) == user
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn day(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn reads_the_rhythm() {
        assert_eq!(months_of("6 Monate"), 6);
        assert_eq!(months_of("24"), 24);
        assert_eq!(months_of(""), DEFAULT_MONTHS);
        assert_eq!(months_of("bald"), DEFAULT_MONTHS);
        assert_eq!(months_of("0"), DEFAULT_MONTHS);
        assert_eq!(months_text(1), "1 Monat");
        assert_eq!(months_text(6), "6 Monate");
    }

    #[test]
    fn adds_months_to_the_end_of_a_short_month() {
        assert_eq!(add_months(day("2026-08-31"), 6), day("2027-02-28"));
        assert_eq!(add_months(day("2026-12-10"), 12), day("2027-12-10"));
    }

    #[test]
    fn sets_and_removes_a_check() {
        let today = day("2026-12-10");
        let md = set("# VPN\n", Some(6), "Chris", today);
        assert_eq!(md, "---\npruefen_alle: 6 Monate\npruefen_bis: 2027-06-10\nverantwortlich: Chris\n---\n# VPN\n");
        // The same rhythm again keeps the date; a new one counts from today.
        assert_eq!(set(&md, Some(6), "Chris", day("2027-01-01")), md);
        assert!(set(&md, Some(3), "Chris", today).contains("pruefen_bis: 2027-03-10"));
        // No owner: the field goes.
        assert!(!set(&md, Some(6), "", today).contains("verantwortlich"));
        assert_eq!(set(&md, None, "", today), "---\nverantwortlich: Chris\n---\n# VPN\n");
        // A runbook keeps its fields.
        let rb = "---\nart: runbook\nsysteme: VPN\n---\n# VPN\n";
        assert_eq!(set(&set(rb, Some(12), "", today), None, "", today), rb);
    }

    #[test]
    fn a_new_rhythm_counts_from_the_last_check() {
        let md = "---\npruefen_alle: 12 Monate\npruefen_bis: 2027-01-05\nzuletzt_geprueft: 2026-01-05\n---\n# S\n";
        assert!(set(md, Some(6), "", day("2026-12-10")).contains("pruefen_bis: 2026-07-05"));
    }

    #[test]
    fn marking_checked_moves_the_date_on() {
        let md = "---\npruefen_alle: 6 Monate\npruefen_bis: 2026-11-01\n---\n# S\n";
        assert_eq!(
            mark_checked(md, "Anna", day("2026-12-10")),
            "---\npruefen_alle: 6 Monate\npruefen_bis: 2027-06-10\nzuletzt_geprueft: 2026-12-10\ngeprueft_von: Anna\n---\n# S\n"
        );
    }

    #[test]
    fn whose_page_it_is() {
        assert!(is_mine("", "Anna"));
        assert!(is_mine("Anna", "Anna Berg"));
        assert!(is_mine("anna berg", "Anna Berg"));
        assert!(is_mine("Anna Berg", "Anna"));
        assert!(!is_mine("Chris", "Anna"));
        assert!(!is_mine("Chris", ""));
    }

    #[test]
    fn lists_pages_with_a_date_soonest_first() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        let write = |id: &str, text: &str| {
            let p = r.join(id);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        };
        write("IT-Handbuch/01 Netz/01 VPN.md", "---\npruefen_alle: 6 Monate\npruefen_bis: 2027-03-01\nverantwortlich: Chris\n---\n# VPN\n");
        write("IT-Handbuch/01 Netz/02 WLAN.md", "---\npruefen_bis: 2026-11-01\n---\n# WLAN\n");
        write("IT-Handbuch/01 Netz/03 Notizen.md", "# Ohne Datum\n");
        write("IT-Handbuch/01 Netz/04 Kaputt.md", "---\npruefen_bis: irgendwann\n---\n");
        let all = list(r).unwrap();
        assert_eq!(all.iter().map(|p| p.page_title.as_str()).collect::<Vec<_>>(), ["WLAN", "VPN"]);
        assert_eq!(all[0].months, DEFAULT_MONTHS);
        assert_eq!(all[1].owner, "Chris");
        assert_eq!(all[1].book_id, "IT-Handbuch");
    }
}
