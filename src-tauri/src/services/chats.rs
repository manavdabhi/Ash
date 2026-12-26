//! Chat apps inside Ash (the Discord section, and chats you answer from the
//! island): each one is the service's own web app in a window that sits exactly
//! on the open card.
//!
//! They live in a WebView2 profile of their own: your sign-ins stay on this PC,
//! apart from your browser and from Ash's own UI, and the pages can't reach
//! Ash's commands. Ash reads nothing from them but the unread count in the
//! title. Nothing is loaded until you open a chat, and one that's been out of
//! sight and silent for a while is closed again, so it costs nothing.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use ash_core::chats::{self, ChatState};
use ash_core::types::Rect;
use parking_lot::Mutex;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::ctx::{self, AppCtx};
use crate::{events, overlay, win};

const PREFIX: &str = "chat-";
/// Out of sight and silent for this long: closed, to give the memory back.
const SLEEP_AFTER: Duration = Duration::from_secs(15 * 60);

/// Its own arguments (and so its own profile): unlike Ash's UI these pages are
/// the web, with SmartScreen on, and calls must be able to ring by themselves.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI --autoplay-policy=no-user-gesture-required";

struct Chat {
    state: ChatState,
    shown: bool,
    /// Last on screen, or last heard.
    last: Instant,
}

static CHATS: Mutex<Option<HashMap<String, Chat>>> = Mutex::new(None);
/// The chat the open card is asking for right now. Creating a window takes a
/// moment; if the card has moved on by then, it stays hidden.
static WANTED: Mutex<Option<String>> = Mutex::new(None);
static REAPER: AtomicBool = AtomicBool::new(false);

fn with<R>(f: impl FnOnce(&mut HashMap<String, Chat>) -> R) -> R {
    f(CHATS.lock().get_or_insert_with(HashMap::new))
}

fn label(site: &str) -> String {
    format!("{PREFIX}{site}")
}

fn window(app: &AppHandle, site: &str) -> Option<WebviewWindow> {
    app.get_webview_window(&label(site))
}

fn profile(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("chats"))
}

fn update(app: &AppHandle, site: &str, f: impl FnOnce(&mut ChatState)) {
    let changed = with(|m| {
        let c = m.get_mut(site)?;
        let before = c.state.clone();
        f(&mut c.state);
        (c.state != before).then(|| c.state.clone())
    });
    if let Some(s) = changed {
        events::emit_overlay(app, events::CHAT, s);
    }
}

pub fn list() -> Vec<ChatState> {
    with(|m| m.values().map(|c| c.state.clone()).collect())
}

/// Put a chat on the card. `rect` is in the overlay's logical pixels.
pub fn show(ctx: &AppCtx, site: &str, rect: Rect, zoom: f64, focus: bool) -> Result<(), String> {
    let known = chats::site(site).ok_or("Ash doesn't know this chat")?;
    // The card may have closed while this was on its way.
    if !ctx.overlay.is_expanded() {
        return Ok(());
    }
    *WANTED.lock() = Some(site.to_string());
    let app = &ctx.app;
    let w = match window(app, site) {
        Some(w) => w,
        None => create(ctx, known)?,
    };
    if !ctx.overlay.is_expanded() || WANTED.lock().as_deref() != Some(site) {
        return Ok(());
    }
    let g = ctx.overlay.geometry();
    let px = |v: f64| (v * g.scale).round() as i32;
    let _ = w.set_position(PhysicalPosition::new(g.x + px(rect.x), g.y + px(rect.y)));
    let _ = w.set_size(PhysicalSize::new(px(rect.w).max(1) as u32, px(rect.h).max(1) as u32));
    let _ = w.set_zoom(zoom.clamp(0.5, 1.5));
    let others: Vec<String> = with(|m| {
        for (k, c) in m.iter_mut() {
            c.shown = k == site;
            if c.shown {
                c.last = Instant::now();
            }
        }
        m.keys().filter(|k| *k != site).cloned().collect()
    });
    for o in others {
        set_shown(app, &o, false);
    }
    set_shown(app, site, true);
    if focus {
        let _ = w.set_focus();
    }
    Ok(())
}

fn create(ctx: &AppCtx, site: &'static chats::Site) -> Result<WebviewWindow, String> {
    let app = &ctx.app;
    let url: Url = site.url.parse().map_err(|_| "bad address")?;
    let owner = win::window::hwnd(ctx.overlay.hwnd());
    let key = site.key;
    let (title_app, load_app) = (app.clone(), app.clone());
    let w = WebviewWindowBuilder::new(app, label(key), WebviewUrl::External(url))
        .title("Ash")
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .visible(false)
        .owner_raw(owner)
        .background_color(tauri::window::Color(18, 17, 26, 255))
        .data_directory(profile(app)?)
        .additional_browser_args(BROWSER_ARGS)
        .on_navigation(move |u| {
            // The app and its sign-in stay here; anything else is for your browser.
            let ok = u.as_str() == "about:blank" || site.allows(u.as_str());
            if !ok {
                open_outside(u);
            }
            ok
        })
        .on_new_window(move |u, _| {
            // Discord's "pop out" for streams and calls is a window of its own.
            if u.as_str() == "about:blank" || site.allows(u.as_str()) {
                NewWindowResponse::Allow
            } else {
                open_outside(&u);
                NewWindowResponse::Deny
            }
        })
        .on_document_title_changed(move |_, title| {
            let n = chats::unread_in_title(&title);
            update(&title_app, key, |s| s.unread = n);
        })
        .on_page_load(move |_, p| {
            let loading = matches!(p.event(), PageLoadEvent::Started);
            if !loading {
                log::info!("chats: {key} loaded");
            }
            update(&load_app, key, |s| s.loading = loading);
        })
        .build()
        .map_err(|e| format!("Couldn't open it here: {e}"))?;
    if let Ok(h) = w.hwnd() {
        win::window::apply_card_attributes(h);
    }
    log::info!("chats: {key} opened");
    let state = ChatState { site: key.into(), open: true, loading: true, unread: 0 };
    with(|m| m.insert(key.into(), Chat { state: state.clone(), shown: false, last: Instant::now() }));
    events::emit_overlay(app, events::CHAT, state);
    w.on_window_event(move |e| match e {
        WindowEvent::Focused(false) => {
            if let Some(ctx) = ctx::get() {
                overlay::focus_moved(ctx);
            }
        }
        WindowEvent::Destroyed => {
            let gone = with(|m| m.remove(key));
            if let (Some(c), Some(ctx)) = (gone, ctx::get()) {
                log::info!("chats: {key} closed");
                events::emit_overlay(&ctx.app, events::CHAT, ChatState { open: false, loading: false, unread: 0, ..c.state });
            }
        }
        _ => {}
    });
    start_reaper();
    Ok(w)
}

fn open_outside(u: &Url) {
    if matches!(u.scheme(), "https" | "http") {
        win::shell::open_url(u.as_str());
    }
}

fn set_shown(app: &AppHandle, site: &str, on: bool) {
    let Some(w) = window(app, site) else { return };
    // Awake before it's seen, asleep after it's gone.
    let _ = w.with_webview(move |v| win::webview::set_seen(&v, on));
    if on {
        let _ = w.show();
    } else {
        let _ = w.hide();
    }
}

/// The card shows something else or changes size. It gets the keyboard back
/// first: hiding the window that has it would hand it to another app, and
/// that would close the card.
pub fn put_away(ctx: &AppCtx) {
    if ctx.overlay.is_expanded() && owns(&ctx.app, win::window::foreground()) {
        overlay::take_focus(ctx);
    }
    hide_all(&ctx.app);
}

/// The card closed.
pub fn hide_all(app: &AppHandle) {
    *WANTED.lock() = None;
    let shown: Vec<String> = with(|m| {
        m.iter_mut()
            .filter(|(_, c)| c.shown)
            .map(|(k, c)| {
                c.shown = false;
                c.last = Instant::now();
                k.clone()
            })
            .collect()
    });
    for s in shown {
        set_shown(app, &s, false);
    }
}

pub fn any_open() -> bool {
    CHATS.lock().as_ref().is_some_and(|m| !m.is_empty())
}

/// Is this window a chat, or something a chat opened (a file picker, the
/// "share your screen" question)?
pub fn owns(app: &AppHandle, hwnd: isize) -> bool {
    if hwnd == 0 {
        return false;
    }
    let sites: Vec<String> = with(|m| m.keys().cloned().collect());
    sites.iter().filter_map(|s| window(app, s)).filter_map(|w| w.hwnd().ok()).any(|h| win::window::owner_chain_has(hwnd, h.0 as isize))
}

pub fn reload(ctx: &AppCtx, site: &str) -> Result<(), String> {
    let known = chats::site(site).ok_or("Ash doesn't know this chat")?;
    let Some(w) = window(&ctx.app, site) else { return Ok(()) };
    w.navigate(known.url.parse().map_err(|_| "bad address")?).map_err(|e| e.to_string())
}

pub fn close(ctx: &AppCtx, site: &str) {
    if let Some(w) = window(&ctx.app, site) {
        let _ = w.destroy();
    }
}

pub fn outside(site: &str) {
    if let Some(s) = chats::site(site) {
        win::shell::open_url(s.url);
    }
}

/// Sign out everywhere: closes the chats and deletes their profile.
pub fn forget(ctx: &AppCtx) -> Result<(), String> {
    for s in list() {
        close(ctx, &s.site);
    }
    let dir = profile(&ctx.app)?;
    // WebView2 lets go of its files a moment after its last window closes.
    for _ in 0..20 {
        if !dir.exists() {
            return Ok(());
        }
        if std::fs::remove_dir_all(&dir).is_ok() {
            log::info!("chats: signed out, profile deleted");
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    Err("Some files are still in use. Try again in a moment.".into())
}

fn audible(w: &WebviewWindow) -> bool {
    let (tx, rx) = mpsc::channel();
    let _ = w.with_webview(move |v| {
        let _ = tx.send(win::webview::is_audible(&v));
    });
    // Can't tell: better leave a call alone.
    rx.recv_timeout(Duration::from_secs(5)).unwrap_or(true)
}

/// Runs only while a chat is open.
fn start_reaper() {
    if REAPER.swap(true, Ordering::SeqCst) {
        return;
    }
    ctx::spawn("chat-sleep", || loop {
        std::thread::sleep(Duration::from_secs(60));
        let Some(ctx) = ctx::get() else { return };
        let hidden: Vec<String> = with(|m| m.iter().filter(|(_, c)| !c.shown).map(|(k, _)| k.clone()).collect());
        for site in hidden {
            let Some(w) = window(&ctx.app, &site) else { continue };
            if audible(&w) {
                with(|m| {
                    if let Some(c) = m.get_mut(&site) {
                        c.last = Instant::now();
                    }
                });
            } else if with(|m| m.get(&site).is_some_and(|c| !c.shown && c.last.elapsed() > SLEEP_AFTER)) {
                log::info!("chats: {site} unused for a while");
                let _ = w.destroy();
            }
        }
        let empty = with(|m| m.is_empty());
        if empty {
            REAPER.store(false, Ordering::SeqCst);
            // One may have opened in between.
            if with(|m| m.is_empty()) || REAPER.swap(true, Ordering::SeqCst) {
                return;
            }
        }
    });
}
