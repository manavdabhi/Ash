//! Live activity: which app is in front, for how long, and screen time.
//!
//! Driven by the foreground hook and the tick from `win::msgloop`.
//! The core logic lives in `ash_core::activity::Tracker`; this file feeds it
//! from Windows and writes through SQLite.

use std::sync::atomic::{AtomicI64, Ordering};

use ash_core::activity::{Foreground, Tracker, TrackerConfig, TrackerEvent};
use ash_core::db::DbSink;
use ash_core::types::{ActivityStats, Banner, BannerKind};
use ash_core::{time, Settings};
use chrono::NaiveDate;
use parking_lot::Mutex;

use crate::ctx::AppCtx;
use crate::services::mood::MoodCmd;
use crate::{events, services, win};

pub struct ActivityService {
    tracker: Mutex<Tracker>,
    /// (window, title) last seen, to detect title changes on the tick.
    last: Mutex<(isize, String)>,
    day: Mutex<NaiveDate>,
    last_push: AtomicI64,
}

impl ActivityService {
    pub fn new(settings: &Settings) -> Self {
        ActivityService {
            tracker: Mutex::new(Tracker::new(TrackerConfig::from_settings(&settings.activity))),
            last: Mutex::new((0, String::new())),
            day: Mutex::new(time::today()),
            last_push: AtomicI64::new(0),
        }
    }
}

/// The app in front, or `None` for the desktop/shell. `Err(())` means "it's
/// Ash itself": keep counting the previous app.
fn current_foreground() -> Result<Option<Foreground>, ()> {
    let Some(fg) = win::foreground::foreground() else { return Ok(None) };
    if fg.pid == std::process::id() {
        return Err(());
    }
    if win::foreground::is_shell(&fg) {
        return Ok(None);
    }
    Ok(Some(Foreground {
        name: win::foreground::display_name(&fg.path),
        exe: fg.exe,
        path: fg.path,
        title: (!fg.title.is_empty()).then_some(fg.title),
    }))
}

pub fn on_foreground(ctx: &AppCtx) {
    *ctx.activity.last.lock() = win::foreground::glance();
    let Ok(fg) = current_foreground() else { return };
    let now = time::now_ms();
    let evs = {
        let mut tracker = ctx.activity.tracker.lock();
        let db = ctx.db.lock();
        tracker.on_foreground(now, fg, &mut DbSink(&db))
    };
    handle(ctx, evs);
}

pub fn on_tick(ctx: &AppCtx) {
    // Window titles change without a foreground event (browser tabs…).
    let changed = *ctx.activity.last.lock() != win::foreground::glance();
    if changed {
        on_foreground(ctx);
    }

    let now = time::now_ms();
    let idle = win::window::idle_ms();
    let today = time::local_date(now);
    let new_day = {
        let mut day = ctx.activity.day.lock();
        let changed = *day != today;
        *day = today;
        changed
    };
    let evs = {
        let mut tracker = ctx.activity.tracker.lock();
        if new_day {
            tracker.reset_day();
        }
        let db = ctx.db.lock();
        tracker.on_tick(now, idle, &mut DbSink(&db))
    };
    let stale = now - ctx.activity.last_push.load(Ordering::Relaxed) >= 300_000;
    if stale || new_day {
        push(ctx);
    }
    handle(ctx, evs);
}

fn handle(ctx: &AppCtx, evs: Vec<TrackerEvent>) {
    let mut changed = false;
    for ev in evs {
        match ev {
            TrackerEvent::IdleChanged(idle) => ctx.mood.send(MoodCmd::Idle(idle)),
            TrackerEvent::FocusedWorkChanged(f) => ctx.mood.send(MoodCmd::FocusedWork(f)),
            TrackerEvent::Nudge { minutes } => {
                let h = minutes / 60;
                let m = minutes % 60;
                let span = if h > 0 { format!("{h}h {m}m") } else { format!("{m}m") };
                services::banner(
                    ctx,
                    Banner::new(BannerKind::Nudge, "nudge", "Take a short break")
                        .subtitle(format!("{span} on screen — rest your eyes for a minute"))
                        .duration(6000),
                );
            }
            TrackerEvent::Changed => changed = true,
        }
    }
    if changed {
        push(ctx);
    }
}

/// Someone is looking: push if the last push is older than `max_age_ms`.
pub fn refresh(ctx: &AppCtx, max_age_ms: i64) {
    if time::now_ms() - ctx.activity.last_push.load(Ordering::Relaxed) > max_age_ms {
        push(ctx);
    }
}

/// Push the live activity state to the UI.
pub fn push(ctx: &AppCtx) {
    let now = time::now_ms();
    ctx.activity.last_push.store(now, Ordering::Relaxed);
    let (start, end) = time::local_day_bounds(time::local_date(now));
    let snap = {
        let mut tracker = ctx.activity.tracker.lock();
        let db = ctx.db.lock();
        tracker.flush(now, &mut DbSink(&db));
        let today = db.total_secs(start, end).unwrap_or(0);
        tracker.snapshot(now, today)
    };
    ctx.live.lock().activity = snap.clone();
    events::emit_overlay(&ctx.app, events::ACTIVITY, snap);
}

/// Numbers for the Activity card.
pub fn stats(ctx: &AppCtx) -> ActivityStats {
    let now = time::now_ms();
    let today = time::local_date(now);
    let (start, end) = time::local_day_bounds(today);
    let mut tracker = ctx.activity.tracker.lock();
    let db = ctx.db.lock();
    tracker.flush(now, &mut DbSink(&db));
    let days: Vec<(String, i64, i64)> = (0..7)
        .rev()
        .filter_map(|i| {
            let d = today.checked_sub_days(chrono::Days::new(i))?;
            let (s, e) = time::local_day_bounds(d);
            Some((time::date_key(d), s, e))
        })
        .collect();
    let focus = tracker.focus(now);
    ActivityStats {
        today_secs: db.total_secs(start, end).unwrap_or(0),
        top_apps: db.top_apps(start, end, 5).unwrap_or_default(),
        week: db.day_totals(&days).unwrap_or_default(),
        longest_focus_secs: (tracker.longest_focus_ms().max(0) / 1000) as u32,
        focus_secs: focus.as_ref().map(|f| f.1).unwrap_or(0),
        focus_app: focus.map(|f| f.0),
    }
}

/// App icon as a data URL (extracted once, cached as PNG in `%APPDATA%\Ash\icons`).
pub fn icon(ctx: &AppCtx, app_id: i64) -> Option<String> {
    let (_, path, cached) = ctx.db.lock().app(app_id).ok()??;
    if let Some(p) = cached {
        if let Ok(bytes) = std::fs::read(&p) {
            return Some(ash_core::imaging::data_url("image/png", &bytes));
        }
    }
    let png = win::icons::file_icon_png(&path?)?;
    let file = ctx.paths.icons.join(format!("{app_id}.png"));
    if std::fs::write(&file, &png).is_ok() {
        let _ = ctx.db.lock().set_app_icon(app_id, &file.to_string_lossy());
    }
    Some(ash_core::imaging::data_url("image/png", &png))
}

pub fn set_paused(ctx: &AppCtx, paused: bool) {
    {
        let mut tracker = ctx.activity.tracker.lock();
        let db = ctx.db.lock();
        tracker.set_paused(paused, time::now_ms(), &mut DbSink(&db));
    }
    push(ctx);
}

pub fn is_paused(ctx: &AppCtx) -> bool {
    ctx.activity.tracker.lock().is_paused()
}

pub fn set_locked(ctx: &AppCtx, locked: bool) {
    {
        let mut tracker = ctx.activity.tracker.lock();
        let db = ctx.db.lock();
        tracker.set_locked(locked, time::now_ms(), &mut DbSink(&db));
    }
    ctx.mood.send(MoodCmd::Idle(locked));
    push(ctx);
}

pub fn apply_settings(ctx: &AppCtx, settings: &Settings) {
    {
        let mut tracker = ctx.activity.tracker.lock();
        let db = ctx.db.lock();
        tracker.set_config(TrackerConfig::from_settings(&settings.activity), time::now_ms(), &mut DbSink(&db));
    }
    push(ctx);
}

pub fn stop(ctx: &AppCtx) {
    let mut tracker = ctx.activity.tracker.lock();
    let db = ctx.db.lock();
    tracker.stop(time::now_ms(), &mut DbSink(&db));
}
