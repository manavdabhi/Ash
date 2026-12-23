//! Event names pushed from Rust to the UI, and emit helpers.
//!
//! The UI never polls: background workers push a fresh payload whenever
//! something changes and the React stores just render it.

use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const CURSOR: &str = "ash://cursor";
pub const VISIBILITY: &str = "ash://visibility";
pub const TOGGLE: &str = "ash://toggle";
pub const FOCUS: &str = "ash://focus";
pub const MOOD: &str = "ash://mood";
pub const BANNER: &str = "ash://banner";
pub const MEDIA: &str = "ash://media";
pub const ACTIVITY: &str = "ash://activity";
pub const SYSTEM: &str = "ash://system";
pub const RESOURCES: &str = "ash://resources";
pub const CLAUDE: &str = "ash://claude";
pub const ASK: &str = "ash://ask";
pub const MODEL: &str = "ash://model";
pub const BLUETOOTH: &str = "ash://bluetooth";
pub const VOLUME: &str = "ash://volume";
pub const PHONE: &str = "ash://phone";
pub const LYRICS: &str = "ash://lyrics";
pub const CLIPBOARD: &str = "ash://clipboard";
pub const SHELF: &str = "ash://shelf";
pub const DROP: &str = "ash://drop";
pub const SETTINGS: &str = "ash://settings";
pub const TIMER: &str = "ash://timer";
pub const REMINDERS: &str = "ash://reminders";
/// Unread count changed (payload: number); the inbox list is fetched on demand.
pub const INBOX: &str = "ash://inbox";

pub const OVERLAY: &str = "overlay";
pub const SETTINGS_WINDOW: &str = "settings";

/// Emit to every window.
pub fn emit<T: Serialize + Clone>(app: &AppHandle, event: &str, payload: T) {
    if let Err(e) = app.emit(event, payload) {
        log::warn!("emit {event} failed: {e}");
    }
}

/// Emit only to the overlay (high-frequency events like the cursor).
pub fn emit_overlay<T: Serialize + Clone>(app: &AppHandle, event: &str, payload: T) {
    if let Err(e) = app.emit_to(OVERLAY, event, payload) {
        log::debug!("emit_to overlay {event} failed: {e}");
    }
}
