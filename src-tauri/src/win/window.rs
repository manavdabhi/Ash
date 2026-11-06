//! Window-level helpers: owner window, DWM attributes, show/hide without
//! activation, focus hand-off, cursor and idle queries.

use std::ffi::c_void;

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_EXCLUDED_FROM_PEEK, DWMWA_TRANSITIONS_FORCEDISABLED,
    DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DWM_WINDOW_CORNER_PREFERENCE,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetLastInputInfo, LASTINPUTINFO, VK_LBUTTON};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, GetCursorPos, GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId,
    IsWindow, RegisterClassW, SetForegroundWindow, SetWindowPos, ShowWindowAsync, GUITHREADINFO, GUI_INMOVESIZE,
    HWND_TOPMOST, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_HIDE, SW_SHOWNOACTIVATE, WNDCLASSW, WS_EX_TOOLWINDOW, WS_POPUP,
};

use super::{pcwstr, wide};

pub fn hwnd(h: isize) -> HWND {
    HWND(h as *mut c_void)
}

unsafe extern "system" fn owner_proc(h: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe { DefWindowProcW(h, msg, w, l) }
}

/// A never-shown tool window used as the overlay's owner. Owned windows don't
/// get taskbar buttons and don't appear in Alt-Tab.
pub fn create_owner_window() -> Option<HWND> {
    unsafe {
        let instance = GetModuleHandleW(None).ok()?;
        let class = wide("AshOverlayOwner");
        let wc = WNDCLASSW {
            lpfnWndProc: Some(owner_proc),
            hInstance: instance.into(),
            lpszClassName: pcwstr(&class),
            ..Default::default()
        };
        RegisterClassW(&wc);
        let title = wide("Ash");
        CreateWindowExW(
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
        )
        .ok()
    }
}

/// DWM tweaks for the overlay: square corners (Windows 11 would otherwise
/// round and clip the transparent window), no Aero Peek, no show/hide fade.
pub fn apply_overlay_attributes(h: HWND) {
    unsafe {
        let pref: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_DONOTROUND;
        let _ = DwmSetWindowAttribute(
            h,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &pref as *const _ as *const c_void,
            std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
        );
        let yes: i32 = 1;
        for attr in [DWMWA_EXCLUDED_FROM_PEEK, DWMWA_TRANSITIONS_FORCEDISABLED] {
            let _ = DwmSetWindowAttribute(h, attr, &yes as *const _ as *const c_void, 4);
        }
    }
}

// The *Async variants never block the caller on the window's own (UI) thread.

pub fn hide(h: isize) {
    unsafe {
        let _ = ShowWindowAsync(hwnd(h), SW_HIDE);
    }
}

pub fn show_no_activate(h: isize) {
    unsafe {
        let _ = ShowWindowAsync(hwnd(h), SW_SHOWNOACTIVATE);
    }
    bring_topmost(h);
}

pub fn bring_topmost(h: isize) {
    unsafe {
        let _ = SetWindowPos(
            hwnd(h),
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
        );
    }
}

/// Does the foreground app hold mouse capture (as it does during a drag)?
/// While capture is held, making Ash hit-testable can't steal its clicks.
pub fn foreground_has_capture() -> bool {
    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() {
            return false;
        }
        let tid = GetWindowThreadProcessId(fg, None);
        let mut info = GUITHREADINFO { cbSize: std::mem::size_of::<GUITHREADINFO>() as u32, ..Default::default() };
        GetGUIThreadInfo(tid, &mut info).is_ok()
            && !info.hwndCapture.0.is_null()
            && (info.flags & GUI_INMOVESIZE).0 == 0
    }
}

pub fn foreground() -> isize {
    unsafe { GetForegroundWindow().0 as isize }
}

pub fn set_foreground(h: isize) -> bool {
    unsafe { IsWindow(Some(hwnd(h))).as_bool() && SetForegroundWindow(hwnd(h)).as_bool() }
}

/// Cursor position in physical screen pixels.
pub fn cursor_pos() -> Option<(i32, i32)> {
    let mut p = Default::default();
    unsafe { GetCursorPos(&mut p).ok().map(|_| (p.x, p.y)) }
}

pub fn left_button_down() -> bool {
    unsafe { (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0 }
}

/// Milliseconds since the last keyboard or mouse input (system-wide).
pub fn idle_ms() -> i64 {
    let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    unsafe {
        if GetLastInputInfo(&mut info).as_bool() {
            // Both are 32-bit tick counts; wrapping_sub handles the 49-day wrap.
            GetTickCount().wrapping_sub(info.dwTime) as i64
        } else {
            0
        }
    }
}
