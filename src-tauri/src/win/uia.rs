//! Reads "Allow?" cards in the windows of the AI apps you connected, and
//! presses their buttons for you, through UI Automation (what screen readers
//! use). It looks at button names, and at the text of a card only once a
//! yes/no pair was found there.

use std::collections::{HashMap, HashSet};
use std::ffi::c_void;

use ash_core::approvals::{choose, describe, is_yes, label, AiApp, NO_LINE};
use windows::core::{Interface, BOOL};
use windows::Win32::Foundation::{CloseHandle, FILETIME, HWND, LPARAM};
use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    AccessibleObjectFromWindow, CUIAutomation8, IAccessible, IUIAutomation, IUIAutomation2, IUIAutomationCacheRequest, IUIAutomationCondition, IUIAutomationElement,
    IUIAutomationInvokePattern, IUIAutomationTreeWalker, TreeScope_Descendants, TreeScope_Element, UIA_BoundingRectanglePropertyId, UIA_ButtonControlTypeId,
    UIA_ControlTypePropertyId, UIA_DocumentControlTypeId, UIA_InvokePatternId, UIA_IsEnabledPropertyId, UIA_NamePropertyId,
    UIA_TextControlTypeId, UIA_WindowControlTypeId,
};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId, IsHungAppWindow, IsIconic, OBJID_CLIENT, IsWindowVisible, SetForegroundWindow, ShowWindow, SW_RESTORE,
};

use super::foreground::window_title;
use super::from_wide;

// ───────────── which windows ─────────────

/// The running programs that may be one of these apps: process id → name.
pub fn processes(apps: &[AiApp]) -> HashMap<u32, String> {
    let mut out = HashMap::new();
    let web = apps.iter().any(|a| *a != AiApp::Antigravity);
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snap, &mut e).is_ok();
        while more {
            let exe = from_wide(&e.szExeFile);
            if apps.iter().any(|a| a.owns(&exe)) || (web && is_browser(&exe)) {
                out.insert(e.th32ProcessID, exe);
            }
            more = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    out
}

fn is_browser(exe: &str) -> bool {
    exe.eq_ignore_ascii_case("chrome.exe") || exe.eq_ignore_ascii_case("msedge.exe")
}

/// Processor time these have used so far, in ms. A question only ever appears
/// when its app did something.
pub fn busy_ms(pids: impl Iterator<Item = u32>) -> u64 {
    let mut total = 0;
    for pid in pids {
        unsafe {
            let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { continue };
            let (mut a, mut b, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
            if GetProcessTimes(h, &mut a, &mut b, &mut kernel, &mut user).is_ok() {
                let t = |f: FILETIME| ((f.dwHighDateTime as u64) << 32 | f.dwLowDateTime as u64) / 10_000;
                total += t(kernel) + t(user);
            }
            let _ = CloseHandle(h);
        }
    }
    total
}

unsafe extern "system" fn collect(h: HWND, out: LPARAM) -> BOOL {
    unsafe {
        if IsWindowVisible(h).as_bool() {
            (*(out.0 as *mut Vec<isize>)).push(h.0 as isize);
        }
    }
    true.into()
}

struct Pages {
    pid: u32,
    found: Vec<isize>,
}

unsafe extern "system" fn collect_own(h: HWND, out: LPARAM) -> BOOL {
    unsafe {
        let pages = &mut *(out.0 as *mut Pages);
        let mut pid = 0;
        GetWindowThreadProcessId(h, Some(&mut pid));
        if pid == pages.pid {
            let _ = EnumChildWindows(Some(h), Some(collect_pages), LPARAM(&mut pages.found as *mut _ as isize));
        }
    }
    true.into()
}

/// The windows inside a window that hold a page.
unsafe extern "system" fn collect_pages(h: HWND, out: LPARAM) -> BOOL {
    unsafe {
        let mut class = [0u16; 64];
        let n = GetClassNameW(h, &mut class) as usize;
        if String::from_utf16_lossy(&class[..n]) == "Chrome_RenderWidgetHostHWND" {
            (*(out.0 as *mut Vec<isize>)).push(h.0 as isize);
        }
    }
    true.into()
}

/// Installed from the browser as an app of its own (not an ordinary tab)?
fn is_web_app(h: isize) -> bool {
    unsafe {
        let Ok(store) = SHGetPropertyStoreForWindow::<IPropertyStore>(HWND(h as *mut c_void)) else { return false };
        store.GetValue(&PKEY_AppUserModel_ID).is_ok_and(|v| v.to_string().contains("_crx_"))
    }
}

/// The apps' windows, whether covered, minimised or in front.
pub fn windows_of(apps: &[AiApp], processes: &HashMap<u32, String>) -> Vec<(AiApp, isize)> {
    let mut all: Vec<isize> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut all as *mut _ as isize));
    }
    all.into_iter()
        .filter_map(|h| {
            let mut pid = 0;
            unsafe { GetWindowThreadProcessId(HWND(h as *mut c_void), Some(&mut pid)) };
            let exe = processes.get(&pid)?;
            let title = window_title(h);
            let app = if is_browser(exe) {
                apps.iter().find(|a| a.owns_web_app(&title)).filter(|_| is_web_app(h))
            } else {
                apps.iter().find(|a| a.owns(exe)).filter(|_| !title.is_empty())
            };
            Some((*app?, h))
        })
        .collect()
}

/// Bring a window to the front.
pub fn show(h: isize) {
    let h = HWND(h as *mut c_void);
    unsafe {
        if IsIconic(h).as_bool() {
            let _ = ShowWindow(h, SW_RESTORE);
        }
        let _ = SetForegroundWindow(h);
    }
}

// ───────────── the question ─────────────

/// A question on screen, with its real buttons.
pub struct Found {
    pub title: String,
    pub detail: String,
    pub yes: String,
    pub no: String,
    pub always: Option<String>,
    yes_el: IUIAutomationElement,
    no_el: IUIAutomationElement,
    always_el: Option<IUIAutomationElement>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Press {
    Yes,
    No,
    Always,
}

impl Found {
    /// The same question, word for word, with the same buttons? (Where the
    /// title ends may differ: a minimised window has no lines to go by.)
    pub fn same(&self, title: &str, detail: &str, yes: &str, no: &str, always: Option<&str>) -> bool {
        format!("{} {}", self.title, self.detail).trim() == format!("{title} {detail}").trim() && self.yes == yes && self.no == no && self.always.as_deref() == always
    }

    pub fn press(&self, what: Press) -> windows::core::Result<()> {
        let el = match what {
            Press::Yes => &self.yes_el,
            Press::No => &self.no_el,
            Press::Always => self.always_el.as_ref().unwrap_or(&self.yes_el),
        };
        unsafe { el.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId)?.Invoke() }
    }
}

pub struct Reader {
    uia: IUIAutomation,
    buttons: IUIAutomationCondition,
    texts: IUIAutomationCondition,
    names: IUIAutomationCacheRequest,
    walker: IUIAutomationTreeWalker,
}

/// How long an app gets to bring its answers up to date.
const CATCH_UP: std::time::Duration = std::time::Duration::from_millis(90);
/// How far up from a button its card is looked for.
const CLIMB: usize = 7;
/// A card doesn't hold more texts than this; a whole conversation does.
const MOST_TEXTS: i32 = 90;

impl Reader {
    /// Call on a multi-threaded COM thread.
    pub fn new() -> windows::core::Result<Reader> {
        unsafe {
            let uia: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
            // An app that hangs mustn't hang Ash's reader with it.
            if let Ok(u) = uia.cast::<IUIAutomation2>() {
                let _ = u.SetConnectionTimeout(2000);
                let _ = u.SetTransactionTimeout(3000);
            }
            let kind = |id: i32| uia.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(id));
            let enabled = uia.CreatePropertyCondition(UIA_IsEnabledPropertyId, &VARIANT::from(true))?;
            let buttons = uia.CreateAndCondition(&kind(UIA_ButtonControlTypeId.0)?, &enabled)?;
            let texts = kind(UIA_TextControlTypeId.0)?;
            let names = uia.CreateCacheRequest()?;
            names.AddProperty(UIA_NamePropertyId)?;
            names.AddProperty(UIA_ControlTypePropertyId)?;
            names.AddProperty(UIA_BoundingRectanglePropertyId)?;
            names.SetTreeScope(TreeScope_Element)?;
            let walker = uia.ControlViewWalker()?;
            Ok(Reader { uia, buttons, texts, names, walker })
        }
    }

    fn all(&self, root: &IUIAutomationElement, what: &IUIAutomationCondition) -> windows::core::Result<Vec<(String, IUIAutomationElement)>> {
        unsafe {
            let found = root.FindAllBuildCache(TreeScope_Descendants, what, &self.names)?;
            (0..found.Length()?)
                .map(|i| {
                    let e = found.GetElement(i)?;
                    Ok((e.CachedName().map(|n| n.to_string()).unwrap_or_default(), e))
                })
                .collect()
        }
    }

    /// Apps made with a browser engine stop updating what they tell others while
    /// their window is covered or minimised. Asking what's at a point (as
    /// screen readers do under the mouse) makes them catch up; it has no effect
    /// on the app itself.
    fn catch_up(&self, h: HWND) {
        unsafe {
            if GetForegroundWindow() == h || IsHungAppWindow(h).as_bool() {
                return;
            }
            // A hidden page isn't inside its window any more: it waits in an
            // invisible one of the same program.
            let mut pages = Pages { pid: 0, found: Vec::new() };
            GetWindowThreadProcessId(h, Some(&mut pages.pid));
            let _ = EnumWindows(Some(collect_own), LPARAM(&mut pages as *mut _ as isize));
            let inner = pages.found;
            log::debug!("apps: {} pages to bring up to date", inner.len());
            for page in inner.iter().take(8) {
                let mut found: *mut c_void = std::ptr::null_mut();
                let page = HWND(*page as *mut c_void);
                if AccessibleObjectFromWindow(page, OBJID_CLIENT.0 as u32, &IAccessible::IID, &mut found).is_err() || found.is_null() {
                    continue;
                }
                let page = IAccessible::from_raw(found);
                let (mut x, mut y, mut w, mut t) = (0, 0, 0, 0);
                if page.accLocation(&mut x, &mut y, &mut w, &mut t, &VARIANT::from(0i32)).is_ok() {
                    let _ = page.accHitTest(x + w / 2, y + t / 2);
                }
            }
            if !inner.is_empty() {
                std::thread::sleep(CATCH_UP);
            }
        }
    }

    /// The question a window is asking, if it is.
    pub fn question(&self, h: isize) -> windows::core::Result<Option<Found>> {
        self.catch_up(HWND(h as *mut c_void));
        let window = unsafe { self.uia.ElementFromHandle(HWND(h as *mut c_void))? };
        let buttons = self.all(&window, &self.buttons)?;
        log::debug!("apps: {} buttons, {} could mean yes", buttons.len(), buttons.iter().filter(|(n, _)| is_yes(n)).count());
        let mut tried = HashSet::new();
        // The newest question is the furthest down.
        for (name, button) in buttons.iter().rev().filter(|(n, _)| is_yes(n)).take(6) {
            if !tried.insert(name.clone()) && tried.len() > 3 {
                continue;
            }
            if let Some(f) = self.card(button)? {
                return Ok(Some(f));
            }
        }
        Ok(None)
    }

    /// Climb from a "yes" until a "no" is in reach, then until there's text.
    fn card(&self, button: &IUIAutomationElement) -> windows::core::Result<Option<Found>> {
        let mut at = button.clone();
        for _ in 0..CLIMB {
            at = match unsafe { self.walker.GetParentElementBuildCache(&at, &self.names) } {
                Ok(p) => p,
                Err(_) => return Ok(None),
            };
            let kind = unsafe { at.CachedControlType()? };
            if kind == UIA_DocumentControlTypeId || kind == UIA_WindowControlTypeId {
                return Ok(None);
            }
            let near = self.all(&at, &self.buttons)?;
            let labels: Vec<String> = near.iter().map(|(n, _)| n.clone()).collect();
            let Some(c) = choose(&labels) else { continue };
            let texts = self.all(&at, &self.texts)?;
            if texts.len() as i32 > MOST_TEXTS {
                return Ok(None);
            }
            let texts: Vec<(String, i32)> = texts
                .into_iter()
                .map(|(n, e)| {
                    let r = unsafe { e.CachedBoundingRectangle() }.unwrap_or_default();
                    (n, if r.bottom > r.top { (r.top + r.bottom) / 2 } else { NO_LINE })
                })
                .collect();
            let Some((title, detail)) = describe(&texts, &labels) else { continue };
            return Ok(Some(Found {
                title,
                detail,
                yes: label(&labels[c.yes]),
                no: label(&labels[c.no]),
                always: c.always.map(|a| label(&labels[a])),
                yes_el: near[c.yes].1.clone(),
                no_el: near[c.no].1.clone(),
                always_el: c.always.map(|a| near[a].1.clone()),
            }));
        }
        Ok(None)
    }
}
