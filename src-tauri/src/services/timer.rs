//! Focus timer service: runs the timer on its own thread so it finishes on
//! time even while Ash is hidden, then shows "Focus done", plays the chime,
//! looks happy and records the session.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::Duration;

use ash_core::focus::{FocusTimer, Session};
use ash_core::mood::Pulse;
use ash_core::time;
use ash_core::types::{Banner, BannerKind, BannerPriority};

use crate::ctx::{self, AppCtx};
use crate::services::mood::MoodCmd;
use crate::{events, services, win};

pub enum TimerCmd {
    Start { minutes: u32, label: String },
    Pause,
    Resume,
    Stop,
    Add(i32),
}

#[derive(Clone)]
pub struct TimerHandle(Sender<TimerCmd>);

impl TimerHandle {
    pub fn channel() -> (TimerHandle, Receiver<TimerCmd>) {
        let (tx, rx) = mpsc::channel();
        (TimerHandle(tx), rx)
    }
    pub fn send(&self, cmd: TimerCmd) {
        let _ = self.0.send(cmd);
    }
}

/// Sessions stopped within the first minute were probably accidental.
const MIN_RECORD_MS: i64 = 60_000;

fn record(ctx: &AppCtx, s: Option<Session>) {
    if let Some(s) = s.filter(|s| s.end_ms - s.start_ms >= MIN_RECORD_MS) {
        if let Err(e) = ctx.db.lock().focus_record(&s) {
            log::warn!("could not record focus session: {e}");
        }
    }
}

fn push(ctx: &AppCtx, t: &FocusTimer) {
    let now = time::now_ms();
    let (start, end) = time::local_day_bounds(time::local_date(now));
    let (secs, count) = ctx.db.lock().focus_between(start, end).unwrap_or((0, 0));
    let state = t.state(now, secs, count);
    ctx.live.lock().timer = state.clone();
    events::emit_overlay(&ctx.app, events::TIMER, state);
    ctx.mood.send(MoodCmd::FocusTimer(t.is_running()));
}

fn finished(ctx: &AppCtx, s: &Session) {
    let mins = ((s.end_ms - s.start_ms) / 60_000).max(1);
    services::banner(
        ctx,
        Banner::new(BannerKind::Focus, "focus", "Focus done")
            .subtitle(format!("{mins} min of {} — nice work", s.label.to_lowercase()))
            .priority(BannerPriority::High)
            .duration(5500),
    );
    ctx.mood.pulse(Pulse::Happy);
    if ctx.settings.read().focus.chime {
        win::sound::play_chime();
    }
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<TimerCmd>) {
    ctx::spawn("timer", move || {
        let mut t = FocusTimer::new();
        push(&ctx, &t);
        loop {
            let now = time::now_ms();
            let wait = t.deadline().map(|d| (d - now).clamp(20, 60_000) as u64).unwrap_or(3_600_000);
            match rx.recv_timeout(Duration::from_millis(wait)) {
                Ok(cmd) => {
                    let now = time::now_ms();
                    match cmd {
                        TimerCmd::Start { minutes, label } => {
                            let replaced = t.start(now, minutes, &label);
                            record(&ctx, replaced);
                        }
                        TimerCmd::Pause => t.pause(now),
                        TimerCmd::Resume => t.resume(now),
                        TimerCmd::Stop => {
                            let s = t.stop(now);
                            record(&ctx, s);
                        }
                        TimerCmd::Add(m) => t.add(now, m),
                    }
                    push(&ctx, &t);
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if let Some(s) = t.tick(time::now_ms()) {
                        record(&ctx, Some(s.clone()));
                        push(&ctx, &t);
                        finished(&ctx, &s);
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}
