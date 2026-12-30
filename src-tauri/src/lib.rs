//! Ash — a quiet, alive floating pill for Windows.
//!
//! Architecture in one breath: Windows events → background services (one per
//! feature, in `services/`) → typed Tauri events → React stores → render.
//! The UI never waits on data; it only renders state pushed to it.

mod commands;
mod ctx;
mod events;
mod hotkey;
mod net;
mod overlay;
mod rest;
mod services;
mod settings_window;
mod tray;
mod win;

use std::sync::Arc;
use std::time::Duration;

use ash_core::db::Db;
use ash_core::settings::LoadIssue;
use ash_core::Settings;
use parking_lot::{Mutex, RwLock};
use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

use crate::ctx::{AppCtx, Live, Paths};
use crate::services::{activity, clipboard, media, mood, notifications, reminders, shelf, system, volume};

/// Ash is being uninstalled: files open as they did without it.
pub fn unregister() {
    win::assoc::unregister(&ash_core::files::offered());
}

pub fn run() {
    // Started with a file while Ash runs: the one that runs may come to the front.
    win::window::let_others_front();
    let paths = Paths::resolve();
    let (settings, issue) = Settings::load(&paths.settings);
    let first_start = matches!(issue, Some(LoadIssue::Missing));
    if first_start {
        let _ = settings.save(&paths.settings);
    }
    let log_dir = paths.logs.clone();

    let app = tauri::Builder::default()
        // Must be first: a second launch just toggles the running Ash.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| services::files::from_args(app, args)))
        .plugin(
            tauri_plugin_log::Builder::new()
                .clear_targets()
                .target(tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Folder {
                    path: log_dir,
                    file_name: Some("ash".into()),
                }))
                .target(tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout))
                // ASH_LOG=debug tells more (what happened when, never what was in it).
                .level(if std::env::var("ASH_LOG").is_ok_and(|v| v == "debug") { log::LevelFilter::Debug } else { log::LevelFilter::Info })
                .format(|out, message, record| {
                    let at = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
                    out.finish(format_args!("[{at}][{}][{}] {message}", record.target(), record.level()))
                })
                .max_file_size(512 * 1024)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepOne)
                .build(),
        )
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(hotkey::on_shortcut).build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--autostart"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_drag::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::set_hit_rect,
            commands::doze,
            commands::set_expanded,
            commands::set_internal_drag,
            commands::open_settings,
            commands::media_control,
            commands::activity_stats,
            commands::app_icon,
            commands::set_tracking_paused,
            commands::clipboard_list,
            commands::clipboard_copy,
            commands::clipboard_pin,
            commands::clipboard_delete,
            commands::clipboard_clear,
            commands::shelf_list,
            commands::shelf_remove,
            commands::shelf_clear,
            commands::shelf_copy,
            commands::shelf_reveal,
            commands::system_live,
            commands::temperatures,
            commands::claude_connect,
            commands::claude_disconnect,
            commands::claude_decide,
            commands::claude_forget,
            commands::app_decide,
            commands::app_open,
            commands::ask,
            commands::ask_warm,
            commands::ask_status,
            commands::ask_pull,
            commands::bt_connect,
            commands::bt_refresh,
            commands::open_bluetooth_settings,
            commands::get_ollama,
            commands::ask_stop,
            commands::set_volume,
            commands::sound_live,
            commands::lyrics,
            commands::lyrics_search,
            commands::lyrics_pick,
            commands::phone_share,
            commands::phone_stop,
            commands::notes_list,
            commands::note_save,
            commands::note_delete,
            commands::write_clipboard,
            commands::last_copied,
            commands::get_settings,
            commands::save_settings,
            commands::clear_data,
            commands::export_data,
            commands::app_info,
            commands::open_data_folder,
            commands::preview_chime,
            commands::reminders_list,
            commands::reminder_add,
            commands::reminder_delete,
            commands::notifications_list,
            commands::notifications_read,
            commands::notification_remove,
            commands::notifications_clear,
            commands::notification_open,
            commands::notification_copy,
            commands::notification_join,
            commands::notifications_apps,
            commands::notifications_status,
            commands::banner_action,
            commands::open_notification_settings,
            commands::notification_reply,
            commands::set_full,
            commands::set_pinned,
            commands::save_text,
            commands::save_file,
            commands::boards_list,
            commands::board_save,
            commands::board_delete,
            commands::boards_order,
            commands::files_pick,
            commands::files_waiting,
            commands::files_here,
            commands::files_recent,
            commands::files_forget,
            commands::file_again,
            commands::file_read,
            commands::file_save,
            commands::file_save_as,
            commands::file_undo,
            commands::file_temp,
            commands::file_mark,
            commands::file_next,
            commands::file_close,
            commands::file_reveal,
            commands::file_apps,
            commands::file_open_with,
            commands::file_tray,
            commands::file_stream,
            commands::file_sheets,
            commands::file_unpack,
            commands::file_unpacked,
            commands::file_picture,
            commands::files_default,
            commands::files_default_open,
            commands::page_show,
            commands::page_hide,
            commands::page_back,
            commands::page_reload,
            commands::page_close,
            commands::page_outside,
            commands::page_popup_seen,
            commands::pages_forget,
            commands::pages,
            commands::site_open,
            commands::site_add,
            commands::site_keep,
            commands::site_remove,
            commands::site_plain,
            commands::accounts,
            commands::account_open,
            commands::shield,
            commands::shield_update,
            commands::library,
            commands::music_add,
            commands::music_remove,
            commands::music_play,
            commands::music_mode,
            commands::video_add,
            commands::video_files,
            commands::video_remove,
            commands::video_focus,
            commands::video_on_page,
            commands::video_places,
            commands::video_full,
            commands::video_hear,
            commands::video_layout,
            commands::apps_installed,
            commands::apps_icons,
            commands::apps_windows,
            commands::hosted,
            commands::hosted_launch,
            commands::hosted_bring,
            commands::hosted_show,
            commands::hosted_hide,
            commands::hosted_release,
            commands::hosted_close,
            commands::quit,
        ])
        // Ash never uses raw device events; don't let every key and mouse move wake it.
        .device_event_filter(tauri::DeviceEventFilter::Always)
        .setup(move |app| {
            log::info!("Ash {} starting; data in {}", env!("CARGO_PKG_VERSION"), paths.root.display());
            let handle = app.handle().clone();
            let window = overlay::create(&handle)?;

            let db = Db::open(&paths.db).unwrap_or_else(|e| {
                log::error!("could not open {}: {e}; using a temporary database", paths.db.display());
                Db::open_in_memory().expect("in-memory sqlite")
            });

            let (mood_h, mood_rx) = mood::MoodHandle::channel();
            let (media_h, media_rx) = media::MediaHandle::channel();
            let (clip_s, clip_rx) = clipboard::ClipboardService::channel();
            let (sys_h, sys_rx) = system::SystemHandle::channel();
            let (volume_h, volume_rx) = volume::VolumeHandle::channel();
            let (bluetooth_h, bluetooth_rx) = services::bluetooth::BluetoothHandle::channel();
            let (apps_h, apps_rx) = services::apps::AppsHandle::channel();
            let (rem_h, rem_rx) = reminders::RemindersHandle::channel();
            let (notif_s, notif_rx) = notifications::NotifService::channel();

            let ctx = Arc::new(AppCtx {
                app: handle.clone(),
                activity: activity::ActivityService::new(&settings),
                settings: RwLock::new(settings.clone()),
                paths: paths.clone(),
                db: Mutex::new(db),
                live: Mutex::new(Live::default()),
                overlay: Default::default(),
                mood: mood_h,
                media: media_h,
                clipboard: clip_s,
                shelf: Default::default(),
                system: sys_h,
                claude: Default::default(),
                lyrics: Default::default(),
                phone: Default::default(),
                volume: volume_h,
                ask: Default::default(),
                bluetooth: bluetooth_h,
                apps: apps_h,
                reminders: rem_h,
                notifications: notif_s,
            });
            ctx::install(ctx.clone());
            app.manage(ctx.clone());
            overlay::attach(&ctx, &window);
            services::hosted::start(&ctx);

            mood::start(ctx.clone(), mood_rx);
            mood::update_late_night(&ctx);
            media::start(ctx.clone(), media_rx);
            clipboard::start(ctx.clone(), clip_rx);
            system::start(ctx.clone(), sys_rx);
            volume::start(ctx.clone(), volume_rx);
            services::claude::start(ctx.clone());
            services::bluetooth::start(ctx.clone(), bluetooth_rx);
            services::apps::start(ctx.clone(), apps_rx);
            reminders::start(ctx.clone(), rem_rx);
            notifications::start(ctx.clone(), notif_rx);
            services::ashley::start(ctx.clone());
            services::guard::start(ctx.clone());
            services::files::start(&ctx);
            win::msgloop::start();
            overlay::start_cursor_watch(ctx.clone());

            if let Err(e) = hotkey::register(&handle, &settings.general.hotkey) {
                log::warn!("hotkey {} unavailable: {e}", settings.general.hotkey);
            }
            if let Err(e) = tray::create(&handle, settings.general.show_tray_icon) {
                log::warn!("tray icon failed: {e}");
            }
            sync_autostart(&handle, settings.general.autostart);
            if first_start {
                log::info!("first start: saying hello");
                if let Err(e) = settings_window::welcome(&handle) {
                    log::warn!("welcome window failed: {e}");
                }
            }

            // Replace the webview's drop target with Ash's (files, text, links, images)
            // once WebView2 has created its child windows; once more a little
            // later in case the webview was slow to start.
            let drop_ctx = ctx.clone();
            let drop_handle = handle.clone();
            std::thread::spawn(move || {
                for delay in [1200, 6000] {
                    std::thread::sleep(Duration::from_millis(delay));
                    let c = drop_ctx.clone();
                    let _ = drop_handle.run_on_main_thread(move || shelf::register_drop_target(c));
                }
            });

            let win_ctx = ctx.clone();
            window.on_window_event(move |event| match event {
                // Clicking anywhere else closes the card.
                WindowEvent::Focused(false) => overlay::focus_moved(&win_ctx),
                WindowEvent::ScaleFactorChanged { .. } => overlay::reposition(&win_ctx),
                // Fallback: Tauri's own file-drop handler (only fires if Ash's
                // drop target couldn't be installed).
                WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) => {
                    let files = paths.iter().map(|p| p.to_string_lossy().into_owned()).collect();
                    let c = win_ctx.clone();
                    ctx::spawn("shelf-ingest", move || {
                        if shelf::ingest(&c, vec![win::drop::Dropped::Files(files)]) > 0 {
                            c.mood.pulse(ash_core::mood::Pulse::Happy);
                        }
                        events::emit_overlay(&c.app, events::SHELF, ());
                    });
                }
                WindowEvent::CloseRequested { api, .. } => api.prevent_close(),
                _ => {}
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Ash");

    app.run(|_app, event| {
        if let RunEvent::Exit = event {
            if let Some(c) = ctx::get() {
                services::ask::stop(c);
                services::hosted::stop(c);
                activity::stop(c);
            }
        }
    });
}

/// Autostart registry entry (release builds only, so dev builds never register).
fn sync_autostart(app: &tauri::AppHandle, wanted: bool) {
    if cfg!(debug_assertions) {
        return;
    }
    let launcher = app.autolaunch();
    let enabled = launcher.is_enabled().unwrap_or(false);
    let res = match (wanted, enabled) {
        (true, false) => launcher.enable(),
        (false, true) => launcher.disable(),
        _ => Ok(()),
    };
    if let Err(e) = res {
        log::warn!("autostart update failed: {e}");
    }
}

/// Apply changed settings to the running services.
pub(crate) fn apply_settings(ctx: &AppCtx, old: &Settings, new: &Settings) {
    if old.general.autostart != new.general.autostart {
        sync_autostart(&ctx.app, new.general.autostart);
    }
    if old.general.show_tray_icon != new.general.show_tray_icon {
        tray::set_visible(&ctx.app, new.general.show_tray_icon);
    }
    if old.general.offset_x != new.general.offset_x {
        overlay::reposition(ctx);
    }
    if old.activity != new.activity {
        activity::apply_settings(ctx, new);
    }
    if old.clipboard.history_size != new.clipboard.history_size {
        clipboard::apply_settings(ctx);
    }
    if old.system.efficiency != new.system.efficiency {
        system::on_power_change();
    }
    if old.apps != new.apps {
        ctx.apps.send(services::apps::Msg::SettingsChanged);
    }
    if old.bluetooth != new.bluetooth {
        ctx.bluetooth.send(services::bluetooth::Msg::SettingsChanged);
    }
    if old.web != new.web {
        if !new.web.block_ads {
            services::guard::rest();
        }
        if let Some(c) = ctx::get() {
            let c = c.clone();
            ctx::spawn("pages-anew", move || services::pages::restart_all(&c));
        }
    }
    notifications::apply_settings(ctx, old, new);
    mood::update_late_night(ctx);
}
