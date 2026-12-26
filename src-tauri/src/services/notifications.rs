//! Messages from other apps (WhatsApp, Discord, Teams, Phone Link…).
//!
//! Windows keeps every toast in its notification centre's store. A watcher on
//! that folder wakes this service when something changes; it reads only the
//! new rows (read-only), applies your per-app rules and shows them as Ash's
//! own banners. The inbox lives in memory only and is gone on restart.
//!
//! While you're away (idle, locked, or Ash hidden behind a fullscreen app)
//! messages are collected and shown as one "While you were away" card when
//! you're back.

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::notifications::{
    self as n, apply_rules, away_banner, banner_for, browser_name, classify, identify, local_image_path, meeting_url,
    mode_for, parse_banner_key, parse_toast, AppId, Inbox, NotifApp, NotifItem, NotifKind, NotifStatus, NotifyMode,
    OpenTarget,
};
use ash_core::time;
use ash_core::types::{Banner, BannerKind};
use ash_core::wpn::{Cursor, RawToast, WpnStore};
use parking_lot::Mutex;

use crate::win::watch::FolderWatch;
use crate::ctx::{self, AppCtx};
use crate::{events, services, win};

/// A message counts as "while you were away" after this much time without input.
const AWAY_IDLE_MS: i64 = 2 * 60_000;
/// Toasts older than this when read (sleep, a slow start) skip the banner.
const STALE_MS: i64 = 10 * 60_000;
const INBOX_CAP: usize = 100;
/// A copied code is wiped from the clipboard after this long (if still there).
const CODE_CLIPBOARD_MS: u64 = 90_000;

static LOCKED: AtomicBool = AtomicBool::new(false);

pub enum Cmd {
    /// The store folder changed.
    Wake,
    /// Settings changed (on/off, rules).
    Settings,
}

struct State {
    inbox: Inbox,
    /// Apps that posted something this session (for the settings list).
    seen: Vec<AppId>,
    /// Display names from the shell, by AUMID.
    names: HashMap<String, String>,
    status: NotifStatus,
    /// Inbox thread ids that arrived while you were away.
    away: Vec<i64>,
    /// When you came back (summary waits a moment so it doesn't flash).
    back_since: Option<Instant>,
}

pub struct NotifService {
    tx: Sender<Cmd>,
    state: Mutex<State>,
    unread: AtomicU32,
}

impl NotifService {
    pub fn channel() -> (NotifService, Receiver<Cmd>) {
        let (tx, rx) = mpsc::channel();
        let svc = NotifService {
            tx,
            state: Mutex::new(State {
                inbox: Inbox::new(INBOX_CAP),
                seen: Vec::new(),
                names: HashMap::new(),
                status: NotifStatus { enabled: true, available: false, message: "Starting…".into() },
                away: Vec::new(),
                back_since: None,
            }),
            unread: AtomicU32::new(0),
        };
        (svc, rx)
    }

    pub fn send(&self, cmd: Cmd) {
        let _ = self.tx.send(cmd);
    }
}

pub fn unread(ctx: &AppCtx) -> u32 {
    ctx.notifications.unread.load(Ordering::Relaxed)
}

pub fn set_locked(locked: bool) {
    LOCKED.store(locked, Ordering::Relaxed);
}

/// Back at the PC, or a fullscreen app is gone: there may be a summary to show.
pub fn look(ctx: &AppCtx) {
    ctx.notifications.send(Cmd::Wake);
}

fn is_away(ctx: &AppCtx) -> bool {
    if LOCKED.load(Ordering::Relaxed) || !ctx.overlay.is_visible() {
        return true;
    }
    // Watching something without touching the mouse isn't "away".
    win::window::idle_ms() > AWAY_IDLE_MS && !ctx.live.lock().media.playing
}

fn push_unread(ctx: &AppCtx) {
    let unread = ctx.notifications.state.lock().inbox.unread();
    ctx.notifications.unread.store(unread, Ordering::Relaxed);
    events::emit_overlay(&ctx.app, events::INBOX, unread);
}

fn set_status(ctx: &AppCtx, enabled: bool, available: bool, message: &str) {
    let st = NotifStatus { enabled, available, message: message.to_string() };
    let mut s = ctx.notifications.state.lock();
    if s.status != st {
        if !message.is_empty() {
            log::info!("notifications: {message}");
        }
        s.status = st;
    }
}

// ───────────── the worker ─────────────

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<Cmd>) {
    ctx::spawn("notifications", move || {
        win::shell::init_com();
        let path = win::shell::notification_store();
        let local_appdata = win::shell::local_appdata();
        let mut store: Option<WpnStore> = None;
        let mut watcher: Option<FolderWatch> = None;
        let mut cursor = Cursor::default();
        let mut retry_at = Instant::now();
        loop {
            let enabled = ctx.settings.read().notifications.enabled;
            if !enabled {
                if store.take().is_some() {
                    log::info!("notifications: off");
                }
                watcher = None;
                set_status(&ctx, false, false, "");
            } else if store.is_none() && Instant::now() >= retry_at {
                match WpnStore::open(&path).and_then(|s| s.cursor().map(|c| (s, c))) {
                    Ok((s, c)) => {
                        cursor = c;
                        store = Some(s);
                        if watcher.is_none() {
                            watcher = watch(&path, ctx.notifications.tx.clone());
                        }
                        set_status(&ctx, true, true, "");
                        log::info!("notifications: reading Windows' notification centre from #{}", c.id);
                    }
                    Err(e) => {
                        set_status(&ctx, true, false, &e);
                        retry_at = Instant::now() + Duration::from_secs(300);
                    }
                }
            }
            if let Some(s) = &store {
                match s.since(cursor, 40) {
                    Ok((rows, next)) => {
                        cursor = next;
                        for raw in rows {
                            handle(&ctx, raw, &local_appdata);
                        }
                    }
                    Err(e) => {
                        log::warn!("notifications: read failed ({e}); reopening shortly");
                        store = None;
                        retry_at = Instant::now() + Duration::from_secs(10);
                    }
                }
            }
            flush_away(&ctx);

            let waiting = !ctx.notifications.state.lock().away.is_empty();
            // The watcher is the real trigger; the timeout is a safety net.
            let wait = Duration::from_secs(if !ctx.overlay.is_visible() {
                600 // `look` says when that's over
            } else if waiting {
                if is_away(&ctx) { 5 } else { 2 }
            } else if watcher.is_some() || !enabled {
                600
            } else {
                30
            });
            match rx.recv_timeout(wait) {
                Ok(cmd) => {
                    // Windows writes in bursts; settle, then read once.
                    std::thread::sleep(Duration::from_millis(150));
                    let mut settings = matches!(cmd, Cmd::Settings);
                    while let Ok(c) = rx.try_recv() {
                        settings |= matches!(c, Cmd::Settings);
                    }
                    if settings {
                        retry_at = Instant::now();
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}

fn watch(db: &Path, tx: Sender<Cmd>) -> Option<FolderWatch> {
    let dir = db.parent()?;
    win::watch::folder(dir, win::watch::What::Writes, move |p| {
        let ours = p.is_none_or(|p| {
            p.file_name().and_then(|f| f.to_str()).is_some_and(|f| f.to_ascii_lowercase().starts_with("wpndatabase"))
        });
        if ours {
            let _ = tx.send(Cmd::Wake);
        }
    })
    .map_err(|e| log::warn!("notifications: cannot watch {}: {e}", dir.display()))
    .ok()
}

fn display_name(ctx: &AppCtx, app: &mut AppId) {
    if app.known || app.site.is_some() || app.aumid.is_empty() {
        return;
    }
    let cached = ctx.notifications.state.lock().names.get(&app.aumid).cloned();
    let name = cached.unwrap_or_else(|| {
        let name = win::shell::app_display_name(&app.aumid).unwrap_or_else(|| app.name.clone());
        ctx.notifications.state.lock().names.insert(app.aumid.clone(), name.clone());
        name
    });
    app.name = name;
}

fn note_seen(ctx: &AppCtx, app: &AppId) {
    let mut s = ctx.notifications.state.lock();
    if let Some(i) = s.seen.iter().position(|a| a.key == app.key) {
        s.seen.remove(i);
    }
    s.seen.insert(0, app.clone());
    s.seen.truncate(60);
}

fn avatar(src: &str, app: &AppId, local_appdata: &str) -> Option<String> {
    let path = local_image_path(src, &app.aumid, local_appdata)?;
    let meta = std::fs::metadata(&path).ok()?;
    if meta.len() > 4 * 1024 * 1024 {
        return None;
    }
    let bytes = std::fs::read(&path).ok()?;
    let img = ash_core::imaging::decode(&bytes)?;
    ash_core::imaging::thumbnail_data_url(&img, 72)
}

fn handle(ctx: &AppCtx, raw: RawToast, local_appdata: &str) {
    let settings = ctx.settings.read().notifications.clone();
    let mut app = identify(&raw.aumid, None);
    let browser = browser_name(&raw.aumid).is_some();
    // An app you haven't turned on isn't even read — just listed in Settings.
    if !browser && mode_for(&settings, &app) == NotifyMode::Off {
        display_name(ctx, &mut app);
        note_seen(ctx, &app);
        return;
    }
    let Some(toast) = parse_toast(&raw.payload) else { return };
    if browser {
        app = identify(&raw.aumid, toast.attribution.as_deref());
    }
    display_name(ctx, &mut app);
    note_seen(ctx, &app);
    let mode = mode_for(&settings, &app);
    let Some(c) = classify(&app, &toast).and_then(|c| apply_rules(c, mode, &settings)) else { return };
    let av = toast.images.first().and_then(|src| avatar(src, &app, local_appdata));
    let now = time::now_ms();
    let stale = now - raw.arrived_at > STALE_MS;
    let item = ctx.notifications.state.lock().inbox.add(&app, c, av, raw.arrived_at.min(now), toast.reply(&raw.aumid));
    log::debug!("notification #{} from {} ({:?})", raw.id, app.name, item.kind);
    push_unread(ctx);

    let away = settings.away_summary && (stale || is_away(ctx));
    if away {
        let mut s = ctx.notifications.state.lock();
        if !s.away.contains(&item.id) {
            s.away.push(item.id);
        }
        s.back_since = None;
        return;
    }
    if stale || (item.kind == NotifKind::Code && now - item.at > n::CODE_FRESH_MS) {
        return;
    }
    services::banner(ctx, banner_for(&item));
}

/// Back at the computer: one summary card (or the single thing that arrived).
fn flush_away(ctx: &AppCtx) {
    if ctx.notifications.state.lock().away.is_empty() {
        return;
    }
    if is_away(ctx) {
        ctx.notifications.state.lock().back_since = None;
        return;
    }
    let items: Vec<NotifItem> = {
        let mut s = ctx.notifications.state.lock();
        let since = *s.back_since.get_or_insert_with(Instant::now);
        if since.elapsed() < Duration::from_millis(1500) {
            return;
        }
        s.back_since = None;
        let ids = std::mem::take(&mut s.away);
        ids.iter().filter_map(|id| s.inbox.get(*id).cloned()).collect()
    };
    let now = time::now_ms();
    match items.as_slice() {
        [] => {}
        [one] => {
            let fresh_code = one.kind != NotifKind::Code || now - one.at <= n::CODE_FRESH_MS;
            if fresh_code && one.kind != NotifKind::Call {
                services::banner(ctx, banner_for(one));
            } else if let Some(b) = away_banner(&items) {
                services::banner(ctx, b);
            }
        }
        _ => {
            if let Some(b) = away_banner(&items) {
                services::banner(ctx, b);
            }
        }
    }
}

// ───────────── commands ─────────────

pub fn list(ctx: &AppCtx) -> Vec<NotifItem> {
    ctx.notifications.state.lock().inbox.list()
}

pub fn mark_read(ctx: &AppCtx) {
    ctx.notifications.state.lock().inbox.mark_read();
    push_unread(ctx);
}

pub fn remove(ctx: &AppCtx, id: i64) {
    ctx.notifications.state.lock().inbox.remove(id);
    push_unread(ctx);
}

pub fn clear(ctx: &AppCtx) {
    {
        let mut s = ctx.notifications.state.lock();
        s.inbox.clear();
        s.away.clear();
    }
    push_unread(ctx);
}

pub fn status(ctx: &AppCtx) -> NotifStatus {
    ctx.notifications.state.lock().status.clone()
}

/// Apps for Settings → Messages: known apps, apps seen this session and apps
/// that currently have notifications in Windows' notification centre.
pub fn apps(ctx: &AppCtx) -> Vec<NotifApp> {
    let settings = ctx.settings.read().notifications.clone();
    let mut seen = ctx.notifications.state.lock().seen.clone();
    if let Ok(store) = WpnStore::open(&win::shell::notification_store()) {
        win::shell::init_com();
        for aumid in store.recent_apps(40) {
            if browser_name(&aumid).is_some() || seen.iter().any(|a| a.aumid == aumid) {
                continue;
            }
            let mut app = identify(&aumid, None);
            display_name(ctx, &mut app);
            seen.push(app);
        }
    }
    n::app_list(&settings, &seen)
}

/// Wipe a copied code from the clipboard later, unless something else was copied.
fn schedule_clipboard_wipe(seq: u32) {
    ctx::spawn("code-wipe", move || {
        std::thread::sleep(Duration::from_millis(CODE_CLIPBOARD_MS));
        win::clipboard::clear_if_unchanged(win::msgloop::hwnd(), seq);
    });
}

fn open_target(target: &OpenTarget) -> bool {
    match target {
        OpenTarget::App(aumid) => win::shell::open_app(aumid),
        OpenTarget::Site(url) => win::shell::open_url(url),
        OpenTarget::None => false,
    }
}

/// Copy a thread's code (privately) or its text. Returns what was copied.
pub fn copy(ctx: &AppCtx, id: i64) -> Option<String> {
    let item = ctx.notifications.state.lock().inbox.get(id).cloned()?;
    if let Some(code) = &item.code {
        let owner = win::msgloop::hwnd();
        if win::clipboard::write_text_private(owner, code) {
            schedule_clipboard_wipe(win::clipboard::sequence());
            return Some(code.clone());
        }
        return None;
    }
    let text = item.lines.join("\n");
    (!text.is_empty() && services::clipboard::write_text(ctx, &text)).then_some(text)
}

/// Longest reply a toast's box takes.
const REPLY_MAX: usize = 2000;

/// Answer a conversation through its app's own notification.
pub fn reply(ctx: &AppCtx, id: i64, text: &str) -> Result<(), String> {
    let text = text.trim();
    if text.is_empty() {
        return Err("Nothing to send".into());
    }
    if text.chars().count() > REPLY_MAX {
        return Err("That's too long for a quick reply".into());
    }
    let item = ctx.notifications.state.lock().inbox.get(id).cloned().ok_or("That message is gone")?;
    let to = item.reply_to.ok_or("This chat can't be answered from its notification")?;
    win::reply::send(&to, text)?;
    log::info!("notifications: replied through {}", item.app_name);
    ctx.notifications.state.lock().inbox.read_one(id);
    push_unread(ctx);
    Ok(())
}

pub fn open(ctx: &AppCtx, id: i64) -> bool {
    let target = {
        let mut s = ctx.notifications.state.lock();
        let t = s.inbox.get(id).map(|i| i.target.clone());
        s.inbox.mark_read();
        t
    };
    push_unread(ctx);
    target.is_some_and(|t| open_target(&t))
}

pub fn join(ctx: &AppCtx, id: i64) -> bool {
    let url = ctx.notifications.state.lock().inbox.get(id).and_then(|i| i.join_url.clone());
    // Re-check: only meeting links on known hosts are ever opened.
    match url.as_deref().and_then(meeting_url) {
        Some(u) => win::shell::open_url(&u),
        None => open(ctx, id),
    }
}

/// A button (or the banner itself) was clicked.
pub fn banner_action(ctx: &AppCtx, key: &str, action: &str) -> Result<(), String> {
    if let Some(id) = key.strip_prefix("ashley:") {
        let decision = match action {
            "send" => ash_core::ashley::Decision::Send,
            "cancel" => ash_core::ashley::Decision::Cancel,
            _ => ash_core::ashley::Decision::Unseen,
        };
        services::ashley::decide(ctx, id, decision);
        return Ok(());
    }
    if key == "away" {
        mark_read(ctx);
        return Ok(());
    }
    let Some((_, id)) = parse_banner_key(key) else { return Err(format!("unknown banner {key}")) };
    match action {
        "open" => {
            open(ctx, id);
        }
        "join" => {
            join(ctx, id);
        }
        "copy" => {
            if let Some(copied) = copy(ctx, id) {
                let is_code = key.starts_with("code:");
                let title = if is_code { "Code copied".to_string() } else { "Copied".to_string() };
                let mut b = Banner::new(if is_code { BannerKind::Code } else { BannerKind::Clipboard }, key, title)
                    .duration(1600);
                if is_code {
                    b = b.subtitle(format!("{copied} · clears in a minute or so"));
                }
                services::banner(ctx, b);
            }
        }
        "dismiss" => mark_read(ctx),
        other => return Err(format!("unknown action {other}")),
    }
    Ok(())
}

/// Settings changed: forget threads from apps that were switched off.
pub fn apply_settings(ctx: &AppCtx, old: &ash_core::Settings, new: &ash_core::Settings) {
    if old.notifications == new.notifications {
        return;
    }
    {
        let mut s = ctx.notifications.state.lock();
        for r in &new.notifications.rules {
            s.inbox.restrict(&r.app, r.mode);
        }
        if !new.notifications.enabled {
            s.inbox.clear();
            s.away.clear();
        }
    }
    push_unread(ctx);
    ctx.notifications.send(Cmd::Settings);
}

/// Recent messages for Ashley ("what did I miss?"), if you allowed it.
pub fn for_ashley(ctx: &AppCtx) -> Result<serde_json::Value, String> {
    if !ctx.settings.read().notifications.share_with_ashley {
        return Err("Ash keeps messages private; allow it in Ash → Settings → Messages".into());
    }
    let items = list(ctx);
    let out: Vec<serde_json::Value> = items
        .iter()
        .take(20)
        .map(|i| {
            serde_json::json!({
                "app": i.app_name,
                "kind": i.kind,
                "from": i.sender,
                "group": i.group,
                "lines": i.lines,
                "count": i.count,
                "at": i.at,
                "unread": i.unread,
            })
        })
        .collect();
    Ok(serde_json::Value::Array(out))
}
