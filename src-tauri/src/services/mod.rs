//! Background services, one per feature. Each owns its worker thread(s) and
//! pushes state to the UI through events; the UI never waits on them.
//!
//! The functions in this file are entry points called from the Win32 event
//! thread (`win::msgloop`).

pub mod activity;
pub mod ashley;
pub mod ask;
pub mod bluetooth;
pub mod claude;
pub mod clipboard;
pub mod lyrics;
pub mod media;
pub mod mood;
pub mod notifications;
pub mod reminders;
pub mod phone;
pub mod shelf;
pub mod system;
pub mod timer;
pub mod volume;

use std::sync::atomic::{AtomicU64, Ordering};

use ash_core::types::Banner;

use crate::ctx::{self, AppCtx};
use crate::{events, overlay, win};

static TICKS: AtomicU64 = AtomicU64::new(0);

/// Show a Live Activity banner (the UI queues them, one at a time).
pub fn banner(ctx: &AppCtx, banner: Banner) {
    events::emit_overlay(&ctx.app, events::BANNER, banner);
}

/// The foreground window changed.
pub fn on_foreground_changed(_hwnd: isize) {
    let Some(ctx) = ctx::get() else { return };
    activity::on_foreground(ctx);
    check_fullscreen(ctx);
    overlay::raise(ctx);
}

/// Every second, on the Win32 event thread. Keep it cheap.
pub fn on_tick() {
    let Some(ctx) = ctx::get() else { return };
    let n = TICKS.fetch_add(1, Ordering::Relaxed);
    activity::on_tick(ctx);
    check_fullscreen(ctx);
    if n.is_multiple_of(60) {
        mood::update_late_night(ctx);
        system::on_power_change();
    }
    if n % 600 == 5 {
        system::check_disk(ctx);
    }
}

fn check_fullscreen(ctx: &AppCtx) {
    let hide = ctx.settings.read().general.hide_in_fullscreen && {
        let mut ours = vec![ctx.overlay.hwnd()];
        if let Some(w) = tauri::Manager::get_webview_window(&ctx.app, events::SETTINGS_WINDOW) {
            if let Ok(h) = w.hwnd() {
                ours.push(h.0 as isize);
            }
        }
        win::foreground::fullscreen_on_primary(&ours)
    };
    overlay::set_fullscreen_hidden(ctx, hide);
}

pub fn on_session_lock(locked: bool) {
    let Some(ctx) = ctx::get() else { return };
    activity::set_locked(ctx, locked);
    notifications::set_locked(locked);
}

pub fn on_display_change() {
    let Some(ctx) = ctx::get() else { return };
    overlay::reposition(ctx);
}

pub fn on_shutdown() {
    let Some(ctx) = ctx::get() else { return };
    activity::stop(ctx);
}
