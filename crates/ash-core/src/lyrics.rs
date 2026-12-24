//! Lyrics: reading time-synced (LRC) and plain ones, and finding the right
//! song from whatever a player calls it. Browsers report video titles such as
//! "Full Video: Kesariya | Brahmāstra | Pritam | Arijit Singh" by "T-Series".

use serde::{Deserialize, Serialize};
use serde_json::Value;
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
    /// The lines carry times. Otherwise it's plain text to read along.
    pub synced: bool,
    pub searching: bool,
}

/// One search result to choose from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LyricsHit {
    #[ts(type = "number")]
    pub id: i64,
    pub title: String,
    pub artist: String,
    pub secs: u32,
    pub synced: bool,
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

/// Lyrics text of either kind.
pub fn parse_any(text: &str) -> (Vec<LyricLine>, bool) {
    let timed = parse_lrc(text);
    if !timed.is_empty() {
        return (timed, true);
    }
    let mut out: Vec<LyricLine> = Vec::new();
    for l in text.lines().map(str::trim).filter(|l| !l.starts_with('[')).take(600) {
        // One empty line between verses, none at the start.
        if !(l.is_empty() && out.last().is_none_or(|p| p.text.is_empty())) {
            out.push(LyricLine { at_ms: 0, text: l.to_string() });
        }
    }
    (out, false)
}

// ───────────── what song is this? ─────────────

/// Words that describe the upload, not the song.
const NOISE: &[&str] = &[
    "official", "video", "audio", "music", "lyric", "lyrics", "lyrical", "full", "song", "hd", "hq", "4k", "8k", "uhd", "1080p", "mv", "m/v",
    "visualizer", "visualiser", "with", "teaser", "trailer", "new", "latest", "remastered", "remaster", "explicit", "clean", "version",
    "original", "soundtrack", "ost", "hindi", "urdu", "punjabi", "english", "songs", "status", "jukebox", "live", "slowed", "reverb",
    "performance", "session", "sessions",
];
/// Channels that publish other people's songs.
const LABELS: &[&str] = &[
    "tseries", "tseriesapnapunjab", "sonymusicindia", "sonymusicsouth", "zeemusiccompany", "yrf", "yrfmusic", "speedrecords", "tipsofficial",
    "tipsmusic", "saregama", "saregamamusic", "erosnowmusic", "cokestudio", "cokestudiopakistan", "cokestudioindia", "cokestudiobharat",
    "geetmp3", "whitehillmusic", "desimusicfactory", "vyrloriginals", "ncs", "nocopyrightsounds", "trapnation", "7clouds", "harmusic",
    "timesmusic", "shemaroo", "venus", "ishtarmusic", "junglemusic", "variousartists", "unknownartist",
];

/// Letters and digits only, lower case, common accents removed.
fn norm(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' | 'ā' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'ē' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'ī' => 'i',
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' | 'ō' | 'ø' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'ū' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            c => c,
        })
        .collect()
}

fn words(s: &str) -> Vec<String> {
    s.split(|c: char| !(c.is_alphanumeric() || c == '\'' || c == '’')).map(norm).filter(|w| !w.is_empty()).collect()
}

fn is_noise(word: &str) -> bool {
    let w = word.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase();
    w.is_empty() || NOISE.contains(&w.as_str())
}

/// Take off words about the upload at both ends, and "feat. …".
fn trim_noise(s: &str) -> String {
    let mut w: Vec<&str> = s.split_whitespace().collect();
    if let Some(i) = w.iter().position(|x| matches!(x.to_lowercase().trim_matches('.'), "ft" | "feat" | "featuring")).filter(|i| *i > 0) {
        w.truncate(i);
    }
    let kept = w.clone();
    // "Lyrical: Tum Hi Ho", "Full Video - …"; but a song may really be called "Video Games".
    if let Some(i) = w.iter().position(|x| x.ends_with(':')).filter(|i| *i < 4 && w[..=*i].iter().all(|x| is_noise(x))) {
        w.drain(..=i);
    }
    while w.len() > 1 && is_noise(w[w.len() - 1]) {
        w.pop();
    }
    while w.last().is_some_and(|x| x.chars().all(|c| !c.is_alphanumeric())) {
        w.pop();
    }
    while w.first().is_some_and(|x| x.chars().all(|c| !c.is_alphanumeric())) {
        w.remove(0);
    }
    if w.is_empty() { kept.join(" ") } else { w.join(" ") }.trim_matches(['"', '“', '”', ' ']).to_string()
}

/// "Coke Studio", "Season 14": where it's from, not what it's called.
fn is_series(part: &str) -> bool {
    let n = norm(part);
    LABELS.contains(&n.as_str()) || ["season", "episode"].iter().any(|w| n.strip_prefix(w).is_some_and(|r| !r.is_empty() && r.chars().all(|c| c.is_ascii_digit())))
}

fn without_brackets(title: &str) -> String {
    let mut out = String::new();
    let mut depth = 0;
    for c in title.chars() {
        match c {
            '(' | '[' | '【' => depth += 1,
            ')' | ']' | '】' => depth = (depth - 1).max(0),
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// "Neon Harbor (Official Video) [4K]" → "Neon Harbor".
pub fn clean_title(title: &str) -> String {
    let t = without_brackets(title);
    let first = trim_noise(t.split(['|', '｜', '•']).map(str::trim).find(|s| !s.is_empty()).unwrap_or(""));
    if first.is_empty() { title.trim().to_string() } else { first }
}

/// "ArijitSinghVEVO", "Lumen - Topic", "A, B & C" → the main artist, if it is one.
fn main_artist(artist: &str) -> Option<String> {
    let mut a = artist.trim();
    for tail in [" - Topic", "VEVO", "Vevo", " Official", " official"] {
        a = a.strip_suffix(tail).unwrap_or(a).trim();
    }
    if a.is_empty() || LABELS.contains(&norm(a).as_str()) {
        return None;
    }
    let mut first = a;
    for by in [",", ";", " & ", " x ", " X ", " feat", " ft.", " and ", " / "] {
        first = first.split(by).next().unwrap_or(first).trim();
    }
    Some(if first.is_empty() { a.to_string() } else { first.to_string() })
}

/// A guess at the song: its title and, if known, who sings it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Guess {
    pub title: String,
    pub artist: Option<String>,
}

/// What this could be, best guess first.
pub fn guesses(title: &str, artist: &str) -> Vec<Guess> {
    let who = main_artist(artist);
    let whole = without_brackets(title);
    let parts: Vec<String> = whole.split(['|', '｜', '•']).map(trim_noise).filter(|s| !s.is_empty() && !is_series(s)).collect();
    let first = parts.first().cloned().unwrap_or_else(|| title.trim().to_string());
    let mut out: Vec<Guess> = Vec::new();
    let mut add = |title: &str, artist: Option<&str>| {
        let g = Guess { title: trim_noise(title), artist: artist.map(trim_noise).filter(|a| !a.is_empty()) };
        if !g.title.is_empty() && !out.contains(&g) {
            out.push(g);
        }
    };
    let dash = [" - ", " – ", " — ", " ~ "].iter().find_map(|d| first.split_once(d));
    if let Some((a, b)) = dash {
        // "Artist - Song" is how most videos are named; players name songs "Song - Remastered".
        let named = who.as_deref().is_some_and(|w| norm(a) == norm(w) || norm(w).contains(&norm(a)));
        let flipped = who.as_deref().is_some_and(|w| norm(b).contains(&norm(w)));
        if flipped {
            add(a, who.as_deref());
        } else {
            add(b, Some(a));
            if !named {
                add(a, who.as_deref().or(Some(b)));
            }
        }
    } else {
        add(&first, who.as_deref());
        // "Kesariya | Brahmāstra | Pritam | Arijit Singh": the singer is usually named last.
        for p in parts.iter().skip(1).rev().take(3) {
            add(&first, Some(p));
        }
    }
    add(dash.map_or(first.as_str(), |d| d.1), None);
    out
}

fn likeness(a: &str, b: &str) -> f32 {
    let (na, nb) = (norm(a), norm(b));
    if na.is_empty() || nb.is_empty() {
        return 0.0;
    }
    if na == nb {
        return 1.0;
    }
    let (wa, wb) = (words(a), words(b));
    let both = wa.iter().filter(|w| wb.contains(w)).count() as f32;
    let share = 2.0 * both / (wa.len() + wb.len()).max(1) as f32;
    // "Kesariya" against "Kesariya Dance Mix": perhaps, if nothing better turns up.
    let inside = (na.len() >= 4 && nb.starts_with(&na)) || (nb.len() >= 4 && na.starts_with(&nb));
    if inside { share.max(0.65) } else { share }
}

/// From here on it's surely the song: no need to search further.
pub const SURE: f32 = 6.6;

/// A song lrclib.net knows, compared with what's playing. `None`: not this one.
pub fn rate(hit: &Value, title: &str, artist: &str, secs: u32) -> Option<f32> {
    let t = |k: &str| hit[k].as_str().unwrap_or("");
    let has = |k: &str| hit[k].as_str().is_some_and(|l| !l.trim().is_empty());
    if !has("syncedLyrics") && !has("plainLyrics") {
        return None;
    }
    let name = without_brackets(t("trackName"));
    let title_like = guesses(title, artist).iter().map(|g| likeness(&g.title, &name)).fold(0.0, f32::max);
    if title_like < 0.6 {
        return None;
    }
    // The singer may be anywhere in a video's title.
    let around = words(&format!("{title} {artist}"));
    let singer = words(t("artistName"));
    let glued = norm(&format!("{title} {artist}"));
    let by = if singer.is_empty() {
        0.0
    } else {
        let hits = singer.iter().filter(|w| around.contains(w) || (w.len() >= 4 && glued.contains(w.as_str()))).count();
        // Several singers: one of them is enough.
        (hits as f32 / singer.len().min(2) as f32).min(1.0)
    };
    let off = if secs > 0 { (hit["duration"].as_f64().unwrap_or(0.0) - secs as f64).abs() } else { 8.0 };
    // Another singer's song of the same name only counts if it's as long to the second or two.
    if by < 0.5 && !(off <= 2.0 && title_like > 0.95) {
        return None;
    }
    let near = (1.0 - off as f32 / 20.0).max(0.0);
    // Times only help when it's the same recording.
    let timed = if has("syncedLyrics") && off <= 12.0 { 1.0 } else { 0.0 };
    // A good length can't make up for another title.
    Some(title_like * 3.0 + by * 2.0 + (near + timed * 1.5) * title_like.powi(3))
}

/// The text to use from a result: timed if it fits this recording.
pub fn text_of(hit: &Value, secs: u32) -> Option<&str> {
    let has = |k: &str| hit[k].as_str().filter(|l| !l.trim().is_empty());
    let off = (hit["duration"].as_f64().unwrap_or(0.0) - secs as f64).abs();
    let timed = has("syncedLyrics").filter(|_| secs == 0 || off <= 12.0);
    timed.or(has("plainLyrics")).or(has("syncedLyrics"))
}

pub fn hits(found: &Value) -> Vec<LyricsHit> {
    found
        .as_array()
        .into_iter()
        .flatten()
        .filter(|h| h["syncedLyrics"].is_string() || h["plainLyrics"].is_string())
        .take(12)
        .filter_map(|h| {
            Some(LyricsHit {
                id: h["id"].as_i64()?,
                title: h["trackName"].as_str()?.into(),
                artist: h["artistName"].as_str().unwrap_or("").into(),
                secs: h["duration"].as_f64().unwrap_or(0.0) as u32,
                synced: h["syncedLyrics"].as_str().is_some_and(|l| !l.is_empty()),
            })
        })
        .collect()
}

/// Does `Artist - Title.lrc` (or `Title.lrc`) belong to this song?
pub fn file_matches(stem: &str, title: &str, artist: &str) -> bool {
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

    fn g(title: &str, artist: &str) -> Vec<(String, Option<String>)> {
        guesses(title, artist).into_iter().map(|g| (g.title, g.artist)).collect()
    }

    #[test]
    fn understands_video_titles() {
        let top = |t, a| g(t, a).remove(0);
        let is = |t: &str, a: &str| (t.to_string(), Some(a.to_string()));
        assert_eq!(top("The Weeknd - Blinding Lights (Official Video)", "TheWeekndVEVO"), is("Blinding Lights", "The Weeknd"));
        assert_eq!(top("Blinding Lights", "The Weeknd"), is("Blinding Lights", "The Weeknd"));
        assert_eq!(top("Tum Hi Ho", "Arijit Singh - Topic"), is("Tum Hi Ho", "Arijit Singh"));
        assert_eq!(top("Pasoori - Ali Sethi x Shae Gill", "Ali Sethi"), is("Pasoori", "Ali Sethi"));
        assert_eq!(top("Video Games", "Lana Del Rey").0, "Video Games");
        assert_eq!(top("Blank Space ft. Someone", "Taylor Swift, X"), is("Blank Space", "Taylor Swift"));
        let k = g("Full Video: Kesariya | Brahmāstra | Ranbir Kapoor | Pritam | Arijit Singh", "Sony Music India");
        assert_eq!(k[0].0, "Kesariya");
        assert!(k.contains(&is("Kesariya", "Arijit Singh")), "{k:?}");
        assert_eq!(top("Coke Studio | Season 14 | Pasoori | Ali Sethi x Shae Gill", "Coke Studio Pakistan").0, "Pasoori");
        assert!(g("Song", "").iter().all(|x| x.1.is_none()));
    }

    #[test]
    fn picks_the_right_song() {
        let hit = |t: &str, a: &str, d: f64, synced: bool| {
            serde_json::json!({"id": 1, "trackName": t, "artistName": a, "duration": d,
                "syncedLyrics": synced.then_some("[00:01.00]x"), "plainLyrics": "x"})
        };
        let r = |h: &Value, t, a, s| rate(h, t, a, s);
        let video = "Full Video: Kesariya | Brahmāstra | Pritam | Arijit Singh";
        let right = hit("Kesariya (From \"Brahmastra\")", "Pritam, Arijit Singh", 268.0, true);
        assert!(r(&right, video, "T-Series", 270).is_some());
        assert!(r(&hit("Kesariya", "Somebody Else", 201.0, true), video, "T-Series", 270).is_none(), "a cover");
        assert!(r(&hit("Kesari", "Arijit Singh", 270.0, true), "Tum Hi Ho", "Arijit Singh", 262).is_none());
        let (timed, plain) = (hit("Hello", "Adele", 295.0, true), hit("Hello", "Adele", 295.0, false));
        assert!(r(&timed, "Hello", "Adele", 296) > r(&plain, "Hello", "Adele", 296));
        // The long video cut: its times would be off, so plain text.
        assert_eq!(text_of(&timed, 366), Some("x"));
        assert_eq!(text_of(&timed, 296), Some("[00:01.00]x"));
        assert!(r(&serde_json::json!({"trackName": "Hello", "artistName": "Adele", "instrumental": true}), "Hello", "Adele", 296).is_none());
    }

    #[test]
    fn plain_text() {
        let (l, synced) = parse_any("\n\nOne\nTwo\n\n\nThree\n");
        assert!(!synced);
        assert_eq!(l.iter().map(|x| x.text.as_str()).collect::<Vec<_>>(), ["One", "Two", "", "Three"]);
        assert!(parse_any("[00:01.00]a").1);
    }
}
