//! Mood service: a small thread that owns the rule engine, applies inputs from
//! other services and pushes the resolved mood to the UI when it changes.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::mood::{is_late_night, AshleyState, Mood, MoodEngine, Pulse};
use chrono::Timelike;

use crate::ctx::{self, AppCtx};
use crate::events;

pub enum MoodCmd {
    Idle(bool),
    LateNight(bool),
    FocusedWork(bool),
    FocusTimer(bool),
    Ashley(AshleyState),
    Pulse(Pulse),
}

#[derive(Clone)]
pub struct MoodHandle(Sender<MoodCmd>);

impl MoodHandle {
    pub fn channel() -> (MoodHandle, Receiver<MoodCmd>) {
        let (tx, rx) = mpsc::channel();
        (MoodHandle(tx), rx)
    }
    pub fn send(&self, cmd: MoodCmd) {
        let _ = self.0.send(cmd);
    }
    pub fn pulse(&self, p: Pulse) {
        self.send(MoodCmd::Pulse(p));
    }
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<MoodCmd>) {
    ctx::spawn("mood", move || {
        let mut engine = MoodEngine::new();
        let mut current: Option<Mood> = None;
        loop {
            let now = Instant::now();
            let mood = engine.resolve(now);
            if current != Some(mood) {
                current = Some(mood);
                ctx.live.lock().mood = Some(mood);
                events::emit_overlay(&ctx.app, events::MOOD, mood);
            }
            let wait = engine
                .next_change(now)
                .map(|t| t.saturating_duration_since(now) + Duration::from_millis(5))
                .unwrap_or(Duration::from_secs(3600));
            match rx.recv_timeout(wait) {
                Ok(cmd) => {
                    let now = Instant::now();
                    match cmd {
                        MoodCmd::Idle(v) => engine.set_idle(v),
                        MoodCmd::LateNight(v) => engine.set_late_night(v),
                        MoodCmd::FocusedWork(v) => engine.set_focused_work(v),
                        MoodCmd::FocusTimer(v) => engine.set_focus_timer(v),
                        MoodCmd::Ashley(s) => engine.set_ashley(s, now),
                        MoodCmd::Pulse(p) => engine.pulse(p, now, p.default_duration()),
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}

/// Called once a minute: sleepy eyes after midnight (if enabled).
pub fn update_late_night(ctx: &AppCtx) {
    let enabled = ctx.settings.read().general.late_night_sleepy;
    let late = enabled && is_late_night(chrono::Local::now().hour());
    ctx.mood.send(MoodCmd::LateNight(late));
}
