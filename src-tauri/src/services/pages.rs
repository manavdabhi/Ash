//! Web pages inside Ash: websites in the Apps section, the one that plays your
//! saved music out of sight, the video wall, and videos that only play on their
//! own page. Each is a window of its own that sits exactly on the open card.
//!
//! They live in a WebView2 profile of their own: your sign-ins stay on this PC,
//! apart from your browser and from Ash's own UI, and the pages can't reach
//! Ash's commands. Ash puts a script of its own into them (`agent/`) for its
//! looks, the player and the ad blocker; what comes back are the few messages
//! in `heard`, taken as from a stranger. Nothing is loaded until you open a
//! page, and one that's been out of sight and silent for a while is put to
//! sleep, so it costs nothing.
//!
//! A page is only uncovered once it has drawn something. Until then the card
//! underneath says what is going on, and says so too when it doesn't load.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

use ash_core::adblock::Looks;
use ash_core::library::{Library, Video, VideoKind};
use ash_core::sites::{self, PageKind, PageState, SavedSite};
use ash_core::time::now_ms;
use ash_core::types::Rect;
use parking_lot::Mutex;
use serde_json::{json, Value};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::ctx::{self, AppCtx};
use crate::win::webview::{Fate, Hooks};
use crate::{events, overlay, win};

const PREFIX: &str = "page-";
/// The video wall: Ash's own page, with the videos in frames.
pub const WALL: &str = "video";
/// Plays saved music; never on the screen.
pub const MUSIC: &str = "music";
const HOME: &str = "https://tauri.localhost";
/// Out of sight and silent for this long: closed, to give the memory back.
const SLEEP_AFTER: Duration = Duration::from_secs(15 * 60);
/// Loaded but nothing drawn that Ash can tell: show it anyway.
const DRAWN_ANYWAY: Duration = Duration::from_secs(8);
/// Not loaded by now: say so (and keep waiting).
const SLOW: Duration = Duration::from_secs(40);
/// A page opens links in new tabs at most this often.
const TABS_EVERY: Duration = Duration::from_millis(700);

/// Their own arguments (and so their own profile): unlike Ash's UI these pages
/// are the web, with SmartScreen on, and calls must be able to ring by
/// themselves. They're covered while they load, so Windows' "nobody can see
/// this window" must not keep them from drawing.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,CalculateNativeWinOcclusion \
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

struct Page {
    state: PageState,
    /// Where it starts, and where it goes on after a sleep.
    url: String,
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
    /// For a tile: which video, and where on the wall.
    video: String,
    place: Option<Rect>,
    /// What to hide on it (ad blocker).
    looks: Option<Looks>,
    tab: Option<Instant>,
}

impl Page {
    fn new(key: &str, kind: PageKind, url: &str, site: Option<SavedSite>) -> Page {
        Page {
            state: PageState {
                key: key.into(),
                kind,
                site,
                open: false,
                loading: false,
                ready: false,
                error: None,
                unread: 0,
                title: String::new(),
                back: false,
                popup: None,
                signin: false,
            },
            url: url.into(),
            shown: false,
            look: Look::Hidden,
            focus: false,
            last: Instant::now(),
            asked: now_ms(),
            loaded: None,
            failed: false,
            dead: false,
            video: String::new(),
            place: None,
            looks: None,
            tab: None,
        }
    }

    /// Another address is on its way: cover the page until it has drawn.
    fn anew(&mut self) {
        self.asked = now_ms();
        self.loaded = None;
        self.failed = false;
        self.dead = false;
        self.state.open = true;
        self.state.loading = true;
        self.state.ready = false;
        self.state.error = None;
        self.state.signin = false;
    }

    /// Its window is gone, the tab stays.
    fn asleep(&mut self) {
        self.shown = false;
        self.look = Look::Hidden;
        self.failed = false;
        self.dead = false;
        self.state = PageState { open: false, loading: false, ready: false, error: None, unread: 0, back: false, popup: None, ..self.state.clone() };
    }

    /// Still on its way?
    fn waits(&self) -> bool {
        let on = self.shown || self.state.kind == PageKind::Music;
        self.state.open && on && !self.state.ready && !self.dead && !self.failed && !(self.state.kind == PageKind::Music && self.state.error.is_some())
    }
}

static PAGES: Mutex<Option<HashMap<String, Page>>> = Mutex::new(None);
/// The page the open card is asking for right now. Creating a window takes a
/// moment; if the card has moved on by then, it stays hidden. Locked before
/// `PAGES`.
static WANTED: Mutex<Option<String>> = Mutex::new(None);
/// One window is made at a time, so the same one isn't made twice.
static MAKING: Mutex<()> = Mutex::new(());
static REAPER: AtomicBool = AtomicBool::new(false);
/// How often a page was asked for: a "put away" that took a moment must not
/// hide what was put on the card since.
static SHOWS: AtomicU32 = AtomicU32::new(0);
static WAITER: AtomicBool = AtomicBool::new(false);

fn with<R>(f: impl FnOnce(&mut HashMap<String, Page>) -> R) -> R {
    f(PAGES.lock().get_or_insert_with(HashMap::new))
}

fn label(key: &str) -> String {
    format!("{PREFIX}{key}")
}

fn window(app: &AppHandle, key: &str) -> Option<WebviewWindow> {
    app.get_webview_window(&label(key))
}

/// Named "chats" since before there were other pages: the sign-ins are in it.
pub fn profile(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("chats"))
}

fn update(app: &AppHandle, key: &str, f: impl FnOnce(&mut Page)) {
    let changed = with(|m| {
        let c = m.get_mut(key)?;
        let before = c.state.clone();
        f(c);
        (c.state != before).then(|| c.state.clone())
    });
    if let Some(s) = changed {
        events::emit_overlay(app, events::PAGE, s);
    }
}

pub fn list() -> Vec<PageState> {
    with(|m| m.values().map(|c| c.state.clone()).collect())
}

fn state(key: &str) -> Option<PageState> {
    with(|m| m.get(key).map(|p| p.state.clone()))
}

/// The scripts of `agent/`, for one page.
fn agent(ctx: &AppCtx, kind: PageKind, plain: bool) -> String {
    let web = ctx.settings.read().web.clone();
    let mode = match kind {
        PageKind::Site => "site",
        PageKind::Music => "music",
        PageKind::Wall => "wall",
        PageKind::Tile => "tile",
    };
    let config = json!({ "mode": mode, "home": HOME, "ads": web.block_ads, "dark": web.dark && !plain });
    [
        &format!("(() => {{ const ASH = {config};\n"),
        include_str!("../../agent/base.js"),
        include_str!("../../agent/ads.js"),
        include_str!("../../agent/site.js"),
        include_str!("../../agent/music.js"),
        include_str!("../../agent/player.js"),
        "\n})();",
    ]
    .concat()
}

// ───────────── websites ─────────────

/// A tab for a saved website (by id) or a link. It loads when it's shown.
pub fn site_open(ctx: &AppCtx, what: &str) -> Result<PageState, String> {
    let saved = super::library::get(ctx).sites;
    let site = match saved.iter().find(|s| s.id == what) {
        Some(s) => s.clone(),
        None => {
            let s = sites::site_link(what).ok_or("That doesn't look like a link.")?;
            saved.into_iter().find(|x| x.id == s.id).unwrap_or(s)
        }
    };
    let key = format!("site-{}", site.id);
    let url = site.url.clone();
    let state = with(|m| m.entry(key.clone()).or_insert_with(|| Page::new(&key, PageKind::Site, &url, Some(site))).state.clone());
    events::emit_overlay(&ctx.app, events::PAGE, state.clone());
    Ok(state)
}

/// The website of a tab.
pub fn site_of(key: &str) -> Option<SavedSite> {
    state(key)?.site
}

/// A saved website changed (its name, its icon, its looks).
pub fn site_changed(ctx: &Arc<AppCtx>, site: &SavedSite) {
    let key = format!("site-{}", site.id);
    let Some(before) = state(&key).and_then(|s| s.site) else { return };
    update(&ctx.app, &key, |p| p.state.site = Some(site.clone()));
    if before.plain != site.plain {
        restart(ctx, &key);
    }
}

/// A new window for a page, where it is: what's put into pages is fixed when
/// the window is made.
fn restart(ctx: &Arc<AppCtx>, key: &str) {
    let Some(w) = window(&ctx.app, key) else { return };
    let at = address(ctx, key);
    let was = with(|m| {
        let p = m.get_mut(key)?;
        if let Some(u) = at {
            p.url = u;
        }
        Some(p.shown)
    });
    let (place, size, zoom) = (w.outer_position().ok(), w.outer_size().ok(), ctx.overlay.geometry().scale);
    destroy(&ctx.app, key);
    if let (Some(true), Some(p), Some(s)) = (was, place, size) {
        let g = ctx.overlay.geometry();
        let rect = Rect { x: f64::from(p.x - g.x) / zoom, y: f64::from(p.y - g.y) / zoom, w: f64::from(s.width) / zoom, h: f64::from(s.height) / zoom };
        if let Err(e) = show(ctx, key, rect, 1.0, true) {
            log::warn!("pages: {key}: {e}");
        }
    }
}

/// The looks or the ad blocker were switched: every page starts anew.
pub fn restart_all(ctx: &Arc<AppCtx>) {
    for s in list().into_iter().filter(|s| s.open) {
        match s.kind {
            PageKind::Site => restart(ctx, &s.key),
            // They come back with the card.
            PageKind::Wall => destroy(&ctx.app, &s.key),
            _ => {}
        }
    }
}

/// Pages of a site load again, after you signed in or out.
pub fn refresh(ctx: &AppCtx, domain: &str) {
    for s in list().into_iter().filter(|s| s.open && s.kind == PageKind::Site) {
        let there = address(ctx, &s.key).and_then(|u| u.parse::<Url>().ok()).and_then(|u| u.host_str().map(|h| sites::in_domain(h, domain))).unwrap_or(false);
        if there {
            let _ = reload(ctx, &s.key);
        }
    }
}

pub fn back(ctx: &AppCtx, key: &str) {
    if let Some(w) = window(&ctx.app, key) {
        let _ = w.with_webview(|v| win::webview::go_back(&v));
    }
}

/// The notice about a pop-up was read.
pub fn popup_seen(ctx: &AppCtx, key: &str) {
    update(&ctx.app, key, |p| p.state.popup = None);
}

// ───────────── music ─────────────

/// Is there a page for music at all?
pub fn music_open() -> bool {
    with(|m| m.get(MUSIC).is_some_and(|p| p.state.open))
}

/// Tell the page that plays how to go on.
pub fn music_told(ctx: &AppCtx) {
    if let Some(w) = window(&ctx.app, MUSIC) {
        let _ = w.eval(format!("window.__ash?.('queue', {})", super::library::music_order(ctx)));
    }
}

/// Play an address where nobody sees it.
pub fn play(ctx: &Arc<AppCtx>, url: &str) -> Result<(), String> {
    let url: Url = url.parse().map_err(|_| "That's not an address")?;
    if !sites::may_load(&url) {
        return Err("Ash can't open that".into());
    }
    let there = window(&ctx.app, MUSIC);
    with(|m| {
        let p = m.entry(MUSIC.into()).or_insert_with(|| Page::new(MUSIC, PageKind::Music, "", None));
        p.url = url.to_string();
    });
    match there {
        Some(w) => {
            update(&ctx.app, MUSIC, Page::anew);
            w.navigate(url).map_err(|e| e.to_string())?;
        }
        None => {
            open(ctx, MUSIC)?;
        }
    }
    settle(&ctx.app);
    start_waiter();
    Ok(())
}

// ───────────── videos on their own page ─────────────

fn tile_key(id: &str) -> String {
    format!("tile-{}", sites::short_hash(id))
}

/// Where the wall has the videos that need a window of their own (in its own
/// logical pixels). They're opened now if they aren't yet.
pub fn place_tiles(ctx: &Arc<AppCtx>, places: Vec<(String, Rect)>) {
    let lib = super::library::get(ctx);
    for (id, rect) in places {
        let Some(v) = lib.videos.iter().find(|v| v.id == id && v.kind == VideoKind::Page) else { continue };
        let key = tile_key(&id);
        let fresh = with(|m| {
            let p = m.entry(key.clone()).or_insert_with(|| Page::new(&key, PageKind::Tile, &v.src, None));
            p.video = id.clone();
            p.place = Some(rect);
            !p.state.open
        });
        if fresh {
            if let Err(e) = open(ctx, &key) {
                log::warn!("pages: {key}: {e}");
                continue;
            }
        }
        arrange_tile(ctx, &key);
    }
    settle(&ctx.app);
    start_waiter();
}

fn arrange_tile(ctx: &AppCtx, key: &str) {
    let (Some(wall), Some(w)) = (window(&ctx.app, WALL), window(&ctx.app, key)) else { return };
    let Some((Some(r), staged)) = with(|m| m.get(key).map(|p| (p.place, p.state.ready && !p.state.loading))) else { return };
    let (Ok(at), scale) = (wall.outer_position(), ctx.overlay.geometry().scale) else { return };
    let px = |v: f64| (v * scale).round() as i32;
    let _ = w.set_position(PhysicalPosition::new(at.x + px(r.x), at.y + px(r.y)));
    let _ = w.set_size(PhysicalSize::new(px(r.w).max(1) as u32, px(r.h).max(1) as u32));
    // Until its video fills it, the page needs room to be itself.
    let _ = w.set_zoom(if staged { 1.0 } else { (r.w / 960.0).clamp(0.3, 1.0) });
}

/// What the player in a tile should do.
fn order_tile(app: &AppHandle, lib: &Library, key: &str) {
    let Some((id, seen)) = with(|m| m.get(key).map(|p| (p.video.clone(), p.look != Look::Hidden))) else { return };
    let orders = json!({ "sound": lib.heard.contains(&id), "large": lib.main == id, "rest": !seen });
    if let Some(w) = window(app, key) {
        let _ = w.eval(format!("window.__ash?.('watch', {orders})"));
    }
}

/// The videos changed.
pub fn videos_changed(ctx: &AppCtx, lib: &Library) {
    let tiles: Vec<(String, String)> = with(|m| m.values().filter(|p| p.state.kind == PageKind::Tile).map(|p| (p.state.key.clone(), p.video.clone())).collect());
    for (key, id) in tiles {
        if lib.videos.iter().any(|v: &Video| v.id == id && v.kind == VideoKind::Page) {
            order_tile(&ctx.app, lib, &key);
        } else {
            destroy(&ctx.app, &key);
        }
    }
}

// ───────────── showing them ─────────────

/// Put a page on the card. `rect` is in the overlay's logical pixels.
pub fn show(ctx: &Arc<AppCtx>, key: &str, rect: Rect, zoom: f64, focus: bool) -> Result<(), String> {
    // The card may have closed while this was on its way.
    if !ctx.overlay.is_expanded() {
        return Ok(());
    }
    if key == WALL {
        with(|m| {
            m.entry(WALL.into()).or_insert_with(|| Page::new(WALL, PageKind::Wall, "", None));
        });
    }
    if !state(key).is_some_and(|s| matches!(s.kind, PageKind::Site | PageKind::Wall)) {
        return Err("This page isn't open any more".into());
    }
    SHOWS.fetch_add(1, Ordering::SeqCst);
    *WANTED.lock() = Some(key.to_string());
    let w = open(ctx, key)?;
    let g = ctx.overlay.geometry();
    let px = |v: f64| (v * g.scale).round() as i32;
    let _ = w.set_position(PhysicalPosition::new(g.x + px(rect.x), g.y + px(rect.y)));
    let _ = w.set_size(PhysicalSize::new(px(rect.w).max(1) as u32, px(rect.h).max(1) as u32));
    let _ = w.set_zoom(zoom.clamp(0.5, 1.5));
    {
        let wanted = WANTED.lock();
        if !ctx.overlay.is_expanded() || wanted.as_deref() != Some(key) {
            return Ok(());
        }
        with(|m| {
            for (k, c) in m.iter_mut() {
                // The tiles go with their wall.
                let on = k == key || (key == WALL && c.state.kind == PageKind::Tile);
                if on || c.shown {
                    c.last = Instant::now();
                }
                c.shown = on;
                c.focus = k == key && focus;
            }
        });
    }
    if key == WALL {
        let tiles: Vec<String> = with(|m| m.values().filter(|p| p.state.kind == PageKind::Tile).map(|p| p.state.key.clone()).collect());
        for t in tiles {
            arrange_tile(ctx, &t);
        }
    }
    settle(&ctx.app);
    start_waiter();
    Ok(())
}

/// Its window, made now if it isn't open.
fn open(ctx: &Arc<AppCtx>, key: &str) -> Result<WebviewWindow, String> {
    let _one = MAKING.lock();
    match window(&ctx.app, key) {
        Some(w) => Ok(w),
        None => create(ctx, key),
    }
}

/// Its address right now.
pub fn address(ctx: &AppCtx, key: &str) -> Option<String> {
    let u = window(&ctx.app, key)?.url().ok()?;
    (sites::may_load(&u) && u.scheme() != "about").then(|| u.to_string())
}

/// May this address load in this page?
fn allows(kind: PageKind, u: &Url) -> bool {
    match kind {
        PageKind::Wall => u.as_str() == "about:blank" || u.host_str() == Some("tauri.localhost"),
        _ => sites::may_load(u),
    }
}

fn create(ctx: &Arc<AppCtx>, key: &str) -> Result<WebviewWindow, String> {
    let app = &ctx.app;
    let (kind, url, plain) = with(|m| m.get(key).map(|p| (p.state.kind, p.url.clone(), p.state.site.as_ref().is_some_and(|s| s.plain)))).ok_or("This page isn't open any more")?;
    let address = match kind {
        PageKind::Wall => WebviewUrl::App("video.html".into()),
        _ => WebviewUrl::External(url.parse().ok().filter(sites::may_load).ok_or("bad address")?),
    };
    // A tile lies on the wall, and goes with it.
    let owner = match (kind, window(app, WALL).and_then(|w| w.hwnd().ok())) {
        (PageKind::Tile, Some(h)) => h,
        (PageKind::Tile, None) => return Err("There's no wall to put it on".into()),
        _ => win::window::hwnd(ctx.overlay.hwnd()),
    };
    super::guard::ready(ctx);
    // In place before the page can say anything about itself.
    update(app, key, |p| {
        p.anew();
        p.last = Instant::now();
        p.look = Look::Hidden;
    });
    let web = ctx.settings.read().web.clone();
    let k: Arc<str> = key.into();
    let (title_app, load_app, new_app) = (app.clone(), app.clone(), app.clone());
    let (title_key, load_key, new_key) = (k.clone(), k.clone(), k.clone());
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
        .initialization_script_for_all_frames(agent(ctx, kind, plain))
        .on_navigation(move |u| allows(kind, u))
        .on_new_window(move |u, _| on_new_window(&new_app, &new_key, kind, &u))
        .on_download(move |w, event| {
            if let tauri::webview::DownloadEvent::Finished { path: Some(path), success: true, .. } = event {
                super::files::downloaded(w.app_handle(), path);
            }
            true
        })
        .on_document_title_changed(move |_, title| {
            update(&title_app, &title_key, |c| {
                if kind == PageKind::Site {
                    c.state.unread = sites::unread_in_title(&title);
                }
                c.state.title = sites::clean(&title);
            });
        })
        .on_page_load(move |_, p| {
            let loading = matches!(p.event(), PageLoadEvent::Started);
            update(&load_app, &load_key, |c| c.state.loading = loading);
        })
        .build();
    let w = match built {
        Ok(w) => w,
        Err(e) => {
            update(app, key, Page::asleep);
            return Err(format!("Couldn't open it here: {e}"));
        }
    };
    if let Ok(h) = w.hwnd() {
        win::window::apply_card_attributes(h);
    }
    let (fate_app, fate_key) = (app.clone(), k.clone());
    let (say_app, say_key) = (app.clone(), k.clone());
    let (back_app, back_key) = (app.clone(), k.clone());
    let _ = w.with_webview(move |v| {
        win::webview::watch(&v, move |f| on_fate(&fate_app, &fate_key, f));
        win::webview::hook(
            &v,
            Hooks {
                dark: web.dark,
                force_dark: kind == PageKind::Site && !plain,
                blocks: super::guard::blocks,
                says: Box::new(move |m, from| heard(&say_app, &say_key, kind, m, &from)),
                back: Box::new(move |on| update(&back_app, &back_key, |p| p.state.back = on)),
            },
        );
    });
    if kind == PageKind::Music {
        // Somewhere to be while it starts; nobody sees it there.
        let g = ctx.overlay.geometry();
        let _ = w.set_position(PhysicalPosition::new(g.x, g.y));
        let _ = w.set_size(PhysicalSize::new(1100u32, 760u32));
    }
    log::info!("pages: {} opened", shown_name(key));
    w.on_window_event(move |e| match e {
        WindowEvent::Focused(false) => {
            if let Some(ctx) = ctx::get() {
                overlay::focus_moved(ctx);
            }
        }
        WindowEvent::Destroyed => {
            let Some(ctx) = ctx::get() else { return };
            log::info!("pages: {} closed", shown_name(&k));
            if kind == PageKind::Site {
                // Its tab stays, unless that was closed.
                update(&ctx.app, &k, Page::asleep);
            } else if let Some(mut p) = with(|m| m.remove(&*k)) {
                p.asleep();
                events::emit_overlay(&ctx.app, events::PAGE, p.state);
            }
            if !any_open() {
                super::guard::rest();
            }
        }
        _ => {}
    });
    start_reaper();
    Ok(w)
}

/// A website is on the card right now.
pub fn showing() -> bool {
    with(|m| m.values().any(|p| p.shown && p.state.kind == PageKind::Site))
}

/// Where you go is nobody's business: the log only says what kind of page.
fn shown_name(key: &str) -> &str {
    key.split('-').next().unwrap_or(key)
}

/// A page wants a window of its own. Signing in needs one, so does a site's
/// own "pop out"; the rest are mostly adverts.
fn on_new_window(app: &AppHandle, key: &str, kind: PageKind, u: &Url) -> NewWindowResponse<tauri::Wry> {
    let here = window(app, key).and_then(|w| w.url().ok());
    let own = here.as_ref().is_some_and(|h| sites::same_site(h, u));
    if kind == PageKind::Site && sites::may_load(u) && (sites::is_signin(u) || own) {
        return NewWindowResponse::Allow;
    }
    let from = here.map(String::from).unwrap_or_default();
    if kind == PageKind::Site && matches!(u.scheme(), "https" | "http") && sites::may_load(u) && !super::guard::blocks(u.as_str(), &from, "popup") && !super::guard::blocks(u.as_str(), &from, "subdocument") {
        update(app, key, |p| p.state.popup = Some(u.to_string()));
    }
    NewWindowResponse::Deny
}

/// The script Ash put into a page says something. Any page could send these
/// messages itself, so none of them may do more than a page is due.
fn heard(app: &AppHandle, key: &str, kind: PageKind, m: Value, from: &str) {
    let on = m["on"].as_bool().unwrap_or(false);
    log::debug!("pages: {} says {}", shown_name(key), sites::clean(m["ash"].as_str().unwrap_or("?")));
    let words = |v: &Value| -> Vec<String> { v.as_array().map(|a| a.iter().filter_map(|x| x.as_str()).filter(|s| s.len() < 200).take(4000).map(String::from).collect()).unwrap_or_default() };
    match (m["ash"].as_str().unwrap_or_default(), kind) {
        ("looks", _) => {
            let hide = if m["first"].as_bool() == Some(true) {
                let Some(l) = super::guard::looks(from) else { return };
                let hide = l.hide.clone();
                with(|p| {
                    if let Some(p) = p.get_mut(key) {
                        p.looks = Some(l);
                    }
                });
                hide
            } else {
                with(|p| p.get(key).and_then(|p| p.looks.as_ref()).map(|l| super::guard::looks_for(&words(&m["c"]), &words(&m["i"]), l))).unwrap_or_default()
            };
            if let (false, Some(w)) = (hide.is_empty(), window(app, key)) {
                let _ = w.eval(format!("window.__ash?.('hide', {})", json!(hide)));
            }
        }
        ("head", PageKind::Site) => {
            if let (Some(ctx), Some(head)) = (ctx::get(), m["head"].as_str()) {
                super::library::site_head(ctx, key, head);
            }
        }
        ("open", PageKind::Site) => {
            let Some(url) = m["url"].as_str().filter(|u| u.len() < 4096) else { return };
            let ok = with(|p| {
                let Some(p) = p.get_mut(key) else { return false };
                let ok = p.look == Look::Seen && p.tab.is_none_or(|t| t.elapsed() > TABS_EVERY);
                if ok {
                    p.tab = Some(Instant::now());
                }
                ok
            });
            if !ok || super::guard::blocks(url, from, "subdocument") {
                return;
            }
            if let Some(Ok(s)) = ctx::get().map(|c| site_open(c, url)) {
                events::emit_overlay(app, events::PAGE_OPEN, s.key);
            }
        }
        ("playing", PageKind::Music) if on => {
            log::info!("pages: music plays");
            super::library::music_started();
            update(app, key, |p| {
                p.state.ready = true;
                p.state.error = None;
                p.state.signin = false;
                p.last = Instant::now();
            });
            settle(app);
        }
        ("queue", PageKind::Music) => {
            if let Some(ctx) = ctx::get() {
                music_told(ctx);
            }
        }
        (what @ ("ended" | "next" | "prev"), PageKind::Music) => {
            // Not from the page before, which may still have something to say.
            let long = with(|p| p.get(key).is_some_and(|p| p.state.ready));
            if let (Some(ctx), true) = (ctx::get(), long || what != "ended") {
                log::info!("pages: music: {what}");
                let (ctx, ended, by) = (ctx.clone(), what == "ended", if what == "prev" { -1 } else { 1 });
                ctx::spawn("music-next", move || super::library::music_step(&ctx, by, ended));
            }
        }
        ("stuck", PageKind::Music) => {
            let why = m["why"].as_str().unwrap_or_default();
            log::info!("pages: music doesn't start ({})", why.split(':').next().unwrap_or_default());
            if why != "signin" && ctx::get().is_some_and(super::library::music_stuck) {
                return;
            }
            update(app, key, |p| {
                p.state.signin = why == "signin";
                p.state.error = Some(match why {
                    "signin" => "You need to be signed in for this one.".into(),
                    "ask" => "The site has a question for you first.".into(),
                    _ => why.strip_prefix("says:").map(sites::clean).filter(|s| !s.is_empty()).unwrap_or_else(|| "It didn't start by itself.".into()),
                });
            });
            settle(app);
        }
        ("here" | "staged" | "stuck", PageKind::Tile) => {
            let what = m["ash"].as_str().unwrap_or_default();
            update(app, key, |p| {
                p.state.ready = p.state.ready || what != "here";
                // `loading` here means: its video doesn't fill it yet.
                p.state.loading = what != "staged";
            });
            if let Some(ctx) = ctx::get() {
                arrange_tile(ctx, key);
                order_tile(app, &super::library::get(ctx), key);
            }
            settle(app);
        }
        (what @ ("focus" | "hear" | "full"), PageKind::Tile) => {
            let Some(ctx) = ctx::get() else { return };
            let Some(id) = with(|p| p.get(key).filter(|p| p.look == Look::Seen).map(|p| p.video.clone())) else { return };
            match what {
                "focus" => drop(super::library::video_focus(ctx, &id)),
                "hear" => drop(super::library::video_hear(ctx, &id, on)),
                _ => events::emit_overlay(app, events::VIDEO_FULL, ()),
            }
        }
        _ => {}
    }
}

fn on_fate(app: &AppHandle, key: &str, fate: Fate) {
    match fate {
        Fate::Loaded => log::info!("pages: {} loaded", shown_name(key)),
        _ => log::warn!("pages: {}: {fate:?}", shown_name(key)),
    }
    update(app, key, |c| match fate {
        Fate::Loaded => {
            c.loaded = Some(Instant::now());
            // Music keeps what its page said, unless that was only a first try that broke off.
            if c.state.kind != PageKind::Music || c.failed {
                c.state.error = None;
            }
            c.failed = false;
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
        let mut todo: Vec<(String, PageKind, Look, bool)> = with(|m| {
            // A tile is seen only on its wall.
            let wall = m.get(WALL).filter(|w| w.shown).map(|w| w.state.ready);
            m.iter_mut()
                .filter(|(_, c)| c.state.open)
                .filter_map(|(k, c)| {
                    let kind = c.state.kind;
                    if kind == PageKind::Tile {
                        c.shown = wall.is_some() && c.place.is_some();
                    }
                    let want = match (kind, c.shown, c.state.ready) {
                        (PageKind::Music, _, _) if c.waits() => Look::Covered,
                        (PageKind::Music, _, _) | (_, false, _) => Look::Hidden,
                        (PageKind::Tile, true, true) if wall != Some(true) => Look::Covered,
                        (_, true, false) => Look::Covered,
                        (_, true, true) => Look::Seen,
                    };
                    let focus = want == Look::Seen && std::mem::take(&mut c.focus);
                    (std::mem::replace(&mut c.look, want) != want || focus).then(|| (k.clone(), kind, want, focus))
                })
                .collect()
        });
        // The wall first, so that its tiles come out on top.
        todo.sort_by_key(|t| t.1 == PageKind::Tile);
        for (key, kind, look, focus) in todo {
            let Some(w) = window(&a, &key) else { continue };
            let Ok(h) = w.hwnd() else { continue };
            // Awake before it's seen, asleep after it's gone.
            let _ = w.with_webview(move |v| win::webview::set_seen(&v, look != Look::Hidden));
            win::window::set_cloaked(h, look == Look::Covered);
            win::window::show_now(h.0 as isize, look != Look::Hidden);
            if kind == PageKind::Wall {
                let _ = a.emit_to(label(WALL), events::SEEN, look == Look::Seen);
            }
            if let (PageKind::Tile, Some(ctx)) = (kind, ctx::get()) {
                order_tile(&a, &super::library::get(ctx), &key);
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
        let waiting = || with(|m| m.iter().filter(|(_, c)| c.waits()).map(|(k, _)| k.clone()).collect::<Vec<_>>());
        let list = waiting();
        if list.is_empty() {
            WAITER.store(false, Ordering::SeqCst);
            if waiting().is_empty() || WAITER.swap(true, Ordering::SeqCst) {
                return;
            }
        }
        for site in list {
            let Some(w) = window(&ctx.app, &site) else { continue };
            let kind = with(|m| m.get(&site).map(|c| c.state.kind));
            update(&ctx.app, &site, |c| {
                let slow = now_ms() - c.asked > SLOW.as_millis() as i64;
                if matches!(c.state.kind, PageKind::Music | PageKind::Tile) {
                    // These tell by themselves; this is for pages that can't.
                    if slow && c.state.kind == PageKind::Tile {
                        c.state.ready = true;
                    } else if slow {
                        c.state.error = Some("It's taking very long. Is your connection slow?".into());
                    }
                    return;
                }
                if c.loaded.is_some_and(|t| t.elapsed() > DRAWN_ANYWAY) && c.state.error.is_none() {
                    c.state.ready = true;
                } else if slow && c.loaded.is_none() && c.state.error.is_none() {
                    c.state.error = Some("It's taking very long. Is your connection slow?".into());
                }
            });
            if with(|m| m.get(&site).is_none_or(|c| !c.waits())) {
                settle(&ctx.app);
                continue;
            }
            if !matches!(kind, Some(PageKind::Site | PageKind::Wall)) {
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
                    log::info!("pages: {} drawn", shown_name(&key));
                    settle(&app);
                }
            });
        }
    });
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
    PAGES.lock().as_ref().is_some_and(|m| m.values().any(|p| p.state.open))
}

/// Is this window a page, or something a page opened (a file picker, the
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
pub fn reload(ctx: &AppCtx, key: &str) -> Result<(), String> {
    let Some(w) = window(&ctx.app, key) else { return Ok(()) };
    let Some((dead, url)) = with(|m| m.get(key).map(|c| (c.dead, c.url.clone()))) else { return Ok(()) };
    if dead {
        destroy(&ctx.app, key);
        return Ok(());
    }
    let now = w.url().ok().filter(|u| matches!(u.scheme(), "https" | "http"));
    let Some(to) = now.or_else(|| url.parse().ok()) else { return Ok(()) };
    update(&ctx.app, key, Page::anew);
    settle(&ctx.app);
    start_waiter();
    w.navigate(to).map_err(|e| e.to_string())
}

/// Waits until it's gone, so the same page can be opened again right after.
fn destroy(app: &AppHandle, key: &str) {
    let Some(w) = window(app, key) else { return };
    let _ = w.destroy();
    for _ in 0..50 {
        if window(app, key).is_none() {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Close a tab for good.
pub fn close(ctx: &AppCtx, key: &str) {
    destroy(&ctx.app, key);
    if let Some(mut p) = with(|m| m.remove(key)) {
        p.asleep();
        events::emit_overlay(&ctx.app, events::PAGE_CLOSED, p.state.key);
    }
}

/// In your browser instead.
pub fn outside(ctx: &AppCtx, key: &str) {
    if let Some(u) = address(ctx, key).or_else(|| with(|m| m.get(key).map(|p| p.url.clone()))) {
        win::shell::open_url(&u);
    }
}

/// Sign out everywhere: closes the pages and deletes their profile.
pub fn forget(ctx: &AppCtx) -> Result<(), String> {
    super::accounts::close(&ctx.app);
    for s in list() {
        destroy(&ctx.app, &s.key);
    }
    let dir = profile(&ctx.app)?;
    // WebView2 lets go of its files a moment after its last window closes.
    for _ in 0..20 {
        if !dir.exists() || std::fs::remove_dir_all(&dir).is_ok() {
            log::info!("pages: signed out, profile deleted");
            super::accounts::forget(ctx);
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

/// Runs only while a page is open.
fn start_reaper() {
    if REAPER.swap(true, Ordering::SeqCst) {
        return;
    }
    ctx::spawn("page-sleep", || loop {
        std::thread::sleep(Duration::from_secs(60));
        let Some(ctx) = ctx::get() else { return };
        // (its key, the pages whose sound counts for it)
        let hidden: Vec<(String, Vec<String>)> = with(|m| {
            let tiles: Vec<String> = m.iter().filter(|(_, c)| c.state.kind == PageKind::Tile).map(|(k, _)| k.clone()).collect();
            m.iter()
                .filter(|(_, c)| c.state.open && !c.shown && c.state.kind != PageKind::Tile)
                .map(|(k, c)| (k.clone(), [vec![k.clone()], if c.state.kind == PageKind::Wall { tiles.clone() } else { vec![] }].concat()))
                .collect()
        });
        for (key, heard) in hidden {
            if heard.iter().filter_map(|k| window(&ctx.app, k)).any(|w| audible(&w)) {
                with(|m| {
                    if let Some(c) = m.get_mut(&key) {
                        c.last = Instant::now();
                    }
                });
            } else if with(|m| m.get(&key).is_some_and(|c| !c.shown && c.last.elapsed() > SLEEP_AFTER)) {
                log::info!("pages: {} unused for a while", shown_name(&key));
                let at = address(ctx, &key);
                with(|m| {
                    if let (Some(p), Some(u)) = (m.get_mut(&key), at) {
                        p.url = u;
                    }
                });
                destroy(&ctx.app, &key);
            }
        }
        if !any_open() {
            REAPER.store(false, Ordering::SeqCst);
            // One may have opened in between.
            if !any_open() || REAPER.swap(true, Ordering::SeqCst) {
                return;
            }
        }
    });
}
