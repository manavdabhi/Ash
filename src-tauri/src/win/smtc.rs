//! Now-playing media via Windows' System Media Transport Controls (SMTC).
//! Works with anything that shows in the Windows media flyout: Spotify,
//! YouTube in any browser, VLC, Media Player…

use std::sync::mpsc::Sender;

use windows::Foundation::TypedEventHandler;
pub use windows::Media::Control::GlobalSystemMediaTransportControlsSession as Session;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Media::MediaPlaybackAutoRepeatMode as Mode;
use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};

use ash_core::queue::LoopMode;
use ash_core::types::MediaAction;

/// Something changed; the media worker should re-read the session.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Wake {
    SessionChanged,
    PropsChanged,
    PlaybackChanged,
    Action(MediaAction),
    Repeat(LoopMode),
    Shuffle(bool),
}

pub fn manager() -> Option<Manager> {
    Manager::RequestAsync().ok()?.join().ok()
}

/// The player to show: the one Windows puts first, unless it's paused while
/// another one plays.
pub fn current(mgr: &Manager) -> Option<Session> {
    let first = mgr.GetCurrentSession().ok();
    if first.as_ref().is_some_and(is_playing) {
        return first;
    }
    let playing = mgr.GetSessions().ok().and_then(|all| all.into_iter().find(is_playing));
    playing.or(first)
}

pub fn is_playing(s: &Session) -> bool {
    s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).is_ok_and(|st| st == Status::Playing)
}

pub fn subscribe_manager(mgr: &Manager, tx: Sender<Wake>) {
    let t1 = tx.clone();
    let _ = mgr.CurrentSessionChanged(&TypedEventHandler::new(move |_, _| {
        let _ = t1.send(Wake::SessionChanged);
        Ok(())
    }));
    let _ = mgr.SessionsChanged(&TypedEventHandler::new(move |_, _| {
        let _ = tx.send(Wake::SessionChanged);
        Ok(())
    }));
}

/// Event tokens so we can detach from a session that is no longer current.
pub struct Subscription {
    session: Session,
    tokens: [i64; 3],
}

impl Drop for Subscription {
    fn drop(&mut self) {
        let _ = self.session.RemoveMediaPropertiesChanged(self.tokens[0]);
        let _ = self.session.RemovePlaybackInfoChanged(self.tokens[1]);
        let _ = self.session.RemoveTimelinePropertiesChanged(self.tokens[2]);
    }
}

pub fn subscribe_session(s: &Session, tx: Sender<Wake>) -> Subscription {
    let (a, b) = (tx.clone(), tx.clone());
    let t0 = s
        .MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
            let _ = a.send(Wake::PropsChanged);
            Ok(())
        }))
        .unwrap_or(0);
    let t1 = s
        .PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
            let _ = b.send(Wake::PlaybackChanged);
            Ok(())
        }))
        .unwrap_or(0);
    let t2 = s
        .TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| {
            let _ = tx.send(Wake::PlaybackChanged);
            Ok(())
        }))
        .unwrap_or(0);
    Subscription { session: s.clone(), tokens: [t0, t1, t2] }
}

/// Track metadata.
#[derive(Debug, Clone, Default)]
pub struct Props {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub thumbnail: Option<IRandomAccessStreamReference>,
}

pub fn props(s: &Session) -> Option<Props> {
    let p = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
    Some(Props {
        title: p.Title().map(|h| h.to_string()).unwrap_or_default(),
        artist: p.Artist().map(|h| h.to_string()).unwrap_or_default(),
        album: p.AlbumTitle().map(|h| h.to_string()).unwrap_or_default(),
        thumbnail: p.Thumbnail().ok(),
    })
}

/// Playback state and timeline.
#[derive(Debug, Clone, Default)]
pub struct Playback {
    pub playing: bool,
    pub position_ms: u32,
    pub duration_ms: u32,
    pub sampled_at: i64,
    pub rate: f64,
    pub can_prev: bool,
    pub can_next: bool,
    pub can_toggle: bool,
    pub can_seek: bool,
    /// `None`: the player doesn't let others change it.
    pub repeat: Option<LoopMode>,
    pub shuffle: Option<bool>,
}

/// 100-ns ticks since 1601-01-01 → Unix ms.
fn filetime_to_unix_ms(t: i64) -> i64 {
    (t - 116_444_736_000_000_000) / 10_000
}

pub fn playback(s: &Session, now_ms: i64) -> Playback {
    let mut out = Playback { rate: 1.0, sampled_at: now_ms, ..Default::default() };
    if let Ok(info) = s.GetPlaybackInfo() {
        out.playing = info.PlaybackStatus().is_ok_and(|st| st == Status::Playing);
        if let Ok(rate) = info.PlaybackRate().and_then(|r| r.Value()) {
            if rate > 0.0 {
                out.rate = rate;
            }
        }
        if let Ok(c) = info.Controls() {
            out.can_prev = c.IsPreviousEnabled().unwrap_or(false);
            out.can_next = c.IsNextEnabled().unwrap_or(false);
            out.can_toggle = c.IsPlayPauseToggleEnabled().unwrap_or(false)
                || c.IsPlayEnabled().unwrap_or(false)
                || c.IsPauseEnabled().unwrap_or(false);
            out.can_seek = c.IsPlaybackPositionEnabled().unwrap_or(false);
            if c.IsRepeatEnabled().unwrap_or(false) {
                out.repeat = Some(match info.AutoRepeatMode().and_then(|m| m.Value()) {
                    Ok(Mode::Track) => LoopMode::One,
                    Ok(Mode::List) => LoopMode::All,
                    _ => LoopMode::Off,
                });
            }
            if c.IsShuffleEnabled().unwrap_or(false) {
                out.shuffle = Some(info.IsShuffleActive().and_then(|s| s.Value()).unwrap_or(false));
            }
        }
    }
    if let Ok(tl) = s.GetTimelineProperties() {
        let start = tl.StartTime().map(|t| t.Duration).unwrap_or(0);
        let end = tl.EndTime().map(|t| t.Duration).unwrap_or(0);
        let pos = tl.Position().map(|t| t.Duration).unwrap_or(0);
        // Not every player that can be moved also says so on its controls.
        out.can_seek |= tl.MaxSeekTime().is_ok_and(|t| t.Duration > start);
        out.duration_ms = ((end - start).max(0) / 10_000) as u32;
        out.position_ms = ((pos - start).max(0) / 10_000) as u32;
        // Some apps never set LastUpdatedTime; then trust "now".
        let updated = tl.LastUpdatedTime().map(|t| filetime_to_unix_ms(t.UniversalTime)).unwrap_or(0);
        if updated > 0 && updated <= now_ms && now_ms - updated < 6 * 3_600_000 {
            out.sampled_at = updated;
        }
    }
    out
}

/// Read the album-art bytes.
pub fn thumbnail_bytes(r: &IRandomAccessStreamReference) -> Option<Vec<u8>> {
    let stream = r.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 16 * 1024 * 1024 {
        return None;
    }
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0).ok()?).ok()?;
    reader.LoadAsync(size).ok()?.join().ok()?;
    let mut buf = vec![0u8; size as usize];
    reader.ReadBytes(&mut buf).ok()?;
    Some(buf)
}

pub fn source_app(s: &Session) -> String {
    let id = s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default();
    friendly_source(&id)
}

/// "Spotify.exe" → "Spotify", "MSEdge" → "Edge", packaged ids → app name.
pub fn friendly_source(aumid: &str) -> String {
    let lower = aumid.to_ascii_lowercase();
    let known = [
        ("spotify", "Spotify"),
        ("msedge", "Edge"),
        ("chrome", "Chrome"),
        ("firefox", "Firefox"),
        ("308046b0af4a39cb", "Firefox"),
        ("brave", "Brave"),
        ("opera", "Opera"),
        ("vivaldi", "Vivaldi"),
        ("vlc", "VLC"),
        ("zunemusic", "Media Player"),
        ("zunevideo", "Movies & TV"),
        ("applemusic", "Apple Music"),
        ("itunes", "iTunes"),
        ("foobar2000", "foobar2000"),
        ("musicbee", "MusicBee"),
        ("tidal", "TIDAL"),
        ("deezer", "Deezer"),
        ("youtube", "YouTube Music"),
        ("arc", "Arc"),
    ];
    if let Some((_, name)) = known.iter().find(|(k, _)| lower.contains(k)) {
        return name.to_string();
    }
    let base = aumid.rsplit('!').next().unwrap_or(aumid);
    let base = base.rsplit(['\\', '/']).next().unwrap_or(base);
    let base = base.strip_suffix(".exe").or_else(|| base.strip_suffix(".EXE")).unwrap_or(base);
    let base = base.split('_').next().unwrap_or(base);
    let base = base.rsplit('.').next().unwrap_or(base);
    let mut c = base.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
        None => "Media".into(),
    }
}

pub fn control(s: &Session, action: MediaAction) {
    let r = match action {
        MediaAction::Toggle => s.TryTogglePlayPauseAsync(),
        MediaAction::Next => s.TrySkipNextAsync(),
        MediaAction::Prev => s.TrySkipPreviousAsync(),
        // These are a matter of where to: see `seek`.
        MediaAction::Back | MediaAction::Forward => return,
    };
    let taken = r.and_then(|op| op.join()).unwrap_or(false);
    log::debug!("media: {action:?} {}", if taken { "taken" } else { "refused" });
}

pub fn set_repeat(s: &Session, to: LoopMode) {
    let mode = match to {
        LoopMode::Off => Mode::None,
        LoopMode::All => Mode::List,
        LoopMode::One => Mode::Track,
    };
    let taken = s.TryChangeAutoRepeatModeAsync(mode).and_then(|op| op.join()).unwrap_or(false);
    log::debug!("media: repeat {to:?} {}", if taken { "taken" } else { "refused" });
}

pub fn set_shuffle(s: &Session, on: bool) {
    let taken = s.TryChangeShuffleActiveAsync(on).and_then(|op| op.join()).unwrap_or(false);
    log::debug!("media: shuffle {on} {}", if taken { "taken" } else { "refused" });
}

/// Is it a page inside a program (one of Ash's, most likely), not a browser?
pub fn is_page(s: &Session) -> bool {
    let id = s.SourceAppUserModelId().map(|h| h.to_string()).unwrap_or_default().to_ascii_lowercase();
    ["webview", "msedge", "ash"].iter().any(|x| id.contains(x))
}

/// Move to a position in the song. False: the player didn't take it.
pub fn seek(s: &Session, to_ms: u32) -> bool {
    let start = s.GetTimelineProperties().and_then(|t| t.StartTime()).map_or(0, |t| t.Duration);
    s.TryChangePlaybackPositionAsync(start + to_ms as i64 * 10_000).and_then(|op| op.join()).unwrap_or(false)
}
