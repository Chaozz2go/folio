//! Naming helpers: order prefixes and the book color palette.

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

#[cfg(test)]
mod tests {
    use super::*;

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
