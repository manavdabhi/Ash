//! Media service: watches the current SMTC session and pushes now-playing
//! state, album art and a tint colour to the UI; runs play/pause/next/prev.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::Duration;

use ash_core::playhead::{Mark, Pace, SETTLE_MS, SKIP_MS};
use ash_core::queue::LoopMode;
use ash_core::types::{Banner, BannerKind, BannerPriority, MediaAction, MediaState};
use ash_core::{imaging, time};

use crate::ctx::{self, AppCtx};
use crate::win::smtc::{self, Wake};
use crate::{events, services, win};

#[derive(Clone)]
pub struct MediaHandle(Sender<Wake>);

impl MediaHandle {
    pub fn channel() -> (MediaHandle, Receiver<Wake>) {
        let (tx, rx) = mpsc::channel();
        (MediaHandle(tx), rx)
    }
    pub fn action(&self, a: MediaAction) {
        let _ = self.0.send(Wake::Action(a));
    }
    pub fn repeat(&self, to: LoopMode) {
        let _ = self.0.send(Wake::Repeat(to));
    }
    pub fn shuffle(&self, on: bool) {
        let _ = self.0.send(Wake::Shuffle(on));
    }
    /// What Ash itself knows about the music has changed.
    pub fn look_again(&self) {
        let _ = self.0.send(Wake::PlaybackChanged);
    }
    fn sender(&self) -> Sender<Wake> {
        self.0.clone()
    }
}

/// Windows sometimes hands out a player that keeps saying "paused" while it
/// plays (or the other way round) and never corrects itself. So ask afresh a
/// few times after something changed, and now and then while a song plays.
const ASK_AGAIN: [Duration; 3] = [Duration::from_millis(400), Duration::from_millis(1500), Duration::from_secs(5)];
const WHILE_PLAYING: Duration = Duration::from_secs(10);
const OTHERWISE: Duration = Duration::from_secs(600);

/// Something was asked for: do it. Returns where a jump went.
fn take(s: &smtc::Session, w: Wake, aim: Option<Mark>) -> Option<Mark> {
    match w {
        Wake::Action(a) => return act(s, a, aim),
        Wake::Repeat(to) => smtc::set_repeat(s, to),
        Wake::Shuffle(on) => smtc::set_shuffle(s, on),
        _ => {}
    }
    aim
}

/// Do what a button asks, at once. Returns where a jump went.
fn act(s: &smtc::Session, action: MediaAction, aim: Option<Mark>) -> Option<Mark> {
    let now = time::now_ms();
    let pb = smtc::playback(s, now);
    let pace = Pace { playing: pb.playing, rate: pb.rate, duration_ms: pb.duration_ms };
    let to = match action {
        MediaAction::Back | MediaAction::Forward => {
            let reported = Mark { pos_ms: pb.position_ms, at: pb.sampled_at };
            let here = aim.map_or(reported, |a| a.or_reported(reported, pace, now));
            here.skipped(if action == MediaAction::Back { -SKIP_MS } else { SKIP_MS }, pace, now)
        }
        // A video on its own has no previous one: start it over.
        MediaAction::Prev if !pb.can_prev && pb.can_seek => Mark { pos_ms: 0, at: now },
        _ => {
            smtc::control(s, action);
            return aim;
        }
    };
    let taken = smtc::seek(s, to.pos_ms);
    log::debug!("media: jump to {} ms {}", to.pos_ms, if taken { "taken" } else { "refused" });
    if taken { Some(to) } else { aim }
}

struct Art {
    key: String,
    url: Option<String>,
    accent: Option<String>,
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<Wake>) {
    let tx = ctx.media.sender();
    ctx::spawn("media", move || {
        win::init_winrt_mta();
        let mut mgr = loop {
            if let Some(m) = smtc::manager() {
                break m;
            }
            log::warn!("media controls unavailable; retrying in 30 s");
            std::thread::sleep(Duration::from_secs(30));
        };
        smtc::subscribe_manager(&mgr, tx.clone());
        let mut session = None;
        let mut _sub = None;
        let mut props = smtc::Props::default();
        let mut art = Art { key: String::new(), url: None, accent: None };
        let mut last = MediaState::default();
        let mut first = true;
        let mut asked = 0;
        let mut aim: Option<Mark> = None;
        let mut pending = vec![Wake::SessionChanged];

        loop {
            let session_changed = pending.contains(&Wake::SessionChanged);
            let props_changed = session_changed || pending.contains(&Wake::PropsChanged);
            pending.clear();

            if session_changed {
                _sub = None;
                session = smtc::current(&mgr);
                _sub = session.as_ref().map(|s| smtc::subscribe_session(s, tx.clone()));
            }

            let mut state = match &session {
                None => MediaState::default(),
                Some(s) => {
                    if props_changed {
                        props = smtc::props(s).unwrap_or_default();
                    }
                    let key = format!("{}\u{1}{}\u{1}{}", props.title, props.artist, props.album);
                    if key != art.key {
                        aim = None;
                    }
                    if key != art.key || (props_changed && art.url.is_none()) {
                        let image = props
                            .thumbnail
                            .as_ref()
                            .and_then(smtc::thumbnail_bytes)
                            .and_then(|b| imaging::decode(&b));
                        art = Art {
                            key,
                            url: image.as_ref().and_then(|i| imaging::thumbnail_data_url(i, 192)),
                            accent: image.as_ref().and_then(imaging::dominant_color),
                        };
                    }
                    let now = time::now_ms();
                    let pb = smtc::playback(s, now);
                    let mut mark = Mark { pos_ms: pb.position_ms, at: pb.sampled_at };
                    if let Some(a) = aim {
                        mark = a.or_reported(mark, Pace { playing: pb.playing, rate: pb.rate, duration_ms: pb.duration_ms }, now);
                    }
                    MediaState {
                        active: !props.title.is_empty() || pb.playing,
                        playing: pb.playing,
                        source: smtc::source_app(s),
                        title: props.title.clone(),
                        artist: props.artist.clone(),
                        album: props.album.clone(),
                        position_ms: mark.pos_ms,
                        duration_ms: pb.duration_ms,
                        sampled_at: mark.at,
                        rate: pb.rate,
                        art: art.url.clone(),
                        accent: art.accent.clone(),
                        can_prev: pb.can_prev,
                        can_next: pb.can_next,
                        can_toggle: pb.can_toggle,
                        can_seek: pb.can_seek,
                        repeat: pb.repeat,
                        shuffle: pb.shuffle,
                        up_next: None,
                    }
                }
            };

            super::library::dress_media(&ctx, &mut state, session.as_ref().is_some_and(smtc::is_page));
            if state != last {
                let track_changed = state.title != last.title || state.artist != last.artist;
                if state.playing != last.playing {
                    log::debug!("media: {}", if state.playing { "playing" } else { "not playing" });
                }
                if !first && track_changed && state.playing && !state.title.is_empty() {
                    track_banner(&ctx, &state);
                }
                ctx.live.lock().media = state.clone();
                events::emit_overlay(&ctx.app, events::MEDIA, state.clone());
                last = state;
            }
            first = false;

            // Wait for the next change, then gather a burst of events (apps
            // often fire several in a row) before re-reading once.
            while pending.is_empty() {
                let wait = match ASK_AGAIN.get(asked) {
                    Some(w) if session.is_some() => *w,
                    _ if last.playing => WHILE_PLAYING,
                    _ => OTHERWISE,
                };
                // After a jump, look once more what the player made of it.
                let wait = if aim.is_some() { wait.min(Duration::from_millis(SETTLE_MS as u64)) } else { wait };
                match rx.recv_timeout(wait) {
                    Ok(w @ (Wake::Action(_) | Wake::Repeat(_) | Wake::Shuffle(_))) => {
                        asked = 0;
                        if let Some(s) = &session {
                            aim = take(s, w, aim);
                        }
                        pending.push(Wake::PlaybackChanged);
                    }
                    Ok(w) => {
                        asked = 0;
                        pending.push(w);
                        std::thread::sleep(Duration::from_millis(90));
                        while let Ok(w) = rx.try_recv() {
                            if let Some(s) = &session {
                                aim = take(s, w, aim);
                            }
                            pending.push(w);
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) if aim.is_some() => {
                        aim = None;
                        pending.push(Wake::PlaybackChanged);
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        asked = (asked + 1).min(ASK_AGAIN.len());
                        let Some(m) = smtc::manager() else { continue };
                        if smtc::current(&m).as_ref().is_some_and(smtc::is_playing) != last.playing {
                            log::info!("media: Windows' earlier answer was out of date");
                            smtc::subscribe_manager(&m, tx.clone());
                            mgr = m;
                            pending.push(Wake::SessionChanged);
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => return,
                }
            }
        }
    });
}

fn track_banner(ctx: &AppCtx, s: &MediaState) {
    if !ctx.settings.read().system.media_banners {
        return;
    }
    let mut b = Banner::new(BannerKind::Media, "media", s.title.clone())
        .image(s.art.clone())
        .accent(s.accent.clone())
        .priority(BannerPriority::Low)
        .duration(3500);
    if !s.artist.is_empty() {
        b = b.subtitle(s.artist.clone());
    }
    services::banner(ctx, b);
}
