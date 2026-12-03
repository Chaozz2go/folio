//! Runbooks: any page with `art: runbook` in its front matter, wherever it lies.
//! Its systems (`systeme: Shibboleth, LDAP`) connect it to the incidents of these
//! systems; `geprueft` / `geprueft_bei` note when it last worked in an incident.

use std::path::Path;

use serde::Serialize;

use super::incident::{field, front_matter};
use super::links::markdown_pages;
use super::names::split_prefix;

pub const KIND: &str = "runbook";

#[derive(Serialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Runbook {
    pub page_id: String,
    pub title: String,
    pub systems: Vec<String>,
    pub owner: String,
    /// When it last worked in an incident (`YYYY-MM-DD`), or empty.
    pub checked: String,
    /// The incident it worked in (its number), or empty.
    pub checked_in: String,
    /// How many incidents of this shelf concern one of its systems.
    pub uses: usize,
}

/// `Shibboleth, LDAP` → `["Shibboleth", "LDAP"]`.
pub fn split_systems(s: &str) -> Vec<String> {
    s.split(',').map(str::trim).filter(|s| !s.is_empty()).map(String::from).collect()
}

fn title_of(page_id: &str) -> String {
    let name = page_id.rsplit('/').next().unwrap_or(page_id);
    let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
    split_prefix(stem).1.to_string()
}

/// All runbooks of the shelf, by title.
pub fn list(root: &Path) -> Vec<Runbook> {
    let mut runbooks = Vec::new();
    let mut incident_systems: Vec<Vec<String>> = Vec::new();
    for (id, path) in markdown_pages(root) {
        let Some(md) = crate::textcache::read(&path) else { continue };
        if !md.trim_start_matches('\u{feff}').starts_with("---") {
            continue;
        }
        let fm = front_matter(&md.replace("\r\n", "\n"));
        if field(&fm, "art").eq_ignore_ascii_case(KIND) {
            runbooks.push(Runbook {
                title: title_of(&id),
                page_id: id,
                systems: split_systems(field(&fm, "systeme")),
                owner: field(&fm, "verantwortlich").to_string(),
                checked: field(&fm, "geprueft").to_string(),
                checked_in: field(&fm, "geprueft_bei").to_string(),
                uses: 0,
            });
        } else if !field(&fm, "nummer").is_empty() {
            incident_systems.push(split_systems(field(&fm, "systeme")).iter().map(|s| s.to_lowercase()).collect());
        }
    }
    for r in &mut runbooks {
        let mine: Vec<String> = r.systems.iter().map(|s| s.to_lowercase()).collect();
        r.uses = incident_systems.iter().filter(|inc| inc.iter().any(|s| mine.contains(s))).count();
    }
    runbooks.sort_by_key(|a| a.title.to_lowercase());
    runbooks
}

/// Sets `key: value` lines in the front matter of `md` (adding one when there is none).
pub fn set_fields(md: &str, fields: &[(&str, &str)]) -> String {
    let md = md.replace("\r\n", "\n");
    let (mut lines, body): (Vec<String>, &str) = match md.strip_prefix("---\n").and_then(|rest| {
        let end = rest.find("\n---")?;
        let after = &rest[end + 4..];
        Some((rest[..end].lines().map(String::from).collect(), after.strip_prefix('\n').unwrap_or(after)))
    }) {
        Some(parts) => parts,
        None => (Vec::new(), md.as_str()),
    };
    for (key, value) in fields {
        let line = format!("{key}: {value}");
        match lines.iter_mut().find(|l| l.split_once(':').is_some_and(|(k, _)| k.trim() == *key)) {
            Some(l) => *l = line,
            None => lines.push(line),
        }
    }
    format!("---\n{}\n---\n{body}", lines.join("\n"))
}

/// Removes `keys` from the front matter of `md`; an empty front matter goes entirely.
pub fn remove_fields(md: &str, keys: &[&str]) -> String {
    let md = md.replace("\r\n", "\n");
    let Some((head, body)) = md.strip_prefix("---\n").and_then(|rest| {
        let end = rest.find("\n---")?;
        let after = &rest[end + 4..];
        Some((&rest[..end], after.strip_prefix('\n').unwrap_or(after)))
    }) else {
        return md;
    };
    let kept: Vec<&str> = head
        .lines()
        .filter(|l| !l.split_once(':').is_some_and(|(k, _)| keys.contains(&k.trim())))
        .collect();
    if kept.iter().all(|l| l.trim().is_empty()) {
        body.to_string()
    } else {
        format!("---\n{}\n---\n{body}", kept.join("\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, id: &str, text: &str) {
        let p = root.join(id);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    #[test]
    fn finds_runbooks_anywhere_and_counts_their_incidents() {
        let tmp = tempfile::tempdir().unwrap();
        let r = tmp.path();
        write(r, "IT-Handbuch/01 Dienste/03 Shibboleth.md", "---\nart: runbook\nsysteme: Shibboleth, LDAP\nverantwortlich: Chris\n---\n# Shibboleth\n");
        write(r, "IT-Handbuch/01 Dienste/04 Notizen.md", "# Nur eine Seite\n");
        write(r, "Andere/01 K/01 VPN.md", "---\nart: Runbook\nsysteme: VPN\ngeprueft: 2026-11-28\ngeprueft_bei: INC-2026-0041\n---\n# VPN\n");
        write(r, "Incidents/02 2026/01 INC-2026-0001 Login.md", "---\nnummer: INC-2026-0001\nsysteme: ldap\n---\n");
        write(r, "Incidents/02 2026/02 INC-2026-0002 Mail.md", "---\nnummer: INC-2026-0002\nsysteme: Exchange\n---\n");
        let all = list(r);
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].title, "Shibboleth");
        assert_eq!(all[0].systems, ["Shibboleth", "LDAP"]);
        assert_eq!(all[0].owner, "Chris");
        assert_eq!(all[0].uses, 1);
        assert_eq!(all[1].page_id, "Andere/01 K/01 VPN.md");
        assert_eq!((all[1].checked.as_str(), all[1].checked_in.as_str()), ("2026-11-28", "INC-2026-0041"));
        assert_eq!(all[1].uses, 0);
    }

    #[test]
    fn removes_front_matter_fields() {
        assert_eq!(remove_fields("---\nart: runbook\n---\n# S\n", &["art"]), "# S\n");
        assert_eq!(remove_fields("---\nart: runbook\nsysteme: VPN\n---\n# S\n", &["art"]), "---\nsysteme: VPN\n---\n# S\n");
        assert_eq!(remove_fields("# S\n", &["art"]), "# S\n");
    }

    #[test]
    fn sets_front_matter_fields() {
        assert_eq!(set_fields("# Seite\n", &[("art", "runbook")]), "---\nart: runbook\n---\n# Seite\n");
        assert_eq!(
            set_fields("---\nart: runbook\ngeprueft: alt\n---\n# S\n", &[("geprueft", "2026-12-02"), ("geprueft_bei", "INC-1")]),
            "---\nart: runbook\ngeprueft: 2026-12-02\ngeprueft_bei: INC-1\n---\n# S\n"
        );
    }
}
