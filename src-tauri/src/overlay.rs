//! The always-on-top overlay window that hosts the pill.
//!
//! The native window has a fixed size (big enough for the expanded card, its
//! bar and the glow) and never resizes during animations; the pill morphs
//! inside it. Only while a card is shown full size does it cover the screen.
//! It is click-through everywhere except the pill's own area: the UI reports
//! that area as a rectangle and a cursor-watch thread turns mouse capture on
//! only while the cursor is inside it.

use std::sync::atomic::{AtomicBool, AtomicI64, AtomicIsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread::Thread;
use std::time::{Duration, Instant};

use ash_core::types::{CursorEvent, Rect};
use parking_lot::Mutex;
use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::ctx::{self, AppCtx};
use crate::events;
use crate::rest;
use crate::services;
use crate::win;

/// Logical size of the overlay window: room for the expanded card at the
/// largest pill size (130%) plus its glow. Must match `src/overlay/layout.ts`.
pub const WIDTH: f64 = 1040.0;
pub const HEIGHT: f64 = 680.0;

/// Identical WebView2 arguments must be used by every window in the process.
/// Keeps Tauri's defaults and turns off WebView2's own background networking,
/// so the UI makes no network requests at all.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
     --disable-background-networking --disable-component-update --disable-domain-reliability \
     --disable-sync --no-pings --renderer-process-limit=1";

#[derive(Debug, Clone, Copy)]
pub struct Geometry {
    /// Window top-left in physical screen pixels.
    pub x: i32,
    pub y: i32,
    pub scale: f64,
    /// Width in logical px.
    pub width: f64,
}

pub struct OverlayState {
    /// Interactive rectangle in logical px (relative to the window).
    hit: Mutex<Rect>,
    /// Larger "catch" rectangle used while something is being dragged nearby.
    catch: Mutex<Rect>,
    geom: Mutex<Geometry>,
    expanded: AtomicBool,
    /// When the card last opened (Unix ms).
    expanded_at: AtomicI64,
    hwnd: AtomicIsize,
    prev_foreground: AtomicIsize,
    /// A drag started inside Ash is in progress (don't catch our own drags).
    internal_drag: AtomicBool,
    /// Tucked away: notice the cursor but let every click through.
    ghost: AtomicBool,
    /// A card is shown full size: the window covers the work area.
    full: AtomicBool,
    /// The open card stays when you click elsewhere.
    pinned: AtomicBool,
}

impl Default for OverlayState {
    fn default() -> Self {
        Self {
            hit: Mutex::new(Rect { x: WIDTH / 2.0 - 114.0, y: 8.0, w: 228.0, h: 40.0 }),
            catch: Mutex::new(Rect { x: WIDTH / 2.0 - 180.0, y: 0.0, w: 360.0, h: 120.0 }),
            geom: Mutex::new(Geometry { x: 0, y: 0, scale: 1.0, width: WIDTH }),
            expanded: AtomicBool::new(false),
            expanded_at: AtomicI64::new(0),
            hwnd: AtomicIsize::new(0),
            prev_foreground: AtomicIsize::new(0),
            internal_drag: AtomicBool::new(false),
            ghost: AtomicBool::new(false),
            full: AtomicBool::new(false),
            pinned: AtomicBool::new(false),
        }
    }
}

impl OverlayState {
    /// Not hidden by a fullscreen app, the lock screen or a dark display.
    pub fn is_visible(&self) -> bool {
        rest::view().present
    }
    pub fn is_expanded(&self) -> bool {
        self.expanded.load(Ordering::Relaxed)
    }
    pub fn hwnd(&self) -> isize {
        self.hwnd.load(Ordering::Relaxed)
    }
    pub fn set_hit(&self, rect: Rect) {
        *self.hit.lock() = rect;
        nudge_watch();
    }
    pub fn set_catch(&self, rect: Rect) {
        *self.catch.lock() = rect;
        nudge_watch();
    }
    pub fn geometry(&self) -> Geometry {
        *self.geom.lock()
    }
    pub fn set_internal_drag(&self, on: bool) {
        self.internal_drag.store(on, Ordering::Relaxed);
    }
    pub fn set_ghost(&self, on: bool) {
        self.ghost.store(on, Ordering::Relaxed);
        nudge_watch();
    }
    pub fn set_pinned(&self, on: bool) {
        self.pinned.store(on, Ordering::Relaxed);
    }
    pub fn internal_drag(&self) -> bool {
        self.internal_drag.load(Ordering::Relaxed)
    }
    /// Screen (physical) → window logical coordinates.
    pub fn to_logical(&self, sx: i32, sy: i32) -> (f64, f64) {
        let g = self.geometry();
        ((sx - g.x) as f64 / g.scale, (sy - g.y) as f64 / g.scale)
    }
}

/// Create the overlay window. Must run on the main thread (Tauri setup).
pub fn create(app: &tauri::AppHandle) -> tauri::Result<WebviewWindow> {
    // An invisible owner keeps the overlay out of the taskbar and Alt-Tab.
    let owner = win::window::create_owner_window();
    let mut builder = WebviewWindowBuilder::new(app, events::OVERLAY, WebviewUrl::App("index.html".into()))
        .title("Ash")
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(true)
        .additional_browser_args(BROWSER_ARGS);
    if let Some(owner) = owner {
        builder = builder.owner_raw(owner);
    }
    let window = builder.build()?;
    if let Ok(hwnd) = window.hwnd() {
        win::window::apply_overlay_attributes(hwnd);
        win::host::keep_beneath(hwnd);
    }
    // Click-through until the cursor enters the pill.
    let _ = window.set_ignore_cursor_events(true);
    Ok(window)
}

/// Remember the window handle and place the window. Called once the context exists.
pub fn attach(ctx: &Arc<AppCtx>, window: &WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        ctx.overlay.hwnd.store(hwnd.0 as isize, Ordering::Relaxed);
    }
    reposition(ctx);
}

fn overlay_window(ctx: &AppCtx) -> Option<WebviewWindow> {
    ctx.app.get_webview_window(events::OVERLAY)
}

/// Centre the window at the top of the primary monitor (DPI-aware).
pub fn reposition(ctx: &AppCtx) {
    let Some(window) = overlay_window(ctx) else { return };
    let monitor = ctx.app.primary_monitor().ok().flatten().or_else(|| window.current_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };
    let scale = monitor.scale_factor();
    let mpos = monitor.position();
    let msize = monitor.size();
    let full = ctx.overlay.full.load(Ordering::Relaxed);
    let (w, h) = if full {
        // As wide as the screen, down to the taskbar.
        let work = monitor.work_area();
        (msize.width as i32, work.position.y + work.size.height as i32 - mpos.y)
    } else {
        ((WIDTH * scale).round() as i32, (HEIGHT * scale).round() as i32)
    };
    let offset_x = if full { 0 } else { (ctx.settings.read().general.offset_x as f64 * scale).round() as i32 };
    let x = mpos.x + (msize.width as i32 - w) / 2 + offset_x;
    let y = mpos.y;
    *ctx.overlay.geom.lock() = Geometry { x, y, scale, width: w as f64 / scale };
    let _ = window.set_size(PhysicalSize::new(w as u32, h as u32));
    let _ = window.set_position(PhysicalPosition::new(x, y));
    log::info!("overlay at {x},{y} size {w}x{h} scale {scale}");
}

/// Cover the screen for a full-size card, or go back. The UI hides itself for
/// the moment this takes.
pub fn set_full(ctx: &AppCtx, on: bool) {
    if ctx.overlay.full.swap(on, Ordering::Relaxed) != on {
        reposition(ctx);
    }
}

/// Re-assert topmost (another topmost window may have been raised above us).
pub fn raise(ctx: &AppCtx) {
    let view = rest::view();
    let hwnd = ctx.overlay.hwnd();
    if view.window && hwnd != 0 {
        win::window::bring_topmost(hwnd);
    } else if view.glint {
        win::glint::raise();
    }
}

/// The card opened or closed. Opening takes keyboard focus (so Esc works and
/// clicking elsewhere closes it); closing hands focus back to the previous app.
pub fn set_expanded(ctx: &AppCtx, expanded: bool) {
    let was = ctx.overlay.expanded.swap(expanded, Ordering::Relaxed);
    if was == expanded {
        return;
    }
    log::debug!("card {}", if expanded { "open" } else { "closed" });
    let ours = ctx.overlay.hwnd();
    if expanded {
        ctx.overlay.expanded_at.store(ash_core::time::now_ms(), Ordering::Relaxed);
        let fg = win::window::foreground();
        if fg != 0 && fg != ours {
            ctx.overlay.prev_foreground.store(fg, Ordering::Relaxed);
        }
        if let Some(w) = overlay_window(ctx) {
            let _ = w.set_focus();
        }
        crate::services::activity::refresh(ctx, 20_000);
    } else {
        let fg = win::window::foreground();
        let was_ours = fg == ours || services::inside(ctx, fg);
        ctx.overlay.set_pinned(false);
        services::hide_inside(ctx);
        if !was_ours {
            return;
        }
        let prev = ctx.overlay.prev_foreground.swap(0, Ordering::Relaxed);
        if prev != 0 {
            win::window::set_foreground(prev);
        }
    }
}

pub fn just_expanded(ctx: &AppCtx) -> bool {
    ash_core::time::now_ms() - ctx.overlay.expanded_at.load(Ordering::Relaxed) < 600
}

/// The card or what lies on it lost keyboard focus. Clicking anywhere else closes
/// the card, unless it's pinned; going from one to the other doesn't.
pub fn focus_moved(ctx: &Arc<AppCtx>) {
    if !ctx.overlay.is_expanded() || ctx.overlay.pinned.load(Ordering::Relaxed) {
        return;
    }
    // Right after opening it's Windows shuffling focus, not a click.
    let inside = services::any_inside();
    if just_expanded(ctx) && !inside {
        log::debug!("focus lost while opening; taking it back");
        refocus(ctx.clone());
        return;
    }
    if !inside {
        events::emit_overlay(&ctx.app, events::FOCUS, false);
        return;
    }
    // Windows says who lost focus before it says who got it.
    let ctx = ctx.clone();
    ctx::spawn("focus-moved", move || {
        std::thread::sleep(Duration::from_millis(90));
        let fg = win::window::foreground();
        let ours = fg == ctx.overlay.hwnd() || services::hosted::starting() || services::inside(&ctx, fg);
        if ours || !ctx.overlay.is_expanded() || ctx.overlay.pinned.load(Ordering::Relaxed) {
            return;
        }
        if just_expanded(&ctx) {
            refocus(ctx);
        } else {
            events::emit_overlay(&ctx.app, events::FOCUS, false);
        }
    });
}

/// Give the card the keyboard now. Not for the main thread: it waits (briefly)
/// until Windows has done it.
pub fn take_focus(ctx: &AppCtx) {
    let Some(w) = overlay_window(ctx) else { return };
    let _ = w.set_focus();
    for _ in 0..15 {
        if win::window::foreground() == ctx.overlay.hwnd() {
            return;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// Take keyboard focus (again) in a moment, if the card is still open.
pub fn refocus(ctx: Arc<AppCtx>) {
    ctx::spawn("refocus", move || {
        std::thread::sleep(Duration::from_millis(120));
        if ctx.overlay.is_expanded() && win::window::foreground() != ctx.overlay.hwnd() {
            if let Some(w) = overlay_window(&ctx) {
                let _ = w.set_focus();
            }
        }
    });
}

// ───────────── the cursor ─────────────

static WATCH: OnceLock<Thread> = OnceLock::new();

/// Something changed that the resting watcher should look at.
pub fn nudge_watch() {
    if let Some(t) = WATCH.get() {
        t.unpark();
    }
}

/// Watches the cursor to toggle click-through and feed the eyes' gaze.
///
/// Reads `GetCursorPos` at ~120 Hz while the cursor moves near the pill and
/// ~16 Hz while it moves far away. As soon as it rests the thread sleeps until
/// Windows reports the next movement (`msgloop::wait_for_mouse`), and while
/// Ash is hidden it doesn't run at all. Crossing the pill's edge flips
/// click-through within one poll (well inside the 80 ms hover intent delay).
pub fn start_cursor_watch(ctx: Arc<AppCtx>) {
    ctx::spawn("cursor-watch", move || {
        const NEAR: f64 = 220.0;
        /// Tucked and asleep: only the edge itself wakes Ash.
        const NEAR_ASLEEP: f64 = 40.0;
        const STILL: Duration = Duration::from_millis(300);
        let _ = WATCH.set(std::thread::current());
        let mut inside = false;
        let mut pressed_inside = false;
        let mut prev_button = false;
        let mut last_pos = (i32::MIN, i32::MIN);
        let mut last_move = Instant::now();
        let mut last_emit = Instant::now();
        let mut was_near = false;
        let mut through = true;
        loop {
            let view = rest::view();
            if !view.present {
                inside = false;
                was_near = false;
                if !through {
                    through = true;
                    set_click_through(&ctx, true);
                }
                std::thread::park();
                continue;
            }
            let Some((sx, sy)) = win::window::cursor_pos() else {
                // No cursor to read (a password prompt's secure desktop).
                std::thread::park_timeout(Duration::from_millis(1000));
                continue;
            };
            let (x, y) = ctx.overlay.to_logical(sx, sy);
            let hit = *ctx.overlay.hit.lock();
            let button = win::window::left_button_down();
            if (sx, sy) != last_pos || button || button != prev_button {
                last_move = Instant::now();
            }

            let in_hit = hit.contains(x, y);
            // A press that starts on the pill keeps capture until release
            // (scrubbing, dragging a shelf item out).
            if button && !prev_button && in_hit && !ctx.overlay.ghost.load(Ordering::Relaxed) {
                pressed_inside = true;
            }
            if !button {
                pressed_inside = false;
            }
            prev_button = button;
            // Something dragged from another app towards the pill: widen the
            // catch zone. Only while that app holds mouse capture (true for
            // drags), so a plain click near the top of the screen is never
            // intercepted.
            let dragging_near = button
                && !pressed_inside
                && ctx.overlay.catch.lock().contains(x, y)
                && win::window::foreground_has_capture();
            let now_inside = in_hit || pressed_inside || dragging_near;
            let dist = hit.distance(x, y);
            let near = dist < if view.awake { NEAR } else { NEAR_ASLEEP };

            let want_through = !now_inside || (ctx.overlay.ghost.load(Ordering::Relaxed) && !pressed_inside && !dragging_near);
            if want_through != through {
                through = want_through;
                set_click_through(&ctx, through);
            }
            if now_inside != inside {
                inside = now_inside;
                emit_cursor(&ctx, x, y, inside, near, dragging_near);
                last_emit = Instant::now();
                if inside {
                    crate::services::activity::refresh(&ctx, 60_000);
                }
            } else if (near || (view.awake && !ctx.overlay.ghost.load(Ordering::Relaxed))) && (sx, sy) != last_pos
                && (!near || last_emit.elapsed() >= Duration::from_millis(16)) {
                emit_cursor(&ctx, x, y, inside, near, dragging_near);
                last_emit = Instant::now();
            } else if was_near && !near {
                emit_cursor(&ctx, x, y, inside, false, false);
            }
            was_near = near;
            last_pos = (sx, sy);
            if last_move.elapsed() >= STILL {
                if win::msgloop::wait_for_mouse((sx, sy)) {
                    std::thread::park();
                } else {
                    std::thread::sleep(Duration::from_millis(100));
                }
            } else {
                std::thread::sleep(Duration::from_millis(if near || inside { 8 } else { 60 }));
            }
        }
    });
}

fn set_click_through(ctx: &AppCtx, through: bool) {
    if let Some(w) = overlay_window(ctx) {
        let _ = w.set_ignore_cursor_events(through);
    }
}

fn emit_cursor(ctx: &AppCtx, x: f64, y: f64, inside: bool, near: bool, dragging: bool) {
    events::emit_overlay(&ctx.app, events::CURSOR, CursorEvent { x, y, inside, near, dragging });
}
