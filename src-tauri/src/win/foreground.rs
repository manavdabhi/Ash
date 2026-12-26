//! Which app is in front, and is it fullscreen?
//!
//! Privacy: only the process image path, its friendly name and the window
//! title are read; never window contents.

use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::OnceLock;

use parking_lot::Mutex;
use windows::core::PWSTR;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONULL};
use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Shell::{
    SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect, GetWindowTextW,
    GetWindowThreadProcessId, IsZoomed, GWL_STYLE, WS_CAPTION,
};
use windows::core::BOOL;

use super::{from_wide, pcwstr, wide};

/// The foreground window and the process behind it.
#[derive(Debug, Clone, PartialEq)]
pub struct FgWindow {
    pub hwnd: isize,
    pub pid: u32,
    pub path: String,
    /// File name, e.g. `Code.exe`.
    pub exe: String,
    pub title: String,
    pub class: String,
}

/// Shell surfaces that aren't "an app" (desktop, taskbar, Start, task view…).
const SHELL_CLASSES: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "Windows.UI.Core.CoreWindow",
    "XamlExplorerHostIslandWindow",
    "ForegroundStaging",
    "MultitaskingViewFrame",
    "TaskSwitcherWnd",
    "NotifyIconOverflowWindow",
    "TopLevelWindowForOverflowXamlIsland",
    "LockScreenControllerProxyWindow",
];

pub fn is_shell(fg: &FgWindow) -> bool {
    SHELL_CLASSES.contains(&fg.class.as_str())
        || (fg.exe.eq_ignore_ascii_case("explorer.exe") && fg.title.is_empty())
        || fg.exe.eq_ignore_ascii_case("LockApp.exe")
        || fg.exe.eq_ignore_ascii_case("ShellExperienceHost.exe")
        || fg.exe.eq_ignore_ascii_case("StartMenuExperienceHost.exe")
        || fg.exe.eq_ignore_ascii_case("SearchHost.exe")
}

pub fn class_name(h: HWND) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(h, &mut buf) };
    from_wide(&buf[..n.max(0) as usize])
}

pub fn window_title(h: isize) -> String {
    let mut buf = [0u16; 512];
    let n = unsafe { GetWindowTextW(HWND(h as *mut c_void), &mut buf) };
    from_wide(&buf[..n.max(0) as usize])
}

pub fn pid_of(h: HWND) -> u32 {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(h, Some(&mut pid)) };
    pid
}

/// Full image path of a process (works for elevated processes too).
pub fn process_path(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(handle);
        ok.ok()?;
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    }
}

pub fn file_name(path: &str) -> String {
    path.rsplit(['\\', '/']).next().unwrap_or(path).to_string()
}

/// UWP apps run inside ApplicationFrameHost.exe; the real app is a child window
/// owned by another process.
fn uwp_child_pid(h: HWND, host_pid: u32) -> Option<u32> {
    struct Search {
        host: u32,
        found: u32,
    }
    unsafe extern "system" fn cb(child: HWND, l: LPARAM) -> BOOL {
        let s = unsafe { &mut *(l.0 as *mut Search) };
        let pid = pid_of(child);
        if pid != 0 && pid != s.host {
            s.found = pid;
            return BOOL(0);
        }
        BOOL(1)
    }
    let mut s = Search { host: host_pid, found: 0 };
    unsafe {
        let _ = EnumChildWindows(Some(h), Some(cb), LPARAM(&mut s as *mut Search as isize));
    }
    (s.found != 0).then_some(s.found)
}

/// The program behind a window: its process id and path.
pub fn program(h: isize) -> Option<(u32, String)> {
    let h = HWND(h as *mut c_void);
    let pid = pid_of(h);
    let path = process_path(pid)?;
    if file_name(&path).eq_ignore_ascii_case("ApplicationFrameHost.exe") {
        if let Some((p, child)) = uwp_child_pid(h, pid).and_then(|c| Some((c, process_path(c)?))) {
            return Some((p, child));
        }
    }
    Some((pid, path))
}

pub fn is_shell_class(class: &str) -> bool {
    SHELL_CLASSES.contains(&class)
}

/// Handle and title only: enough to notice a change, and much cheaper.
pub fn glance() -> (isize, String) {
    let h = unsafe { GetForegroundWindow() }.0 as isize;
    (h, if h == 0 { String::new() } else { window_title(h) })
}

/// Describe the foreground window, or `None` when nothing is in front.
pub fn foreground() -> Option<FgWindow> {
    let h = unsafe { GetForegroundWindow() };
    if h.0.is_null() {
        return None;
    }
    let mut pid = pid_of(h);
    let mut path = process_path(pid)?;
    if file_name(&path).eq_ignore_ascii_case("ApplicationFrameHost.exe") {
        if let Some(child) = uwp_child_pid(h, pid) {
            if let Some(p) = process_path(child) {
                pid = child;
                path = p;
            }
        }
    }
    Some(FgWindow {
        hwnd: h.0 as isize,
        pid,
        exe: file_name(&path),
        path,
        title: window_title(h.0 as isize),
        class: class_name(h),
    })
}

/// Friendly name from the executable's version resource ("Visual Studio Code"),
/// falling back to the file name without `.exe`. Cached per path.
pub fn display_name(path: &str) -> String {
    static CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    let cache = CACHE.get_or_init(Default::default);
    if let Some(n) = cache.lock().get(path) {
        return n.clone();
    }
    let name = version_description(path)
        .filter(|s| !s.trim().is_empty() && s.len() < 80)
        .unwrap_or_else(|| {
            let f = file_name(path);
            f.strip_suffix(".exe").or_else(|| f.strip_suffix(".EXE")).unwrap_or(&f).to_string()
        });
    cache.lock().insert(path.to_string(), name.clone());
    name
}

fn version_description(path: &str) -> Option<String> {
    unsafe {
        let wpath = wide(path);
        let size = GetFileVersionInfoSizeW(pcwstr(&wpath), None);
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(pcwstr(&wpath), None, size, data.as_mut_ptr() as *mut c_void).ok()?;

        // Preferred language/codepage, then common fallbacks.
        let mut candidates = vec![];
        let key = wide("\\VarFileInfo\\Translation");
        let mut ptr: *mut c_void = std::ptr::null_mut();
        let mut len = 0u32;
        if VerQueryValueW(data.as_ptr() as *const c_void, pcwstr(&key), &mut ptr, &mut len).as_bool() && len >= 4 {
            let pair = std::slice::from_raw_parts(ptr as *const u16, 2);
            candidates.push(format!("{:04x}{:04x}", pair[0], pair[1]));
        }
        candidates.extend(["040904b0".to_string(), "040904e4".to_string(), "000004b0".to_string()]);
        for lang in candidates {
            let q = wide(&format!("\\StringFileInfo\\{lang}\\FileDescription"));
            let mut p: *mut c_void = std::ptr::null_mut();
            let mut l = 0u32;
            if VerQueryValueW(data.as_ptr() as *const c_void, pcwstr(&q), &mut p, &mut l).as_bool() && l > 1 {
                let s = std::slice::from_raw_parts(p as *const u16, l as usize);
                let text = from_wide(s).trim().to_string();
                if !text.is_empty() {
                    return Some(text);
                }
            }
        }
        None
    }
}

/// Is a fullscreen app or game in front on the primary monitor?
pub fn fullscreen_on_primary() -> bool {
    unsafe {
        let h = GetForegroundWindow();
        if h.0.is_null() || pid_of(h) == std::process::id() {
            return false;
        }
        let class = class_name(h);
        if SHELL_CLASSES.contains(&class.as_str()) {
            return false;
        }
        let mon = MonitorFromWindow(h, MONITOR_DEFAULTTONULL);
        if mon.is_invalid() {
            return false;
        }
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if !GetMonitorInfoW(mon, &mut info).as_bool() || info.dwFlags & 1 == 0 {
            return false; // not the primary monitor (MONITORINFOF_PRIMARY = 1)
        }
        // Exclusive-mode games and presentations.
        if let Ok(state) = SHQueryUserNotificationState() {
            if state == QUNS_RUNNING_D3D_FULL_SCREEN || state == QUNS_PRESENTATION_MODE {
                return true;
            }
            let _ = state == QUNS_BUSY;
        }
        // Borderless fullscreen: covers the whole monitor, no caption, not maximized.
        let mut r = RECT::default();
        if GetWindowRect(h, &mut r).is_err() {
            return false;
        }
        let m = info.rcMonitor;
        let covers = r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom;
        if !covers || IsZoomed(h).as_bool() {
            return false;
        }
        let style = GetWindowLongW(h, GWL_STYLE) as u32;
        if style & WS_CAPTION.0 == WS_CAPTION.0 {
            return false;
        }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut c_void, 4);
        cloaked == 0
    }
}
