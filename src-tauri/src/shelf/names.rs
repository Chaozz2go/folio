//! Naming helpers: order prefixes, safe names and the book color palette.

use std::collections::HashSet;
use std::fs;
use std::path::Path;

/// Colors for books without an explicit `farbe`, in order.
pub const PALETTE: [&str; 8] = [
    "#c0392b", "#2980b9", "#27ae60", "#f39c12", "#8e44ad", "#16a085", "#d35400", "#2c3e50",
];

/// Splits a leading order prefix ("01 Einstieg") into its number and the rest.
/// Any run of ASCII digits followed by a space counts as a prefix.
pub fn split_prefix(name: &str) -> (Option<u32>, &str) {
    let digits = name.bytes().take_while(u8::is_ascii_digit).count();
    if digits == 0 || name.as_bytes().get(digits) != Some(&b' ') {
        return (None, name);
    }
    match name[..digits].parse::<u32>() {
        Ok(n) => (Some(n), &name[digits + 1..]),
        Err(_) => (None, name),
    }
}

/// Formats an order prefix: two digits, or three once `total` exceeds 99.
pub fn format_prefix(n: u32, total: usize) -> String {
    let width = if total > 99 { 3 } else { 2 };
    format!("{n:0width$}")
}

/// Deterministic palette color for a name (FNV-1a hash, stable across runs).
pub fn color_for(name: &str) -> &'static str {
    let mut hash: u32 = 0x811c_9dc5;
    for b in name.bytes() {
        hash ^= u32::from(b);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    PALETTE[(hash % PALETTE.len() as u32) as usize]
}

/// Makes a user title safe as a file or folder name on all platforms.
/// Forbidden characters become "-", leading/trailing dots and spaces are
/// dropped, reserved Windows device names get a "_" suffix.
pub fn sanitize_name(title: &str) -> String {
    let replaced: String = title
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '-' } else { c })
        .collect();
    let trimmed = replaced.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if trimmed.is_empty() {
        return "Unbenannt".to_string();
    }
    let device = trimmed.split('.').next().unwrap_or("").to_uppercase();
    let numbered = |prefix: &str| {
        device.strip_prefix(prefix).is_some_and(|d| matches!(d.as_bytes(), [b'1'..=b'9']))
    };
    let reserved = matches!(device.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || numbered("COM")
        || numbered("LPT");
    if reserved { format!("{trimmed}_") } else { trimmed.to_string() }
}

/// Image file names must be usable as a plain Markdown link destination, so
/// they only contain `[A-Za-z0-9._-]`: every other character becomes "-",
/// runs of "-" collapse, and leading/trailing "-" or "." are dropped.
/// Returns the first free name `stem[-n][.ext]` in `dir` (case-insensitive);
/// the extension is lowercased.
pub fn unique_image_name(dir: &Path, stem: &str, ext: &str) -> String {
    let mut safe = String::new();
    for c in stem.chars() {
        let c = if c.is_ascii_alphanumeric() || c == '.' || c == '_' { c } else { '-' };
        if !(c == '-' && safe.ends_with('-')) {
            safe.push(c);
        }
    }
    let safe = safe.trim_matches(|c| c == '-' || c == '.');
    // Also covers reserved Windows device names ("con" -> "con_").
    let base = if safe.is_empty() { "bild".to_string() } else { sanitize_name(safe) };
    let ext: String = ext
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(10)
        .collect::<String>()
        .to_ascii_lowercase();
    let suffix = if ext.is_empty() { String::new() } else { format!(".{ext}") };
    let taken = taken_names(dir);
    (1u32..)
        .map(|n| if n == 1 { format!("{base}{suffix}") } else { format!("{base}-{n}{suffix}") })
        .find(|candidate| !taken.contains(&candidate.to_lowercase()))
        .expect("unbounded range")
}

fn taken_names(dir: &Path) -> HashSet<String> {
    fs::read_dir(dir)
        .map(|rd| {
            rd.flatten().map(|e| e.file_name().to_string_lossy().to_lowercase()).collect()
        })
        .unwrap_or_default()
}

/// First free file name `base[ (n)][.ext]` in `dir`, compared case-insensitively.
/// `ext` may be given with or without the leading dot; the result includes it.
pub fn unique_name(dir: &Path, base: &str, ext: &str) -> String {
    let ext = ext.trim_start_matches('.');
    let suffix = if ext.is_empty() { String::new() } else { format!(".{ext}") };
    let taken = taken_names(dir);
    (1u32..)
        .map(|n| if n == 1 { format!("{base}{suffix}") } else { format!("{base} ({n}){suffix}") })
        .find(|candidate| !taken.contains(&candidate.to_lowercase()))
        .expect("unbounded range")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_examples() {
        assert_eq!(sanitize_name("Notizen: 2026"), "Notizen- 2026");
        assert_eq!(sanitize_name("CON"), "CON_");
        assert_eq!(sanitize_name("com1"), "com1_");
        assert_eq!(sanitize_name("Console"), "Console");
        assert_eq!(sanitize_name("  ...  "), "Unbenannt");
        assert_eq!(sanitize_name("a/b\\c"), "a-b-c");
        assert_eq!(sanitize_name("Ende."), "Ende");
    }

    #[test]
    fn unique_name_counts_up_case_insensitively() {
        let tmp = tempfile::TempDir::new().unwrap();
        assert_eq!(unique_name(tmp.path(), "Kochen", ""), "Kochen");
        fs::create_dir(tmp.path().join("kochen")).unwrap();
        assert_eq!(unique_name(tmp.path(), "Kochen", ""), "Kochen (2)");
        fs::write(tmp.path().join("a.png"), "").unwrap();
        assert_eq!(unique_name(tmp.path(), "a", "png"), "a (2).png");
        assert_eq!(unique_name(tmp.path(), "a", ".png"), "a (2).png");
    }

    #[test]
    fn split_prefix_cases() {
        assert_eq!(split_prefix("01 Einstieg"), (Some(1), "Einstieg"));
        assert_eq!(split_prefix("120 X"), (Some(120), "X"));
        assert_eq!(split_prefix("Notizen"), (None, "Notizen"));
        assert_eq!(split_prefix("2026 Pläne"), (Some(2026), "Pläne"));
        assert_eq!(split_prefix("01Einstieg"), (None, "01Einstieg"));
        assert_eq!(split_prefix("99999999999 X"), (None, "99999999999 X"));
    }

    #[test]
    fn format_prefix_widths() {
        assert_eq!(format_prefix(1, 5), "01");
        assert_eq!(format_prefix(7, 120), "007");
        assert_eq!(format_prefix(99, 99), "99");
        assert_eq!(format_prefix(1, 100), "001");
    }

    #[test]
    fn color_for_is_stable_and_in_palette() {
        assert_eq!(color_for("Rust"), color_for("Rust"));
        assert!(PALETTE.contains(&color_for("Rust")));
        assert!(PALETTE.contains(&color_for("")));
    }
}
