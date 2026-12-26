//! Getting out of the way: puts the UI to sleep whenever it can't be seen,
//! and, when saving power, turns everything down while nobody is using it.
//!
//! `ash_core::rest` decides *what* should be running; this file makes it so.
//! Any thread may change the state; the WebView is only touched on the main
//! thread, in [`converge`], which always works towards the newest state.

use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::Duration;

use ash_core::rest::{Delivery, Rest, View, Why};
use ash_core::time;
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::ctx::{self, AppCtx};
use crate::{events, overlay, win};

static REST: Mutex<Rest> = Mutex::new(Rest::new());
/// What the main thread has applied so far.
static APPLIED: Mutex<View> = Mutex::new(View { present: true, away: false, awake: true, window: true, glint: false });
static GLINT: Mutex<[u8; 3]> = Mutex::new([139, 92, 246]);
/// When something last happened on the island (Unix ms).
static LAST: AtomicI64 = AtomicI64::new(0);
/// Turned down: efficient cores, less memory.
static EASED: AtomicBool = AtomicBool::new(false);

/// Turn down after this long without anything happening on the island.
const EASE_AFTER_MS: i64 = 30_000;
/// The UI gets this long to hear it's hidden before it's frozen.
const SETTLE: Duration = Duration::from_millis(1500);

pub fn view() -> View {
    REST.lock().view()
}

/// A reason to hide appeared or went. Returns the view before and after.
pub fn set(ctx: &AppCtx, why: Why, on: bool) -> (View, View) {
    let (was_open, (before, after)) = {
        let mut r = REST.lock();
        (r.open(), r.set(why, on))
    };
    if before == after {
        return (before, after);
    }
    if before.present != after.present {
        log::info!("overlay {} ({why:?})", if after.present { "shown" } else { "hidden" });
        if !after.present && was_open {
            let _ = ctx.app.emit_to(events::OVERLAY, events::VISIBILITY, false);
        } else {
            events::emit_overlay(&ctx.app, events::VISIBILITY, after.present);
        }
    }
    apply(ctx);
    (before, after)
}

/// The UI says a tucked island has nothing left to show but its light.
pub fn doze(ctx: &AppCtx, color: [u8; 3]) -> bool {
    // Something is just arriving: ask again in a moment.
    if time::now_ms() - LAST.load(Ordering::Relaxed) < 2000 || ctx.overlay.is_expanded() {
        return false;
    }
    *GLINT.lock() = color;
    REST.lock().doze(true);
    apply(ctx);
    true
}

/// Bring a tucked, sleeping island back (it stays tucked until told otherwise).
pub fn wake(ctx: &AppCtx) {
    let (before, after) = REST.lock().doze(false);
    if before != after {
        apply(ctx);
    }
}

/// Send an event to the overlay, or keep it until the overlay is up again.
pub fn deliver<T: Serialize + Clone>(app: &AppHandle, event: &str, payload: T) {
    let name = event.trim_start_matches("ash://");
    if matches!(name, "cursor" | "banner" | "claude" | "toggle" | "volume" | "drop" | "settings") {
        touch();
    }
    let delivery = {
        let mut r = REST.lock();
        if r.open() {
            Delivery::Send
        } else {
            r.hold(name, serde_json::to_value(&payload).unwrap_or_default(), time::now_ms())
        }
    };
    if !matches!(name, "cursor" | "sound") {
        log::debug!("{name}: {delivery:?}");
    }
    match delivery {
        Delivery::Send => {
            if let Err(e) = app.emit_to(events::OVERLAY, event, payload) {
                log::debug!("emit_to overlay {event} failed: {e}");
            }
        }
        Delivery::Held => {}
        Delivery::Wake => {
            if let Some(c) = ctx::get() {
                wake(c);
            }
        }
    }
}

/// Something is happening on the island: full speed.
pub fn touch() {
    LAST.store(time::now_ms(), Ordering::Relaxed);
    if EASED.load(Ordering::Relaxed) {
        ease(false);
    }
}

/// From the tick: turn down once the island has been left alone for a while.
pub fn on_tick(ctx: &AppCtx) {
    // Only when asked to save: turned down, the first move afterwards stutters.
    let live = ctx.live.lock();
    let (saving, playing) = (live.system.saving, live.media.playing);
    drop(live);
    if ctx.overlay.is_expanded() || !saving || playing {
        touch();
    } else if !EASED.load(Ordering::Relaxed) && time::now_ms() - LAST.load(Ordering::Relaxed) > EASE_AFTER_MS {
        ease(true);
    }
}

fn ease(on: bool) {
    if EASED.swap(on, Ordering::Relaxed) == on {
        return;
    }
    let Some(ctx) = ctx::get() else { return };
    let Some(w) = ctx.app.get_webview_window(events::OVERLAY) else { return };
    let _ = w.with_webview(|w| {
        win::webview::set_eased(&w, EASED.load(Ordering::Relaxed));
    });
}

fn apply(ctx: &AppCtx) {
    overlay::nudge_watch();
    // On the main thread `with_webview` runs at once and holds one of Tauri's
    // locks meanwhile; sending the missed events from there would wait for
    // that same lock forever.
    if std::thread::current().name() == Some("main") {
        ctx::spawn("rest", || {
            if let Some(ctx) = ctx::get() {
                apply(ctx);
            }
        });
        return;
    }
    let Some(w) = ctx.app.get_webview_window(events::OVERLAY) else { return };
    let _ = w.with_webview(converge);
}

/// Main thread only, and only posted there (see [`apply`]).
fn converge(webview: tauri::webview::PlatformWebview) {
    let Some(ctx) = ctx::get() else { return };
    let want = view();
    let have = std::mem::replace(&mut *APPLIED.lock(), want);
    let hwnd = ctx.overlay.hwnd();

    if want.glint {
        let g = ctx.overlay.geometry();
        win::glint::show(g.x + (g.width / 2.0 * g.scale) as i32, g.y, g.scale, *GLINT.lock());
    } else {
        win::glint::hide();
    }
    if want.window != have.window && hwnd != 0 {
        if !want.window {
            crate::services::chats::hide_all(&ctx.app);
        }
        win::window::show_now(hwnd, want.window);
    }
    if want.awake {
        if !have.awake {
            // Full speed first, so coming out is smooth from its first frame.
            LAST.store(time::now_ms(), Ordering::Relaxed);
            EASED.store(false, Ordering::Relaxed);
            win::webview::set_eased(&webview, false);
            win::webview::wake(&webview);
        }
        let missed = REST.lock().catch_up(time::now_ms());
        if !have.awake {
            let _ = ctx.app.emit_to(events::OVERLAY, events::WAKE, ());
        }
        for (name, value) in missed {
            let _ = ctx.app.emit_to(events::OVERLAY, &format!("ash://{name}"), value);
        }
    } else if have.awake {
        if want.present {
            freeze(&webview);
        } else {
            // Hidden without warning: let the UI finish what it was saying.
            ctx::spawn("settle", || {
                std::thread::sleep(SETTLE);
                let Some(ctx) = ctx::get() else { return };
                let Some(w) = ctx.app.get_webview_window(events::OVERLAY) else { return };
                let _ = w.with_webview(|w| {
                    if !APPLIED.lock().awake {
                        freeze(&w);
                    }
                });
            });
        }
    }
}

fn freeze(webview: &tauri::webview::PlatformWebview) {
    EASED.store(true, Ordering::Relaxed);
    win::webview::sleep(webview);
    win::webview::set_eased(webview, true);
}
