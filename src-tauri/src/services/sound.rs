//! Moves the bars and the eyes with the music: while the UI asks for it and
//! something plays, a thread listens to the speakers and sends 50 small
//! frames a second. Otherwise nothing runs.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::sound::{Analyzer, SoundFrame};

use crate::ctx::{self, AppCtx};
use crate::win::loopback::Loopback;
use crate::win::volume::default_id;
use crate::{events, rest, win};

static WANTED: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);

/// The UI started or stopped showing music.
pub fn set_live(ctx: &Arc<AppCtx>, on: bool) {
    WANTED.store(on, Ordering::SeqCst);
    if on && !RUNNING.swap(true, Ordering::SeqCst) {
        let ctx = ctx.clone();
        ctx::spawn("sound", move || {
            win::init_winrt_mta();
            loop {
                let off = Off;
                follow(&ctx);
                drop(off);
                // Asked for again just as it was ending?
                if !wanted() || RUNNING.swap(true, Ordering::SeqCst) {
                    return;
                }
            }
        });
    }
}

/// Clears the flag however the thread ends.
struct Off;
impl Drop for Off {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

fn wanted() -> bool {
    WANTED.load(Ordering::SeqCst) && rest::view().awake
}

fn follow(ctx: &AppCtx) {
    let mut samples = Vec::with_capacity(4800);
    while wanted() {
        let device = default_id();
        let input = match Loopback::open() {
            Ok(i) => i,
            Err(e) => {
                log::info!("sound: cannot listen to the speakers: {e}");
                for _ in 0..20 {
                    if !wanted() {
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(250));
                }
                continue;
            }
        };
        log::debug!("sound: listening at {} Hz", input.rate);
        let mut analyzer = Analyzer::new(input.rate);
        // Frames waiting for wireless headphones, which play a little later.
        let mut held: VecDeque<(Instant, SoundFrame)> = VecDeque::new();
        let mut checked = Instant::now();
        let (mut beats, mut heard, mut loudest) = (0, 0, 0f32);
        let mut delay = delay(ctx);
        while wanted() {
            std::thread::sleep(Duration::from_millis(15));
            samples.clear();
            if input.read(&mut samples).is_err() {
                break;
            }
            heard += samples.len();
            loudest = samples.iter().fold(loudest, |l, s| l.max(s.abs()));
            let now = Instant::now();
            analyzer.feed(samples.drain(..), |f| {
                beats += (f.beat > 0) as u32;
                held.push_back((now + delay, f));
            });
            // Several at once (a hiccup): only the newest matters, but keep a beat.
            let mut send: Option<SoundFrame> = None;
            while held.front().is_some_and(|(at, _)| *at <= now) {
                let Some((_, mut f)) = held.pop_front() else { break };
                f.beat = f.beat.max(send.map_or(0, |s| s.beat));
                send = Some(f);
            }
            if let Some(f) = send {
                events::emit_overlay(&ctx.app, events::SOUND, f);
            }
            if checked.elapsed() > Duration::from_secs(5) {
                log::debug!(
                    "sound: {} beats in {} ms ({} samples, loudest {:.3})",
                    std::mem::take(&mut beats),
                    checked.elapsed().as_millis(),
                    std::mem::take(&mut heard),
                    std::mem::take(&mut loudest)
                );
                checked = now;
                delay = self::delay(ctx);
                if default_id() != device {
                    break;
                }
            }
        }
    }
}

fn delay(ctx: &AppCtx) -> Duration {
    let wireless = ctx.live.lock().bluetooth.iter().any(|d| d.output);
    Duration::from_millis(if wireless { ctx.settings.read().media.wireless_delay as u64 } else { 0 })
}
