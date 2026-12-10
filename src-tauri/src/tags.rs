//! Schlagwörter: `#vpn`, `#drucker` written anywhere in a page's text. A tag starts with a
//! letter after a space (or at the line's start), so headings (`# Titel`), links (`(#anker)`),
//! web addresses (`…/#teil`) and issue numbers (`#12`) are none. Code is left out.

/// The tags of a Markdown page, lower case, each once, in the order they first appear.
pub fn tags_of(md: &str) -> Vec<String> {
    let md = md.strip_prefix('\u{feff}').unwrap_or(md).replace("\r\n", "\n");
    // Not in the front matter.
    let body = match md.strip_prefix("---\n").and_then(|rest| rest.find("\n---").map(|end| &rest[end + 4..])) {
        Some(after) => after,
        None => md.as_str(),
    };
    let mut out: Vec<String> = Vec::new();
    let mut fence = false;
    for line in body.lines() {
        let t = line.trim_start();
        if t.starts_with("```") || t.starts_with("~~~") {
            fence = !fence;
            continue;
        }
        if fence || line.starts_with("    ") || line.starts_with('\t') {
            continue;
        }
        for tag in line_tags(line) {
            if !out.contains(&tag) {
                out.push(tag);
            }
        }
    }
    out
}

/// Characters a tag may hold after its first letter.
fn tag_char(c: char) -> bool {
    c.is_alphanumeric() || c == '-' || c == '_' || c == '/'
}

fn line_tags(line: &str) -> Vec<String> {
    let chars: Vec<char> = line.chars().collect();
    let mut out = Vec::new();
    let mut code = false;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '`' {
            code = !code;
        } else if !code && c == '#' && (i == 0 || chars[i - 1].is_whitespace()) && chars.get(i + 1).is_some_and(|n| n.is_alphabetic()) {
            let mut j = i + 1;
            while j < chars.len() && tag_char(chars[j]) {
                j += 1;
            }
            let tag: String = chars[i + 1..j].iter().collect::<String>().trim_end_matches(['-', '_', '/']).to_lowercase();
            if !tag.is_empty() {
                out.push(tag);
            }
            i = j;
            continue;
        }
        i += 1;
    }
    out
}

/// `#VPN`, `vpn` → `vpn`; none when it is no tag.
pub fn normalize(q: &str) -> Option<String> {
    let t = q.trim().strip_prefix('#')?.trim().to_lowercase();
    let mut chars = t.chars();
    (chars.next().is_some_and(char::is_alphabetic) && chars.all(tag_char)).then_some(t)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_tags_in_text_only() {
        let md = "---\nart: runbook\nnotiz: #kein\n---\n# Überschrift\n\nVPN-Einwahl #VPN #netz/außen und #vpn nochmal.\n\
                  Siehe [Abschnitt](#anker), https://x.de/#teil, Ticket #12, Farbe#fff\n\n\
                  `#code` bleibt\n\n```bash\n# Kommentar #nein\n```\n- [ ] #drucker tauschen\n";
        assert_eq!(tags_of(md), ["vpn", "netz/außen", "drucker"]);
    }

    #[test]
    fn trims_trailing_punctuation_and_reads_queries() {
        assert_eq!(tags_of("Ende: #backup- und #fertig_"), ["backup", "fertig"]);
        assert_eq!(normalize("#VPN").as_deref(), Some("vpn"));
        assert_eq!(normalize(" #netz/außen ").as_deref(), Some("netz/außen"));
        assert_eq!(normalize("vpn"), None);
        assert_eq!(normalize("#12"), None);
        assert_eq!(normalize("#vpn drucker"), None);
    }
}
