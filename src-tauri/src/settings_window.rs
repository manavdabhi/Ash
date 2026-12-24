//! The small settings window (opened by right-clicking the pill or from the
//! tray). Created on demand and destroyed when closed, so it costs no memory
//! the rest of the time.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::events;
use crate::overlay::BROWSER_ARGS;

pub fn open(app: &AppHandle) -> tauri::Result<()> {
    show(app, "settings.html")
}

/// The very first start: a short hello that asks for a name.
pub fn welcome(app: &AppHandle) -> tauri::Result<()> {
    show(app, "settings.html#welcome")
}

fn show(app: &AppHandle, page: &str) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window(events::SETTINGS_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    let w = WebviewWindowBuilder::new(app, events::SETTINGS_WINDOW, WebviewUrl::App(page.into()))
        .title("Ash Settings")
        .inner_size(820.0, 600.0)
        .min_inner_size(680.0, 480.0)
        .decorations(false)
        .shadow(true)
        .resizable(true)
        .center()
        .focused(true)
        .visible(true)
        .background_color(tauri::window::Color(10, 10, 15, 255))
        .additional_browser_args(BROWSER_ARGS)
        .build()?;
    let _ = w.set_focus();
    Ok(())
}
