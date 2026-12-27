//! Any installed app inside Ash: it starts as usual, and its window is then
//! laid on the open card instead of standing on the desktop. Closing the card
//! hides it, still running; every app is a tab.
//!
//! A hidden window that nobody shows again would be lost, so what Ash holds
//! is also written to a file, and given back when Ash ends or, after a crash,
//! when it starts again.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::imaging::data_url;
use ash_core::library::{HostedApp, InstalledApp, OpenWindow};
use ash_core::types::Rect;
use parking_lot::Mutex;

use crate::ctx::{self, AppCtx};
use crate::win::host::{self, Kept};
use crate::{events, overlay, win};

struct Tab {
    state: HostedApp,
    /// Its id in the apps folder (empty: a window brought from the desktop).
    app: String,
    held: Option<Kept>,
    shown: bool,
    /// Since when it's shown or hidden.
    since: Instant,
    /// Where it belongs on the screen.
    at: [i32; 4],
    /// How often in a row it wasn't where it belongs.
    strayed: u8,
    born: Instant,
    /// Windows that were already open when it started.
    before: HashSet<isize>,
}

static TABS: Mutex<Vec<Tab>> = Mutex::new(Vec::new());
static NEXT: AtomicU32 = AtomicU32::new(1);
/// As in `chats.rs`: a late "put away" must not hide what came since.
static SHOWS: AtomicU32 = AtomicU32::new(0);
static WATCHING: AtomicBool = AtomicBool::new(false);
static ICONS: Mutex<Option<HashMap<String, Option<String>>>> = Mutex::new(None);

/// A splash screen's end isn't the app's.
const SPLASH: Duration = Duration::from_secs(20);

fn edit<R>(id: u32, f: impl FnOnce(&mut Tab) -> R) -> Option<R> {
    TABS.lock().iter_mut().find(|t| t.state.id == id).map(f)
}

pub fn list() -> Vec<HostedApp> {
    TABS.lock().iter().map(|t| t.state.clone()).collect()
}

fn tell(ctx: &AppCtx) {
    events::emit_overlay(&ctx.app, events::HOSTED, list());
}

/// Write down what is held, for the next Ash if this one crashes.
fn note(ctx: &AppCtx) {
    let held: Vec<Kept> = TABS.lock().iter().filter_map(|t| t.held.clone()).collect();
    let done = if held.is_empty() {
        std::fs::remove_file(&ctx.paths.hosted).or(Ok(()))
    } else {
        serde_json::to_vec(&held).map_err(std::io::Error::other).and_then(|b| std::fs::write(&ctx.paths.hosted, b))
    };
    if let Err(e) = done {
        log::warn!("apps inside: couldn't note them: {e}");
    }
}

/// Ash starts: windows an earlier one never gave back.
pub fn start(ctx: &AppCtx) {
    let Ok(text) = std::fs::read(&ctx.paths.hosted) else { return };
    for k in serde_json::from_slice::<Vec<Kept>>(&text).unwrap_or_default() {
        log::info!("apps inside: giving back a window left over");
        host::give_back(&k);
    }
    let _ = std::fs::remove_file(&ctx.paths.hosted);
}

/// Ash ends: everything goes back to the desktop.
pub fn stop(ctx: &AppCtx) {
    let held: Vec<Kept> = TABS.lock().drain(..).filter_map(|t| t.held).collect();
    for k in &held {
        host::give_back(k);
    }
    let _ = std::fs::remove_file(&ctx.paths.hosted);
}

// ───────────── choosing ─────────────

pub fn installed() -> Vec<InstalledApp> {
    let mut seen = HashSet::new();
    let mut all: Vec<InstalledApp> = host::installed()
        .into_iter()
        .filter(|(id, name)| {
            let (i, n) = (id.to_lowercase(), name.to_lowercase());
            let page = i.starts_with("http") || [".url", ".chm", ".txt", ".html", ".pdf"].iter().any(|x| i.ends_with(x));
            !page && !n.contains("uninstall") && !i.contains("dev.zainshaikh.ash") && n != "ash" && seen.insert(n)
        })
        .map(|(id, name)| InstalledApp { id, name })
        .collect();
    all.sort_by_key(|a| a.name.to_lowercase());
    all
}

fn png(bytes: Option<Vec<u8>>) -> Option<String> {
    bytes.map(|b| data_url("image/png", &b))
}

pub fn icon(id: &str) -> Option<String> {
    if let Some(i) = ICONS.lock().get_or_insert_with(HashMap::new).get(id) {
        return i.clone();
    }
    let i = png(host::app_icon(id));
    ICONS.lock().get_or_insert_with(HashMap::new).insert(id.to_string(), i.clone());
    i
}

/// Windows on the desktop that could come in.
pub fn open_windows() -> Vec<OpenWindow> {
    host::windows()
        .into_iter()
        .filter_map(|h| {
            let (_, path) = win::foreground::program(h)?;
            let title = win::foreground::window_title(h);
            (!title.is_empty()).then(|| OpenWindow { id: h as i64, title, app: win::foreground::display_name(&path), icon: png(win::icons::file_icon_png(&path)) })
        })
        .collect()
}

// ───────────── starting ─────────────

/// What a new window has to look like to be the app that was started.
struct Wanted {
    id: String,
    name: String,
    exe: Option<String>,
}

impl Wanted {
    fn is(&self, h: isize) -> bool {
        let Some((_, path)) = win::foreground::program(h) else { return false };
        let exe = win::foreground::file_name(&path);
        if self.exe.as_ref().is_some_and(|e| e.eq_ignore_ascii_case(&exe)) {
            return true;
        }
        if host::window_app_id(h).is_some_and(|a| a.eq_ignore_ascii_case(&self.id)) {
            return true;
        }
        // Store apps: "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App" runs from
        // a folder that begins with the same name.
        if let Some((family, _)) = self.id.split_once('!') {
            let package = family.split('_').next().unwrap_or(family).to_lowercase();
            return package.len() > 3 && path.to_lowercase().contains(&package);
        }
        // Launchers start another program: its name or title tells.
        let name = self.name.to_lowercase();
        name.len() > 2 && (win::foreground::display_name(&path).to_lowercase() == name || win::foreground::window_title(h).to_lowercase().contains(&name))
    }
}

/// An app is on its way: its window may take the keyboard for a moment.
pub fn starting() -> bool {
    TABS.lock().iter().any(|t| t.state.starting && t.born.elapsed() < Duration::from_secs(30))
}

/// An app in Ash is on the card right now.
pub fn showing() -> bool {
    TABS.lock().iter().any(|t| t.shown || t.held.as_ref().is_some_and(|k| k.hwnd == win::foreground::glance().0))
}

fn held(h: isize) -> bool {
    TABS.lock().iter().any(|t| t.held.as_ref().is_some_and(|k| k.hwnd == h))
}

fn new_tab(app: &str, name: &str, icon: Option<String>, before: HashSet<isize>) -> u32 {
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let now = Instant::now();
    TABS.lock().push(Tab {
        state: HostedApp { id, name: name.into(), title: name.into(), icon, starting: true, tight: false },
        app: app.into(),
        held: None,
        shown: false,
        since: now,
        at: [0; 4],
        strayed: 0,
        born: now,
        before,
    });
    id
}

fn drop_tab(ctx: &AppCtx, id: u32) {
    TABS.lock().retain(|t| t.state.id != id);
    note(ctx);
    tell(ctx);
}

/// Start an app inside Ash (or go to it, if it's already here). Returns at
/// once; the tab says when its window has come.
pub fn launch(ctx: &Arc<AppCtx>, app: &str, name: &str) -> Result<u32, String> {
    if let Some(t) = TABS.lock().iter().find(|t| t.app == app) {
        return Ok(t.state.id);
    }
    let before: HashSet<isize> = host::windows().into_iter().collect();
    let id = new_tab(app, name, icon(app), before);
    tell(ctx);
    if !win::shell::open_app(app) {
        drop_tab(ctx, id);
        return Err(format!("{name} couldn't be started."));
    }
    log::info!("apps inside: starting {name}");
    super::library::opened_app(ctx, app);
    seek(ctx.clone(), id, Duration::from_secs(25));
    Ok(id)
}

/// Wait for its window, then take it in.
fn seek(ctx: Arc<AppCtx>, id: u32, patience: Duration) {
    ctx::spawn("app-start", move || {
        let Some((app, name, before)) = edit(id, |t| (t.app.clone(), t.state.name.clone(), t.before.clone())) else { return };
        let exe = host::app_program(&app).map(|p| win::foreground::file_name(&p));
        let wanted = Wanted { id: app, name: name.clone(), exe };
        let began = Instant::now();
        while began.elapsed() < patience {
            std::thread::sleep(Duration::from_millis(40));
            if edit(id, |_| ()).is_none() {
                return; // closed meanwhile
            }
            let new: Vec<isize> = host::windows().into_iter().filter(|h| !before.contains(h) && !held(*h)).collect();
            let mut found = new.iter().copied().find(|h| wanted.is(*h));
            if found.is_none() && began.elapsed() > Duration::from_millis(1800) {
                // It was running already and came to the front.
                let fg = win::window::foreground();
                found = Some(fg).filter(|h| host::is_app(*h) && !held(*h) && wanted.is(*h));
            }
            if found.is_none() && began.elapsed() > Duration::from_secs(5) {
                // Nothing by that name, but something did open.
                found = new.first().copied();
            }
            if let Some(h) = found {
                match hold(&ctx, id, h) {
                    Ok(()) => log::info!("apps inside: {name} is in after {} ms", began.elapsed().as_millis()),
                    Err(e) => fail(&ctx, id, &name, &e),
                }
                return;
            }
        }
        fail(&ctx, id, &name, "It didn't open a window that Ash can hold.");
    });
}

fn fail(ctx: &AppCtx, id: u32, name: &str, why: &str) {
    log::info!("apps inside: {name}: {why}");
    drop_tab(ctx, id);
    let b = ash_core::types::Banner::new(ash_core::types::BannerKind::Nudge, "hosted", format!("{name} can't be in here")).subtitle(why).duration(6000);
    super::banner(ctx, b);
}

fn hold(ctx: &AppCtx, id: u32, h: isize) -> Result<(), String> {
    let had_keys = win::window::foreground() == h;
    let kept = host::take(h)?;
    let title = win::foreground::window_title(h);
    let still = edit(id, |t| {
        t.held = Some(kept.clone());
        t.state.starting = false;
        t.since = Instant::now();
        if !title.is_empty() {
            t.state.title = title;
        }
    });
    if still.is_none() {
        host::give_back(&kept);
        return Ok(());
    }
    note(ctx);
    // Hiding it handed the keyboard to whatever was behind.
    if had_keys && ctx.overlay.is_expanded() {
        overlay::take_focus(ctx);
    }
    tell(ctx);
    watch();
    Ok(())
}

/// Bring a window in from the desktop.
pub fn bring(ctx: &AppCtx, h: isize) -> Result<u32, String> {
    if !host::is_app(h) || held(h) {
        return Err("That window is gone.".into());
    }
    let (_, path) = win::foreground::program(h).ok_or("That window is gone.")?;
    let before = host::windows().into_iter().collect();
    let id = new_tab("", &win::foreground::display_name(&path), png(win::icons::file_icon_png(&path)), before);
    hold(ctx, id, h).inspect_err(|_| drop_tab(ctx, id))?;
    Ok(id)
}

// ───────────── on the card ─────────────

/// Lay an app on the card. `rect` is in the overlay's logical pixels.
pub fn show(ctx: &AppCtx, id: u32, rect: Rect, focus: bool) -> Result<(), String> {
    if !ctx.overlay.is_expanded() {
        return Ok(());
    }
    let turn = SHOWS.fetch_add(1, Ordering::SeqCst) + 1;
    let g = ctx.overlay.geometry();
    let px = |v: f64| (v * g.scale).round() as i32;
    let at = [g.x + px(rect.x), g.y + px(rect.y), px(rect.w).max(1), px(rect.h).max(1)];
    let (mut show, mut hide) = (None, vec![]);
    for t in TABS.lock().iter_mut() {
        let Some(k) = &t.held else { continue };
        if t.state.id == id {
            show = Some(k.hwnd);
            t.at = at;
            t.strayed = 0;
            t.state.tight = false;
        } else if t.shown {
            hide.push(k.hwnd);
        }
        if t.shown != (t.state.id == id) {
            t.shown = !t.shown;
            t.since = Instant::now();
        }
    }
    let Some(h) = show else { return Ok(()) };
    host::lay(h, at, ctx.overlay.hwnd());
    hide.into_iter().for_each(host::hide);
    if focus {
        for _ in 0..20 {
            if host::is_visible(h) {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        if SHOWS.load(Ordering::SeqCst) == turn && ctx.overlay.is_expanded() {
            let got = win::window::hand_over(h);
            log::debug!("apps inside: laid at {at:?}, seen: {}, keyboard: {got}", host::is_visible(h));
        }
    }
    // The card closed while this was on its way.
    if !ctx.overlay.is_expanded() {
        hide_all(ctx);
    }
    watch();
    Ok(())
}

/// The card shows something else: it gets the keyboard back first.
pub fn put_away(ctx: &AppCtx) {
    let shows = SHOWS.load(Ordering::SeqCst);
    log::debug!("apps inside: put away");
    if ctx.overlay.is_expanded() && owns(win::window::foreground()) {
        overlay::take_focus(ctx);
    }
    if SHOWS.load(Ordering::SeqCst) == shows {
        hide_all(ctx);
    }
}

pub fn hide_all(_ctx: &AppCtx) {
    let mut gone = vec![];
    for t in TABS.lock().iter_mut().filter(|t| t.shown) {
        t.shown = false;
        t.since = Instant::now();
        gone.extend(t.held.as_ref().map(|k| k.hwnd));
    }
    gone.into_iter().for_each(host::hide);
}

pub fn any() -> bool {
    !TABS.lock().is_empty()
}

/// Is this an app inside Ash, or something it opened (a dialog, a menu)?
pub fn owns(h: isize) -> bool {
    if h == 0 {
        return false;
    }
    let held: Vec<(isize, u32)> = TABS.lock().iter().filter(|t| t.shown).filter_map(|t| t.held.as_ref().map(|k| (k.hwnd, k.pid))).collect();
    if held.is_empty() {
        return false;
    }
    let pid = win::foreground::pid_of(win::window::hwnd(h));
    let shell = win::foreground::is_shell_class(&win::foreground::class_name(win::window::hwnd(h)));
    held.iter().any(|(k, p)| win::window::owner_chain_has(h, *k) || (*p == pid && !shell && !host::is_app(h)))
}

/// To the desktop, as it was.
pub fn release(ctx: &AppCtx, id: u32) {
    let Some(k) = edit(id, |t| t.held.take()) else { return };
    if let Some(k) = k {
        host::give_back(&k);
        win::window::set_foreground(k.hwnd);
    }
    drop_tab(ctx, id);
}

/// Close it, as its own X does. If it asks something first, its tab stays.
pub fn close(ctx: &AppCtx, id: u32) {
    match edit(id, |t| t.held.as_ref().map(|k| k.hwnd)) {
        Some(Some(h)) => host::close(h),
        Some(None) => drop_tab(ctx, id),
        None => {}
    }
}

/// An app on the card opened another window of its own: it comes in as well.
pub fn on_foreground(ctx: &Arc<AppCtx>, h: isize) {
    if TABS.lock().is_empty() {
        return;
    }
    if ctx.overlay.is_expanded() && !held(h) && host::is_app(h) && !starting() {
        let pid = win::foreground::pid_of(win::window::hwnd(h));
        let from = TABS.lock().iter().find(|t| t.shown && t.held.as_ref().is_some_and(|k| k.pid == pid) && !t.before.contains(&h)).map(|t| (t.state.name.clone(), t.state.icon.clone(), t.before.clone()));
        let host_of_many = win::foreground::process_path(pid).is_some_and(|p| p.ends_with("ApplicationFrameHost.exe"));
        if let Some((name, icon, before)) = from.filter(|_| !host_of_many) {
            let ctx = ctx.clone();
            ctx::spawn("app-window", move || {
                let id = new_tab("", &name, icon, before);
                if hold(&ctx, id, h).is_err() {
                    drop_tab(&ctx, id);
                }
            });
            return;
        }
    }
    overlay::focus_moved(ctx);
}

/// Runs only while an app is inside: notices when one closes, moves itself,
/// changes its title or shows itself again.
fn watch() {
    if WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    ctx::spawn("app-watch", || {
        let mut slow = Instant::now();
        loop {
            let Some(ctx) = ctx::get() else { return };
            let shown = TABS.lock().iter().any(|t| t.shown);
            std::thread::sleep(Duration::from_millis(if shown { 150 } else { 1000 }));
            let look_titles = slow.elapsed() > Duration::from_millis(900);
            if look_titles {
                slow = Instant::now();
            }
            check(ctx, look_titles);
            if TABS.lock().is_empty() {
                WATCHING.store(false, Ordering::SeqCst);
                if TABS.lock().is_empty() || WATCHING.swap(true, Ordering::SeqCst) {
                    return;
                }
            }
        }
    });
}

fn check(ctx: &Arc<AppCtx>, titles: bool) {
    let ash = ctx.overlay.hwnd();
    let (mut gone, mut again, mut left, mut changed) = (vec![], vec![], vec![], false);
    for t in TABS.lock().iter_mut() {
        let Some(k) = &t.held else { continue };
        let h = k.hwnd;
        if !host::exists(h) {
            if t.born.elapsed() < SPLASH && !t.app.is_empty() {
                t.held = None;
                t.shown = false;
                t.state.starting = true;
                again.push(t.state.id);
            } else {
                gone.push(t.state.id);
            }
            continue;
        }
        if titles {
            let title = win::foreground::window_title(h);
            if !title.is_empty() && title != t.state.title {
                t.state.title = title;
                changed = true;
            }
        }
        if !t.shown {
            // It came out by itself (started again, a click on its notification).
            if t.since.elapsed() > Duration::from_millis(1500) && host::is_visible(h) {
                left.push(t.state.id);
            }
            continue;
        }
        if t.since.elapsed() < Duration::from_millis(250) || win::window::left_button_down() {
            continue;
        }
        let Some(r) = host::seen_rect(h) else { continue };
        let near = |a: i32, b: i32| (a - b).abs() <= 3;
        let sized = near(r[2], t.at[2]) && near(r[3], t.at[3]);
        if host::is_plain(h) && host::is_visible(h) && near(r[0], t.at[0]) && near(r[1], t.at[1]) && (sized || t.state.tight) {
            t.strayed = 0;
        } else if t.strayed < 8 {
            t.strayed += 1;
            host::lay(h, t.at, ash);
        } else if !t.state.tight && (r[2] > t.at[2] + 3 || r[3] > t.at[3] + 3) {
            log::info!("apps inside: {} doesn't get smaller than {}x{}", t.state.name, r[2], r[3]);
            t.state.tight = true;
            t.strayed = 0;
            changed = true;
        }
    }
    for id in left {
        log::info!("apps inside: one went back to the desktop by itself");
        release(ctx, id);
    }
    for id in again.iter().copied() {
        seek(ctx.clone(), id, Duration::from_secs(10));
    }
    if !gone.is_empty() {
        TABS.lock().retain(|t| !gone.contains(&t.state.id));
        if ctx.overlay.is_expanded() && !gone.is_empty() {
            overlay::refocus(ctx.clone());
        }
    }
    if changed || !gone.is_empty() || !again.is_empty() {
        note(ctx);
        tell(ctx);
    }
}
