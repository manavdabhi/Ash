//! Event names pushed from Rust to the UI, and emit helpers.
//!
//! The UI never polls: background workers push a fresh payload whenever
//! something changes and the React stores just render it.

use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const CURSOR: &str = "ash://cursor";
pub const VISIBILITY: &str = "ash://visibility";
/// The overlay was asleep and runs again.
pub const WAKE: &str = "ash://wake";
pub const TOGGLE: &str = "ash://toggle";
pub const FOCUS: &str = "ash://focus";
pub const MOOD: &str = "ash://mood";
pub const BANNER: &str = "ash://banner";
pub const MEDIA: &str = "ash://media";
pub const ACTIVITY: &str = "ash://activity";
pub const SYSTEM: &str = "ash://system";
pub const RESOURCES: &str = "ash://resources";
pub const CLAUDE: &str = "ash://claude";
/// Questions from the connected AI desktop apps.
pub const APPS: &str = "ash://apps";
/// A page inside Ash opened, loaded, fell asleep or has news.
pub const PAGE: &str = "ash://page";
/// A tab was closed (payload: its key).
pub const PAGE_CLOSED: &str = "ash://page-closed";
/// A page opened another one in a tab: show it (payload: its key).
pub const PAGE_OPEN: &str = "ash://page-open";
/// Who is signed in on the pages.
pub const ACCOUNTS: &str = "ash://accounts";
/// The ad blocker's lists.
pub const SHIELD: &str = "ash://shield";
/// The player on the wall asks for full size, or back.
pub const VIDEO_FULL: &str = "ash://video-full";
/// Saved music and the video wall.
pub const LIBRARY: &str = "ash://library";
/// To the video wall: it came on or went off the screen.
pub const SEEN: &str = "ash://seen";
/// Files to open in the Viewer.
pub const FILES: &str = "ash://files";
/// The apps running inside Ash.
pub const HOSTED: &str = "ash://hosted";
pub const ASK: &str = "ash://ask";
pub const MODEL: &str = "ash://model";
pub const BLUETOOTH: &str = "ash://bluetooth";
pub const VOLUME: &str = "ash://volume";
/// The music, 50 times a second while it shows.
pub const SOUND: &str = "ash://sound";
pub const PHONE: &str = "ash://phone";
pub const LYRICS: &str = "ash://lyrics";
pub const CLIPBOARD: &str = "ash://clipboard";
pub const SHELF: &str = "ash://shelf";
pub const DROP: &str = "ash://drop";
pub const SETTINGS: &str = "ash://settings";
pub const REMINDERS: &str = "ash://reminders";
/// Unread count changed (payload: number); the inbox list is fetched on demand.
pub const INBOX: &str = "ash://inbox";

pub const OVERLAY: &str = "overlay";
pub const SETTINGS_WINDOW: &str = "settings";

/// Emit to every window.
pub fn emit<T: Serialize + Clone>(app: &AppHandle, event: &str, payload: T) {
    crate::rest::deliver(app, event, payload.clone());
    if let Err(e) = app.emit_to(SETTINGS_WINDOW, event, payload) {
        log::warn!("emit {event} failed: {e}");
    }
}

/// Emit only to the overlay. While it sleeps the event waits (see `rest.rs`).
pub fn emit_overlay<T: Serialize + Clone>(app: &AppHandle, event: &str, payload: T) {
    crate::rest::deliver(app, event, payload);
}
