//! What the Viewer knows about files: which belong together, which comes next,
//! what was open lately, and old spreadsheets the page can't read itself.

use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use ts_rs::TS;

/// A file that's open in the Viewer. The page asks for its bytes by `id`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FileInfo {
    pub id: u32,
    pub path: String,
    pub name: String,
    /// Lower case, without the dot.
    pub ext: String,
    /// The folder's own name.
    pub folder: String,
    #[ts(type = "number")]
    pub size: u64,
    /// Milliseconds since 1970.
    #[ts(type = "number")]
    pub modified: i64,
    pub read_only: bool,
    /// It came out of an archive or a download: saving asks for a place.
    pub loose: bool,
    /// How it was before the last time it was saved in Ash is still there.
    pub undo: bool,
    /// Where you were in it (the page's own words).
    pub mark: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RecentFile {
    pub path: String,
    pub name: String,
    pub folder: String,
    #[ts(type = "number")]
    pub at: i64,
    #[serde(default)]
    pub mark: Option<String>,
    /// A small picture of it (data URL).
    #[serde(default)]
    pub cover: Option<String>,
    /// 0–1: how far you've read.
    #[serde(default)]
    pub read: f64,
}

/// An app that can open this kind of file too.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct OtherApp {
    pub name: String,
    pub id: String,
}

/// Is Ash what Windows opens files with?
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DefaultState {
    /// Kinds that open in Ash by default.
    pub mine: Vec<String>,
    /// Of these.
    pub all: Vec<String>,
    /// Files opened from apps outside Ash come here too.
    pub everywhere: bool,
}

const RECENT: usize = 80;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Shelfmark {
    pub recent: Vec<RecentFile>,
    /// Files opened from apps outside Ash open in their usual app instead.
    pub only_inside: bool,
}

impl Shelfmark {
    pub fn opened(&mut self, path: &str, now: i64) -> &RecentFile {
        let known = self.recent.iter().position(|r| same_path(&r.path, path)).map(|i| self.recent.remove(i));
        let (folder, name) = split(path);
        let r = known.unwrap_or(RecentFile { path: path.into(), name, folder, at: now, mark: None, cover: None, read: 0.0 });
        self.recent.insert(0, RecentFile { at: now, ..r });
        self.recent.truncate(RECENT);
        &self.recent[0]
    }

    pub fn mark(&mut self, path: &str, mark: Option<String>, cover: Option<String>, read: f64) {
        if let Some(r) = self.recent.iter_mut().find(|r| same_path(&r.path, path)) {
            r.mark = mark.filter(|m| m.len() < 20_000).or(r.mark.take());
            r.cover = cover.filter(|c| c.starts_with("data:image/") && c.len() < 60_000).or(r.cover.take());
            r.read = read.clamp(0.0, 1.0);
        }
    }

    pub fn forget(&mut self, path: Option<&str>) {
        match path {
            Some(p) => self.recent.retain(|r| !same_path(&r.path, p)),
            None => self.recent.clear(),
        }
    }
}

/// Windows doesn't care about case.
pub fn same_path(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// A short name for a path, the same every time.
pub fn key(path: &str) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(path.to_lowercase().as_bytes()).iter().take(12).map(|b| format!("{b:02x}")).collect()
}

/// The folder's own name and the file's.
pub fn split(path: &str) -> (String, String) {
    let mut parts = path.rsplit(['\\', '/']).filter(|p| !p.is_empty());
    let name = parts.next().unwrap_or(path).to_string();
    (parts.next().unwrap_or_default().to_string(), name)
}

pub fn ext(name: &str) -> String {
    split(name).1.rsplit_once('.').filter(|(n, _)| !n.is_empty()).map(|(_, e)| e.to_lowercase()).unwrap_or_default()
}

const BOOKS: &[&str] = &["pdf", "cbz", "cbr", "cb7", "cbt", "epub"];
const PICTURES: &[&str] = &["png", "jpg", "jpeg", "jfif", "gif", "webp", "avif", "bmp", "svg", "ico", "heic", "heif", "tif", "tiff", "jxl"];
const SOUNDS: &[&str] = &["mp3", "m4a", "aac", "flac", "wav", "ogg", "oga", "opus", "weba"];
const FILMS: &[&str] = &["mp4", "webm", "mkv", "mov", "m4v", "ogv"];
const SHEETS: &[&str] = &["xlsx", "xlsm", "xls", "xlsb", "ods", "csv", "tsv"];
const WORDS: &[&str] = &["docx", "pptx", "txt", "md", "log", "json", "rtf"];
const PACKS: &[&str] = &["zip", "rar", "7z", "tar", "gz"];

/// What Windows may be told that Ash opens. Never programs, scripts or web
/// pages: those would stop working as they should.
pub fn offered() -> Vec<&'static str> {
    [BOOKS, SHEETS, WORDS, PICTURES, SOUNDS, FILMS, PACKS].concat()
}

/// May this be opened by itself, when something was downloaded?
pub fn viewable(ext: &str) -> bool {
    offered().contains(&ext)
}

/// The next chapter is any other book; the next picture any other picture.
pub fn together(a: &str, b: &str) -> bool {
    a == b || [BOOKS, PICTURES, SOUNDS, FILMS].iter().any(|f| f.contains(&a) && f.contains(&b))
}

/// "Chapter 2" before "Chapter 10", as people count. "2.5" lies between 2 and 3.
pub fn natural(a: &str, b: &str) -> Ordering {
    let (a, b) = (a.to_lowercase(), b.to_lowercase());
    let (mut x, mut y) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (x.peek().copied(), y.peek().copied()) {
            (None, None) => return a.cmp(&b),
            (None, _) => return Ordering::Less,
            (_, None) => return Ordering::Greater,
            (Some(p), Some(q)) if p.is_ascii_digit() && q.is_ascii_digit() => {
                let number = |i: &mut std::iter::Peekable<std::str::Chars>| {
                    let mut n = String::new();
                    while let Some(c) = i.next_if(char::is_ascii_digit) {
                        n.push(c);
                    }
                    n.trim_start_matches('0').to_string()
                };
                let (n, m) = (number(&mut x), number(&mut y));
                let o = n.len().cmp(&m.len()).then_with(|| n.cmp(&m));
                if o != Ordering::Equal {
                    return o;
                }
            }
            (Some(p), Some(q)) => {
                if p != q {
                    // "Ch 2.pdf" comes before "Ch 2 extra.pdf" and "Ch 2.5.pdf".
                    return p.cmp(&q);
                }
                x.next();
                y.next();
            }
        }
    }
}

/// The names in order, without their endings deciding.
pub fn sorted(mut names: Vec<String>) -> Vec<String> {
    let stem = |n: &str| n.rsplit_once('.').map_or(n.to_string(), |(s, _)| s.to_string());
    names.sort_by(|a, b| natural(&stem(a), &stem(b)).then_with(|| natural(a, b)));
    names
}

/// The file `step` places after `name` among those it belongs with.
pub fn neighbour(names: Vec<String>, name: &str, step: i32) -> Option<String> {
    let kind = ext(name);
    let mine = sorted(names.into_iter().filter(|n| together(&ext(n), &kind)).collect());
    let at = mine.iter().position(|n| same_path(n, name))?;
    mine.get(usize::try_from(at as i64 + step as i64).ok()?).cloned()
}

// ───────────── old spreadsheets ─────────────

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlainSheet {
    pub name: String,
    /// Text, number, or yes/no as they're in the file.
    #[ts(type = "(string | number | boolean | null)[][]")]
    pub rows: Vec<Vec<serde_json::Value>>,
}

/// .xls, .xlsb and .ods: what's in their cells.
pub fn sheets(bytes: Vec<u8>) -> Result<Vec<PlainSheet>, String> {
    use calamine::{Data, Reader};
    let mut book = calamine::open_workbook_auto_from_rs(std::io::Cursor::new(bytes)).map_err(|e| format!("This table can't be read: {e}"))?;
    let mut out = vec![];
    for name in book.sheet_names() {
        let Ok(range) = book.worksheet_range(&name) else { continue };
        let (r0, c0) = range.start().unwrap_or_default();
        let mut rows: Vec<Vec<serde_json::Value>> = vec![vec![]; r0 as usize];
        for row in range.rows().take(200_000) {
            let mut cells = vec![serde_json::Value::Null; c0 as usize];
            cells.extend(row.iter().map(|c| match c {
                Data::Empty => serde_json::Value::Null,
                Data::Int(i) => (*i).into(),
                Data::Float(f) => serde_json::Number::from_f64(*f).map_or(serde_json::Value::Null, Into::into),
                Data::Bool(b) => (*b).into(),
                Data::DateTime(d) => d.as_datetime().map(|t| t.format("%Y-%m-%d %H:%M").to_string().trim_end_matches(" 00:00").to_string()).unwrap_or_else(|| d.to_string()).into(),
                other => other.to_string().into(),
            }));
            rows.push(cells);
        }
        out.push(PlainSheet { name, rows });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chapters_follow_each_other() {
        let all: Vec<String> = ["Ch 10.pdf", "Ch 2.pdf", "Ch 1.cbz", "Ch 2.5.pdf", "ch 3.PDF", "notes.txt", "cover.jpg"].map(String::from).to_vec();
        let next = |n: &str, s| neighbour(all.clone(), n, s);
        assert_eq!(next("Ch 1.cbz", 1).as_deref(), Some("Ch 2.pdf"));
        assert_eq!(next("Ch 2.pdf", 1).as_deref(), Some("Ch 2.5.pdf"));
        assert_eq!(next("Ch 2.5.pdf", 1).as_deref(), Some("ch 3.PDF"));
        assert_eq!(next("Ch 3.pdf", 1).as_deref(), Some("Ch 10.pdf"));
        assert_eq!(next("Ch 10.pdf", 1), None);
        assert_eq!(next("Ch 1.cbz", -1), None);
        assert_eq!(next("cover.jpg", 1), None);
        assert_eq!(natural("a007", "a7b"), Ordering::Less);
    }

    #[test]
    fn names_and_endings() {
        assert_eq!(split(r"C:\Comics\One Piece\Ch 1.pdf"), ("One Piece".into(), "Ch 1.pdf".into()));
        assert_eq!(ext(r"C:\a.b\Read.Me.TXT"), "txt");
        assert_eq!(ext(".gitignore"), "");
        for never in ["exe", "bat", "js", "html", "lnk", "reg", "msi", "ps1", ""] {
            assert!(!viewable(never), "{never}");
        }
    }

    #[test]
    fn remembers_where_you_were() {
        let mut s = Shelfmark::default();
        s.opened(r"C:\x\A.pdf", 1);
        s.opened(r"C:\x\B.pdf", 2);
        s.mark(r"c:\X\a.PDF", Some("p3".into()), Some("data:image/jpeg;base64,AA".into()), 0.4);
        s.mark(r"c:\X\a.PDF", None, Some("https://x".into()), 7.0);
        let a = s.opened(r"C:\x\a.pdf", 3).clone();
        assert_eq!((a.mark.as_deref(), a.cover.is_some(), a.read, a.at), (Some("p3"), true, 1.0, 3));
        assert_eq!(s.recent.len(), 2);
        for i in 0..200 {
            s.opened(&format!("C:\\{i}"), 4);
        }
        assert_eq!(s.recent.len(), RECENT);
        s.forget(None);
        assert!(s.recent.is_empty());
    }

    #[test]
    fn rubbish_is_not_a_table() {
        assert!(sheets(vec![1, 2, 3]).is_err());
    }
}
