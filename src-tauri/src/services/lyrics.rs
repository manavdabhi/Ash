//! Lyrics for the song that's playing: first files in Ash's `lyrics` folder,
//! then lrclib.net (title and artist are sent, nothing else; it can be turned
//! off). Found lyrics are kept in the folder.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use ash_core::lyrics::{clean_title, file_matches, guesses, hits, parse_any, rate, song_key, text_of, LyricLine, Lyrics, LyricsHit, SURE};
use parking_lot::Mutex;
use serde_json::Value;

use crate::ctx::{self, AppCtx};
use crate::events;

#[derive(Default)]
pub struct LyricsService {
    current: Mutex<Lyrics>,
}

type Found = (Vec<LyricLine>, bool);

fn folder(ctx: &AppCtx) -> PathBuf {
    ctx.paths.root.join("lyrics")
}

fn local(ctx: &AppCtx, title: &str, artist: &str) -> Option<Found> {
    let mut found: Vec<Found> = std::fs::read_dir(folder(ctx))
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lrc") || x.eq_ignore_ascii_case("txt")))
        .filter(|p| p.file_stem().and_then(|s| s.to_str()).is_some_and(|s| file_matches(s, title, artist)))
        .filter_map(|p| std::fs::read_to_string(&p).ok())
        .map(|t| parse_any(&t))
        .filter(|(lines, _)| !lines.is_empty())
        .collect();
    // Timed ones first.
    found.sort_by_key(|(_, synced)| !synced);
    found.into_iter().next()
}

fn fetch(path: &str, query: &[(&str, &str)]) -> Result<Value, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(12)))
        .https_only(true)
        .user_agent(concat!("Ash/", env!("CARGO_PKG_VERSION")))
        .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .build()
        .into();
    let mut req = agent.get(format!("https://lrclib.net/api/{path}"));
    for (k, v) in query {
        req = req.query(k, v);
    }
    let text = req.call().and_then(|mut r| r.body_mut().read_to_string()).map_err(|e| {
        log::info!("lyrics lookup failed: {e}");
        "Couldn't reach lrclib.net".to_string()
    })?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

/// Ask with one guess after the other until a result is surely this song.
fn online(ctx: &AppCtx, title: &str, artist: &str, secs: u32) -> Option<Found> {
    let mut best: Option<(f32, String)> = None;
    for g in guesses(title, artist).iter().take(5) {
        let found = match &g.artist {
            Some(a) => fetch("search", &[("track_name", &g.title), ("artist_name", a)]),
            None => fetch("search", &[("q", &g.title)]),
        };
        for h in found.ok()?.as_array().into_iter().flatten() {
            let Some(score) = rate(h, title, artist, secs) else { continue };
            if best.as_ref().is_none_or(|b| score > b.0) {
                if let Some(t) = text_of(h, secs) {
                    best = Some((score, t.to_string()));
                }
            }
        }
        if best.as_ref().is_some_and(|b| b.0 >= SURE) {
            break;
        }
    }
    let (_, text) = best?;
    keep(ctx, title, artist, &text)
}

/// Save beside the others, under this song's name.
fn keep(ctx: &AppCtx, title: &str, artist: &str, text: &str) -> Option<Found> {
    let (lines, synced) = parse_any(text);
    if lines.is_empty() {
        return None;
    }
    let title = clean_title(title);
    let name = if artist.is_empty() { title } else { format!("{artist} - {title}") };
    let name: String = name.chars().filter(|c| !r#"<>:"/\|?*"#.contains(*c) && !c.is_control()).take(120).collect();
    let dir = folder(ctx);
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(dir.join(format!("{}.{}", name.trim_matches([' ', '.']), if synced { "lrc" } else { "txt" })), text);
    Some((lines, synced))
}

fn set(ctx: &AppCtx, key: String, found: Option<Found>) {
    let mut cur = ctx.lyrics.current.lock();
    if cur.key == key {
        let (lines, synced) = found.unwrap_or_default();
        *cur = Lyrics { key, lines, synced, searching: false };
        events::emit_overlay(&ctx.app, events::LYRICS, cur.clone());
    }
}

/// Lyrics for the current song; a lookup finishes with a `lyrics` event.
pub fn get(ctx: &Arc<AppCtx>, retry: bool) -> Lyrics {
    let m = ctx.live.lock().media.clone();
    if m.title.is_empty() {
        return Lyrics::default();
    }
    let key = song_key(&m.title, &m.artist);
    let mut cur = ctx.lyrics.current.lock();
    if cur.key == key && !retry {
        return cur.clone();
    }
    let found = local(ctx, &m.title, &m.artist);
    let look = found.is_none() && ctx.settings.read().media.find_lyrics;
    let (lines, synced) = found.unwrap_or_default();
    *cur = Lyrics { key: key.clone(), lines, synced, searching: look };
    let now = cur.clone();
    drop(cur);
    if look {
        let ctx = ctx.clone();
        ctx::spawn("lyrics", move || {
            let found = online(&ctx, &m.title, &m.artist, m.duration_ms / 1000);
            log::info!("lyrics: {}", match &found {
                Some((_, true)) => "found, timed",
                Some(_) => "found, plain",
                None => "none found",
            });
            set(&ctx, key, found);
        });
    }
    now
}

/// You typed what to look for.
pub fn search(query: &str) -> Result<Vec<LyricsHit>, String> {
    let q: String = query.trim().chars().take(120).collect();
    if q.is_empty() {
        return Ok(vec![]);
    }
    Ok(hits(&fetch("search", &[("q", &q)])?))
}

/// Use this result for the song that's playing, from now on.
pub fn pick(ctx: &AppCtx, id: i64) -> Result<(), String> {
    let m = ctx.live.lock().media.clone();
    let h = fetch(&format!("get/{id}"), &[])?;
    // Chosen by hand: keep its times even if the length differs.
    let text = text_of(&h, 0).ok_or("That one has no lyrics")?;
    let found = keep(ctx, &m.title, &m.artist, text);
    set(ctx, song_key(&m.title, &m.artist), found);
    Ok(())
}
