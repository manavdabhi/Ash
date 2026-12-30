//! Tauri commands: the UI → Rust API. Kept thin; real work lives in services.
//!
//! Commands are `async` so they run off the main thread and never stall the
//! UI's event loop (Windows also requires async for window-creating commands).

use std::sync::Arc;

use ash_core::claude::{ClaudeState, PermissionChoice};
use ash_core::db::ClearScope;
use ash_core::files::{DefaultState, FileInfo, OtherApp, PlainSheet, RecentFile};
use ash_core::library::{HostedApp, InstalledApp, Library, OpenWindow, WallLayout};
use ash_core::lyrics::{Lyrics, LyricsHit};
use ash_core::notifications::{NotifApp, NotifItem, NotifStatus};
use ash_core::queue::LoopMode;
use ash_core::sites::{Accounts, PageState, Shield};
use ash_core::types::{
    ActivityStats, AskStatus, AskTurn, ClipItem, MediaAction, NewReminder, Note, PhoneShare, Rect, Reminder, ShelfItem, Snapshot,
    VolumeState,
};
use ash_core::Settings;
use serde::Serialize;
use tauri::AppHandle;

use crate::ctx::{self, AppCtx};
use crate::services::{activity, clipboard, files, notifications, reminders, shelf, system};
use crate::{events, hotkey, overlay, services, settings_window, tray};

type Res<T> = Result<T, String>;

fn ctx() -> Res<&'static Arc<AppCtx>> {
    ctx::get().ok_or_else(|| "Ash is still starting".to_string())
}

#[tauri::command]
pub async fn get_snapshot() -> Res<Snapshot> {
    Ok(ctx()?.snapshot())
}

/// The pill's interactive area (and the wider drag-catch area) in logical px.
#[tauri::command]
pub fn set_hit_rect(rect: Rect, catch: Option<Rect>, ghost: Option<bool>) -> Res<()> {
    let c = ctx()?;
    log::debug!("island {:.0}x{:.0}{}", rect.w, rect.h, if ghost == Some(true) { " tucked" } else { "" });
    c.overlay.set_ghost(ghost.unwrap_or(false));
    c.overlay.set_hit(rect);
    if let Some(r) = catch {
        c.overlay.set_catch(r);
    }
    Ok(())
}

/// Tucked away with nothing to show: let the UI sleep. `false` = not now.
#[tauri::command]
pub async fn doze(color: [u8; 3]) -> Res<bool> {
    Ok(crate::rest::doze(ctx()?, color))
}

#[tauri::command]
pub async fn set_expanded(expanded: bool) -> Res<()> {
    overlay::set_expanded(ctx()?, expanded);
    Ok(())
}

/// A drag started inside Ash (so our own drop target ignores it).
#[tauri::command]
pub fn set_internal_drag(active: bool) -> Res<()> {
    ctx()?.overlay.set_internal_drag(active);
    Ok(())
}

#[tauri::command]
pub async fn open_settings(app: AppHandle) -> Res<()> {
    settings_window::open(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn media_control(action: MediaAction) -> Res<()> {
    ctx()?.media.action(action);
    Ok(())
}

#[tauri::command]
pub async fn activity_stats() -> Res<ActivityStats> {
    Ok(activity::stats(ctx()?))
}

#[tauri::command]
pub async fn app_icon(app_id: i64) -> Res<Option<String>> {
    Ok(activity::icon(ctx()?, app_id))
}

#[tauri::command]
pub async fn set_tracking_paused(paused: bool) -> Res<()> {
    let c = ctx()?;
    activity::set_paused(c, paused);
    tray::sync_pause(&c.app, paused);
    Ok(())
}

#[tauri::command]
pub async fn clipboard_list() -> Res<Vec<ClipItem>> {
    Ok(clipboard::list(ctx()?))
}

#[tauri::command]
pub async fn clipboard_copy(id: i64) -> Res<bool> {
    Ok(clipboard::copy(ctx()?, id))
}

#[tauri::command]
pub async fn clipboard_pin(id: i64, pinned: bool) -> Res<()> {
    clipboard::pin(ctx()?, id, pinned);
    Ok(())
}

#[tauri::command]
pub async fn clipboard_delete(id: i64) -> Res<()> {
    clipboard::delete(ctx()?, id);
    Ok(())
}

#[tauri::command]
pub async fn clipboard_clear() -> Res<()> {
    clipboard::clear(ctx()?);
    Ok(())
}

#[tauri::command]
pub async fn shelf_list() -> Res<Vec<ShelfItem>> {
    Ok(shelf::list(ctx()?))
}

#[tauri::command]
pub async fn shelf_remove(id: i64) -> Res<()> {
    shelf::remove(ctx()?, id);
    Ok(())
}

#[tauri::command]
pub async fn shelf_clear() -> Res<()> {
    shelf::clear(ctx()?);
    Ok(())
}

#[tauri::command]
pub async fn shelf_copy(id: i64) -> Res<bool> {
    Ok(shelf::copy(ctx()?, id))
}

#[tauri::command]
pub async fn shelf_reveal(id: i64) -> Res<()> {
    shelf::reveal(ctx()?, id);
    Ok(())
}

#[tauri::command]
pub async fn temperatures() -> Res<crate::win::thermals::Temperatures> {
    tauri::async_runtime::spawn_blocking(crate::win::thermals::temperatures).await.map_err(|e| e.to_string())
}

/// Stream CPU/RAM while the System card is visible.
#[tauri::command]
pub async fn system_live(on: bool) -> Res<()> {
    system::set_live(ctx()?, on);
    Ok(())
}

// ───────────── Claude ─────────────

/// Add Ash's hooks to Claude Code's settings.
#[tauri::command]
pub async fn claude_connect() -> Res<ClaudeState> {
    services::claude::connect(ctx()?)
}

#[tauri::command]
pub async fn claude_disconnect() -> Res<ClaudeState> {
    services::claude::disconnect(ctx()?)
}

/// Answer a permission prompt. `false`: it was already answered elsewhere.
#[tauri::command]
pub async fn claude_decide(id: u32, choice: PermissionChoice) -> Res<bool> {
    Ok(services::claude::decide(ctx()?, id, choice))
}

/// Your answer to a question from an AI desktop app.
#[tauri::command]
pub async fn app_decide(id: u32, choice: PermissionChoice) -> Res<()> {
    ctx()?.apps.send(services::apps::Msg::Decide { id, choice });
    Ok(())
}

/// Show the app that's asking.
#[tauri::command]
pub async fn app_open(id: u32) -> Res<()> {
    ctx()?.apps.send(services::apps::Msg::Open { id });
    Ok(())
}

#[tauri::command]
pub async fn claude_forget(id: String) -> Res<()> {
    services::claude::forget(ctx()?, &id);
    Ok(())
}

#[tauri::command]
pub async fn ask(id: u32, prompt: String, history: Vec<AskTurn>) -> Res<()> {
    services::ask::ask(ctx()?, id, prompt, history)
}

#[tauri::command]
pub async fn ask_warm() -> Res<()> {
    services::ask::warm(ctx()?);
    Ok(())
}

#[tauri::command]
pub async fn ask_status() -> Res<AskStatus> {
    Ok(services::ask::status(ctx()?))
}

#[tauri::command]
pub async fn ask_pull() -> Res<()> {
    services::ask::pull(ctx()?);
    Ok(())
}

// ───────────── Bluetooth ─────────────

#[tauri::command]
pub async fn bt_connect(id: String, on: bool) -> Res<()> {
    ctx()?.bluetooth.send(services::bluetooth::Msg::Connect { address: id, on });
    Ok(())
}

/// The Devices card opened: look at the charge now.
#[tauri::command]
pub async fn bt_refresh() -> Res<()> {
    ctx()?.bluetooth.send(services::bluetooth::Msg::Refresh);
    Ok(())
}

#[tauri::command]
pub async fn ask_stop() -> Res<()> {
    services::ask::stop(ctx()?);
    Ok(())
}

// ───────────── volume, lyrics, phone, notes ─────────────

#[tauri::command]
pub async fn set_volume(volume: VolumeState) -> Res<()> {
    ctx()?.volume.set(volume);
    Ok(())
}

/// The UI shows (or stopped showing) something that moves with the music.
#[tauri::command]
pub async fn sound_live(on: bool) -> Res<()> {
    services::sound::set_live(ctx()?, on);
    Ok(())
}

#[tauri::command]
pub async fn lyrics(retry: bool) -> Res<Lyrics> {
    Ok(services::lyrics::get(ctx()?, retry))
}

#[tauri::command]
pub async fn lyrics_search(query: String) -> Res<Vec<LyricsHit>> {
    services::lyrics::search(&query)
}

#[tauri::command]
pub async fn lyrics_pick(id: i64) -> Res<()> {
    services::lyrics::pick(ctx()?, id)
}

#[tauri::command]
pub async fn phone_share(ids: Vec<i64>) -> Res<PhoneShare> {
    services::phone::share(ctx()?, ids)
}

#[tauri::command]
pub async fn phone_stop() -> Res<()> {
    services::phone::stop(ctx()?);
    Ok(())
}

#[tauri::command]
pub async fn notes_list() -> Res<Vec<Note>> {
    ctx()?.db.lock().notes().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn note_save(id: i64, text: String) -> Res<Note> {
    ctx()?.db.lock().note_save(id, &text, ash_core::time::now_ms()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn note_delete(id: i64) -> Res<()> {
    ctx()?.db.lock().note_delete(id).map_err(|e| e.to_string())
}

/// The last text you copied, in full.
#[tauri::command]
pub async fn last_copied() -> Res<Option<String>> {
    Ok(clipboard::last_text(ctx()?))
}

/// Copy text (an answer, a calculation).
#[tauri::command]
pub async fn write_clipboard(text: String) -> Res<bool> {
    Ok(clipboard::write_text(ctx()?, &text))
}

#[tauri::command]
pub async fn get_settings() -> Res<Settings> {
    Ok(ctx()?.settings())
}

/// Save settings and apply them live. Returns the sanitised settings.
#[tauri::command]
pub async fn save_settings(settings: Settings) -> Res<Settings> {
    let c = ctx()?;
    let mut new = settings;
    new.sanitize();
    let old = c.settings();
    if new.general.hotkey != old.general.hotkey {
        if let Err(e) = hotkey::register(&c.app, &new.general.hotkey) {
            let _ = hotkey::register(&c.app, &old.general.hotkey);
            return Err(format!("Couldn't use “{}” as the hotkey: {e}", new.general.hotkey));
        }
    }
    new.save(&c.paths.settings).map_err(|e| format!("Couldn't save settings: {e}"))?;
    *c.settings.write() = new.clone();
    crate::apply_settings(c, &old, &new);
    events::emit(&c.app, events::SETTINGS, new.clone());
    Ok(new)
}

#[tauri::command]
pub async fn clear_data(scope: ClearScope) -> Res<()> {
    let c = ctx()?;
    let files = c.db.lock().clear(scope).map_err(|e| e.to_string())?;
    for f in files {
        let _ = std::fs::remove_file(f);
    }
    if matches!(scope, ClearScope::All) {
        files::forget(c, None);
    }
    activity::push(c);
    events::emit_overlay(&c.app, events::CLIPBOARD, ());
    events::emit_overlay(&c.app, events::SHELF, ());
    Ok(())
}

/// Write everything Ash stores to a JSON file the user picks.
#[tauri::command]
pub async fn export_data(app: AppHandle) -> Res<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let c = ctx()?;
    let mut json = c.db.lock().export_json().map_err(|e| e.to_string())?;
    if let Some(obj) = json.as_object_mut() {
        obj.insert("settings".into(), serde_json::to_value(c.settings()).unwrap_or_default());
        obj.insert("exportedAt".into(), chrono::Local::now().to_rfc3339().into());
    }
    let name = format!("ash-export-{}.json", chrono::Local::now().format("%Y-%m-%d"));
    let Some(path) = app.dialog().file().set_file_name(name).add_filter("JSON", &["json"]).blocking_save_file() else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(&json).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    data_dir: String,
    ashley_port: u16,
    tracking_paused: bool,
}

#[tauri::command]
pub async fn app_info() -> Res<AppInfo> {
    let c = ctx()?;
    Ok(AppInfo {
        version: env!("CARGO_PKG_VERSION").into(),
        data_dir: c.paths.root.to_string_lossy().into_owned(),
        ashley_port: c.settings.read().ashley.port,
        tracking_paused: activity::is_paused(c),
    })
}

#[tauri::command]
pub async fn open_data_folder() -> Res<()> {
    let c = ctx()?;
    std::process::Command::new("explorer.exe").arg(&c.paths.root).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

// ───────────── reminders & countdowns ─────────────

#[tauri::command]
pub async fn reminders_list() -> Res<Vec<Reminder>> {
    Ok(reminders::list(ctx()?))
}

#[tauri::command]
pub async fn reminder_add(reminder: NewReminder) -> Res<Reminder> {
    reminders::add(ctx()?, reminder)
}

#[tauri::command]
pub async fn reminder_delete(id: i64) -> Res<()> {
    reminders::delete(ctx()?, id);
    Ok(())
}

// ───────────── messages from other apps ─────────────

#[tauri::command]
pub async fn notifications_list() -> Res<Vec<NotifItem>> {
    Ok(notifications::list(ctx()?))
}

/// The inbox was looked at.
#[tauri::command]
pub async fn notifications_read() -> Res<()> {
    notifications::mark_read(ctx()?);
    Ok(())
}

#[tauri::command]
pub async fn notification_remove(id: i64) -> Res<()> {
    notifications::remove(ctx()?, id);
    Ok(())
}

#[tauri::command]
pub async fn notifications_clear() -> Res<()> {
    notifications::clear(ctx()?);
    Ok(())
}

#[tauri::command]
pub async fn notification_open(id: i64) -> Res<bool> {
    Ok(notifications::open(ctx()?, id))
}

#[tauri::command]
pub async fn notification_copy(id: i64) -> Res<bool> {
    Ok(notifications::copy(ctx()?, id).is_some())
}

#[tauri::command]
pub async fn notification_join(id: i64) -> Res<bool> {
    Ok(notifications::join(ctx()?, id))
}

#[tauri::command]
pub async fn notifications_apps() -> Res<Vec<NotifApp>> {
    Ok(notifications::apps(ctx()?))
}

#[tauri::command]
pub async fn notifications_status() -> Res<NotifStatus> {
    Ok(notifications::status(ctx()?))
}

/// A banner button (or the banner itself) was clicked.
#[tauri::command]
pub async fn banner_action(key: String, action: String) -> Res<()> {
    notifications::banner_action(ctx()?, &key, &action)
}

/// Windows Settings → System → Notifications (to turn off Windows' own pop-ups).
#[tauri::command]
pub async fn open_notification_settings() -> Res<()> {
    crate::win::shell::open_url("ms-settings:notifications");
    Ok(())
}

#[tauri::command]
pub async fn open_bluetooth_settings() -> Res<()> {
    crate::win::shell::open_url("ms-settings:bluetooth");
    Ok(())
}

#[tauri::command]
pub async fn get_ollama() -> Res<()> {
    crate::win::shell::open_url("https://ollama.com/download/windows");
    Ok(())
}

/// Play the chime once.
#[tauri::command]
pub async fn preview_chime() -> Res<()> {
    crate::win::sound::play_chime();
    Ok(())
}

#[tauri::command]
pub async fn quit(app: AppHandle) -> Res<()> {
    if let Some(c) = ctx::get() {
        activity::stop(c);
    }
    app.exit(0);
    Ok(())
}

// ───────────── replies, chats inside Ash, full size ─────────────

/// Answer a message through its app's own notification.
#[tauri::command]
pub async fn notification_reply(id: i64, text: String) -> Res<()> {
    notifications::reply(ctx()?, id, &text)
}

/// Cover the screen for a full-size card, or go back.
#[tauri::command]
pub async fn set_full(on: bool) -> Res<()> {
    overlay::set_full(ctx()?, on);
    Ok(())
}

/// Keep the open card when something else is clicked.
#[tauri::command]
pub async fn set_pinned(on: bool) -> Res<()> {
    ctx()?.overlay.set_pinned(on);
    Ok(())
}

// ───────────── web pages inside Ash ─────────────

/// Put a page (a website's tab, or the video wall) on the open card.
#[tauri::command]
pub async fn page_show(key: String, rect: Rect, zoom: f64, focus: bool) -> Res<()> {
    services::pages::show(ctx()?, &key, rect, zoom, focus)
}

#[tauri::command]
pub async fn page_hide() -> Res<()> {
    services::pages::put_away(ctx()?);
    Ok(())
}

#[tauri::command]
pub async fn page_back(key: String) -> Res<()> {
    services::pages::back(ctx()?, &key);
    Ok(())
}

#[tauri::command]
pub async fn page_reload(key: String) -> Res<()> {
    services::pages::reload(ctx()?, &key)
}

#[tauri::command]
pub async fn page_close(key: String) -> Res<()> {
    services::pages::close(ctx()?, &key);
    Ok(())
}

/// Open it in your browser instead.
#[tauri::command]
pub async fn page_outside(key: String) -> Res<()> {
    services::pages::outside(ctx()?, &key);
    Ok(())
}

#[tauri::command]
pub async fn page_popup_seen(key: String) -> Res<()> {
    services::pages::popup_seen(ctx()?, &key);
    Ok(())
}

/// Sign out of every page inside Ash.
#[tauri::command]
pub async fn pages_forget() -> Res<()> {
    services::pages::forget(ctx()?)
}

#[tauri::command]
pub async fn pages() -> Res<Vec<PageState>> {
    Ok(services::pages::list())
}

/// A tab for a saved website, a chat app's website, or a link.
#[tauri::command]
pub async fn site_open(what: String) -> Res<PageState> {
    let c = ctx()?;
    let link = ash_core::sites::chat(&what).map(|(_, url)| url.to_string()).unwrap_or(what);
    services::pages::site_open(c, &link)
}

#[tauri::command]
pub async fn site_add(link: String) -> Res<Library> {
    services::library::site_add(ctx()?, &link)
}

#[tauri::command]
pub async fn site_keep(key: String) -> Res<Library> {
    services::library::site_keep(ctx()?, &key)
}

#[tauri::command]
pub async fn site_remove(id: String) -> Res<Library> {
    Ok(services::library::site_remove(ctx()?, &id))
}

#[tauri::command]
pub async fn site_plain(key: String, plain: bool) -> Res<Library> {
    services::library::site_plain(ctx()?, &key, plain)
}

#[tauri::command]
pub async fn accounts() -> Res<Accounts> {
    Ok(services::accounts::get(ctx()?))
}

/// The window to sign in to Google or Spotify, or out of it.
#[tauri::command]
pub async fn account_open(which: String, out: bool) -> Res<()> {
    services::accounts::open(ctx()?, &which, out)
}

#[tauri::command]
pub async fn shield() -> Res<Shield> {
    Ok(services::guard::state(ctx()?))
}

#[tauri::command]
pub async fn shield_update() -> Res<()> {
    services::guard::update(ctx()?);
    Ok(())
}

// ───────────── saved music, videos ─────────────

#[tauri::command]
pub async fn library() -> Res<Library> {
    Ok(services::library::get(ctx()?))
}

/// Keep a link to music.
#[tauri::command]
pub async fn music_add(link: String) -> Res<Library> {
    services::library::music_add(ctx()?, &link)
}

#[tauri::command]
pub async fn music_remove(id: String) -> Res<Library> {
    Ok(services::library::music_remove(ctx()?, &id))
}

/// Play something saved, or a link, out of sight.
#[tauri::command]
pub async fn music_play(what: String) -> Res<()> {
    services::library::music_play(ctx()?, &what)
}

/// Repeat and shuffle, for the music that plays.
#[tauri::command]
pub async fn music_mode(repeat: Option<LoopMode>, shuffle: Option<bool>) -> Res<Library> {
    Ok(services::library::music_mode(ctx()?, repeat, shuffle))
}

#[tauri::command]
pub async fn video_add(link: String) -> Res<Library> {
    services::library::video_add(ctx()?, &link)
}

/// Choose video files of this PC. `None`: cancelled.
#[tauri::command]
pub async fn video_files(app: AppHandle) -> Res<Option<Library>> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app
        .dialog()
        .file()
        .set_title("Videos to watch")
        .add_filter("Video and sound", &["mp4", "m4v", "webm", "mkv", "mov", "ogv", "mp3", "m4a", "wav", "flac"])
        .blocking_pick_files();
    let files: Vec<_> = picked.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).collect();
    if files.is_empty() {
        return Ok(None);
    }
    services::library::video_files(ctx()?, &files).map(Some)
}

#[tauri::command]
pub async fn video_remove(id: String) -> Res<Library> {
    Ok(services::library::video_remove(ctx()?, &id))
}

/// Watch this one: large, and the only one heard.
#[tauri::command]
pub async fn video_focus(id: String) -> Res<Library> {
    Ok(services::library::video_focus(ctx()?, &id))
}

#[tauri::command]
pub async fn video_hear(id: String, on: bool) -> Res<Library> {
    Ok(services::library::video_hear(ctx()?, &id, on))
}

#[tauri::command]
pub async fn video_on_page(id: String) -> Res<Library> {
    Ok(services::library::video_on_page(ctx()?, &id))
}

#[derive(serde::Deserialize)]
pub struct Place {
    id: String,
    rect: Rect,
}

/// Where the wall has the videos with a window of their own.
#[tauri::command]
pub async fn video_places(places: Vec<Place>) -> Res<()> {
    services::pages::place_tiles(ctx()?, places.into_iter().map(|p| (p.id, p.rect)).collect());
    Ok(())
}

/// Full size, or back.
#[tauri::command]
pub async fn video_full() -> Res<()> {
    events::emit_overlay(&ctx()?.app, events::VIDEO_FULL, ());
    Ok(())
}

#[tauri::command]
pub async fn video_layout(layout: WallLayout) -> Res<Library> {
    Ok(services::library::video_layout(ctx()?, layout))
}

// ───────────── apps inside Ash ─────────────

#[tauri::command]
pub async fn apps_installed() -> Res<Vec<InstalledApp>> {
    Ok(services::hosted::installed())
}

#[tauri::command]
pub async fn apps_icons(ids: Vec<String>) -> Res<Vec<Option<String>>> {
    Ok(ids.iter().take(64).map(|i| services::hosted::icon(i)).collect())
}

#[tauri::command]
pub async fn apps_windows() -> Res<Vec<OpenWindow>> {
    Ok(services::hosted::open_windows())
}

#[tauri::command]
pub async fn hosted() -> Res<Vec<HostedApp>> {
    Ok(services::hosted::list())
}

#[tauri::command]
pub async fn hosted_launch(id: String, name: String) -> Res<u32> {
    services::hosted::launch(ctx()?, &id, &name)
}

#[tauri::command]
pub async fn hosted_bring(window: i64) -> Res<u32> {
    services::hosted::bring(ctx()?, window as isize)
}

#[tauri::command]
pub async fn hosted_show(id: u32, rect: Rect, focus: bool) -> Res<()> {
    services::hosted::show(ctx()?, id, rect, focus)
}

#[tauri::command]
pub async fn hosted_hide() -> Res<()> {
    services::hosted::put_away(ctx()?);
    Ok(())
}

#[tauri::command]
pub async fn hosted_release(id: u32) -> Res<()> {
    services::hosted::release(ctx()?, id);
    Ok(())
}

#[tauri::command]
pub async fn hosted_close(id: u32) -> Res<()> {
    services::hosted::close(ctx()?, id);
    Ok(())
}

/// Save a typed sheet as a text file, where the user says. `false`: cancelled.
#[tauri::command]
pub async fn save_text(app: AppHandle, name: String, text: String) -> Res<bool> {
    use tauri_plugin_dialog::DialogExt;
    let clean: String = name.chars().filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c)).take(60).collect();
    let clean = clean.trim().trim_end_matches('.');
    let file = app
        .dialog()
        .file()
        .set_title("Save this sheet")
        .set_file_name(format!("{}.txt", if clean.is_empty() { "Sheet" } else { clean }))
        .add_filter("Text", &["txt"])
        .blocking_save_file();
    let Some(path) = file.and_then(|f| f.into_path().ok()) else { return Ok(false) };
    std::fs::write(&path, text.replace('\n', "\r\n")).map_err(|e| format!("Couldn't save it: {e}"))?;
    Ok(true)
}

/// A file name without what Windows doesn't allow in one.
fn clean_name(name: &str) -> String {
    let c: String = name.chars().filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c)).take(120).collect();
    let c = c.trim().trim_end_matches('.').to_string();
    if c.is_empty() { "Ash".into() } else { c }
}

/// Save something Ash made (a board, a page) where the user says. The bytes are
/// the message itself, the suggested name is in its `name` header.
/// `None`: cancelled; otherwise the file's name.
#[tauri::command]
pub async fn save_file(app: AppHandle, request: tauri::ipc::Request<'_>) -> Res<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let name = clean_name(&header(&request, "name"));
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Nothing to save".into()) };
    let kind = name.rsplit_once('.').map(|(_, x)| x.to_ascii_lowercase()).unwrap_or_default();
    let mut dialog = app.dialog().file().set_title("Save").set_file_name(&name);
    if !kind.is_empty() {
        dialog = dialog.add_filter(kind.to_ascii_uppercase(), &[&kind]);
    }
    let Some(path) = dialog.blocking_save_file().and_then(|f| f.into_path().ok()) else { return Ok(None) };
    std::fs::write(&path, bytes).map_err(|e| format!("Couldn't save it: {e}"))?;
    Ok(path.file_name().map(|n| n.to_string_lossy().into_owned()))
}

/// Text in a header is written like in an address (`%20`).
fn header(request: &tauri::ipc::Request<'_>, name: &str) -> String {
    let raw = request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or_default();
    ash_core::sites::percent_decoded(raw)
}

// ───────────── the Artboard ─────────────

#[tauri::command]
pub async fn boards_list() -> Res<Vec<String>> {
    Ok(services::boards::list(ctx()?))
}

#[tauri::command]
pub async fn board_save(id: String, text: String) -> Res<()> {
    services::boards::save(ctx()?, &id, &text)
}

#[tauri::command]
pub async fn board_delete(id: String) -> Res<()> {
    services::boards::delete(ctx()?, &id)
}

#[tauri::command]
pub async fn boards_order(ids: Vec<String>) -> Res<()> {
    services::boards::order(ctx()?, &ids)
}

// ───────────── the Viewer ─────────────

/// Choose files to open.
#[tauri::command]
pub async fn files_pick(app: AppHandle) -> Res<Vec<FileInfo>> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app.dialog().file().set_title("Open in Ash").blocking_pick_files().unwrap_or_default();
    Ok(files::pick(ctx()?, picked.into_iter().filter_map(|f| f.into_path().ok()).collect()))
}

#[tauri::command]
pub async fn files_waiting() -> Res<Vec<FileInfo>> {
    Ok(files::waiting())
}

#[tauri::command]
pub async fn files_here(on: bool) -> Res<()> {
    files::here(on);
    Ok(())
}

#[tauri::command]
pub async fn files_recent() -> Res<Vec<RecentFile>> {
    Ok(files::recent(ctx()?))
}

#[tauri::command]
pub async fn files_forget(path: Option<String>) -> Res<()> {
    files::forget(ctx()?, path.as_deref());
    Ok(())
}

#[tauri::command]
pub async fn file_again(path: String) -> Res<FileInfo> {
    files::again(ctx()?, &path)
}

#[tauri::command]
pub async fn file_read(id: u32, from: u64, len: u64) -> Res<tauri::ipc::Response> {
    files::read(id, from, len).map(tauri::ipc::Response::new)
}

fn raw<'a>(request: &'a tauri::ipc::Request<'_>) -> Res<&'a [u8]> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(b) => Ok(b),
        _ => Err("Nothing to save".into()),
    }
}

/// The bytes are the message; `id` and `anyway` are headers.
#[tauri::command]
pub async fn file_save(request: tauri::ipc::Request<'_>) -> Res<FileInfo> {
    let id = header(&request, "id").parse().map_err(|_| "Which file?")?;
    files::save(ctx()?, id, raw(&request)?, header(&request, "anyway") == "1")
}

#[tauri::command]
pub async fn file_save_as(app: AppHandle, request: tauri::ipc::Request<'_>) -> Res<Option<FileInfo>> {
    use tauri_plugin_dialog::DialogExt;
    let name = clean_name(&header(&request, "name"));
    let mut dialog = app.dialog().file().set_title("Save as").set_file_name(&name);
    let kind = ash_core::files::ext(&name);
    if !kind.is_empty() {
        dialog = dialog.add_filter(kind.to_ascii_uppercase(), &[&kind]);
    }
    if let Some(dir) = header(&request, "id").parse().ok().and_then(files::folder_of) {
        dialog = dialog.set_directory(dir);
    }
    let Some(path) = dialog.blocking_save_file().and_then(|f| f.into_path().ok()) else { return Ok(None) };
    files::saved_as(ctx()?, path, raw(&request)?).map(Some)
}

#[tauri::command]
pub async fn file_undo(id: u32) -> Res<FileInfo> {
    files::undo(ctx()?, id)
}

/// Something out of an archive, to look at.
#[tauri::command]
pub async fn file_temp(request: tauri::ipc::Request<'_>) -> Res<FileInfo> {
    files::from_bytes(ctx()?, &clean_name(&header(&request, "name")), raw(&request)?)
}

#[tauri::command]
pub async fn file_mark(id: u32, mark: Option<String>, cover: Option<String>, read: f64) -> Res<()> {
    files::mark(ctx()?, id, mark, cover, read)
}

#[tauri::command]
pub async fn file_next(id: u32, step: i32, look: bool) -> Res<Option<FileInfo>> {
    files::next(ctx()?, id, step, look)
}

#[tauri::command]
pub async fn file_close(id: u32) -> Res<()> {
    files::close(id);
    Ok(())
}

#[tauri::command]
pub async fn file_reveal(id: u32) -> Res<()> {
    files::reveal(id)
}

#[tauri::command]
pub async fn file_apps(id: u32) -> Res<Vec<OtherApp>> {
    files::apps(id)
}

#[tauri::command]
pub async fn file_open_with(id: u32, app_id: Option<String>) -> Res<()> {
    files::open_with(id, app_id)
}

#[tauri::command]
pub async fn file_tray(id: u32) -> Res<()> {
    files::tray(ctx()?, id)
}

/// Lets the page play this file from the disk; returns its path.
#[tauri::command]
pub async fn file_stream(app: AppHandle, id: u32) -> Res<String> {
    files::stream(&app, id)
}

#[tauri::command]
pub async fn file_sheets(id: u32) -> Res<Vec<PlainSheet>> {
    files::sheets(id)
}

#[tauri::command]
pub async fn file_unpack(id: u32) -> Res<Vec<(String, u64)>> {
    files::unpack(id)
}

#[tauri::command]
pub async fn file_unpacked(id: u32, name: String) -> Res<tauri::ipc::Response> {
    files::unpacked(id, &name).map(tauri::ipc::Response::new)
}

#[tauri::command]
pub async fn file_picture(id: u32) -> Res<tauri::ipc::Response> {
    files::picture(id).map(tauri::ipc::Response::new)
}

/// Is Ash the default app? `everywhere`: also for apps outside Ash.
#[tauri::command]
pub async fn files_default(everywhere: Option<bool>) -> Res<DefaultState> {
    Ok(files::default_state(ctx()?, everywhere))
}

#[tauri::command]
pub async fn files_default_open() -> Res<()> {
    files::default_open();
    Ok(())
}
