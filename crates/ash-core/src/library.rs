//! What you keep in Ash to play again: playlists, songs and favourites from
//! YouTube and Spotify, and the videos on the video wall. Links are understood
//! here; only an address made from their id is ever opened.

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Service {
    Youtube,
    Ytmusic,
    Spotify,
}

impl Service {
    /// The page that plays it (see `chats.rs`).
    pub fn site(self) -> &'static str {
        match self {
            Service::Youtube => "youtube",
            Service::Ytmusic => "ytmusic",
            Service::Spotify => "spotify",
        }
    }
}

/// A saved playlist, song or album.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SavedMusic {
    /// Made from the link: the same thing can't be saved twice.
    pub id: String,
    pub service: Service,
    /// "playlist", "song", "album", "artist", "podcast"…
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
    /// A video file on the web.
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
}

/// More at once than any PC wants to play.
pub const MAX_VIDEOS: usize = 9;
const MAX_MUSIC: usize = 200;
const MAX_RECENT: usize = 12;

impl Library {
    pub fn load(path: &Path) -> Library {
        let mut l: Library = std::fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        l.music.truncate(MAX_MUSIC);
        l.videos.truncate(MAX_VIDEOS);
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
    pub kind: &'static str,
    pub url: String,
}

/// A YouTube, YouTube Music or Spotify link to something that plays.
pub fn music_link(text: &str) -> Option<MusicLink> {
    // As Spotify's app copies it: spotify:playlist:37i9…
    if let Some(rest) = text.trim().strip_prefix("spotify:") {
        let parts: Vec<&str> = rest.split(':').collect();
        return spotify(&parts);
    }
    let l = parse(text)?;
    match l.host.as_str() {
        "open.spotify.com" => {
            // "/intl-de/playlist/…"
            let skip = usize::from(l.path.first().is_some_and(|p| p.starts_with("intl-")));
            spotify(&l.path[skip..])
        }
        "music.youtube.com" => youtube(&l, Service::Ytmusic),
        "youtube.com" | "youtu.be" => youtube(&l, Service::Youtube),
        _ => None,
    }
}

fn spotify(path: &[&str]) -> Option<MusicLink> {
    let made = |kind, tail: String| {
        Some(MusicLink { id: format!("spotify:{tail}"), service: Service::Spotify, kind, url: format!("https://open.spotify.com/{tail}") })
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
    let site = service.site();
    if let Some(list) = l.q("list").and_then(id) {
        // Mixes belong to a song and are made up anew each time.
        if !(list.starts_with("RD") && !list.starts_with("RDCLAK") && l.q("v").is_some()) {
            let kind = if matches!(list, "LL" | "LM") { "favourites" } else { "playlist" };
            return Some(MusicLink { id: format!("{site}:list/{list}"), service, kind, url: format!("https://{host}/playlist?list={list}") });
        }
    }
    let v = youtube_id(l)?;
    let kind = if service == Service::Ytmusic { "song" } else { "video" };
    Some(MusicLink { id: format!("{site}:{v}"), service, kind, url: format!("https://{host}/watch?v={v}") })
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

/// Where YouTube and Spotify tell a link's title and picture (no sign-in).
pub fn details_url(m: &MusicLink) -> Option<String> {
    if m.kind == "favourites" {
        return None;
    }
    let enc: String = m.url.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    Some(match m.service {
        Service::Spotify => format!("https://open.spotify.com/oembed?url={enc}"),
        _ => format!("https://www.youtube.com/oembed?format=json&url={enc}"),
    })
}

/// The address that starts it playing. A YouTube playlist starts at a video:
/// its first one is in the address of the playlist's picture.
pub fn play_url(m: &SavedMusic) -> String {
    let Some(list) = m.url.split_once("list=").map(|(_, l)| l) else { return m.url.clone() };
    match (m.service, m.first.as_deref().and_then(id)) {
        (Service::Ytmusic, _) => format!("https://music.youtube.com/watch?list={list}"),
        (Service::Youtube, Some(v)) => format!("https://www.youtube.com/watch?v={v}&list={list}"),
        _ => m.url.clone(),
    }
}

/// "https://i.ytimg.com/vi/<id>/hqdefault.jpg" → the video's id.
pub fn video_in_picture(url: &str) -> Option<&str> {
    let (_, rest) = url.split_once("ytimg.com/vi/")?;
    id(rest.split('/').next()?).filter(|v| v.len() == 11)
}

const VIDEO_FILES: &[&str] = &["mp4", "m4v", "webm", "mkv", "mov", "ogv", "ogg", "mp3", "m4a", "wav", "flac"];

pub fn plays_file(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, x)| VIDEO_FILES.contains(&x.to_ascii_lowercase().as_str()))
}

/// The video a pasted link means.
pub fn video_link(text: &str) -> Option<Video> {
    let l = parse(text)?;
    let made = |kind, name: &str, src: String, url: String| {
        Some(Video { id: format!("{name}:{src}"), kind, title: String::new(), src, url })
    };
    match l.host.as_str() {
        "youtube.com" | "youtu.be" | "music.youtube.com" | "youtube-nocookie.com" => {
            let v = youtube_id(&l)?.to_string();
            let url = format!("https://www.youtube.com/watch?v={v}");
            made(VideoKind::Youtube, "youtube", v, url)
        }
        "twitch.tv" | "clips.twitch.tv" => {
            let (src, page) = match (l.host.as_str(), l.path.as_slice()) {
                ("clips.twitch.tv", [c, ..]) | (_, [_, "clip", c, ..]) => (format!("clip={}", id(c)?), format!("https://clips.twitch.tv/{c}")),
                (_, ["videos", v, ..]) => (format!("video={}", id(v)?), format!("https://www.twitch.tv/videos/{v}")),
                (_, ["directory" | "settings" | "downloads", ..]) => return None,
                (_, [c, ..]) => (format!("channel={}", id(c)?), format!("https://www.twitch.tv/{c}")),
                _ => return None,
            };
            made(VideoKind::Twitch, "twitch", src, page)
        }
        "vimeo.com" | "player.vimeo.com" => {
            let v = l.path.iter().find(|p| p.len() >= 5 && p.bytes().all(|b| b.is_ascii_digit()))?.to_string();
            let url = format!("https://vimeo.com/{v}");
            made(VideoKind::Vimeo, "vimeo", v, url)
        }
        _ => {
            let t = text.trim();
            let clean = t.starts_with("https://") && !t.contains(['"', '\'', '<', '>']);
            let name = l.path.last().filter(|n| clean && plays_file(n))?;
            let mut v = made(VideoKind::Web, "web", t.to_string(), t.to_string())?;
            v.title = name.to_string();
            Some(v)
        }
    }
}

pub fn file_video(path: &Path) -> Option<Video> {
    let name = path.file_name()?.to_str()?;
    if !plays_file(name) {
        return None;
    }
    let src = path.to_str()?.to_string();
    let title = name.rsplit_once('.').map_or(name, |(n, _)| n).to_string();
    Some(Video { id: format!("file:{src}"), kind: VideoKind::File, src, title, url: String::new() })
}

pub fn video_details_url(v: &Video) -> Option<String> {
    let enc: String = v.url.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    match v.kind {
        VideoKind::Youtube => Some(format!("https://www.youtube.com/oembed?format=json&url={enc}")),
        VideoKind::Vimeo => Some(format!("https://vimeo.com/api/oembed.json?url={enc}")),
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
        VideoKind::Web | VideoKind::File => v.title.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(t: &str) -> Option<(String, &'static str)> {
        music_link(t).map(|m| (m.url, m.kind))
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
            assert_eq!(m(from), Some((to.to_string(), kind)), "{from}");
        }
        for no in ["", "hello there", "https://evil.example/playlist?list=PL1", "https://open.spotify.com@evil.example/playlist/1", "https://open.spotify.com/", "https://open.spotify.com/playlist/a%22b", "https://www.youtube.com/", "https://www.youtube.com/watch?v=short"] {
            assert_eq!(m(no), None, "{no}");
        }
    }

    #[test]
    fn playlists_start_playing() {
        let l = music_link("https://www.youtube.com/playlist?list=PLabc").unwrap();
        let mut s = SavedMusic { id: l.id, service: l.service, kind: l.kind.into(), title: "x".into(), by: String::new(), cover: None, url: l.url, first: None };
        assert_eq!(play_url(&s), "https://www.youtube.com/playlist?list=PLabc");
        s.first = video_in_picture("https://i.ytimg.com/vi/0VH1Lim8gL8/hqdefault.jpg").map(String::from);
        assert_eq!(play_url(&s), "https://www.youtube.com/watch?v=0VH1Lim8gL8&list=PLabc");
        s.service = Service::Ytmusic;
        assert_eq!(play_url(&s), "https://music.youtube.com/watch?list=PLabc");
    }

    #[test]
    fn every_music_link_opens_on_its_own_page() {
        for t in ["https://youtu.be/dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ", "spotify:track:4cOd"] {
            let l = music_link(t).unwrap();
            assert!(crate::chats::site(l.service.site()).unwrap().allows(&l.url), "{t}");
        }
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
        for no in ["http://example.com/clip.mp4", "https://example.com/page", "https://www.youtube.com/feed/subscriptions", "https://www.twitch.tv/directory/x", "not a link", "https://example.com/\"onload=.mp4"] {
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
        l.save(&path).unwrap();
        assert_eq!(Library::load(&path), l);
        assert_eq!(l.recent_apps, ["a", "b"]);
        std::fs::write(&path, "{broken").unwrap();
        assert_eq!(Library::load(&path), Library::default());
        let _ = std::fs::remove_file(&path);
    }
}
