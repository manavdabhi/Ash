//! What you keep: saved music, the video wall and websites; where their titles
//! and pictures come from, and starting them. Ash asks the site of a link you
//! add for its title and picture, once, without signing in anywhere.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use ash_core::imaging;
use ash_core::queue::{self, Queue, LoopMode};
use ash_core::library::{self, Library, MusicLink, SavedMusic, Service, Video, VideoKind, WallLayout};
use ash_core::sites::{self, PageFacts, SavedSite};
use ash_core::types::MediaState;
use parking_lot::Mutex;
use serde_json::Value;
use tauri::{Emitter, Manager};

use super::pages;
use crate::ctx::{self, AppCtx};
use crate::{events, net};

static LIBRARY: Mutex<Option<Library>> = Mutex::new(None);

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
    let _ = ctx.app.emit_to("page-video", events::LIBRARY, now.clone());
    pages::videos_changed(ctx, &now);
    (now, r)
}

// ───────────── titles and pictures ─────────────

fn fetch(url: &str, most: u64) -> Option<Vec<u8>> {
    net::fetch(url, most, Duration::from_secs(10))
}

/// What a page says about itself.
fn facts(url: &str) -> Option<PageFacts> {
    let at = url.parse().ok()?;
    Some(sites::page_facts(&String::from_utf8_lossy(&fetch(url, 3 << 20)?), &at))
}

fn picture(url: &str, size: u32) -> Option<String> {
    imaging::thumbnail_data_url(&imaging::decode(&fetch(url, 6 << 20)?)?, size)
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
        Service::Web => "Music",
    }
}

fn look_up(m: MusicLink) -> SavedMusic {
    let d = details(library::details_url(&m)).unwrap_or_default();
    let mut title = text(&d, "title");
    let mut by = text(&d, "author_name");
    let mut cover = d["thumbnail_url"].as_str().unwrap_or_default().to_string();
    if m.service == Service::Web && title.is_empty() {
        let f = facts(&m.url).unwrap_or_default();
        title = f.title;
        by = f.site_name;
        cover = f.image.or_else(|| f.icons.first().cloned()).unwrap_or_default();
    }
    if title.is_empty() {
        title = match m.service {
            _ if m.kind == "favourites" => favourites(m.service).to_string(),
            // Private playlists have no public title.
            Service::Spotify => format!("Spotify {}", m.kind),
            Service::Web => m.kind.clone(),
            _ => format!("YouTube {}", m.kind),
        };
    }
    SavedMusic {
        title,
        by,
        first: library::video_in_picture(&cover).map(String::from),
        cover: Some(cover).filter(|c| !c.is_empty()).and_then(|c| picture(&c, 160)),
        kind: m.kind,
        id: m.id,
        service: m.service,
        url: m.url,
    }
}

// ───────────── music ─────────────

pub fn music_add(ctx: &AppCtx, link: &str) -> Result<Library, String> {
    let m = library::music_link(link).ok_or("That doesn't look like a link.")?;
    let saved = look_up(m);
    Ok(change(ctx, |l| l.add_music(saved)).0)
}

pub fn music_remove(ctx: &AppCtx, id: &str) -> Library {
    change(ctx, |l| l.music.retain(|m| m.id != id)).0
}

/// What was started from Saved last, and its cover's colour.
static STARTED: Mutex<Option<(SavedMusic, Option<String>)>> = Mutex::new(None);

/// Small sites tell Windows little about a song. If it's the saved one, Ash
/// knows its name, its artist and its cover.
pub fn dress_media(ctx: &AppCtx, s: &mut MediaState, page: bool) {
    if s.active && page && pages::music_open() {
        let (repeat, shuffle, next) = with(ctx, |l| {
            let one = l.repeat == LoopMode::One;
            let next = (!one).then(|| next_of(l, 1, false)).flatten().filter(|id| *id != l.playing);
            (l.repeat, l.shuffle, next.and_then(|id| l.music.iter().find(|m| m.id == id)).map(|m| m.title.clone()))
        });
        (s.repeat, s.shuffle, s.up_next) = (Some(repeat), Some(shuffle), next);
    }
    if !s.active || !(s.artist.is_empty() || s.art.is_none()) || !pages::music_open() {
        return;
    }
    let started = STARTED.lock();
    let Some((m, accent)) = started.as_ref().filter(|(m, _)| library::same_song(&s.title, m)) else { return };
    if s.artist.is_empty() {
        s.title = m.title.clone();
        s.artist = m.by.clone();
        if m.service == Service::Web {
            s.source = m.kind.clone();
        }
    }
    if s.art.is_none() {
        s.art = m.cover.clone();
        s.accent = accent.clone();
    }
}

static QUEUE: Mutex<Queue> = Mutex::new(Queue::new());
/// How many in a row didn't start by themselves.
static MISSED: AtomicU32 = AtomicU32::new(0);
/// Songs that won't start are passed over, but not for ever.
const PASS_OVER: u32 = 4;

/// The saved song `by` places on, if it's songs that play.
fn next_of(l: &Library, by: i32, asked: bool) -> Option<String> {
    let now = l.music.iter().find(|m| m.id == l.playing)?;
    if !queue::is_song(now) {
        return None;
    }
    let songs: Vec<String> = l.music.iter().filter(|m| queue::is_song(m)).map(|m| m.id.clone()).collect();
    QUEUE.lock().step(&songs, &now.id, by, l.shuffle, asked || l.repeat == LoopMode::All)
}

fn mix(l: &Library) {
    let songs: Vec<String> = l.music.iter().filter(|m| queue::is_song(m)).map(|m| m.id.clone()).collect();
    QUEUE.lock().mix(&songs, &l.playing, ash_core::time::now_ms() as u64);
}

/// How the music goes on: for the page that plays it.
pub fn music_order(ctx: &AppCtx) -> Value {
    with(ctx, |l| {
        let now = l.music.iter().find(|m| m.id == l.playing);
        let single = now.is_some_and(queue::is_song);
        serde_json::json!({ "repeat": l.repeat, "shuffle": l.shuffle, "single": single, "more": single && l.music.iter().filter(|m| queue::is_song(m)).count() > 1 })
    })
}

/// The song's end, or the Next and Previous keys. `ended`: nobody asked.
pub fn music_step(ctx: &Arc<AppCtx>, by: i32, ended: bool) {
    let l = get(ctx);
    let list = l.music.iter().find(|m| m.id == l.playing).is_some_and(|m| !queue::is_song(m));
    let next = if list || l.repeat == LoopMode::One && ended { (l.repeat != LoopMode::Off).then(|| l.playing.clone()) } else { next_of(&l, by, !ended) };
    match next.filter(|n| !n.is_empty()) {
        Some(id) => {
            if let Err(e) = start_music(ctx, &id) {
                log::warn!("library: the next song didn't start: {e}");
            }
        }
        // Whatever the site would play next isn't yours.
        None if ended => {
            log::info!("library: the music is over");
            pages::close(ctx, pages::MUSIC);
            change(ctx, |l| l.playing.clear());
        }
        None => {}
    }
}

/// A song wouldn't start. One that came by itself is passed over.
pub fn music_stuck(ctx: &Arc<AppCtx>) -> bool {
    let missed = MISSED.load(Ordering::Relaxed);
    if missed == 0 || missed > PASS_OVER {
        return false;
    }
    let l = get(ctx);
    let next = next_of(&l, 1, false).filter(|n| *n != l.playing);
    next.is_some_and(|id| start_music(ctx, &id).is_ok())
}

pub fn music_started() {
    // The next one will come by itself, and may be passed over.
    MISSED.store(0, Ordering::Relaxed);
}

pub fn music_mode(ctx: &Arc<AppCtx>, repeat: Option<LoopMode>, shuffle: Option<bool>) -> Library {
    // Another app plays: it has its own.
    if ctx.live.lock().media.active && !pages::music_open() {
        if let Some(r) = repeat {
            ctx.media.repeat(r);
        }
        if let Some(s) = shuffle {
            ctx.media.shuffle(s);
        }
        return get(ctx);
    }
    let (now, _) = change(ctx, |l| {
        l.repeat = repeat.unwrap_or(l.repeat);
        if let Some(s) = shuffle {
            l.shuffle = s;
            mix(l);
        }
    });
    pages::music_told(ctx);
    ctx.media.look_again();
    now
}

/// Start something saved, or a link, out of sight.
pub fn music_play(ctx: &Arc<AppCtx>, what: &str) -> Result<(), String> {
    change(ctx, |l| {
        l.playing = what.to_string();
        if l.shuffle {
            mix(l);
        }
    });
    let r = start_music(ctx, what);
    MISSED.store(0, Ordering::Relaxed);
    r
}

fn start_music(ctx: &Arc<AppCtx>, what: &str) -> Result<(), String> {
    MISSED.fetch_add(1, Ordering::Relaxed);
    if get(ctx).playing != what {
        change(ctx, |l| l.playing = what.to_string());
    }
    let saved = with(ctx, |l| l.music.iter().find(|m| m.id == what).cloned());
    let m = match saved {
        Some(m) => m,
        None => {
            let m = library::music_link(what).ok_or("That doesn't look like a link.")?;
            SavedMusic { id: m.id, service: m.service, kind: m.kind, title: String::new(), by: String::new(), cover: None, url: m.url, first: None }
        }
    };
    pages::play(ctx, &library::play_url(&m))?;
    let accent = m.cover.as_deref().and_then(imaging::from_data_url).as_ref().and_then(imaging::dominant_color);
    *STARTED.lock() = Some((m.clone(), accent));
    log::info!("library: playing something from {:?}", m.service);
    Ok(())
}

// ───────────── websites ─────────────

/// Keep a website. Its name and icon follow.
pub fn site_add(ctx: &Arc<AppCtx>, link: &str) -> Result<Library, String> {
    let s = sites::site_link(link).ok_or("That doesn't look like a link.")?;
    Ok(keep_site(ctx, s))
}

/// Keep the website of an open tab.
pub fn site_keep(ctx: &Arc<AppCtx>, key: &str) -> Result<Library, String> {
    let s = pages::site_of(key).ok_or("This page isn't open any more")?;
    Ok(keep_site(ctx, s))
}

fn keep_site(ctx: &Arc<AppCtx>, s: SavedSite) -> Library {
    let (now, _) = change(ctx, |l| l.add_site(s.clone()));
    if now.sites.iter().any(|x| x.id == s.id && x.icon.is_none()) {
        let c = ctx.clone();
        ctx::spawn("site-looks", move || dress(&c, &s, &facts(&s.url).unwrap_or_default()));
    }
    now
}

/// Some sites only talk to browsers: then the open page tells what `head` has.
pub fn site_head(ctx: &Arc<AppCtx>, key: &str, head: &str) {
    let Some(s) = pages::site_of(key) else { return };
    let Ok(at) = s.url.parse() else { return };
    if with(ctx, |l| l.sites.iter().any(|x| x.id == s.id && x.icon.is_none())) {
        let (c, f) = (ctx.clone(), sites::page_facts(head, &at));
        ctx::spawn("site-looks", move || dress(&c, &s, &f));
    }
}

/// Give a kept website its name, icon and colour.
fn dress(ctx: &Arc<AppCtx>, s: &SavedSite, f: &PageFacts) {
    let Ok(u) = s.url.parse::<tauri::Url>() else { return };
    let host = u.host_str().unwrap_or_default().to_string();
    let last = u.join("/favicon.ico").map(String::from).ok();
    let icon = f.icons.iter().take(3).chain(last.iter()).find_map(|i| imaging::decode(&fetch(i, 6 << 20)?));
    // A site Ash doesn't know glows in its icon's colour.
    let color = sites::color_of(&host).map(String::from).or_else(|| sites::glow(&imaging::dominant_color(icon.as_ref()?)?));
    let icon = icon.and_then(|i| imaging::thumbnail_data_url(&i, 64));
    let name = sites::site_name(f, &host);
    if icon.is_none() && name == s.name {
        return;
    }
    site_edit(ctx, &s.id, |x| {
        x.icon = icon.or(x.icon.take());
        x.name = name;
        if let Some(c) = color {
            x.color = c;
        }
    });
}

fn site_edit(ctx: &Arc<AppCtx>, id: &str, f: impl FnOnce(&mut SavedSite)) -> Library {
    let (now, _) = change(ctx, |l| {
        if let Some(s) = l.sites.iter_mut().find(|s| s.id == id) {
            f(s);
        }
    });
    if let Some(s) = now.sites.iter().find(|s| s.id == id) {
        pages::site_changed(ctx, s);
    }
    now
}

pub fn site_remove(ctx: &AppCtx, id: &str) -> Library {
    change(ctx, |l| l.sites.retain(|s| s.id != id)).0
}

/// Ash's looks for the website of a tab, or its own.
pub fn site_plain(ctx: &Arc<AppCtx>, key: &str, plain: bool) -> Result<Library, String> {
    let s = pages::site_of(key).ok_or("This page isn't open any more")?;
    if get(ctx).sites.iter().any(|x| x.id == s.id) {
        return Ok(site_edit(ctx, &s.id, |x| x.plain = plain));
    }
    pages::site_changed(ctx, &SavedSite { plain, ..s });
    Ok(get(ctx))
}

// ───────────── videos ─────────────

pub fn video_add(ctx: &AppCtx, link: &str) -> Result<Library, String> {
    let mut v = library::video_link(link).ok_or("That doesn't look like a link.")?;
    v.title = library::plain_title(&v);
    // On the wall right away; the title follows.
    let (now, r) = change(ctx, |l| l.add_video(v.clone()));
    r?;
    let mut title = details(library::video_details_url(&v)).map(|d| text(&d, "title")).unwrap_or_default();
    if title.is_empty() && v.kind == VideoKind::Page {
        title = facts(&v.url).unwrap_or_default().title;
    }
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

/// Its small player refuses (many music videos do): play it on its own page.
pub fn video_on_page(ctx: &AppCtx, id: &str) -> Library {
    change(ctx, |l| l.play_on_page(id)).0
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
