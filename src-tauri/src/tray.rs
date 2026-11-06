//! Optional notification-area icon: Open · Settings · Pause tracking · Quit.

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::services::activity;
use crate::{ctx, hotkey, settings_window};

pub struct Tray {
    icon: TrayIcon,
    pause: CheckMenuItem<tauri::Wry>,
}

pub fn create(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Ash", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let pause = CheckMenuItem::with_id(app, "pause", "Pause tracking", true, false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Ash", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &settings, &pause, &sep, &quit])?;

    let mut builder = TrayIconBuilder::with_id("ash")
        .tooltip("Ash")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => hotkey::toggle(app),
            "settings" => {
                let app = app.clone();
                std::thread::spawn(move || {
                    let _ = settings_window::open(&app);
                });
            }
            "pause" => {
                if let Some(c) = ctx::get() {
                    let paused = !activity::is_paused(c);
                    activity::set_paused(c, paused);
                    sync_pause(app, paused);
                }
            }
            "quit" => {
                if let Some(c) = ctx::get() {
                    activity::stop(c);
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                hotkey::toggle(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let icon = builder.build(app)?;
    icon.set_visible(visible)?;
    app.manage(Tray { icon, pause });
    Ok(())
}

pub fn set_visible(app: &AppHandle, visible: bool) {
    if let Some(t) = app.try_state::<Tray>() {
        let _ = t.icon.set_visible(visible);
    }
}

pub fn sync_pause(app: &AppHandle, paused: bool) {
    if let Some(t) = app.try_state::<Tray>() {
        let _ = t.pause.set_checked(paused);
    }
}
