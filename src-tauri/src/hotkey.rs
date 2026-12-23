//! The global hotkey (default F3) that toggles the expanded card.

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use crate::{ctx, events, overlay, rest};

/// Replace the registered hotkey.
pub fn register(app: &AppHandle, accelerator: &str) -> Result<(), String> {
    let shortcut: Shortcut = accelerator.parse().map_err(|e| format!("{e}"))?;
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    gs.register(shortcut).map_err(|e| e.to_string())
}

/// Plugin handler: on key-down, toggle the card.
pub fn on_shortcut(app: &AppHandle, _shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state() == ShortcutState::Pressed {
        toggle(app);
    }
}

/// Open or close the card. Focus is taken right here (the hotkey grants
/// Windows' permission to come to the foreground); the UI then animates.
pub fn toggle(app: &AppHandle) {
    let Some(c) = ctx::get() else { return };
    if !c.overlay.is_visible() {
        return;
    }
    rest::wake(c);
    let expand = !c.overlay.is_expanded();
    overlay::set_expanded(c, expand);
    events::emit_overlay(app, events::TOGGLE, expand);
}
