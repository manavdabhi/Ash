//! Holding other programs' windows on Ash's card: which apps are installed,
//! which windows are open, taking one over and giving it back as it was.
//!
//! A window stays its program's own top-level window; it is only moved,
//! sized, shown and hidden. (Making it a child of Ash would tie the two
//! programs' keyboards together, so that one that hangs would hang the other.)

use std::ffi::c_void;
use std::sync::atomic::{AtomicIsize, Ordering};

use serde::{Deserialize, Serialize};
use windows::core::{Interface, BOOL, GUID, PWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, PROPERTYKEY, RECT, SIZE, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{ClientToScreen, DeleteObject};
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_INPROC_SERVER};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::Shell::{
    BHID_EnumItems, DefSubclassProc, IEnumShellItems, IShellItem, IShellItem2, IShellItemImageFactory, ITaskbarList,
    SHCreateItemFromParsingName, SetWindowSubclass, TaskbarList, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING, SIIGBF_ICONONLY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindow, GetWindowLongW, GetWindowPlacement, GetWindowRect, IsIconic, IsWindow, IsWindowVisible, IsZoomed,
    PostMessageW, SetWindowLongW, SetWindowPlacement, SetWindowPos, ShowWindowAsync, GWL_EXSTYLE, GWL_STYLE, GW_OWNER, HWND_NOTOPMOST,
    HWND_TOPMOST, SET_WINDOW_POS_FLAGS, SWP_ASYNCWINDOWPOS, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
    SW_HIDE, SW_SHOWNOACTIVATE, WINDOWPLACEMENT, WINDOWPOS, WM_CLOSE, WM_WINDOWPOSCHANGING, WS_CAPTION, WS_CHILD, WS_EX_APPWINDOW,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_THICKFRAME,
};

use super::window::hwnd;
use super::{foreground, icons, pcwstr, shell, wide};

/// Where a Start menu entry leads (System.Link.TargetParsingPath).
const LINK_TARGET: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0xB9B4B3FC_2B51_4A42_B5D8_324146AFCF25), pid: 2 };
const APP_ID: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0x9F4C2855_9F79_4B39_A8D0_E1D42DE1D5F3), pid: 5 };

unsafe fn taken(s: PWSTR) -> Option<String> {
    unsafe {
        let text = s.to_string().ok();
        CoTaskMemFree(Some(s.0 as *const c_void));
        text.filter(|t| !t.is_empty())
    }
}

// ───────────── what is installed ─────────────

/// Everything Windows lists under "All apps": (id, name).
pub fn installed() -> Vec<(String, String)> {
    shell::init_com();
    let mut out = vec![];
    unsafe {
        let path = wide("shell:AppsFolder");
        let folder: IShellItem = match SHCreateItemFromParsingName(pcwstr(&path), None) {
            Ok(f) => f,
            Err(e) => {
                log::warn!("apps: can't list them: {e}");
                return out;
            }
        };
        let Ok(list) = folder.BindToHandler::<_, IEnumShellItems>(None, &BHID_EnumItems) else { return out };
        loop {
            let mut item = [None];
            let mut n = 0;
            if list.Next(&mut item, Some(&mut n)).is_err() || n == 0 {
                break;
            }
            let Some(item) = item[0].take() else { break };
            let id = item.GetDisplayName(SIGDN_PARENTRELATIVEPARSING).ok().and_then(|s| taken(s));
            let name = item.GetDisplayName(SIGDN_NORMALDISPLAY).ok().and_then(|s| taken(s));
            if let (Some(id), Some(name)) = (id, name) {
                out.push((id, name));
            }
        }
    }
    out
}

fn item(id: &str) -> Option<IShellItem> {
    let path = wide(&format!("shell:AppsFolder\\{id}"));
    unsafe { SHCreateItemFromParsingName(pcwstr(&path), None).ok() }
}

/// Its icon as PNG.
pub fn app_icon(id: &str) -> Option<Vec<u8>> {
    shell::init_com();
    unsafe {
        let f: IShellItemImageFactory = item(id)?.cast().ok()?;
        let bitmap = f.GetImage(SIZE { cx: 48, cy: 48 }, SIIGBF_ICONONLY).ok()?;
        let png = icons::bitmap_png(bitmap);
        let _ = DeleteObject(bitmap.into());
        png
    }
}

/// The program file it starts, for ordinary (not Store) apps.
pub fn app_program(id: &str) -> Option<String> {
    shell::init_com();
    unsafe { item(id)?.cast::<IShellItem2>().ok()?.GetString(&LINK_TARGET).ok().and_then(|s| taken(s)) }
}

// ───────────── what is open ─────────────

unsafe extern "system" fn collect(h: HWND, l: LPARAM) -> BOOL {
    unsafe { &mut *(l.0 as *mut Vec<isize>) }.push(h.0 as isize);
    BOOL(1)
}

/// The main windows of apps, front to back.
pub fn windows() -> Vec<isize> {
    let mut all: Vec<isize> = vec![];
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut all as *mut _ as isize));
    }
    all.retain(|h| is_app(*h));
    all
}

/// Would this window have a button in the taskbar?
pub fn is_app(h: isize) -> bool {
    let w = hwnd(h);
    unsafe {
        if !IsWindowVisible(w).as_bool() || foreground::pid_of(w) == std::process::id() {
            return false;
        }
        let (style, ex) = (GetWindowLongW(w, GWL_STYLE) as u32, GetWindowLongW(w, GWL_EXSTYLE) as u32);
        let owned = GetWindow(w, GW_OWNER).is_ok_and(|o| !o.0.is_null());
        if style & WS_CHILD.0 != 0 || ex & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) != 0 || (owned && ex & WS_EX_APPWINDOW.0 == 0) {
            return false;
        }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(w, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut c_void, 4);
        let mut r = RECT::default();
        let _ = GetWindowRect(w, &mut r);
        let big = IsIconic(w).as_bool() || (r.right - r.left > 160 && r.bottom - r.top > 100);
        cloaked == 0 && big && !foreground::is_shell_class(&foreground::class_name(w))
    }
}

pub fn exists(h: isize) -> bool {
    unsafe { IsWindow(Some(hwnd(h))).as_bool() }
}

pub fn is_visible(h: isize) -> bool {
    unsafe { IsWindowVisible(hwnd(h)).as_bool() }
}

/// The app id a window says it belongs to.
pub fn window_app_id(h: isize) -> Option<String> {
    shell::init_com();
    unsafe {
        let store: IPropertyStore = SHGetPropertyStoreForWindow(hwnd(h)).ok()?;
        let v = store.GetValue(&APP_ID).ok()?;
        Some(v.to_string()).filter(|s| !s.is_empty())
    }
}

// ───────────── taking one over ─────────────

/// Everything needed to give a window back as it was, even by another Ash
/// after this one crashed.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Kept {
    pub hwnd: isize,
    pub pid: u32,
    style: u32,
    ex: u32,
    /// Where it was, unmaximised, and whether it was maximised.
    rect: [i32; 4],
    maximised: bool,
}

const QUIET: SET_WINDOW_POS_FLAGS = SET_WINDOW_POS_FLAGS(SWP_NOACTIVATE.0 | SWP_ASYNCWINDOWPOS.0);

/// Does it have Windows' own title bar (rather than drawing its own)?
fn has_title_bar(w: HWND, style: u32) -> bool {
    unsafe {
        let (mut r, mut p) = (RECT::default(), POINT::default());
        style & WS_CAPTION.0 == WS_CAPTION.0
            && !IsIconic(w).as_bool()
            && GetWindowRect(w, &mut r).is_ok()
            && ClientToScreen(w, &mut p).as_bool()
            && p.y - r.top > 20
            && foreground::class_name(w) != "ApplicationFrameWindow"
    }
}

/// Take a window off the desktop and its button out of the taskbar. It is
/// hidden afterwards. Fails for programs that run as administrator.
pub fn take(h: isize) -> Result<Kept, String> {
    let w = hwnd(h);
    unsafe {
        let nothing = SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
        if SetWindowPos(w, None, 0, 0, 0, 0, nothing).is_err() {
            return Err("It runs as administrator, so Windows doesn't let Ash hold it.".into());
        }
        let mut place = WINDOWPLACEMENT { length: std::mem::size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
        let _ = GetWindowPlacement(w, &mut place);
        let (style, ex) = (GetWindowLongW(w, GWL_STYLE) as u32, GetWindowLongW(w, GWL_EXSTYLE) as u32);
        let r = place.rcNormalPosition;
        let kept = Kept { hwnd: h, pid: foreground::pid_of(w), style, ex, rect: [r.left, r.top, r.right, r.bottom], maximised: IsZoomed(w).as_bool() };
        if IsIconic(w).as_bool() {
            let _ = ShowWindowAsync(w, SW_SHOWNOACTIVATE);
            wait(|| !IsIconic(w).as_bool());
        }
        let bar = has_title_bar(w, style);
        let _ = ShowWindowAsync(w, SW_HIDE);
        wait(|| !is_visible(h));
        SetWindowLongW(w, GWL_EXSTYLE, ((ex & !WS_EX_APPWINDOW.0) | WS_EX_TOOLWINDOW.0) as i32);
        if bar {
            SetWindowLongW(w, GWL_STYLE, (GetWindowLongW(w, GWL_STYLE) as u32 & !(WS_CAPTION.0 | WS_THICKFRAME.0)) as i32);
            let _ = SetWindowPos(w, None, 0, 0, 0, 0, SWP_FRAMECHANGED | nothing);
        }
        taskbar(h, false);
        Ok(kept)
    }
}

/// As it was, on the desktop.
pub fn give_back(k: &Kept) {
    let w = hwnd(k.hwnd);
    if !exists(k.hwnd) || foreground::pid_of(w) != k.pid {
        return;
    }
    if ABOVE.load(Ordering::Relaxed) == k.hwnd {
        ABOVE.store(0, Ordering::Relaxed);
    }
    unsafe {
        let _ = ShowWindowAsync(w, SW_HIDE);
        wait(|| !is_visible(k.hwnd));
        // What it changed itself meanwhile stays; only Ash's changes go.
        let frame = WS_CAPTION.0 | WS_THICKFRAME.0;
        SetWindowLongW(w, GWL_STYLE, (GetWindowLongW(w, GWL_STYLE) as u32 & !frame | k.style & frame) as i32);
        let marks = WS_EX_APPWINDOW.0 | WS_EX_TOOLWINDOW.0;
        SetWindowLongW(w, GWL_EXSTYLE, (GetWindowLongW(w, GWL_EXSTYLE) as u32 & !marks | k.ex & marks) as i32);
        let z = if k.ex & WS_EX_TOPMOST.0 != 0 { HWND_TOPMOST } else { HWND_NOTOPMOST };
        let _ = SetWindowPos(w, Some(z), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED | QUIET);
        let [left, top, right, bottom] = k.rect;
        let place = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            flags: windows::Win32::UI::WindowsAndMessaging::WPF_ASYNCWINDOWPLACEMENT,
            // 3: maximised, 4: as it is, without the keyboard.
            showCmd: if k.maximised { 3 } else { 4 },
            rcNormalPosition: RECT { left, top, right, bottom },
            ..Default::default()
        };
        let _ = SetWindowPlacement(w, &place);
        taskbar(k.hwnd, true);
    }
}

fn wait(done: impl Fn() -> bool) {
    for _ in 0..25 {
        if done() {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

fn taskbar(h: isize, on: bool) {
    shell::init_com();
    unsafe {
        let Ok(t) = CoCreateInstance::<_, ITaskbarList>(&TaskbarList, None, CLSCTX_INPROC_SERVER) else { return };
        let _ = t.HrInit();
        let _ = if on { t.AddTab(hwnd(h)) } else { t.DeleteTab(hwnd(h)) };
    }
}

pub fn hide(h: isize) {
    let _ = ABOVE.compare_exchange(h, 0, Ordering::Relaxed, Ordering::Relaxed);
    unsafe {
        let _ = ShowWindowAsync(hwnd(h), SW_HIDE);
    }
}

/// Ask it to close, as its own X does: it may want to save first.
pub fn close(h: isize) {
    unsafe {
        let _ = PostMessageW(Some(hwnd(h)), WM_CLOSE, WPARAM(0), LPARAM(0));
    }
}

/// What can be seen of it: Windows' invisible resizing borders don't count.
pub fn seen_rect(h: isize) -> Option<[i32; 4]> {
    let mut r = RECT::default();
    unsafe {
        let ok = DwmGetWindowAttribute(hwnd(h), DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as *mut c_void, std::mem::size_of::<RECT>() as u32);
        if ok.is_err() {
            GetWindowRect(hwnd(h), &mut r).ok()?;
        }
    }
    Some([r.left, r.top, r.right - r.left, r.bottom - r.top])
}

/// Neither minimised nor maximised.
pub fn is_plain(h: isize) -> bool {
    unsafe { !IsIconic(hwnd(h)).as_bool() && !IsZoomed(hwnd(h)).as_bool() }
}

/// Lay it over the card at `[x, y, w, h]` (screen pixels), above Ash.
pub fn lay(h: isize, at: [i32; 4], ash: isize) {
    let w = hwnd(h);
    ABOVE.store(h, Ordering::Relaxed);
    unsafe {
        if !is_visible(h) || !is_plain(h) {
            let _ = ShowWindowAsync(w, SW_SHOWNOACTIVATE);
        }
        let mut r = RECT::default();
        let mut edge = [0; 4];
        if let (Ok(()), true, Some(s)) = (GetWindowRect(w, &mut r), is_visible(h) && is_plain(h), seen_rect(h)) {
            edge = [s[0] - r.left, s[1] - r.top, r.right - s[0] - s[2], r.bottom - s[1] - s[3]].map(|v| if (0..=24).contains(&v) { v } else { 0 });
        }
        let _ = SetWindowPos(w, Some(HWND_TOPMOST), at[0] - edge[0], at[1] - edge[1], at[2] + edge[0] + edge[2], at[3] + edge[1] + edge[3], QUIET);
        // Ash goes right beneath it (see `keep_beneath`).
        let _ = SetWindowPos(hwnd(ash), Some(w), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | QUIET);
    }
}

// ───────────── Ash stays beneath ─────────────

/// The window that lies on the card right now.
static ABOVE: AtomicIsize = AtomicIsize::new(0);

unsafe extern "system" fn beneath(h: HWND, msg: u32, w: WPARAM, l: LPARAM, _id: usize, _data: usize) -> LRESULT {
    if msg == WM_WINDOWPOSCHANGING {
        let above = ABOVE.load(Ordering::Relaxed);
        if above != 0 && exists(above) {
            let p = unsafe { &mut *(l.0 as *mut WINDOWPOS) };
            if p.flags.0 & SWP_NOZORDER.0 == 0 {
                p.hwndInsertAfter = hwnd(above);
            }
        }
    }
    unsafe { DefSubclassProc(h, msg, w, l) }
}

/// Clicking Ash would bring it in front of the app that lies on its card.
/// Main thread only.
pub fn keep_beneath(ash: HWND) {
    unsafe {
        let _ = SetWindowSubclass(ash, Some(beneath), 1, 0);
    }
}
