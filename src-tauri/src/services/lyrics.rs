//! Lyrics for the song that's playing: first `.lrc` files in Ash's `lyrics`
//! folder, then — only if you turned it on — lrclib.net (title and artist
//! are sent, nothing else). Found lyrics are kept as `.lrc` files.

use std::sync::Arc;
use std::time::Duration;

use ash_core::lyrics::{clean_title, file_matches, parse_lrc, song_key, LyricLine, Lyrics};
use parking_lot::Mutex;

use crate::ctx::{self, AppCtx};
use crate::events;

#[derive(Default)]
pub struct LyricsService {
    current: Mutex<Lyrics>,
}

fn local(ctx: &AppCtx, title: &str, artist: &str) -> Option<Vec<LyricLine>> {
    std::fs::read_dir(ctx.paths.root.join("lyrics")).ok()?.flatten().map(|e| e.path()).find_map(|p| {
        let lrc = p.extension()?.eq_ignore_ascii_case("lrc") && file_matches(p.file_stem()?.to_str()?, title, artist);
        let lines = lrc.then(|| std::fs::read_to_string(&p).ok()).flatten().map(|t| parse_lrc(&t))?;
        (!lines.is_empty()).then_some(lines)
    })
}

fn online(ctx: &AppCtx, title: &str, artist: &str, secs: u32) -> Option<Vec<LyricLine>> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(12)))
        .https_only(true)
        .user_agent(concat!("Ash/", env!("CARGO_PKG_VERSION")))
        .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).build())
        .build()
        .into();
    let title = clean_title(title);
    let text = agent
        .get("https://lrclib.net/api/search")
        .query("track_name", &title)
        .query("artist_name", artist)
        .call()
        .and_then(|mut r| r.body_mut().read_to_string())
        .map_err(|e| log::info!("lyrics lookup failed: {e}"))
        .ok()?;
    let found: serde_json::Value = serde_json::from_str(&text).ok()?;
    // The synced version whose length is closest to what's playing.
    let best = found
        .as_array()?
        .iter()
        .filter(|s| s["syncedLyrics"].as_str().is_some_and(|l| !l.is_empty()))
        .min_by_key(|s| (s["duration"].as_f64().unwrap_or(0.0) - secs as f64).abs() as u64)?;
    if secs > 0 && (best["duration"].as_f64()? - secs as f64).abs() > 12.0 {
        return None;
    }
    let lrc = best["syncedLyrics"].as_str()?;
    let lines = parse_lrc(lrc);
    if !lines.is_empty() {
        let name: String = format!("{artist} - {title}").chars().filter(|c| !r#"<>:"/\|?*"#.contains(*c) && !c.is_control()).take(120).collect();
        let dir = ctx.paths.root.join("lyrics");
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join(format!("{}.lrc", name.trim_matches([' ', '.']))), lrc);
    }
    Some(lines)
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
    let lines = local(ctx, &m.title, &m.artist);
    let look = lines.is_none() && !m.artist.is_empty() && ctx.settings.read().media.online_lyrics;
    *cur = Lyrics { key: key.clone(), lines: lines.unwrap_or_default(), searching: look };
    let now = cur.clone();
    drop(cur);
    if look {
        let ctx = ctx.clone();
        ctx::spawn("lyrics", move || {
            let lines = online(&ctx, &m.title, &m.artist, m.duration_ms / 1000).unwrap_or_default();
            let mut cur = ctx.lyrics.current.lock();
            if cur.key == key {
                *cur = Lyrics { key, lines, searching: false };
                events::emit_overlay(&ctx.app, events::LYRICS, cur.clone());
            }
        });
    }
    now
}
