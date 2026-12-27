//! Background services, one per feature. Each owns its worker thread(s) and
//! pushes state to the UI through events; the UI never waits on them.
//!
//! The functions in this file are entry points called from the Win32 event
//! thread (`win::msgloop`).

pub mod accounts;
pub mod activity;
pub mod apps;
pub mod ashley;
pub mod ask;
pub mod bluetooth;
pub mod boards;
pub mod claude;
pub mod clipboard;
pub mod files;
pub mod guard;
pub mod hosted;
pub mod library;
pub mod lyrics;
pub mod media;
pub mod mood;
pub mod notifications;
pub mod reminders;
pub mod pages;
pub mod phone;
pub mod shelf;
pub mod sound;
pub mod system;
pub mod volume;

use std::sync::atomic::{AtomicI64, Ordering};

use ash_core::rest::Why;
use ash_core::time;
use ash_core::types::Banner;

use crate::ctx::{self, AppCtx};
use crate::win::msgloop::Pace;
use crate::{events, overlay, rest, win};

/// When the minute and ten-minute checks last ran (Unix ms).
static MINUTE: AtomicI64 = AtomicI64::new(0);
static TEN_MINUTES: AtomicI64 = AtomicI64::new(0);
/// No input for this long: the tick slows down.
const QUIET_MS: i64 = 30_000;

fn due(last: &AtomicI64, every_ms: i64) -> bool {
    let now = time::now_ms();
    let due = (now - last.load(Ordering::Relaxed)).abs() >= every_ms;
    if due {
        last.store(now, Ordering::Relaxed);
    }
    due
}

/// Show a Live Activity banner (the UI queues them, one at a time).
pub fn banner(ctx: &AppCtx, banner: Banner) {
    events::emit_overlay(&ctx.app, events::BANNER, banner);
}

/// The foreground window changed.
pub fn on_foreground_changed(hwnd: isize) {
    let Some(ctx) = ctx::get() else { return };
    hosted::on_foreground(ctx, hwnd);
    activity::on_foreground(ctx);
    check_fullscreen(ctx);
    overlay::raise(ctx);
}

/// Is this window a page or an app inside Ash, or something one of them opened?
pub fn inside(ctx: &AppCtx, hwnd: isize) -> bool {
    pages::owns(&ctx.app, hwnd) || hosted::owns(hwnd)
}

/// Is any page or app inside Ash, on the card or not?
pub fn any_inside() -> bool {
    pages::any_open() || hosted::any()
}

/// The card closed, or Ash hides.
pub fn hide_inside(ctx: &AppCtx) {
    pages::hide_all(&ctx.app);
    hosted::hide_all(ctx);
}

/// Every few seconds, on the Win32 event thread. Keep it cheap. Returns how
/// soon to look again.
pub fn on_tick() -> Pace {
    let Some(ctx) = ctx::get() else { return Pace::Active };
    let v = rest::view();
    if v.away {
        return Pace::Off;
    }
    activity::on_tick(ctx);
    check_fullscreen(ctx);
    rest::on_tick(ctx);
    if due(&MINUTE, 60_000) {
        mood::update_late_night(ctx);
        system::on_power_change();
    }
    if due(&TEN_MINUTES, 600_000) {
        system::check_disk(ctx);
    }
    if win::window::idle_ms() > QUIET_MS {
        Pace::Quiet
    } else {
        Pace::Active
    }
}

fn check_fullscreen(ctx: &AppCtx) {
    let hide = ctx.settings.read().general.hide_in_fullscreen && win::foreground::fullscreen_on_primary();
    let (before, after) = rest::set(ctx, Why::Fullscreen, hide);
    if !before.present && after.present {
        notifications::look(ctx);
    }
}

/// Locked, going to sleep, display off, or back again.
pub fn on_rest(why: Why, on: bool) -> Pace {
    let Some(ctx) = ctx::get() else { return Pace::Active };
    let (before, after) = rest::set(ctx, why, on);
    if before.away != after.away {
        activity::set_locked(ctx, after.away);
        notifications::set_locked(after.away);
        if !after.away {
            reminders::changed();
            notifications::look(ctx);
            return on_tick();
        }
    }
    if after.away {
        Pace::Off
    } else {
        Pace::Active
    }
}

pub fn on_display_change() {
    let Some(ctx) = ctx::get() else { return };
    overlay::reposition(ctx);
}

pub fn on_shutdown() {
    let Some(ctx) = ctx::get() else { return };
    activity::stop(ctx);
}
