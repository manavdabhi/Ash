//! What you keep in Ash: music to play with one tap, the videos on the video
//! wall, websites and the apps you used. Links are understood here; for the
//! places Ash knows, only an address made from their id is ever opened.

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::queue::LoopMode;
use crate::sites::{self, SavedSite};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Service {
    Youtube,
    Ytmusic,
    Spotify,
    /// Anywhere else on the web.
    Web,
}

/// A saved playlist, song, album or any page that plays music.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SavedMusic {
    /// Made from the link: the same thing can't be saved twice.
    pub id: String,
    pub service: Service,
    /// "playlist", "song", "album", "artist", "podcast"… or the site's name.
    pub kind: String,
    pub title: String,
    /// The channel or artist, if known.
    pub by: String,
    /// Small picture as a data URL.
    pub cover: Option<String>,
    pub url: String,
    /// A YouTube playlist's first video: where it starts playing.
    #[serde(default)]
    pub first: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum VideoKind {
    Youtube,
    Twitch,
    Vimeo,
    /// Another site's own small player.
    Embed,
    /// Only plays on its own page.
    Page,
    /// A video file or stream on the web.
    Web,
    /// A file on this PC.
    File,
}

/// A video on the wall.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Video {
    pub id: String,
    pub kind: VideoKind,
    /// The site's id, the address or the path, by kind.
    pub src: String,
    pub title: String,
    /// The address to open it in a browser (empty for files).
    pub url: String,
    /// The colour of the place it comes from.
    #[serde(default)]
    pub color: String,
}

/// An app installed on this PC.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct InstalledApp {
    /// Its name in Windows' own apps folder.
    pub id: String,
    pub name: String,
}

/// A window already open on the desktop, which can be brought into Ash.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct OpenWindow {
    #[ts(type = "number")]
    pub id: i64,
    pub title: String,
    pub app: String,
    pub icon: Option<String>,
}

/// An app running inside Ash.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HostedApp {
    pub id: u32,
    pub name: String,
    pub title: String,
    pub icon: Option<String>,
    /// Its window is on the way.
    pub starting: bool,
    /// It can't be made small enough for the card.
    pub tight: bool,
}

/// How the videos are laid out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum WallLayout {
    /// One large, the others beside it.
    #[default]
    Stage,
    /// All the same size.
    Grid,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct Library {
    pub music: Vec<SavedMusic>,
    pub videos: Vec<Video>,
    pub layout: WallLayout,
    /// The large video.
    pub main: String,
    /// Videos that are heard.
    pub heard: Vec<String>,
    /// Apps opened inside Ash, the latest first.
    pub recent_apps: Vec<String>,
    /// Websites in the Apps section.
    pub sites: Vec<SavedSite>,
    pub repeat: LoopMode,
    pub shuffle: bool,
    /// The saved music that was started last (its id).
    pub playing: String,
}

/// More at once than any PC wants to play.
pub const MAX_VIDEOS: usize = 9;
const MAX_MUSIC: usize = 200;
const MAX_RECENT: usize = 12;
const MAX_SITES: usize = 60;

impl Library {
    pub fn load(path: &Path) -> Library {
        let mut l: Library = std::fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        l.music.truncate(MAX_MUSIC);
        l.videos.truncate(MAX_VIDEOS);
        l.sites.truncate(MAX_SITES);
        l.playing.clear();
        for v in &mut l.videos {
            // Kept by an older Ash.
            if v.color.is_empty() {
                v.color = color_for(&v.url);
            }
        }
        l
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?)?;
        std::fs::rename(&tmp, path)
    }

    /// The newest goes first; one that's already there moves up.
    pub fn add_music(&mut self, m: SavedMusic) {
        self.music.retain(|x| x.id != m.id);
        self.music.insert(0, m);
        self.music.truncate(MAX_MUSIC);
    }

    /// A new video becomes the large one, and the one that's heard.
    pub fn add_video(&mut self, v: Video) -> Result<(), String> {
        if !self.videos.iter().any(|x| x.id == v.id) {
            if self.videos.len() >= MAX_VIDEOS {
                return Err(format!("{MAX_VIDEOS} videos at once is the most. Close one first."));
            }
            self.videos.push(v.clone());
        }
        self.focus_video(&v.id);
        Ok(())
    }

    /// Make a video the large one and hear only it.
    pub fn focus_video(&mut self, id: &str) {
        if self.videos.iter().any(|v| v.id == id) {
            self.main = id.to_string();
            self.heard = vec![id.to_string()];
        }
    }

    pub fn remove_video(&mut self, id: &str) {
        let Some(at) = self.videos.iter().position(|v| v.id == id) else { return };
        self.videos.remove(at);
        let was_heard = self.heard.iter().any(|h| h == id);
        self.heard.retain(|h| h != id);
        if self.main == id {
            self.main = self.videos.get(at.min(self.videos.len().saturating_sub(1))).map(|v| v.id.clone()).unwrap_or_default();
            if was_heard && self.heard.is_empty() && !self.main.is_empty() {
                self.heard.push(self.main.clone());
            }
        }
    }

    /// Its small player won't show it: play it on its own page instead.
    pub fn play_on_page(&mut self, id: &str) -> bool {
        match self.videos.iter_mut().find(|v| v.id == id) {
            Some(v) if !v.url.is_empty() && !matches!(v.kind, VideoKind::Page | VideoKind::File | VideoKind::Web) => {
                v.kind = VideoKind::Page;
                v.src = v.url.clone();
                true
            }
            _ => false,
        }
    }

    /// Keep a website. One that's there stays where it is.
    pub fn add_site(&mut self, s: SavedSite) {
        if !self.sites.iter().any(|x| x.id == s.id) {
            self.sites.insert(0, s);
            self.sites.truncate(MAX_SITES);
        }
    }

    /// Hear a video too, or no longer.
    pub fn hear(&mut self, id: &str, on: bool) {
        self.heard.retain(|h| h != id);
        if on && self.videos.iter().any(|v| v.id == id) {
            self.heard.push(id.to_string());
        }
    }

    pub fn opened_app(&mut self, id: &str) {
        self.recent_apps.retain(|a| a != id);
        self.recent_apps.insert(0, id.to_string());
        self.recent_apps.truncate(MAX_RECENT);
    }
}

// ───────────── links ─────────────

struct Link<'a> {
    host: String,
    path: Vec<&'a str>,
    query: Vec<(&'a str, &'a str)>,
}

/// An http(s) address in pieces; "youtube.com/…" without a scheme works too.
fn parse(text: &str) -> Option<Link<'_>> {
    let t = text.trim();
    if t.is_empty() || t.len() > 2048 || t.contains(char::is_whitespace) {
        return None;
    }
    let rest = t.strip_prefix("https://").or_else(|| t.strip_prefix("http://")).unwrap_or(t);
    let rest = rest.split('#').next()?;
    let (place, query) = rest.split_once('?').unwrap_or((rest, ""));
    let mut parts = place.split('/');
    let host = parts.next()?;
    if !host.contains('.') || host.contains(['@', '\\', ':']) {
        return None;
    }
    let host = host.trim_start_matches("www.").trim_start_matches("m.").to_ascii_lowercase();
    Some(Link {
        host,
        path: parts.filter(|p| !p.is_empty()).collect(),
        query: query.split('&').filter_map(|p| p.split_once('=')).collect(),
    })
}

impl Link<'_> {
    fn q(&self, key: &str) -> Option<&str> {
        self.query.iter().find(|(k, _)| *k == key).map(|(_, v)| *v)
    }
}

/// Ids are the only part of a link that ends up in an address.
fn id(s: &str) -> Option<&str> {
    let ok = !s.is_empty() && s.len() <= 128 && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    ok.then_some(s)
}

#[derive(Debug, Clone, PartialEq)]
pub struct MusicLink {
    pub id: String,
    pub service: Service,
    pub kind: String,
    pub url: String,
}

/// Any link to music. YouTube, YouTube Music and Spotify are known; what
/// plays elsewhere is found on its page.
pub fn music_link(text: &str) -> Option<MusicLink> {
    // As Spotify's app copies it: spotify:playlist:37i9…
    if let Some(rest) = text.trim().strip_prefix("spotify:") {
        let parts: Vec<&str> = rest.split(':').collect();
        return spotify(&parts);
    }
    let u = sites::parse_link(text)?;
    let web = || {
        let host = u.host_str().unwrap_or_default();
        MusicLink { id: format!("web:{}", sites::short_hash(u.as_str())), service: Service::Web, kind: sites::host_name(host.trim_start_matches("www.")), url: u.to_string() }
    };
    let l = parse(text)?;
    match l.host.as_str() {
        "open.spotify.com" => {
            // "/intl-de/playlist/…"
            let skip = usize::from(l.path.first().is_some_and(|p| p.starts_with("intl-")));
            spotify(&l.path[skip..])
        }
        "music.youtube.com" => youtube(&l, Service::Ytmusic),
        "youtube.com" | "youtu.be" => youtube(&l, Service::Youtube),
        _ => Some(web()),
    }
}

fn spotify(path: &[&str]) -> Option<MusicLink> {
    let made = |kind: &str, tail: String| {
        Some(MusicLink { id: format!("spotify:{tail}"), service: Service::Spotify, kind: kind.into(), url: format!("https://open.spotify.com/{tail}") })
    };
    match path {
        ["collection", "tracks", ..] => made("favourites", "collection/tracks".into()),
        [what, x, ..] => {
            let kind = match *what {
                "playlist" => "playlist",
                "track" => "song",
                "album" => "album",
                "artist" => "artist",
                "show" => "podcast",
                "episode" => "episode",
                _ => return None,
            };
            made(kind, format!("{what}/{}", id(x)?))
        }
        _ => None,
    }
}

fn youtube(l: &Link, service: Service) -> Option<MusicLink> {
    let host = if service == Service::Ytmusic { "music.youtube.com" } else { "www.youtube.com" };
    let site = if service == Service::Ytmusic { "ytmusic" } else { "youtube" };
    if let Some(list) = l.q("list").and_then(id) {
        // Mixes belong to a song and are made up anew each time.
        if !(list.starts_with("RD") && !list.starts_with("RDCLAK") && l.q("v").is_some()) {
            let kind = if matches!(list, "LL" | "LM") { "favourites" } else { "playlist" };
            return Some(MusicLink { id: format!("{site}:list/{list}"), service, kind: kind.into(), url: format!("https://{host}/playlist?list={list}") });
        }
    }
    let v = youtube_id(l)?;
    let kind = if service == Service::Ytmusic { "song" } else { "video" };
    Some(MusicLink { id: format!("{site}:{v}"), service, kind: kind.into(), url: format!("https://{host}/watch?v={v}") })
}

fn youtube_id<'a>(l: &'a Link) -> Option<&'a str> {
    let v = match (l.host.as_str(), l.path.as_slice()) {
        ("youtu.be", [v, ..]) => v,
        (_, ["watch", ..]) => l.q("v")?,
        (_, ["shorts" | "live" | "embed", v, ..]) => v,
        _ => return None,
    };
    id(v).filter(|v| v.len() == 11)
}

fn encoded(url: &str) -> String {
    url.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Where YouTube, Spotify and SoundCloud tell a link's title and picture (no sign-in).
pub fn details_url(m: &MusicLink) -> Option<String> {
    if m.kind == "favourites" {
        return None;
    }
    let enc = encoded(&m.url);
    Some(match m.service {
        Service::Web if m.url.starts_with("https://soundcloud.com/") => format!("https://soundcloud.com/oembed?format=json&url={enc}"),
        Service::Web => return None,
        Service::Spotify => format!("https://open.spotify.com/oembed?url={enc}"),
        _ => format!("https://www.youtube.com/oembed?format=json&url={enc}"),
    })
}

/// The address that starts it playing. A YouTube playlist starts at a video:
/// its first one is in the address of the playlist's picture.
pub fn play_url(m: &SavedMusic) -> String {
    if m.service == Service::Web {
        // SoundCloud's own site often wants an account first; its player for other sites doesn't.
        let sc = sites::parse_link(&m.url).filter(|u| u.host_str().is_some_and(|h| matches!(h.trim_start_matches("www.").trim_start_matches("m."), "soundcloud.com" | "on.soundcloud.com")));
        return sc.map_or_else(|| m.url.clone(), |u| format!("https://w.soundcloud.com/player/?url={}&auto_play=true&visual=false", encoded(u.as_str())));
    }
    let Some(list) = m.url.split_once("list=").map(|(_, l)| l) else { return m.url.clone() };
    match (m.service, m.first.as_deref().and_then(id)) {
        (Service::Ytmusic, _) => format!("https://music.youtube.com/watch?list={list}"),
        (Service::Youtube, Some(v)) => format!("https://www.youtube.com/watch?v={v}&list={list}"),
        _ => m.url.clone(),
    }
}

/// Is what a player calls its song the saved one? "▶ Sweden | C418" is "Sweden, by C418".
pub fn same_song(playing: &str, m: &SavedMusic) -> bool {
    let words = |s: &str| -> std::collections::HashSet<String> {
        s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty() && *w != "by").map(String::from).collect()
    };
    let (a, b) = (words(playing), words(&m.title));
    !a.is_empty() && !b.is_empty() && (a.is_subset(&b) || b.is_subset(&a))
}

/// "https://i.ytimg.com/vi/<id>/hqdefault.jpg" → the video's id.
pub fn video_in_picture(url: &str) -> Option<&str> {
    let (_, rest) = url.split_once("ytimg.com/vi/")?;
    id(rest.split('/').next()?).filter(|v| v.len() == 11)
}

const VIDEO_FILES: &[&str] = &["mp4", "m4v", "webm", "mkv", "mov", "ogv", "ogg", "mp3", "m4a", "wav", "flac", "aac", "opus", "m3u8"];

pub fn plays_file(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, x)| VIDEO_FILES.contains(&x.to_ascii_lowercase().as_str()))
}

fn color_for(url: &str) -> String {
    let host = sites::parse_link(url).and_then(|u| u.host_str().map(String::from)).unwrap_or_default();
    sites::color_of(&host).unwrap_or(sites::PURPLE).to_string()
}

/// The video a pasted link means. Places with a small player of their own use
/// that; everything else plays on its own page.
pub fn video_link(text: &str) -> Option<Video> {
    let u = sites::parse_link(text)?;
    known_video(text).or_else(|| {
        let host = u.host_str()?.trim_start_matches("www.");
        let url = u.to_string();
        let name = u.path().rsplit('/').next().filter(|n| u.scheme() == "https" && plays_file(n));
        let (kind, title) = match name {
            Some(n) => (VideoKind::Web, n.to_string()),
            None => (VideoKind::Page, sites::host_name(host)),
        };
        Some(Video { id: format!("web:{}", sites::short_hash(&url)), kind, src: url.clone(), title, color: color_for(&url), url })
    })
}

fn known_video(text: &str) -> Option<Video> {
    let l = parse(text)?;
    let path = l.path.as_slice();
    let made = |kind, name: &str, src: String, url: String| {
        Some(Video { id: format!("{name}:{src}"), kind, title: String::new(), src, color: color_for(&url), url })
    };
    // (site, id, its small player, its page)
    let embed = |name: &str, v: &str, src: String, url: String| {
        Some(Video { id: format!("{name}:{v}"), kind: VideoKind::Embed, title: String::new(), src, color: color_for(&url), url })
    };
    match l.host.as_str() {
        "youtube.com" | "youtu.be" | "music.youtube.com" | "youtube-nocookie.com" => {
            let v = youtube_id(&l)?.to_string();
            let url = format!("https://www.youtube.com/watch?v={v}");
            made(VideoKind::Youtube, "youtube", v, url)
        }
        "twitch.tv" | "clips.twitch.tv" => {
            let (src, page) = match (l.host.as_str(), path) {
                ("clips.twitch.tv", [c, ..]) | (_, [_, "clip", c, ..]) => (format!("clip={}", id(c)?), format!("https://clips.twitch.tv/{c}")),
                (_, ["videos", v, ..]) => (format!("video={}", id(v)?), format!("https://www.twitch.tv/videos/{v}")),
                (_, ["directory" | "settings" | "downloads", ..]) => return None,
                (_, [c, ..]) => (format!("channel={}", id(c)?), format!("https://www.twitch.tv/{c}")),
                _ => return None,
            };
            made(VideoKind::Twitch, "twitch", src, page)
        }
        "vimeo.com" | "player.vimeo.com" => {
            let v = path.iter().find(|p| p.len() >= 5 && p.bytes().all(|b| b.is_ascii_digit()))?.to_string();
            let url = format!("https://vimeo.com/{v}");
            made(VideoKind::Vimeo, "vimeo", v, url)
        }
        "dailymotion.com" | "dai.ly" => {
            let v = match path {
                ["video", v, ..] => id(v)?,
                [v] if l.host == "dai.ly" => id(v)?,
                _ => return None,
            };
            embed("dailymotion", v, format!("https://geo.dailymotion.com/player.html?video={v}"), format!("https://www.dailymotion.com/video/{v}"))
        }
        "streamable.com" => match path {
            [v] | ["e", v] => embed("streamable", id(v)?, format!("https://streamable.com/e/{v}?autoplay=1"), format!("https://streamable.com/{v}")),
            _ => None,
        },
        "loom.com" => match path {
            ["share" | "embed", v, ..] => embed("loom", id(v)?, format!("https://www.loom.com/embed/{v}?autoplay=1"), format!("https://www.loom.com/share/{v}")),
            _ => None,
        },
        "tiktok.com" => match path {
            [who, "video", v, ..] if who.starts_with('@') && id(v).is_some() => {
                embed("tiktok", v, format!("https://www.tiktok.com/player/v1/{v}?autoplay=1"), format!("https://www.tiktok.com/{who}/video/{v}"))
            }
            _ => None,
        },
        _ => None,
    }
}

pub fn file_video(path: &Path) -> Option<Video> {
    let name = path.file_name()?.to_str()?;
    if !plays_file(name) {
        return None;
    }
    let src = path.to_str()?.to_string();
    let title = name.rsplit_once('.').map_or(name, |(n, _)| n).to_string();
    Some(Video { id: format!("file:{src}"), kind: VideoKind::File, src, title, url: String::new(), color: sites::PURPLE.into() })
}

pub fn video_details_url(v: &Video) -> Option<String> {
    let enc = encoded(&v.url);
    match v.kind {
        VideoKind::Youtube => Some(format!("https://www.youtube.com/oembed?format=json&url={enc}")),
        VideoKind::Vimeo => Some(format!("https://vimeo.com/api/oembed.json?url={enc}")),
        VideoKind::Embed if v.id.starts_with("dailymotion:") => Some(format!("https://www.dailymotion.com/services/oembed?format=json&url={enc}")),
        VideoKind::Embed if v.id.starts_with("streamable:") => Some(format!("https://api.streamable.com/oembed.json?url={enc}")),
        VideoKind::Embed if v.id.starts_with("tiktok:") => Some(format!("https://www.tiktok.com/oembed?url={enc}")),
        VideoKind::Embed if v.id.starts_with("loom:") => Some(format!("https://www.loom.com/v1/oembed?url={enc}")),
        _ => None,
    }
}

/// A title to go on with until the site has told the real one.
pub fn plain_title(v: &Video) -> String {
    match v.kind {
        VideoKind::Twitch => match v.src.split_once('=') {
            Some(("channel", c)) => format!("{c} · Twitch"),
            _ => "Twitch".into(),
        },
        VideoKind::Youtube => "YouTube".into(),
        VideoKind::Vimeo => "Vimeo".into(),
        VideoKind::Embed => sites::parse_link(&v.url).and_then(|u| u.host_str().map(|h| sites::host_name(h.trim_start_matches("www.")))).unwrap_or_default(),
        VideoKind::Page | VideoKind::Web | VideoKind::File => v.title.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(t: &str) -> Option<(String, String)> {
        music_link(t).map(|m| (m.url, m.kind))
    }

    #[test]
    fn knows_the_saved_song_again() {
        let m = |title: &str| SavedMusic { id: String::new(), service: Service::Web, kind: String::new(), title: title.into(), by: String::new(), cover: None, url: String::new(), first: None };
        assert!(same_song("▶︎ Sweden | C418", &m("Sweden, by C418")));
        assert!(same_song("Flickermood", &m("Flickermood by Forss")));
        assert!(!same_song("City Ports", &m("Soulhack by Forss")), "a song of a saved album has its own name");
        assert!(!same_song("", &m("Sweden")));
        assert!(!same_song("Sweden", &m("")));
    }

    #[test]
    fn soundcloud_plays_in_its_player() {
        let m = |url: &str| SavedMusic { id: String::new(), service: Service::Web, kind: String::new(), title: String::new(), by: String::new(), cover: None, url: url.into(), first: None };
        assert_eq!(play_url(&m("https://soundcloud.com/a/b")), "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud%2Ecom%2Fa%2Fb&auto_play=true&visual=false");
        assert_eq!(play_url(&m("https://x.bandcamp.com/track/y")), "https://x.bandcamp.com/track/y");
    }

    #[test]
    fn music_links() {
        for (from, to, kind) in [
            ("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc", "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M", "playlist"),
            ("spotify:track:4cOdK2wGLETKBW3PvgPWqT", "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT", "song"),
            ("https://open.spotify.com/intl-de/album/1A2b", "https://open.spotify.com/album/1A2b", "album"),
            ("https://open.spotify.com/collection/tracks", "https://open.spotify.com/collection/tracks", "favourites"),
            ("https://www.youtube.com/playlist?list=PLabc_1-2", "https://www.youtube.com/playlist?list=PLabc_1-2", "playlist"),
            ("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc&index=3", "https://www.youtube.com/playlist?list=PLabc", "playlist"),
            ("youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video"),
            ("https://youtu.be/dQw4w9WgXcQ?si=x", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video"),
            ("https://music.youtube.com/watch?v=dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ", "song"),
            ("https://www.youtube.com/playlist?list=LL", "https://www.youtube.com/playlist?list=LL", "favourites"),
        ] {
            assert_eq!(m(from), Some((to.to_string(), kind.to_string())), "{from}");
        }
        let web = music_link("soundcloud.com/forss/flickermood").unwrap();
        assert_eq!((web.service, web.kind.as_str(), web.url.as_str()), (Service::Web, "Soundcloud", "https://soundcloud.com/forss/flickermood"));
        assert!(details_url(&web).unwrap().starts_with("https://soundcloud.com/oembed?"));
        for no in ["", "hello there", "javascript:alert(1)", "https://open.spotify.com@evil.example/playlist/1", "https://open.spotify.com/", "https://open.spotify.com/playlist/a%22b", "https://www.youtube.com/", "https://www.youtube.com/watch?v=short"] {
            assert_eq!(m(no), None, "{no}");
        }
    }

    #[test]
    fn playlists_start_playing() {
        let l = music_link("https://www.youtube.com/playlist?list=PLabc").unwrap();
        let mut s = SavedMusic { id: l.id, service: l.service, kind: l.kind, title: "x".into(), by: String::new(), cover: None, url: l.url, first: None };
        assert_eq!(play_url(&s), "https://www.youtube.com/playlist?list=PLabc");
        s.first = video_in_picture("https://i.ytimg.com/vi/0VH1Lim8gL8/hqdefault.jpg").map(String::from);
        assert_eq!(play_url(&s), "https://www.youtube.com/watch?v=0VH1Lim8gL8&list=PLabc");
        s.service = Service::Ytmusic;
        assert_eq!(play_url(&s), "https://music.youtube.com/watch?list=PLabc");
    }

    #[test]
    fn video_links() {
        let v = |t: &str| video_link(t).map(|v| (v.kind, v.src));
        use VideoKind::*;
        assert_eq!(v("https://www.youtube.com/shorts/dQw4w9WgXcQ"), Some((Youtube, "dQw4w9WgXcQ".into())));
        assert_eq!(v("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), Some((Youtube, "dQw4w9WgXcQ".into())));
        assert_eq!(v("twitch.tv/ninja"), Some((Twitch, "channel=ninja".into())));
        assert_eq!(v("https://www.twitch.tv/videos/123456"), Some((Twitch, "video=123456".into())));
        assert_eq!(v("https://www.twitch.tv/ninja/clip/Abc-1"), Some((Twitch, "clip=Abc-1".into())));
        assert_eq!(v("https://vimeo.com/channels/staffpicks/76979871"), Some((Vimeo, "76979871".into())));
        assert_eq!(v("https://example.com/a/clip.MP4?x=1").map(|v| v.0), Some(Web));
        assert_eq!(v("dai.ly/x84sh87"), Some((Embed, "https://geo.dailymotion.com/player.html?video=x84sh87".into())));
        assert_eq!(v("https://www.tiktok.com/@a.b/video/7106594312292453675?x=1"), Some((Embed, "https://www.tiktok.com/player/v1/7106594312292453675?autoplay=1".into())));
        // Whatever else it is, its own page plays it.
        for page in ["http://example.com/clip.mp4", "https://example.com/page", "https://www.instagram.com/reel/Abc/", "https://www.youtube.com/feed/subscriptions"] {
            assert_eq!(v(page).map(|v| v.0), Some(Page), "{page}");
        }
        assert_eq!(video_link("https://www.instagram.com/reel/Abc/").map(|v| (v.title, v.color)), Some(("Instagram".into(), "#e1306c".into())));
        for no in ["not a link", "https://example.com/\"onload=.mp4", "file:///C:/x.mp4", "https://tauri.localhost/x"] {
            assert_eq!(v(no), None, "{no}");
        }
        assert_eq!(file_video(Path::new("/x/My film.mkv")).unwrap().title, "My film");
        assert!(file_video(Path::new("/x/notes.txt")).is_none());
    }

    #[test]
    fn the_wall() {
        let mut l = Library::default();
        let ids: Vec<String> = (0..MAX_VIDEOS).map(|i| format!("https://vimeo.com/{}", 100_000 + i)).collect();
        for u in &ids {
            l.add_video(video_link(u).unwrap()).unwrap();
        }
        let last = l.videos.last().unwrap().id.clone();
        assert_eq!((l.main.clone(), l.heard.clone()), (last.clone(), vec![last.clone()]), "the new one is large and heard");
        assert!(l.add_video(video_link("https://vimeo.com/999999").unwrap()).is_err());
        l.add_video(video_link(&ids[0]).unwrap()).unwrap();
        assert_eq!((l.videos.len(), l.main.as_str()), (MAX_VIDEOS, "vimeo:100000"), "one that's there comes to the front");
        l.hear(&last, true);
        assert_eq!(l.heard.len(), 2);
        l.remove_video("vimeo:100000");
        assert_eq!((l.main.as_str(), l.heard.clone()), ("vimeo:100001", vec![last.clone()]), "the next takes its place");
        l.focus_video(&last);
        l.remove_video(&last);
        assert_eq!(l.heard, vec![l.main.clone()], "there's still sound");
        let id = l.main.clone();
        assert!(l.play_on_page(&id) && !l.play_on_page(&id));
        assert_eq!(l.videos.iter().find(|v| v.id == id).map(|v| (v.kind, v.src.clone())).unwrap(), (VideoKind::Page, "https://vimeo.com/100007".into()));
        while let Some(v) = l.videos.first().map(|v| v.id.clone()) {
            l.remove_video(&v);
        }
        assert_eq!((l.main.as_str(), l.heard.len()), ("", 0));
    }

    #[test]
    fn keeps_and_reads_back() {
        let path = std::env::temp_dir().join(format!("ash-library-{}.json", std::process::id()));
        let mut l = Library::default();
        for a in ["a", "b", "a"] {
            l.opened_app(a);
        }
        l.add_video(video_link("twitch.tv/ninja").unwrap()).unwrap();
        for s in ["example.com", "github.com", "example.com"] {
            l.add_site(sites::site_link(s).unwrap());
        }
        l.save(&path).unwrap();
        assert_eq!(Library::load(&path), l);
        assert_eq!(l.recent_apps, ["a", "b"]);
        assert_eq!(l.sites.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["Github", "Example"]);
        // What 1.2 kept still opens.
        std::fs::write(&path, r#"{"music":[{"id":"spotify:track/1","service":"spotify","kind":"song","title":"x","by":"","cover":null,"url":"https://open.spotify.com/track/1"}],"videos":[{"id":"youtube:dQw4w9WgXcQ","kind":"youtube","src":"dQw4w9WgXcQ","title":"t","url":"https://www.youtube.com/watch?v=dQw4w9WgXcQ"}],"layout":"grid"}"#).unwrap();
        let old = Library::load(&path);
        assert_eq!((old.music.len(), old.videos[0].color.as_str()), (1, "#ff0033"));
        std::fs::write(&path, "{broken").unwrap();
        assert_eq!(Library::load(&path), Library::default());
        let _ = std::fs::remove_file(&path);
    }
}
