//! One hidden window on its own thread receives every system notification Ash
//! cares about, so nothing polls:
//!
//! - foreground-window changes (WinEvent hook)
//! - a 1-second timer (activity time, idle check, fullscreen check)
//! - clipboard updates (`AddClipboardFormatListener`)
//! - battery / AC changes (power-setting notifications)
//! - display / DPI / work-area changes
//! - lock / unlock, sleep / resume, shutdown

use std::sync::atomic::{AtomicIsize, Ordering};

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::DataExchange::AddClipboardFormatListener;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Power::RegisterPowerSettingNotification;
use windows::Win32::System::RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION};
use windows::Win32::System::SystemServices::{GUID_ACDC_POWER_SOURCE, GUID_BATTERY_PERCENTAGE_REMAINING};
use windows::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW, SetTimer, TranslateMessage,
    DEVICE_NOTIFY_WINDOW_HANDLE, EVENT_SYSTEM_FOREGROUND, MSG, PBT_APMRESUMEAUTOMATIC, PBT_APMSUSPEND,
    PBT_POWERSETTINGCHANGE, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS, WM_CLIPBOARDUPDATE, WM_DISPLAYCHANGE,
    WM_DPICHANGED, WM_ENDSESSION, WM_POWERBROADCAST, WM_SETTINGCHANGE, WM_TIMER, WM_WTSSESSION_CHANGE, WNDCLASSW,
    WS_EX_TOOLWINDOW, WS_POPUP,
};

use super::{pcwstr, wide};
use crate::services;

static MSG_HWND: AtomicIsize = AtomicIsize::new(0);
const TICK_TIMER: usize = 1;

const PBT_APMPOWERSTATUSCHANGE: u32 = 0x000A;
const WTS_SESSION_LOCK: usize = 0x7;
const WTS_SESSION_UNLOCK: usize = 0x8;

/// The hidden window (also used as the clipboard owner when Ash copies).
pub fn hwnd() -> isize {
    MSG_HWND.load(Ordering::Relaxed)
}

unsafe extern "system" fn on_win_event(
    _hook: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    _id_object: i32,
    _id_child: i32,
    _thread: u32,
    _time: u32,
) {
    if event == EVENT_SYSTEM_FOREGROUND {
        services::on_foreground_changed(hwnd.0 as isize);
    }
}

unsafe extern "system" fn wndproc(h: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match msg {
        WM_TIMER if w.0 == TICK_TIMER => services::on_tick(),
        WM_CLIPBOARDUPDATE => services::clipboard::on_clipboard_update(),
        WM_POWERBROADCAST => match w.0 as u32 {
            PBT_POWERSETTINGCHANGE | PBT_APMPOWERSTATUSCHANGE => services::system::on_power_change(),
            PBT_APMSUSPEND => services::on_session_lock(true),
            PBT_APMRESUMEAUTOMATIC => services::on_session_lock(false),
            _ => {}
        },
        WM_WTSSESSION_CHANGE => match w.0 {
            WTS_SESSION_LOCK => services::on_session_lock(true),
            WTS_SESSION_UNLOCK => services::on_session_lock(false),
            _ => {}
        },
        WM_DISPLAYCHANGE | WM_DPICHANGED | WM_SETTINGCHANGE => services::on_display_change(),
        WM_ENDSESSION => services::on_shutdown(),
        _ => {}
    }
    unsafe { DefWindowProcW(h, msg, w, l) }
}

/// Start the event thread. Returns immediately.
pub fn start() {
    crate::ctx::spawn("win-events", || unsafe {
        let Ok(instance) = GetModuleHandleW(None) else { return };
        let class = wide("AshEvents");
        let wc = WNDCLASSW {
            lpfnWndProc: Some(wndproc),
            hInstance: instance.into(),
            lpszClassName: pcwstr(&class),
            ..Default::default()
        };
        RegisterClassW(&wc);
        let title = wide("Ash events");
        // A hidden top-level window (not message-only) so it also receives
        // broadcasts such as WM_DISPLAYCHANGE and WM_SETTINGCHANGE.
        let Ok(hwnd) = CreateWindowExW(
            WS_EX_TOOLWINDOW,
            pcwstr(&class),
            pcwstr(&title),
            WS_POPUP,
            0,
            0,
            0,
            0,
            None,
            None,
            Some(instance.into()),
            None,
        ) else {
            log::error!("could not create the event window");
            return;
        };
        MSG_HWND.store(hwnd.0 as isize, Ordering::Relaxed);

        SetTimer(Some(hwnd), TICK_TIMER, 1000, None);
        let hook = SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            Some(on_win_event),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        );
        if hook.is_invalid() {
            log::warn!("foreground hook failed; falling back to the 1 s tick");
        }
        if AddClipboardFormatListener(hwnd).is_err() {
            log::warn!("clipboard listener failed");
        }
        for guid in [GUID_BATTERY_PERCENTAGE_REMAINING, GUID_ACDC_POWER_SOURCE] {
            let _ = RegisterPowerSettingNotification(
                windows::Win32::Foundation::HANDLE(hwnd.0),
                &guid,
                DEVICE_NOTIFY_WINDOW_HANDLE,
            );
        }
        let _ = WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION);
        log::info!("event window ready");

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    });
}
