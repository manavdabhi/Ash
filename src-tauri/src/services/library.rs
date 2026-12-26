//! Saved music and the video wall: what you keep, where its title and picture
//! come from, and starting it. Ash asks YouTube, Spotify or Vimeo for the
//! title and picture of a link you add, once, without signing in anywhere.

use std::time::Duration;

use ash_core::imaging;
use ash_core::library::{self, Library, MusicLink, SavedMusic, Service, Video, VideoKind, WallLayout};
use parking_lot::Mutex;
use serde_json::Value;
use tauri::{Emitter, Manager};

use super::chats;
use crate::ctx::AppCtx;
use crate::events;

static LIBRARY: Mutex<Option<Library>> = Mutex::new(None);

/// Presses the big Play button on a Spotify page, once it's there. The first
/// press can come before the player is ready, so it looks whether it took.
const SPOTIFY_PLAY: &str = r#"(() => {
  let said = null, presses = 0, looks = 0;
  const t = setInterval(() => {
    const b = document.querySelector('[data-testid="action-bar-row"] [data-testid="play-button"]') || document.querySelector('main [data-testid="play-button"]');
    if (b) {
      const says = b.getAttribute('aria-label');
      if (said === null) said = says;
      if (says !== said || presses >= 4) return clearInterval(t);
      b.click();
      presses++;
    } else if (++looks > 20) clearInterval(t);
  }, 1500);
})()"#;

/// Opens the first video of a YouTube playlist page.
const YOUTUBE_PLAY: &str = r#"(() => {
  let looks = 0;
  const t = setInterval(() => {
    const a = document.querySelector('ytd-browse a[href*="/watch"][href*="list="], ytmusic-responsive-header-renderer ytmusic-play-button-renderer');
    if (a) { clearInterval(t); a.click(); } else if (++looks > 50) clearInterval(t);
  }, 400);
})()"#;

/// One song at a time: what plays elsewhere stops.
const PAUSE: &str = r#"(() => {
  document.querySelectorAll('video, audio').forEach((m) => m.pause());
  if (location.host === 'open.spotify.com' && navigator.mediaSession.playbackState === 'playing') document.querySelector('[data-testid="control-button-playpause"]')?.click();
})()"#;

/// Is this one of the pages that play music?
pub fn plays(site: &str) -> bool {
    matches!(site, "youtube" | "ytmusic" | "spotify")
}

fn with<R>(ctx: &AppCtx, f: impl FnOnce(&mut Library) -> R) -> R {
    let mut l = LIBRARY.lock();
    f(l.get_or_insert_with(|| {
        let l = Library::load(&ctx.paths.library);
        for v in &l.videos {
            may_play(ctx, v);
        }
        l
    }))
}

/// Only the files on the wall can be read by its page.
fn may_play(ctx: &AppCtx, v: &Video) {
    if v.kind == VideoKind::File {
        let _ = ctx.app.asset_protocol_scope().allow_file(&v.src);
    }
}

pub fn get(ctx: &AppCtx) -> Library {
    with(ctx, |l| l.clone())
}

fn change<R>(ctx: &AppCtx, f: impl FnOnce(&mut Library) -> R) -> (Library, R) {
    let (now, r) = with(ctx, |l| {
        let r = f(l);
        if let Err(e) = l.save(&ctx.paths.library) {
            log::warn!("library: couldn't save: {e}");
        }
        (l.clone(), r)
    });
    events::emit_overlay(&ctx.app, events::LIBRARY, now.clone());
    let _ = ctx.app.emit_to("chat-video", events::LIBRARY, now.clone());
    (now, r)
}

// ───────────── titles and pictures ─────────────

fn fetch(url: &str, most: u64) -> Option<Vec<u8>> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .https_only(true)
        .user_agent(concat!("Ash/", env!("CARGO_PKG_VERSION")))
        .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .build()
        .into();
    match agent.get(url).call().and_then(|mut r| r.body_mut().with_config().limit(most).read_to_vec()) {
        Ok(b) => Some(b),
        Err(e) => {
            log::info!("library: no details: {e}");
            None
        }
    }
}

fn text(v: &Value, key: &str) -> String {
    v[key].as_str().unwrap_or_default().chars().filter(|c| !c.is_control()).take(200).collect::<String>().trim().to_string()
}

fn details(url: Option<String>) -> Option<Value> {
    serde_json::from_slice(&fetch(&url?, 256 * 1024)?).ok()
}

fn favourites(s: Service) -> &'static str {
    match s {
        Service::Youtube => "Liked videos",
        Service::Ytmusic => "Liked music",
        Service::Spotify => "Liked songs",
    }
}

fn look_up(m: MusicLink) -> SavedMusic {
    let d = details(library::details_url(&m)).unwrap_or_default();
    let picture = d["thumbnail_url"].as_str().unwrap_or_default();
    let title = match text(&d, "title") {
        t if !t.is_empty() => t,
        _ if m.kind == "favourites" => favourites(m.service).to_string(),
        // Private playlists have no public title.
        _ => format!("{} {}", if m.service == Service::Spotify { "Spotify" } else { "YouTube" }, m.kind),
    };
    SavedMusic {
        title,
        by: text(&d, "author_name"),
        cover: Some(picture).filter(|p| !p.is_empty()).and_then(|p| fetch(p, 4 << 20)).and_then(|b| imaging::thumbnail_data_url(&imaging::decode(&b)?, 160)),
        first: library::video_in_picture(picture).map(String::from),
        kind: m.kind.to_string(),
        id: m.id,
        service: m.service,
        url: m.url,
    }
}

// ───────────── music ─────────────

pub fn music_add(ctx: &AppCtx, link: &str) -> Result<Library, String> {
    let m = library::music_link(link).ok_or("That's not a YouTube or Spotify link to something that plays.")?;
    let saved = look_up(m);
    Ok(change(ctx, |l| l.add_music(saved)).0)
}

/// Save what's open on a page. Its title is in the page's own, too.
pub fn music_save_open(ctx: &AppCtx, site: &str) -> Result<Library, String> {
    let url = chats::address(ctx, site).ok_or("The page isn't open")?;
    if library::music_link(&url).is_none() {
        return Err("Open a playlist, album or song first, then save it.".into());
    }
    music_add(ctx, &url)
}

pub fn music_remove(ctx: &AppCtx, id: &str) -> Library {
    change(ctx, |l| l.music.retain(|m| m.id != id)).0
}

/// Start something saved, or a link. Returns the page it plays on.
pub fn music_play(ctx: &AppCtx, what: &str) -> Result<String, String> {
    let saved = with(ctx, |l| l.music.iter().find(|m| m.id == what).cloned());
    let m = match saved {
        Some(m) => m,
        None => {
            let m = library::music_link(what).ok_or("That's not a YouTube or Spotify link to something that plays.")?;
            SavedMusic { id: m.id, service: m.service, kind: m.kind.into(), title: String::new(), by: String::new(), cover: None, url: m.url, first: None }
        }
    };
    let url = library::play_url(&m);
    let press = match m.service {
        Service::Spotify => Some(SPOTIFY_PLAY),
        // A watch page plays by itself, a playlist's own page doesn't.
        _ if url.contains("/playlist?") => Some(YOUTUBE_PLAY),
        _ => None,
    };
    let site = m.service.site();
    for other in chats::list().iter().map(|c| c.site.as_str()).filter(|s| *s != site && plays(s)) {
        chats::tell(ctx, other, PAUSE);
    }
    chats::play(ctx, site, &url, press)?;
    log::info!("library: playing a {} on {site}", m.kind);
    Ok(site.to_string())
}

// ───────────── videos ─────────────

pub fn video_add(ctx: &AppCtx, link: &str) -> Result<Library, String> {
    let mut v = library::video_link(link).ok_or("Ash can play YouTube, Twitch and Vimeo links, and links to video files.")?;
    v.title = library::plain_title(&v);
    // On the wall right away; the title follows.
    let (now, r) = change(ctx, |l| l.add_video(v.clone()));
    r?;
    let title = details(library::video_details_url(&v)).map(|d| text(&d, "title")).unwrap_or_default();
    if title.is_empty() {
        return Ok(now);
    }
    Ok(change(ctx, |l| {
        if let Some(x) = l.videos.iter_mut().find(|x| x.id == v.id) {
            x.title = title;
        }
    })
    .0)
}

pub fn video_files(ctx: &AppCtx, files: &[std::path::PathBuf]) -> Result<Library, String> {
    let mut problem = None;
    for f in files {
        match library::file_video(f) {
            Some(v) => {
                may_play(ctx, &v);
                if let (_, Err(e)) = change(ctx, |l| l.add_video(v)) {
                    problem = Some(e);
                    break;
                }
            }
            None => problem = Some("Ash can't play that kind of file.".into()),
        }
    }
    problem.map_or_else(|| Ok(get(ctx)), Err)
}

pub fn video_remove(ctx: &AppCtx, id: &str) -> Library {
    change(ctx, |l| l.remove_video(id)).0
}

pub fn video_focus(ctx: &AppCtx, id: &str) -> Library {
    change(ctx, |l| l.focus_video(id)).0
}

pub fn video_hear(ctx: &AppCtx, id: &str, on: bool) -> Library {
    change(ctx, |l| l.hear(id, on)).0
}

pub fn video_layout(ctx: &AppCtx, layout: WallLayout) -> Library {
    change(ctx, |l| l.layout = layout).0
}

pub fn opened_app(ctx: &AppCtx, id: &str) {
    change(ctx, |l| l.opened_app(id));
}
