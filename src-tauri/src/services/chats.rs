//! Web pages inside Ash (Discord and the chats you answer from the island,
//! YouTube and Spotify in Music, the video wall): each one is a window of its
//! own that sits exactly on the open card.
//!
//! They live in a WebView2 profile of their own: your sign-ins stay on this PC,
//! apart from your browser and from Ash's own UI, and the pages can't reach
//! Ash's commands. Ash reads nothing from them but the unread count in the
//! title, the address when you press Save, and whether anything has been drawn
//! yet. Nothing is loaded until you open a page, and one that's been out of
//! sight and silent for a while is closed again, so it costs nothing.
//!
//! A page is only uncovered once it has drawn something. Until then the card
//! underneath says what is going on, and says so too when it doesn't load.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use ash_core::chats::{self, ChatState};
use ash_core::time::now_ms;
use ash_core::types::Rect;
use parking_lot::Mutex;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::ctx::{self, AppCtx};
use crate::win::webview::Fate;
use crate::{events, overlay, win};

const PREFIX: &str = "chat-";
/// The video wall: Ash's own page, with the videos in frames.
pub const VIDEO: &str = "video";
/// Out of sight and silent for this long: closed, to give the memory back.
const SLEEP_AFTER: Duration = Duration::from_secs(15 * 60);
/// Loaded but nothing drawn that Ash can tell: show it anyway.
const DRAWN_ANYWAY: Duration = Duration::from_secs(8);
/// Not loaded by now: say so (and keep waiting).
const SLOW: Duration = Duration::from_secs(40);

/// Their own arguments (and so their own profile): unlike Ash's UI these pages
/// are the web, with SmartScreen on, and calls must be able to ring by
/// themselves. They're covered while they load, so Windows' "nobody can see
/// this window" must not keep them from drawing.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,CalculateNativeWinOcclusion \
     --autoplay-policy=no-user-gesture-required";

/// When the page began, once it has drawn something (0: not yet).
const DRAWN: &str = "(() => { try { return performance.getEntriesByName('first-contentful-paint').length ? performance.timeOrigin : 0 } catch { return 0 } })()";

/// How a page's window is right now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Look {
    Hidden,
    /// In its place and drawing, but not seen yet.
    Covered,
    Seen,
}

struct Chat {
    state: ChatState,
    shown: bool,
    look: Look,
    /// Gets the keyboard once it's seen.
    focus: bool,
    /// Last on screen, or last heard.
    last: Instant,
    /// When its address was asked for (Unix ms).
    asked: i64,
    loaded: Option<Instant>,
    /// It said it can't load; nothing more will come by itself.
    failed: bool,
    /// Its process is gone: only a new window helps.
    dead: bool,
    /// To run once it has loaded (pressing Play).
    press: Option<&'static str>,
}

static CHATS: Mutex<Option<HashMap<String, Chat>>> = Mutex::new(None);
/// The page the open card is asking for right now. Creating a window takes a
/// moment; if the card has moved on by then, it stays hidden. Locked before
/// `CHATS`.
static WANTED: Mutex<Option<String>> = Mutex::new(None);
/// One window is made at a time, so the same one isn't made twice.
static MAKING: Mutex<()> = Mutex::new(());
static REAPER: AtomicBool = AtomicBool::new(false);
/// How often a page was asked for: a "put away" that took a moment must not
/// hide what was put on the card since.
static SHOWS: AtomicU32 = AtomicU32::new(0);
static WAITER: AtomicBool = AtomicBool::new(false);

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

fn update(app: &AppHandle, site: &str, f: impl FnOnce(&mut Chat)) {
    let changed = with(|m| {
        let c = m.get_mut(site)?;
        let before = c.state.clone();
        f(c);
        (c.state != before).then(|| c.state.clone())
    });
    if let Some(s) = changed {
        events::emit_overlay(app, events::CHAT, s);
    }
}

pub fn list() -> Vec<ChatState> {
    with(|m| m.values().map(|c| c.state.clone()).collect())
}

fn page(site: &str) -> Result<Page, String> {
    if site == VIDEO {
        return Ok(Page { key: VIDEO, site: None });
    }
    chats::site(site).map(|s| Page { key: s.key, site: Some(s) }).ok_or_else(|| "Ash doesn't know this page".into())
}

/// A site, or the video wall.
#[derive(Clone, Copy)]
struct Page {
    key: &'static str,
    site: Option<&'static chats::Site>,
}

impl Page {
    /// May this address load inside?
    fn allows(&self, u: &Url) -> bool {
        u.as_str() == "about:blank"
            || match self.site {
                Some(s) => s.allows(u.as_str()),
                None => u.host_str() == Some("tauri.localhost"),
            }
    }
}

/// Put a page on the card. `rect` is in the overlay's logical pixels.
pub fn show(ctx: &AppCtx, site: &str, rect: Rect, zoom: f64, focus: bool) -> Result<(), String> {
    let page = page(site)?;
    // The card may have closed while this was on its way.
    if !ctx.overlay.is_expanded() {
        return Ok(());
    }
    SHOWS.fetch_add(1, Ordering::SeqCst);
    *WANTED.lock() = Some(site.to_string());
    let w = open(ctx, page, None)?;
    let g = ctx.overlay.geometry();
    let px = |v: f64| (v * g.scale).round() as i32;
    let _ = w.set_position(PhysicalPosition::new(g.x + px(rect.x), g.y + px(rect.y)));
    let _ = w.set_size(PhysicalSize::new(px(rect.w).max(1) as u32, px(rect.h).max(1) as u32));
    let _ = w.set_zoom(zoom.clamp(0.5, 1.5));
    {
        let wanted = WANTED.lock();
        if !ctx.overlay.is_expanded() || wanted.as_deref() != Some(site) {
            return Ok(());
        }
        with(|m| {
            for (k, c) in m.iter_mut() {
                let on = k == site;
                if on || c.shown {
                    c.last = Instant::now();
                }
                c.shown = on;
                c.focus = on && focus;
            }
        });
    }
    settle(&ctx.app);
    start_waiter();
    Ok(())
}

/// Its window, made now if it isn't open.
fn open(ctx: &AppCtx, page: Page, url: Option<Url>) -> Result<WebviewWindow, String> {
    let _one = MAKING.lock();
    match window(&ctx.app, page.key) {
        Some(w) => Ok(w),
        None => create(ctx, page, url),
    }
}

/// Go to an address on a page and start playing it (`press`: a script that
/// presses the page's own Play button).
pub fn play(ctx: &AppCtx, site: &str, url: &str, press: Option<&'static str>) -> Result<(), String> {
    let page = page(site)?;
    let url: Url = url.parse().map_err(|_| "That's not an address")?;
    if !page.allows(&url) {
        return Err("Ash can't open that here".into());
    }
    let there = window(&ctx.app, site).is_some();
    let w = open(ctx, page, Some(url.clone()))?;
    update(&ctx.app, site, |c| {
        c.press = press;
        if there {
            anew(c);
        }
    });
    if there {
        w.navigate(url).map_err(|e| e.to_string())?;
    }
    start_waiter();
    Ok(())
}

/// Its address right now.
pub fn address(ctx: &AppCtx, site: &str) -> Option<String> {
    window(&ctx.app, site)?.url().ok().map(|u| u.to_string())
}

/// Run a script of Ash's own on an open page.
pub fn tell(ctx: &AppCtx, site: &str, js: &str) {
    if let Some(w) = window(&ctx.app, site) {
        let _ = w.eval(js);
    }
}

/// Another address is on its way: cover the page until it has drawn.
fn anew(c: &mut Chat) {
    c.asked = now_ms();
    c.loaded = None;
    c.failed = false;
    c.state.loading = true;
    c.state.ready = false;
    c.state.error = None;
}

fn create(ctx: &AppCtx, page: Page, url: Option<Url>) -> Result<WebviewWindow, String> {
    let app = &ctx.app;
    let owner = win::window::hwnd(ctx.overlay.hwnd());
    let key = page.key;
    let chat = page.site.is_some() && !super::library::plays(key);
    let address = match (url, page.site) {
        (Some(u), Some(_)) => WebviewUrl::External(u),
        (None, Some(s)) => WebviewUrl::External(s.url.parse().map_err(|_| "bad address")?),
        (_, None) => WebviewUrl::App("video.html".into()),
    };
    // In place before the page can say anything about itself.
    let state = ChatState { site: key.into(), open: true, loading: true, ready: false, error: None, unread: 0 };
    with(|m| {
        let now = Instant::now();
        m.insert(
            key.into(),
            Chat { state: state.clone(), shown: false, look: Look::Hidden, focus: false, last: now, asked: now_ms(), loaded: None, failed: false, dead: false, press: None },
        )
    });
    let (title_app, load_app) = (app.clone(), app.clone());
    let built = WebviewWindowBuilder::new(app, label(key), address)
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
        // Twitch only plays inside secure pages.
        .use_https_scheme(true)
        .background_color(tauri::window::Color(18, 17, 26, 255))
        .data_directory(profile(app)?)
        .additional_browser_args(BROWSER_ARGS)
        .on_navigation(move |u| {
            // The app and its sign-in stay here; anything else is for your browser.
            let ok = page.allows(u);
            if !ok {
                open_outside(u);
            }
            ok
        })
        .on_new_window(move |u, _| {
            // Discord's "pop out" for streams and calls is a window of its own.
            if page.site.is_some() && page.allows(&u) {
                NewWindowResponse::Allow
            } else {
                open_outside(&u);
                NewWindowResponse::Deny
            }
        })
        .on_document_title_changed(move |_, title| {
            if chat {
                let n = chats::unread_in_title(&title);
                update(&title_app, key, |c| c.state.unread = n);
            }
        })
        .on_page_load(move |_, p| {
            let loading = matches!(p.event(), PageLoadEvent::Started);
            update(&load_app, key, |c| c.state.loading = loading);
        })
        .build();
    let w = match built {
        Ok(w) => w,
        Err(e) => {
            with(|m| m.remove(key));
            return Err(format!("Couldn't open it here: {e}"));
        }
    };
    if let Ok(h) = w.hwnd() {
        win::window::apply_card_attributes(h);
    }
    let fate_app = app.clone();
    let _ = w.with_webview(move |v| win::webview::watch(&v, move |f| on_fate(&fate_app, key, f)));
    log::info!("chats: {key} opened");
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
                let state = ChatState { open: false, loading: false, ready: false, error: None, unread: 0, ..c.state };
                events::emit_overlay(&ctx.app, events::CHAT, state);
            }
        }
        _ => {}
    });
    start_reaper();
    Ok(w)
}

fn on_fate(app: &AppHandle, key: &str, fate: Fate) {
    match fate {
        Fate::Loaded => log::info!("chats: {key} loaded"),
        _ => log::warn!("chats: {key}: {fate:?}"),
    }
    let mut press = None;
    update(app, key, |c| match fate {
        Fate::Loaded => {
            c.loaded = Some(Instant::now());
            c.failed = false;
            c.state.error = None;
            press = c.press.take();
        }
        Fate::Failed(why) => {
            c.failed = true;
            c.state.ready = false;
            c.state.error = Some(why_not(why).into());
        }
        Fate::Crashed(_) => {
            c.dead = true;
            c.state.ready = false;
            c.state.error = Some("The page stopped working.".into());
        }
    });
    if let (Some(js), Some(w)) = (press, window(app, key)) {
        let _ = w.eval(js);
    }
    settle(app);
}

/// COREWEBVIEW2_WEB_ERROR_STATUS, for people.
fn why_not(status: i32) -> &'static str {
    match status {
        1..=5 => "Its security certificate isn't right. Is this PC's clock correct?",
        6 | 7 | 9 | 10 | 11 | 12 => "The connection to it broke. Are you online?",
        13 => "Its address couldn't be found. Are you online, and is it allowed on this network?",
        _ => "It didn't load. Are you online?",
    }
}

/// Make the windows be as they should. Runs on the main thread and looks at
/// how things are by then, so it doesn't matter in which order calls arrive.
fn settle(app: &AppHandle) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        let todo: Vec<(String, Look, bool)> = with(|m| {
            m.iter_mut()
                .filter_map(|(k, c)| {
                    let want = match (c.shown, c.state.ready) {
                        (false, _) => Look::Hidden,
                        (true, false) => Look::Covered,
                        (true, true) => Look::Seen,
                    };
                    let focus = want == Look::Seen && std::mem::take(&mut c.focus);
                    (std::mem::replace(&mut c.look, want) != want || focus).then(|| (k.clone(), want, focus))
                })
                .collect()
        });
        for (site, look, focus) in todo {
            let Some(w) = window(&a, &site) else { continue };
            let Ok(h) = w.hwnd() else { continue };
            // Awake before it's seen, asleep after it's gone.
            let _ = w.with_webview(move |v| win::webview::set_seen(&v, look != Look::Hidden));
            win::window::set_cloaked(h, look == Look::Covered);
            win::window::show_now(h.0 as isize, look != Look::Hidden);
            if site == VIDEO {
                let _ = a.emit_to(label(VIDEO), events::SEEN, look == Look::Seen);
            }
            if focus {
                win::window::set_foreground(h.0 as isize);
            }
        }
    });
}

/// Runs only while a page on the card hasn't drawn yet: asks it whether it has.
fn start_waiter() {
    if WAITER.swap(true, Ordering::SeqCst) {
        return;
    }
    ctx::spawn("page-cover", || loop {
        std::thread::sleep(Duration::from_millis(200));
        let Some(ctx) = ctx::get() else { return };
        let waiting = || with(|m| m.iter().filter(|(_, c)| c.shown && !c.state.ready && !c.dead && !c.failed).map(|(k, _)| k.clone()).collect::<Vec<_>>());
        let list = waiting();
        if list.is_empty() {
            WAITER.store(false, Ordering::SeqCst);
            if waiting().is_empty() || WAITER.swap(true, Ordering::SeqCst) {
                return;
            }
        }
        for site in list {
            let Some(w) = window(&ctx.app, &site) else { continue };
            update(&ctx.app, &site, |c| {
                let slow = now_ms() - c.asked > SLOW.as_millis() as i64;
                if c.loaded.is_some_and(|t| t.elapsed() > DRAWN_ANYWAY) && c.state.error.is_none() {
                    c.state.ready = true;
                } else if slow && c.loaded.is_none() && c.state.error.is_none() {
                    c.state.error = Some("It's taking very long. Is your connection slow?".into());
                }
            });
            if with(|m| m.get(&site).is_some_and(|c| c.state.ready)) {
                settle(&ctx.app);
                continue;
            }
            let (app, key) = (ctx.app.clone(), site.clone());
            let _ = w.eval_with_callback(DRAWN, move |r| {
                let began = r.parse::<f64>().unwrap_or(0.0) as i64;
                let mut now = false;
                update(&app, &key, |c| {
                    // Not the page that was here before, nor WebView2's own "can't reach it".
                    if began > 0 && began >= c.asked - 100 && !c.failed && !c.state.ready {
                        c.state.ready = true;
                        c.state.error = None;
                        now = true;
                    }
                });
                if now {
                    log::info!("chats: {key} drawn");
                    settle(&app);
                }
            });
        }
    });
}

fn open_outside(u: &Url) {
    if matches!(u.scheme(), "https" | "http") {
        win::shell::open_url(u.as_str());
    }
}

/// The card shows something else or changes size. It gets the keyboard back
/// first: hiding the window that has it would hand it to another app, and
/// that would close the card.
pub fn put_away(ctx: &AppCtx) {
    let shows = SHOWS.load(Ordering::SeqCst);
    if ctx.overlay.is_expanded() && owns(&ctx.app, win::window::foreground()) {
        overlay::take_focus(ctx);
    }
    if SHOWS.load(Ordering::SeqCst) == shows {
        hide_all(&ctx.app);
    }
}

/// The card closed.
pub fn hide_all(app: &AppHandle) {
    let mut wanted = WANTED.lock();
    *wanted = None;
    let any = with(|m| {
        let mut any = false;
        for c in m.values_mut().filter(|c| c.shown) {
            c.shown = false;
            c.last = Instant::now();
            any = true;
        }
        any
    });
    drop(wanted);
    if any {
        settle(app);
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

/// Start the page over. One whose process is gone is closed; showing it again
/// makes a new one.
pub fn reload(ctx: &AppCtx, site: &str) -> Result<(), String> {
    let page = page(site)?;
    let Some(w) = window(&ctx.app, site) else { return Ok(()) };
    if with(|m| m.get(site).is_some_and(|c| c.dead)) {
        close(ctx, site);
        return Ok(());
    }
    update(&ctx.app, site, anew);
    settle(&ctx.app);
    start_waiter();
    let to = match page.site {
        Some(s) => s.url.parse().map_err(|_| "bad address")?,
        None => w.url().map_err(|e| e.to_string())?,
    };
    w.navigate(to).map_err(|e| e.to_string())
}

/// Waits until it's gone, so the same page can be opened again right after.
pub fn close(ctx: &AppCtx, site: &str) {
    let Some(w) = window(&ctx.app, site) else { return };
    let _ = w.destroy();
    for _ in 0..50 {
        if window(&ctx.app, site).is_none() {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// In your browser instead: a chat's front page, or the music that's open.
pub fn outside(ctx: &AppCtx, site: &str) {
    let Some(s) = chats::site(site) else { return };
    let open = address(ctx, site).filter(|u| super::library::plays(site) && s.allows(u));
    win::shell::open_url(open.as_deref().unwrap_or(s.url));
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
