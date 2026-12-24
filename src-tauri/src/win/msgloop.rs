//! One hidden window on its own thread receives every system notification Ash
//! cares about, so (almost) nothing polls:
//!
//! - foreground-window changes (WinEvent hook)
//! - a slow timer (activity time, idle check, fullscreen check): every 2 s
//!   while the PC is in use, 10 s when nobody touches it, off while the
//!   display is off or locked
//! - the first mouse movement after a rest, and nothing about the ones after it
//! - clipboard updates (`AddClipboardFormatListener`)
//! - battery, AC, battery-saver and display on/off changes (power-setting notifications)
//! - display / DPI / work-area changes
//! - lock / unlock, sleep / resume, shutdown

use std::cell::Cell;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::DataExchange::AddClipboardFormatListener;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Power::{RegisterPowerSettingNotification, POWERBROADCAST_SETTING};
use windows::Win32::System::RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION};
use windows::Win32::System::SystemServices::{
    GUID_ACDC_POWER_SOURCE, GUID_BATTERY_PERCENTAGE_REMAINING, GUID_POWER_SAVING_STATUS, GUID_SESSION_DISPLAY_STATUS,
};
use windows::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
use windows::Win32::UI::Input::{RegisterRawInputDevices, RAWINPUTDEVICE, RIDEV_INPUTSINK, RIDEV_REMOVE};
use windows::Win32::UI::WindowsAndMessaging::{
    KillTimer, PostMessageW, SetCoalescableTimer, WM_APP, WM_INPUT, WM_TIMECHANGE,
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW, TranslateMessage,
    DEVICE_NOTIFY_WINDOW_HANDLE, EVENT_SYSTEM_FOREGROUND, MSG, PBT_APMRESUMEAUTOMATIC, PBT_APMSUSPEND,
    PBT_POWERSETTINGCHANGE, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS, WM_CLIPBOARDUPDATE, WM_DISPLAYCHANGE,
    WM_DPICHANGED, WM_ENDSESSION, WM_POWERBROADCAST, WM_SETTINGCHANGE, WM_TIMER, WM_WTSSESSION_CHANGE, WNDCLASSW,
    WS_EX_TOOLWINDOW, WS_POPUP,
};

use super::{pcwstr, wide, window};
use crate::overlay;
use crate::services;
use ash_core::rest::Why;

static MSG_HWND: AtomicIsize = AtomicIsize::new(0);
const TICK_TIMER: usize = 1;
const WM_ARM_MOUSE: u32 = WM_APP + 1;

/// How often the tick runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pace {
    Active,
    /// Nobody has touched the PC for a while.
    Quiet,
    /// Locked, asleep or display off.
    Off,
}

thread_local! {
    static PACE: Cell<Option<Pace>> = const { Cell::new(None) };
}

/// Change the tick's pace (event thread only). The tolerance lets Windows run
/// the tick together with other programs' work instead of waking the CPU for it.
fn set_pace(p: Pace) {
    let h = window::hwnd(hwnd());
    if PACE.replace(Some(p)) == Some(p) {
        return;
    }
    unsafe {
        match p {
            Pace::Active => SetCoalescableTimer(Some(h), TICK_TIMER, 2000, None, 500),
            Pace::Quiet => SetCoalescableTimer(Some(h), TICK_TIMER, 10_000, None, 2000),
            Pace::Off => {
                let _ = KillTimer(Some(h), TICK_TIMER);
                0
            }
        };
    }
}

// ───────────── waking on the mouse ─────────────

/// Where the cursor rests (packed), and whether Windows is asked to report it moving.
static REST_X: AtomicU32 = AtomicU32::new(0);
static REST_Y: AtomicU32 = AtomicU32::new(0);
static ARMED: AtomicBool = AtomicBool::new(false);
static NO_RAW_INPUT: AtomicBool = AtomicBool::new(false);

/// Wake the cursor watcher (`overlay::nudge_watch`) once the mouse moves away
/// from `pos` or a button is pressed. `false`: not possible, keep polling.
pub fn wait_for_mouse(pos: (i32, i32)) -> bool {
    if hwnd() == 0 || NO_RAW_INPUT.load(Ordering::Relaxed) {
        return false;
    }
    REST_X.store(pos.0 as u32, Ordering::Relaxed);
    REST_Y.store(pos.1 as u32, Ordering::Relaxed);
    if ARMED.load(Ordering::Relaxed) {
        return true;
    }
    unsafe { PostMessageW(Some(window::hwnd(hwnd())), WM_ARM_MOUSE, WPARAM(0), LPARAM(0)) }.is_ok()
}

fn moved() -> bool {
    window::cursor_pos()
        .is_some_and(|(x, y)| (x as u32, y as u32) != (REST_X.load(Ordering::Relaxed), REST_Y.load(Ordering::Relaxed)))
}

/// Ask for mouse input (or stop asking). Ash only learns *that* the mouse was
/// used; the input itself is never read.
fn listen_for_mouse(on: bool) -> bool {
    let device = RAWINPUTDEVICE {
        usUsagePage: 1, // generic desktop
        usUsage: 2,     // mouse
        dwFlags: if on { RIDEV_INPUTSINK } else { RIDEV_REMOVE },
        hwndTarget: if on { window::hwnd(hwnd()) } else { HWND::default() },
    };
    unsafe { RegisterRawInputDevices(&[device], std::mem::size_of::<RAWINPUTDEVICE>() as u32) }.is_ok()
}

fn arm_mouse() {
    if !ARMED.load(Ordering::Relaxed) {
        if !listen_for_mouse(true) {
            log::warn!("mouse wake-up unavailable; polling instead");
            NO_RAW_INPUT.store(true, Ordering::Relaxed);
            overlay::nudge_watch();
            return;
        }
        ARMED.store(true, Ordering::Relaxed);
    }
    // It may have moved while this message was on its way.
    if moved() {
        mouse_used();
    }
}

fn mouse_used() {
    if ARMED.swap(false, Ordering::Relaxed) {
        listen_for_mouse(false);
        overlay::nudge_watch();
        // Back at the PC: catch up right away.
        if PACE.get() == Some(Pace::Quiet) {
            tick();
        }
    }
}

fn tick() {
    // Input to programs run as administrator isn't reported to Ash.
    if ARMED.load(Ordering::Relaxed) && moved() {
        mouse_used();
    }
    set_pace(services::on_tick());
}

/// Hidden or shown for a reason of Windows' own.
fn rest(why: Why, on: bool) {
    set_pace(services::on_rest(why, on));
}

unsafe fn on_power_setting(l: LPARAM) {
    let Some(s) = (unsafe { (l.0 as *const POWERBROADCAST_SETTING).as_ref() }) else { return };
    if s.PowerSetting == GUID_SESSION_DISPLAY_STATUS {
        // 0 = off, 1 = on, 2 = dimmed.
        rest(Why::DisplayOff, s.Data[0] == 0);
    } else {
        services::system::on_power_change();
    }
}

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
        WM_TIMER if w.0 == TICK_TIMER => tick(),
        WM_ARM_MOUSE => arm_mouse(),
        WM_INPUT => mouse_used(),
        WM_TIMECHANGE => services::reminders::changed(),
        WM_CLIPBOARDUPDATE => services::clipboard::on_clipboard_update(),
        WM_POWERBROADCAST => match w.0 as u32 {
            PBT_POWERSETTINGCHANGE => unsafe { on_power_setting(l) },
            PBT_APMPOWERSTATUSCHANGE => services::system::on_power_change(),
            PBT_APMSUSPEND => rest(Why::Suspended, true),
            PBT_APMRESUMEAUTOMATIC => rest(Why::Suspended, false),
            _ => {}
        },
        WM_WTSSESSION_CHANGE => match w.0 {
            WTS_SESSION_LOCK => rest(Why::Locked, true),
            WTS_SESSION_UNLOCK => rest(Why::Locked, false),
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

        set_pace(Pace::Active);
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
            log::warn!("foreground hook failed; falling back to the tick");
        }
        if AddClipboardFormatListener(hwnd).is_err() {
            log::warn!("clipboard listener failed");
        }
        for guid in [
            GUID_BATTERY_PERCENTAGE_REMAINING,
            GUID_ACDC_POWER_SOURCE,
            GUID_POWER_SAVING_STATUS,
            GUID_SESSION_DISPLAY_STATUS,
        ] {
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
