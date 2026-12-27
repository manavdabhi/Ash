//! The shared application context: settings, database, live state and a
//! handle to every background service. One `Arc<AppCtx>` is created at
//! startup and shared by Tauri commands, worker threads and Win32 callbacks.

use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use ash_core::db::Db;
use ash_core::mood::Mood;
use ash_core::types::{ActivityNow, BtDevice, MediaState, Snapshot, SystemState, VolumeState};
use ash_core::Settings;
use parking_lot::{Mutex, RwLock};
use tauri::AppHandle;

use crate::overlay::OverlayState;
use crate::services::{
    activity, apps, ask, bluetooth, claude, clipboard, lyrics, media, mood, notifications, phone, reminders, shelf, system, volume,
};

/// Where Ash keeps its files: `%APPDATA%\Ash\…`.
#[derive(Debug, Clone)]
pub struct Paths {
    pub root: PathBuf,
    pub db: PathBuf,
    pub settings: PathBuf,
    pub logs: PathBuf,
    /// Full-size copies of clipboard images.
    pub clips: PathBuf,
    /// Copies of images/text dropped on the shelf.
    pub shelf: PathBuf,
    /// Saved music, the video wall and the apps last used inside Ash.
    pub library: PathBuf,
    /// Windows of other apps that are inside Ash right now (see `hosted.rs`).
    pub hosted: PathBuf,
    /// Cached app icons (PNG).
    pub icons: PathBuf,
    /// The Artboard's boards.
    pub boards: PathBuf,
    /// What was open lately in the Viewer.
    pub files: PathBuf,
    /// Files as they were before they were last saved in Ash.
    pub backups: PathBuf,
}

impl Paths {
    pub fn resolve() -> Paths {
        let base = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let root = base.join("Ash");
        let p = Paths {
            db: root.join("ash.db"),
            settings: root.join("settings.json"),
            logs: root.join("logs"),
            clips: root.join("clips"),
            shelf: root.join("shelf"),
            icons: root.join("icons"),
            boards: root.join("boards"),
            files: root.join("files.json"),
            backups: root.join("backups"),
            library: root.join("library.json"),
            hosted: root.join("hosted.json"),
            root,
        };
        for dir in [&p.root, &p.logs, &p.clips, &p.shelf, &p.icons, &p.boards, &p.backups] {
            let _ = std::fs::create_dir_all(dir);
        }
        p
    }
}

/// The latest state pushed to the UI, so a (re)loaded webview can render
/// immediately via `get_snapshot`.
#[derive(Debug, Clone, Default)]
pub struct Live {
    pub mood: Option<Mood>,
    pub media: MediaState,
    pub activity: ActivityNow,
    pub system: SystemState,
    pub claude: ash_core::claude::ClaudeState,
    pub apps: ash_core::approvals::AppsState,
    pub volume: VolumeState,
    pub bluetooth: Vec<BtDevice>,
}

pub struct AppCtx {
    pub app: AppHandle,
    pub paths: Paths,
    pub settings: RwLock<Settings>,
    pub db: Mutex<Db>,
    pub live: Mutex<Live>,
    pub overlay: OverlayState,
    pub mood: mood::MoodHandle,
    pub activity: activity::ActivityService,
    pub media: media::MediaHandle,
    pub clipboard: clipboard::ClipboardService,
    pub shelf: shelf::ShelfService,
    pub system: system::SystemHandle,
    pub claude: claude::ClaudeService,
    pub apps: apps::AppsHandle,
    pub lyrics: lyrics::LyricsService,
    pub phone: phone::PhoneService,
    pub volume: volume::VolumeHandle,
    pub ask: ask::AskService,
    pub bluetooth: bluetooth::BluetoothHandle,
    pub reminders: reminders::RemindersHandle,
    pub notifications: notifications::NotifService,
}

static CTX: OnceLock<Arc<AppCtx>> = OnceLock::new();

/// Register the context globally (for Win32 callbacks that can't carry data).
pub fn install(ctx: Arc<AppCtx>) {
    let _ = CTX.set(ctx);
}

/// The global context, once the app has started.
pub fn get() -> Option<&'static Arc<AppCtx>> {
    CTX.get()
}

impl AppCtx {
    pub fn settings(&self) -> Settings {
        self.settings.read().clone()
    }

    pub fn snapshot(&self) -> Snapshot {
        let live = self.live.lock().clone();
        Snapshot {
            settings: self.settings(),
            mood: live.mood.unwrap_or(Mood::Calm),
            media: live.media,
            activity: live.activity,
            system: live.system,
            claude: live.claude,
            apps: live.apps,
            volume: live.volume,
            bluetooth: live.bluetooth,
            unread: crate::services::notifications::unread(self),
            visible: self.overlay.is_visible(),
            version: env!("CARGO_PKG_VERSION").to_string(),
        }
    }
}

/// Spawn a named background thread that logs (instead of silently losing) panics.
pub fn spawn<F>(name: &str, f: F)
where
    F: FnOnce() + Send + 'static,
{
    let thread_name = name.to_string();
    let res = std::thread::Builder::new().name(thread_name.clone()).spawn(move || {
        if let Err(p) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
            let msg = p
                .downcast_ref::<&str>()
                .map(|s| s.to_string())
                .or_else(|| p.downcast_ref::<String>().cloned())
                .unwrap_or_default();
            log::error!("thread {thread_name} panicked: {msg}");
        }
    });
    if let Err(e) = res {
        log::error!("could not spawn thread {name}: {e}");
    }
}
