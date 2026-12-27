//! Websites inside Ash: what a pasted link means, which addresses may load,
//! and what a page says about itself (its name, icon and colours). Nothing
//! here touches the network.

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use url::Url;

/// A website kept in the Apps section.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SavedSite {
    /// Made from the link: the same page can't be kept twice.
    pub id: String,
    pub name: String,
    pub url: String,
    /// Small picture as a data URL.
    pub icon: Option<String>,
    /// Its own colour, for the light around it.
    pub color: String,
    /// Leave its looks alone: no dark mode or other changes by Ash.
    #[serde(default)]
    pub plain: bool,
}

/// What a page inside Ash is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum PageKind {
    /// A website in the Apps section.
    Site,
    /// Plays music, out of sight.
    Music,
    /// The video wall.
    Wall,
    /// A video on the wall that only plays on its own page.
    Tile,
}

/// How a page inside Ash is doing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PageState {
    pub key: String,
    pub kind: PageKind,
    /// Which website it is (only for `Site`).
    pub site: Option<SavedSite>,
    /// Running, even if not on screen.
    pub open: bool,
    pub loading: bool,
    /// Something can be seen: until then the page stays covered.
    pub ready: bool,
    /// Why it can't be shown, for people.
    pub error: Option<String>,
    pub unread: u32,
    pub title: String,
    /// There's a page to go back to.
    pub back: bool,
    /// The site wanted to open this address in a window of its own.
    pub popup: Option<String>,
    /// It wants you to sign in first (Settings → Web & accounts).
    pub signin: bool,
}

/// Who is signed in on the pages inside Ash. Only the addresses are kept, to
/// show them; the sign-ins themselves are in the pages' own profile.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct Accounts {
    pub google: Vec<String>,
    pub spotify: bool,
    /// Its sign-in window is open.
    #[serde(skip_deserializing)]
    pub signing_in: bool,
}

/// The ad blocker, for Settings.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Shield {
    /// Requests stopped since Ash started.
    #[ts(type = "number")]
    pub blocked: u64,
    /// When the lists were fetched (Unix ms).
    #[ts(type = "number | null")]
    pub updated: Option<i64>,
    pub updating: bool,
}

/// The e-mail addresses in Google's answer to "who is signed in?".
pub fn emails(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for w in text.split(['"', '\\', ',', '[', ']']) {
        let Some((name, host)) = w.split_once('@') else { continue };
        let fine = |s: &str, more: &[char]| !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || more.contains(&c));
        if w.len() <= 254 && fine(name, &['.', '_', '-', '+', '\'']) && fine(host, &['.', '-']) && host.contains('.') && !out.iter().any(|o| o == w) {
            out.push(w.to_string());
        }
    }
    out.truncate(10);
    out
}

/// The web apps of the chats you can answer from Ash, by the key their
/// messages have.
const CHATS: &[(&str, &str, &str)] = &[
    ("discord", "Discord", "https://discord.com/app"),
    ("whatsapp", "WhatsApp", "https://web.whatsapp.com/"),
    ("instagram", "Instagram", "https://www.instagram.com/direct/inbox/"),
    ("telegram", "Telegram", "https://web.telegram.org/a/"),
    ("messenger", "Messenger", "https://www.facebook.com/messages/"),
    ("facebook", "Facebook", "https://www.facebook.com/messages/"),
    ("snapchat", "Snapchat", "https://www.snapchat.com/web"),
    ("x", "X", "https://x.com/messages"),
    ("linkedin", "LinkedIn", "https://www.linkedin.com/messaging/"),
    ("slack", "Slack", "https://app.slack.com/client"),
    ("teams", "Teams", "https://teams.microsoft.com/v2/"),
];

/// (name, address) of a chat app's website.
pub fn chat(key: &str) -> Option<(&'static str, &'static str)> {
    CHATS.iter().find(|c| c.0 == key).map(|c| (c.1, c.2))
}

/// The colours of well-known places; others go by their icon.
const COLORS: &[(&str, &str)] = &[
    ("youtube.com", "#ff0033"),
    ("youtu.be", "#ff0033"),
    ("twitch.tv", "#9146ff"),
    ("vimeo.com", "#17d5ff"),
    ("dailymotion.com", "#0a84ff"),
    ("tiktok.com", "#fe2c55"),
    ("instagram.com", "#e1306c"),
    ("facebook.com", "#1877f2"),
    ("fb.watch", "#1877f2"),
    ("reddit.com", "#ff4500"),
    ("streamable.com", "#0f90fa"),
    ("loom.com", "#625df5"),
    ("kick.com", "#53fc18"),
    ("netflix.com", "#e50914"),
    ("spotify.com", "#1db954"),
    ("soundcloud.com", "#ff5500"),
    ("discord.com", "#5865f2"),
    ("whatsapp.com", "#25d366"),
    ("telegram.org", "#2aabee"),
    ("linkedin.com", "#0a66c2"),
    ("github.com", "#a78bfa"),
    ("x.com", "#a1a1aa"),
    ("twitter.com", "#a1a1aa"),
];

/// Ash's own purple, for places without a colour.
pub const PURPLE: &str = "#8b5cf6";

pub fn color_of(host: &str) -> Option<&'static str> {
    COLORS.iter().find(|(d, _)| in_domain(host, d)).map(|(_, c)| *c)
}

/// `host` is `domain` or a part of it.
pub fn in_domain(host: &str, domain: &str) -> bool {
    host == domain || host.strip_suffix(domain).is_some_and(|r| r.ends_with('.'))
}

/// A link as people paste it: the scheme may be missing.
pub fn parse_link(text: &str) -> Option<Url> {
    let t = text.trim();
    if t.is_empty() || t.len() > 4096 || t.contains(char::is_whitespace) || t.contains(['"', '<', '>', '\\']) {
        return None;
    }
    let u = if t.contains("://") { Url::parse(t) } else { Url::parse(&format!("https://{t}")) }.ok()?;
    let host = u.host_str()?;
    let place = host.contains('.') || host == "localhost" || host.starts_with('[');
    (may_load(&u) && place && !host.ends_with('.') && u.username().is_empty() && u.password().is_none()).then_some(u)
}

/// May this address load in a page inside Ash? The web, but never Ash's own
/// pages: those may talk to Ash.
pub fn may_load(u: &Url) -> bool {
    if u.as_str() == "about:blank" {
        return true;
    }
    let host = u.host_str().unwrap_or_default().trim_end_matches('.');
    matches!(u.scheme(), "https" | "http") && !["tauri.localhost", "ipc.localhost", "asset.localhost"].contains(&host)
}

/// Short and always the same for the same text.
pub fn short_hash(text: &str) -> String {
    let h = text.bytes().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100_0000_01b3));
    format!("{:08x}", (h ^ (h >> 32)) as u32)
}

/// The website a pasted link means.
pub fn site_link(text: &str) -> Option<SavedSite> {
    let u = parse_link(text)?;
    let host = u.host_str()?.trim_start_matches("www.").to_string();
    let slug: String = host.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).take(60).collect();
    let front = matches!(u.path(), "/" | "") && u.query().is_none() && u.fragment().is_none() && u.port().is_none();
    let id = if front { slug } else { format!("{slug}-{}", short_hash(u.as_str())) };
    Some(SavedSite { id, name: host_name(&host), color: color_of(&host).unwrap_or(PURPLE).into(), url: u.into(), icon: None, plain: false })
}

/// "mail.example.co.uk" → "Example": a name until the page tells its own.
pub fn host_name(host: &str) -> String {
    let base = base_domain(host);
    let word = base.split('.').next().unwrap_or(&base);
    let mut c = word.chars();
    match c.next() {
        Some(f) if word.parse::<u32>().is_err() => f.to_uppercase().collect::<String>() + c.as_str(),
        _ => host.to_string(),
    }
}

/// The part of a host that belongs to one owner: "a.b.example.co.uk" → "example.co.uk".
fn base_domain(host: &str) -> String {
    let parts: Vec<&str> = host.trim_end_matches('.').split('.').collect();
    let n = parts.len();
    if n <= 2 || parts.iter().all(|p| p.parse::<u8>().is_ok()) {
        return parts.join(".");
    }
    let wide = parts[n - 1].len() == 2 && matches!(parts[n - 2], "co" | "com" | "org" | "net" | "gov" | "edu" | "ac" | "gob" | "or" | "ne");
    parts[n - if wide { 3 } else { 2 }..].join(".")
}

pub fn same_site(a: &Url, b: &Url) -> bool {
    matches!((a.host_str(), b.host_str()), (Some(a), Some(b)) if base_domain(a) == base_domain(b))
}

/// Google's sign-in, which also passes through your country's own address
/// (accounts.google.co.in).
pub fn is_google_signin(host: &str) -> bool {
    let Some(end) = host.strip_prefix("accounts.google.") else { return false };
    let country = |s: &str| s.len() == 2 && s.bytes().all(|b| b.is_ascii_lowercase());
    match end.split_once('.') {
        None => end == "com" || country(end),
        Some((a, b)) => matches!(a, "co" | "com") && country(b),
    }
}

/// Places a site sends you to for signing in: these may be windows of their own.
pub fn is_signin(u: &Url) -> bool {
    const PLACES: &[(&str, &str)] = &[
        ("appleid.apple.com", ""),
        ("login.microsoftonline.com", ""),
        ("login.live.com", ""),
        ("accounts.spotify.com", ""),
        ("id.twitch.tv", ""),
        ("www.facebook.com", "/v"),
        ("www.facebook.com", "/dialog/oauth"),
        ("www.facebook.com", "/login"),
        ("github.com", "/login"),
        ("discord.com", "/oauth2"),
        ("discord.com", "/login"),
        ("x.com", "/i/oauth2"),
        ("api.twitter.com", "/oauth"),
    ];
    let host = u.host_str().unwrap_or_default();
    u.scheme() == "https" && (is_google_signin(host) || PLACES.iter().any(|(h, p)| *h == host && u.path().starts_with(p)))
}

/// Unread count from a page's title, as web apps write it: "(3) Discord".
/// A bare dot ("• Discord") counts as one.
pub fn unread_in_title(title: &str) -> u32 {
    let t = title.trim_start();
    if t.starts_with('•') {
        return 1;
    }
    t.strip_prefix('(')
        .and_then(|r| r.split_once(')'))
        .map(|(n, _)| n.trim_end_matches('+').parse().unwrap_or(0))
        .unwrap_or(0)
}

// ───────────── what a page says about itself ─────────────

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PageFacts {
    pub title: String,
    /// The site's own name ("GitHub").
    pub site_name: String,
    /// A large picture of what's on the page.
    pub image: Option<String>,
    /// Icons, the best first.
    pub icons: Vec<String>,
}

/// Reads a page's head: titles, pictures, icons.
pub fn page_facts(html: &str, at: &Url) -> PageFacts {
    let mut f = PageFacts::default();
    let mut icons: Vec<(u32, String)> = Vec::new();
    let mut plain_title = String::new();
    let link = |v: &str| at.join(v.trim()).ok().filter(may_load).map(String::from);
    let mut rest = html;
    while let Some(i) = rest.find('<') {
        rest = &rest[i + 1..];
        let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric()).take(8).collect::<String>().to_ascii_lowercase();
        match name.as_str() {
            "title" if plain_title.is_empty() => {
                if let Some((t, _)) = rest.split_once('>').and_then(|(_, r)| r.split_once("</")) {
                    plain_title = clean(t);
                }
            }
            "meta" => {
                let a = attributes(rest);
                let get = |k: &str| a.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
                let (Some(what), Some(v)) = (get("property").or_else(|| get("name")), get("content")) else { continue };
                match what.to_ascii_lowercase().as_str() {
                    "og:title" => f.title = clean(v),
                    "twitter:title" if f.title.is_empty() => f.title = clean(v),
                    "og:site_name" | "application-name" if f.site_name.is_empty() => f.site_name = clean(v),
                    "og:image" | "og:image:url" | "twitter:image" if f.image.is_none() => f.image = link(v),
                    _ => {}
                }
            }
            "link" => {
                let a = attributes(rest);
                let get = |k: &str| a.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str()).unwrap_or_default();
                let rel = get("rel").to_ascii_lowercase();
                let svg = get("type").contains("svg") || get("href").split('?').next().is_some_and(|h| h.ends_with(".svg"));
                if !rel.split_whitespace().any(|r| r == "icon" || r.starts_with("apple-touch-icon")) || svg {
                    continue;
                }
                let size = get("sizes").split(['x', 'X']).next().and_then(|n| n.parse().ok());
                let size: u32 = size.unwrap_or(if rel.contains("apple") { 180 } else { 32 });
                if let Some(u) = link(get("href")) {
                    // Around 180 is what we need; a huge one only costs time.
                    icons.push((if size > 256 { 100 } else { size }, u));
                }
            }
            "body" => break,
            _ => {}
        }
    }
    if f.title.is_empty() {
        f.title = plain_title;
    }
    icons.sort_by_key(|(s, _)| std::cmp::Reverse(*s));
    f.icons = icons.into_iter().map(|(_, u)| u).take(3).chain(link("/favicon.ico")).collect();
    f
}

/// `name="value"` pairs of the tag that starts here.
fn attributes(tag: &str) -> Vec<(String, String)> {
    let b = tag.as_bytes();
    let mut i = b.iter().position(|c| !c.is_ascii_alphanumeric()).unwrap_or(b.len());
    let mut out = Vec::new();
    while i < b.len() && b[i] != b'>' && out.len() < 24 {
        if b[i].is_ascii_whitespace() || b[i] == b'/' {
            i += 1;
            continue;
        }
        let from = i;
        while i < b.len() && !b[i].is_ascii_whitespace() && !matches!(b[i], b'=' | b'>') {
            i += 1;
        }
        let name = tag[from..i].to_ascii_lowercase();
        let mut value = String::new();
        if i < b.len() && b[i] == b'=' {
            i += 1;
            let (from, end) = match b.get(i) {
                Some(q @ (b'"' | b'\'')) => {
                    let from = i + 1;
                    (from, b[from..].iter().position(|c| c == q).map_or(b.len(), |n| from + n))
                }
                _ => (i, b[i..].iter().position(|c| c.is_ascii_whitespace() || *c == b'>').map_or(b.len(), |n| i + n)),
            };
            value = clean(&tag[from..end]);
            i = end + 1;
        }
        // Not moving on would never end.
        if name.is_empty() && value.is_empty() {
            i += 1;
        }
        out.push((name, value));
    }
    out
}

/// Text as people read it: entities undone, one line, not endless.
pub fn clean(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i + 1..];
        let end = rest.find(';').filter(|e| *e <= 8);
        let c = end.and_then(|e| {
            let n = &rest[..e];
            match n {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "nbsp" => Some(' '),
                "middot" => Some('·'),
                "ndash" => Some('–'),
                "mdash" => Some('—'),
                _ => {
                    let n = n.strip_prefix('#')?;
                    let code = match n.strip_prefix(['x', 'X']) {
                        Some(h) => u32::from_str_radix(h, 16).ok()?,
                        None => n.parse().ok()?,
                    };
                    char::from_u32(code)
                }
            }
        });
        match (c, end) {
            (Some(c), Some(e)) => {
                out.push(c);
                rest = &rest[e + 1..];
            }
            _ => out.push('&'),
        }
    }
    out.push_str(rest);
    let line = out.split(|c: char| c.is_whitespace() || c.is_control()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    line.chars().take(200).collect()
}

/// An icon's colour as a light on black: no greys, and dark ones brighter.
pub fn glow(hex: &str) -> Option<String> {
    let v = u32::from_str_radix(hex.strip_prefix('#').filter(|h| h.len() == 6)?, 16).ok()?;
    let c = [v >> 16, v >> 8 & 255, v & 255];
    let (max, min) = (*c.iter().max()?, *c.iter().min()?);
    if max < 20 || (max - min) * 100 < max * 30 {
        return None;
    }
    let [r, g, b] = c.map(|x| if max < 200 { x * 200 / max } else { x });
    Some(format!("#{r:02x}{g:02x}{b:02x}"))
}

/// A short name for a site: its own, or the end or start of its title
/// ("Inbox - Gmail" → "Gmail"), or its address.
pub fn site_name(f: &PageFacts, host: &str) -> String {
    if (1..=28).contains(&f.site_name.chars().count()) {
        return f.site_name.clone();
    }
    let known = host_name(host.trim_start_matches("www."));
    let parts: Vec<&str> = f.title.split([" - ", " | ", " – ", " — ", " · ", ": "].map(|s| s.to_string()).iter().find(|s| f.title.contains(s.as_str())).map_or("\n", |s| s.as_str())).map(str::trim).collect();
    let squeeze = |s: &str| s.to_lowercase().replace([' ', '-', '.'], "");
    if let Some(p) = parts.iter().find(|p| squeeze(p).contains(&squeeze(&known)) && p.chars().count() <= 28) {
        return p.to_string();
    }
    // "… from the Guardian" → theguardian.com.
    let words: Vec<&str> = f.title.split_whitespace().collect();
    let written = (0..words.len()).flat_map(|i| (i + 1..=words.len().min(i + 4)).map(move |j| (i, j))).map(|(i, j)| words[i..j].join(" ")).find(|w| squeeze(w) == squeeze(&known));
    if let Some(w) = written {
        let mut c = w.chars();
        return c.next().map(|a| a.to_uppercase().chain(c).collect()).unwrap_or(known);
    }
    known
}

/// "a%20b" → "a b".
pub fn percent_decoded(text: &str) -> String {
    let b = text.as_bytes();
    let hex = |i: usize| b.get(i).and_then(|c| (*c as char).to_digit(16));
    let (mut out, mut i) = (Vec::with_capacity(b.len()), 0);
    while i < b.len() {
        match (b[i], hex(i + 1), hex(i + 2)) {
            (b'%', Some(x), Some(y)) => {
                out.push((x * 16 + y) as u8);
                i += 3;
            }
            (c, ..) => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    #[test]
    fn names_in_headers() {
        assert_eq!(super::percent_decoded("B%C3%BCcher%20100%25.pdf"), "Bücher 100%.pdf");
        assert_eq!(super::percent_decoded("50%"), "50%");
        assert_eq!(super::percent_decoded("%zz%4"), "%zz%4");
    }

    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn who_is_signed_in() {
        let t = r#"["gaia.l.a.r",[["gaia.l.a",1,"Ann B","ann.b+x@gmail.com","https://lh3.googleusercontent.com/a@b/x",1,0,0],["gaia.l.a",1,"C","c@school.edu.pk","",1],["gaia.l.a",1,"C","c@school.edu.pk"]]]"#;
        assert_eq!(emails(t), ["ann.b+x@gmail.com", "c@school.edu.pk"]);
        assert!(emails(r#"["gaia.l.a.r",[]]"#).is_empty());
    }

    #[test]
    fn links_to_websites() {
        let s = site_link("example.com").unwrap();
        assert_eq!((s.id.as_str(), s.name.as_str(), s.url.as_str(), s.color.as_str()), ("example-com", "Example", "https://example.com/", PURPLE));
        assert_eq!(site_link(" https://www.example.com/ ").unwrap().id, "example-com");
        assert_eq!(site_link("https://mail.google.com/mail/u/0/").unwrap().name, "Google");
        assert_eq!(site_link("https://www.youtube.com/").unwrap().color, "#ff0033");
        assert_ne!(site_link("https://a.com/x").unwrap().id, site_link("https://a.com/y").unwrap().id);
        assert_eq!(site_link("http://192.168.1.1/").unwrap().name, "192.168.1.1");
        assert!(site_link("localhost:3000").is_some());
        for no in [
            "",
            "hello",
            "two words.com",
            "javascript:alert(1)",
            "file:///C:/x",
            "https://user:pw@example.com/",
            "https://discord.com@evil.example/",
            "https://evil.example\\@discord.com/",
            "https://tauri.localhost/video.html",
            "http://ipc.localhost./x",
            "https://x.com/\"onload",
        ] {
            assert!(site_link(no).is_none(), "{no}");
        }
        for s in ["example-com", "a.com/very/long?x=1#y"].iter().filter_map(|t| site_link(t)) {
            assert!(s.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'), "{} is a window's name too", s.id);
        }
    }

    #[test]
    fn every_chat_opens_and_belongs_to_a_known_app() {
        let known: Vec<String> = crate::notifications::known_apps().into_iter().map(|a| a.key).collect();
        for (key, _, url) in CHATS {
            assert!(known.iter().any(|k| k == key), "{key}");
            assert!(site_link(url).is_some(), "{url}");
        }
        assert!(chat("discord").is_some() && chat("nope").is_none());
    }

    #[test]
    fn same_owner() {
        assert!(same_site(&u("https://a.example.com/"), &u("https://b.example.com/")));
        assert!(!same_site(&u("https://a.co.uk/"), &u("https://b.co.uk/")));
        assert!(same_site(&u("https://x.a.co.uk/"), &u("https://a.co.uk/")));
        assert!(!same_site(&u("http://10.0.0.1/"), &u("http://10.0.0.2/")));
        assert!(in_domain("m.youtube.com", "youtube.com") && !in_domain("notyoutube.com", "youtube.com"));
    }

    #[test]
    fn sign_in_windows() {
        for ok in ["https://accounts.google.com/v3/signin", "https://accounts.google.co.in/x", "https://github.com/login/oauth/authorize", "https://appleid.apple.com/auth"] {
            assert!(is_signin(&u(ok)), "{ok}");
        }
        for no in ["http://accounts.google.com/", "https://accounts.google.evil.com/", "https://accounts.google.co.evil/", "https://github.com/torvalds", "https://xaccounts.google.com/"] {
            assert!(!is_signin(&u(no)), "{no}");
        }
    }

    #[test]
    fn what_pages_say() {
        let html = r#"<!doctype html><html><head><title>Inbox &amp; more
          - Example Mail</title><meta content="A &#39;fine&#x27; day" property="og:title">
          <meta property=og:image content="/pic.jpg?a=1&amp;b=2"><META NAME="application-name" CONTENT="Example">
          <link rel="icon" href="/i.svg" type="image/svg+xml"><link rel="shortcut icon" href="i32.png" sizes="32x32">
          <link rel="apple-touch-icon" href="//cdn.example.com/a.png"><link rel="icon" sizes="512x512" href="/big.png"></head>
          <body><meta property="og:title" content="no"></body>"#;
        let f = page_facts(html, &u("https://example.com/mail/"));
        assert_eq!(f.title, "A 'fine' day");
        assert_eq!(f.site_name, "Example");
        assert_eq!(f.image.as_deref(), Some("https://example.com/pic.jpg?a=1&b=2"));
        assert_eq!(f.icons, ["https://cdn.example.com/a.png", "https://example.com/big.png", "https://example.com/mail/i32.png", "https://example.com/favicon.ico"]);
        // Broken pages don't hang or crash it.
        for bad in ["<meta", "<meta =", "<meta a=\"", "<title>", "<link rel=icon href='", "<meta \u{e9}=\u{e9} content", "<<<<"] {
            page_facts(bad, &u("https://example.com/"));
        }
        assert_eq!(clean("a &nope; & b &amp;amp;"), "a &nope; & b &amp;");
    }

    #[test]
    fn icons_colours() {
        assert_eq!(glow("#f2f2f2"), None);
        assert_eq!(glow("#101010"), None);
        assert_eq!(glow("#ff4500").as_deref(), Some("#ff4500"));
        assert_eq!(glow("#052962").as_deref(), Some("#0a53c8"));
        assert_eq!(glow("nonsense"), None);
    }

    #[test]
    fn short_names() {
        let named = |title: &str, name: &str, host: &str| site_name(&PageFacts { title: title.into(), site_name: name.into(), ..Default::default() }, host);
        assert_eq!(named("x", "GitHub", "github.com"), "GitHub");
        assert_eq!(named("GitHub · Build software", "", "github.com"), "GitHub");
        assert_eq!(named("Home - BBC News", "", "www.bbc.co.uk"), "BBC News");
        assert_eq!(named("Latest news and opinion from the Guardian", "", "www.theguardian.com"), "The Guardian");
        assert_eq!(named("Welcome!", "", "www.example.com"), "Example");
    }

    #[test]
    fn unread_counts() {
        assert_eq!(unread_in_title("(3) Discord | #general | Club"), 3);
        assert_eq!(unread_in_title("(20+) WhatsApp"), 20);
        assert_eq!(unread_in_title("• Discord | Friends"), 1);
        assert_eq!(unread_in_title("Discord | Friends"), 0);
        assert_eq!(unread_in_title("(new) x"), 0);
    }
}
