//! Time-synced lyrics (LRC): parsing, and matching a song to a file name.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LyricLine {
    pub at_ms: u32,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Lyrics {
    /// The song these belong to: `title\u{1}artist`.
    pub key: String,
    pub lines: Vec<LyricLine>,
    pub searching: bool,
}

pub fn song_key(title: &str, artist: &str) -> String {
    format!("{title}\u{1}{artist}")
}

/// `[mm:ss.xx] words`, several stamps per line allowed; sorted by time.
pub fn parse_lrc(text: &str) -> Vec<LyricLine> {
    let mut out = Vec::new();
    let mut offset = 0i64;
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut stamps = Vec::new();
        while let Some(body) = rest.strip_prefix('[') {
            let Some((tag, after)) = body.split_once(']') else { break };
            if let Some(ms) = stamp(tag) {
                stamps.push(ms);
            } else if let Some(v) = tag.strip_prefix("offset:") {
                offset = v.trim().parse().unwrap_or(0);
            } else {
                break;
            }
            rest = after.trim_start();
        }
        for ms in stamps {
            out.push(LyricLine { at_ms: (ms - offset).max(0) as u32, text: rest.trim().to_string() });
        }
    }
    out.sort_by_key(|l| l.at_ms);
    out.truncate(1000);
    out
}

fn stamp(tag: &str) -> Option<i64> {
    let (m, s) = tag.split_once(':')?;
    let m: i64 = m.parse().ok()?;
    let s: f64 = s.parse().ok()?;
    (m < 600 && (0.0..60.0).contains(&s)).then_some(m * 60_000 + (s * 1000.0).round() as i64)
}

/// "Neon Harbor (Official Video) [4K]" → "Neon Harbor".
pub fn clean_title(title: &str) -> String {
    let mut out = String::new();
    let mut depth = 0;
    for c in title.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    let out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if out.is_empty() { title.trim().to_string() } else { out }
}

/// Does `Artist - Title.lrc` (or `Title.lrc`) belong to this song?
pub fn file_matches(stem: &str, title: &str, artist: &str) -> bool {
    let norm = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let (s, t, a) = (norm(stem), norm(&clean_title(title)), norm(artist));
    !t.is_empty() && (s == t || s == format!("{a}{t}") || s == format!("{t}{a}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lrc() {
        let l = parse_lrc("[ti:Song]\n[00:12.50] First\n[01:02.00][00:30]Chorus\n\n[00:20.1]\nplain");
        assert_eq!(l.iter().map(|x| (x.at_ms, x.text.as_str())).collect::<Vec<_>>(), [(12500, "First"), (20100, ""), (30000, "Chorus"), (62000, "Chorus")]);
        assert_eq!(parse_lrc("[offset:500]\n[00:01.00]a")[0].at_ms, 500);
        assert!(parse_lrc("no stamps").is_empty());
    }

    #[test]
    fn matches_files() {
        assert_eq!(clean_title("Neon Harbor (Official Video) [4K]"), "Neon Harbor");
        assert!(file_matches("Lumen - Neon Harbor", "Neon Harbor (Live)", "Lumen"));
        assert!(!file_matches("Other - Song", "Neon Harbor", "Lumen"));
    }
}
