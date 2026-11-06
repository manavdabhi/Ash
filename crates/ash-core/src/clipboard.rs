//! Clipboard entry classification: plain text, links and colour codes.
//! (Reading the Windows clipboard lives in the app crate.)

use sha2::{Digest, Sha256};

use crate::types::ClipKind;

/// Longest text Ash keeps in history (characters). Bigger copies are skipped.
pub const MAX_TEXT_CHARS: usize = 200_000;
/// Preview length shown in the list.
pub const PREVIEW_CHARS: usize = 300;

#[derive(Debug, Clone, PartialEq)]
pub struct Classified {
    pub kind: ClipKind,
    /// Normalised `#rrggbb` (or `#rrggbbaa`) for colours.
    pub color: Option<String>,
}

pub fn classify_text(text: &str) -> Classified {
    let t = text.trim();
    if let Some(hex) = parse_color(t) {
        return Classified { kind: ClipKind::Color, color: Some(hex) };
    }
    if is_link(t) {
        return Classified { kind: ClipKind::Link, color: None };
    }
    Classified { kind: ClipKind::Text, color: None }
}

/// A single URL (no spaces), http(s), www., or mailto.
pub fn is_link(t: &str) -> bool {
    if t.is_empty() || t.len() > 4096 || t.chars().any(char::is_whitespace) {
        return false;
    }
    let lower = t.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return t.len() > 8 && t[8..].contains(|c: char| c.is_alphanumeric());
    }
    if lower.starts_with("mailto:") {
        return t.contains('@');
    }
    if let Some(rest) = lower.strip_prefix("www.") {
        return rest.contains('.') && rest.len() > 3;
    }
    false
}

/// Recognise `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb(…)`, `rgba(…)`,
/// `hsl(…)` and `hsla(…)`; return a normalised lowercase hex string.
pub fn parse_color(t: &str) -> Option<String> {
    let t = t.trim().trim_end_matches(';');
    if let Some(hex) = t.strip_prefix('#') {
        if !hex.chars().all(|c| c.is_ascii_hexdigit()) {
            return None;
        }
        return match hex.len() {
            3 | 4 => {
                let expanded: String = hex.chars().flat_map(|c| [c, c]).collect();
                Some(format!("#{}", expanded.to_lowercase()))
            }
            6 | 8 => Some(format!("#{}", hex.to_lowercase())),
            _ => None,
        };
    }
    let lower = t.to_ascii_lowercase();
    let (func, args) = lower.split_once('(')?;
    let args = args.strip_suffix(')')?;
    let parts: Vec<&str> =
        args.split([',', ' ', '/']).filter(|s| !s.is_empty()).collect();
    match func.trim() {
        "rgb" | "rgba" if parts.len() == 3 || parts.len() == 4 => {
            let mut c = [0u8; 3];
            for (i, p) in parts.iter().take(3).enumerate() {
                c[i] = if let Some(pct) = p.strip_suffix('%') {
                    (pct.parse::<f32>().ok()?.clamp(0.0, 100.0) * 2.55).round() as u8
                } else {
                    p.parse::<f32>().ok()?.clamp(0.0, 255.0).round() as u8
                };
            }
            Some(format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2]))
        }
        "hsl" | "hsla" if parts.len() == 3 || parts.len() == 4 => {
            let h = parts[0].trim_end_matches("deg").parse::<f32>().ok()?;
            let s = parts[1].strip_suffix('%')?.parse::<f32>().ok()? / 100.0;
            let l = parts[2].strip_suffix('%')?.parse::<f32>().ok()? / 100.0;
            let (r, g, b) = hsl_to_rgb(h, s.clamp(0.0, 1.0), l.clamp(0.0, 1.0));
            Some(format!("#{r:02x}{g:02x}{b:02x}"))
        }
        _ => None,
    }
}

fn hsl_to_rgb(h: f32, s: f32, l: f32) -> (u8, u8, u8) {
    let h = h.rem_euclid(360.0) / 360.0;
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    let f = |mut t: f32| {
        if t < 0.0 {
            t += 1.0
        }
        if t > 1.0 {
            t -= 1.0
        }
        let v = if t < 1.0 / 6.0 {
            p + (q - p) * 6.0 * t
        } else if t < 0.5 {
            q
        } else if t < 2.0 / 3.0 {
            p + (q - p) * (2.0 / 3.0 - t) * 6.0
        } else {
            p
        };
        (v * 255.0).round() as u8
    };
    (f(h + 1.0 / 3.0), f(h), f(h - 1.0 / 3.0))
}

/// Stable content hash used to de-duplicate history entries.
pub fn content_hash(kind: &str, content: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(kind.as_bytes());
    h.update([0]);
    h.update(content);
    let out = h.finalize();
    out.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// First `PREVIEW_CHARS` characters, whitespace-collapsed.
pub fn preview(text: &str) -> String {
    let mut out = String::new();
    let mut last_space = false;
    for c in text.chars() {
        if out.chars().count() >= PREVIEW_CHARS {
            out.push('…');
            break;
        }
        if c.is_whitespace() {
            if !last_space && !out.is_empty() {
                out.push(' ');
            }
            last_space = true;
        } else {
            out.push(c);
            last_space = false;
        }
    }
    out.trim_end().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colours() {
        assert_eq!(parse_color("#8B5CF6"), Some("#8b5cf6".into()));
        assert_eq!(parse_color("#abc"), Some("#aabbcc".into()));
        assert_eq!(parse_color("rgb(139, 92, 246)"), Some("#8b5cf6".into()));
        assert_eq!(parse_color("rgba(255 0 0 / 0.5)"), Some("#ff0000".into()));
        assert_eq!(parse_color("hsl(0, 100%, 50%)"), Some("#ff0000".into()));
        assert_eq!(parse_color("#12345"), None);
        assert_eq!(parse_color("#ggg"), None);
        assert_eq!(parse_color("hello"), None);
    }

    #[test]
    fn links() {
        assert!(is_link("https://example.com/a?b=c"));
        assert!(is_link("www.example.com"));
        assert!(is_link("mailto:me@example.com"));
        assert!(!is_link("https://"));
        assert!(!is_link("see https://example.com"));
        assert!(!is_link("example"));
    }

    #[test]
    fn classify() {
        assert_eq!(classify_text("  #A78BFA\n").kind, ClipKind::Color);
        assert_eq!(classify_text("https://x.dev").kind, ClipKind::Link);
        assert_eq!(classify_text("just words").kind, ClipKind::Text);
    }

    #[test]
    fn preview_collapses_whitespace() {
        assert_eq!(preview("  a\n\n b\tc "), "a b c");
        let long = "x".repeat(400);
        assert_eq!(preview(&long).chars().count(), PREVIEW_CHARS + 1);
    }

    #[test]
    fn hash_is_stable_and_kind_sensitive() {
        assert_eq!(content_hash("text", b"hi"), content_hash("text", b"hi"));
        assert_ne!(content_hash("text", b"hi"), content_hash("link", b"hi"));
    }
}
