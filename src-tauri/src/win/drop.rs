//! Drag-and-drop *onto* the pill: a native OLE drop target that accepts files,
//! text, links and images (Tauri's built-in handler only takes files).
//!
//! Registered on the overlay's WebView2 child windows, replacing the default
//! target the same way wry does for its file-drop handler.

use std::cell::Cell;
use std::ffi::c_void;
use std::sync::Arc;

use windows::core::{implement, Ref, BOOL};
use windows::Win32::Foundation::{HWND, LPARAM, POINTL};
use windows::Win32::System::Com::{IDataObject, DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL};
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::System::Ole::{
    IDropTarget, IDropTarget_Impl, OleInitialize, RegisterDragDrop, ReleaseStgMedium, RevokeDragDrop, CF_DIB,
    CF_HDROP, CF_UNICODETEXT, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
use windows::Win32::UI::Shell::HDROP;
use windows::Win32::UI::WindowsAndMessaging::EnumChildWindows;

use super::clipboard::hdrop_paths;
use super::{pcwstr, wide};

/// What arrived on drop.
#[derive(Debug, Clone)]
pub enum Dropped {
    Files(Vec<String>),
    Url(String),
    Text(String),
    Png(Vec<u8>),
    Dib(Vec<u8>),
}

/// Drag events in screen (physical) coordinates.
#[derive(Debug, Clone)]
pub enum DropMsg {
    Enter { x: i32, y: i32, kinds: Vec<String> },
    Over { x: i32, y: i32 },
    Leave,
    Drop { x: i32, y: i32, items: Vec<Dropped> },
}

/// Return `false` from `Enter` to refuse a drag (e.g. our own drag-out).
pub type Handler = Arc<dyn Fn(DropMsg) -> bool + Send + Sync>;

struct Formats {
    png: u16,
    url: u16,
}

fn formats() -> Formats {
    use windows::Win32::System::DataExchange::RegisterClipboardFormatW;
    let reg = |n: &str| {
        let w = wide(n);
        unsafe { RegisterClipboardFormatW(pcwstr(&w)) as u16 }
    };
    Formats { png: reg("PNG"), url: reg("UniformResourceLocatorW") }
}

fn fmt(cf: u16) -> FORMATETC {
    FORMATETC {
        cfFormat: cf,
        ptd: std::ptr::null_mut(),
        dwAspect: DVASPECT_CONTENT.0,
        lindex: -1,
        tymed: TYMED_HGLOBAL.0 as u32,
    }
}

fn has(data: &IDataObject, cf: u16) -> bool {
    cf != 0 && unsafe { data.QueryGetData(&fmt(cf)) }.is_ok()
}

fn bytes(data: &IDataObject, cf: u16) -> Option<Vec<u8>> {
    unsafe {
        let mut medium = data.GetData(&fmt(cf)).ok()?;
        let g = medium.u.hGlobal;
        let p = GlobalLock(g);
        let out = if p.is_null() { None } else { Some(std::slice::from_raw_parts(p as *const u8, GlobalSize(g)).to_vec()) };
        let _ = GlobalUnlock(g);
        ReleaseStgMedium(&mut medium);
        out
    }
}

fn utf16(b: &[u8]) -> String {
    let units: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    let end = units.iter().position(|&c| c == 0).unwrap_or(units.len());
    String::from_utf16_lossy(&units[..end])
}

fn kinds(data: &IDataObject, f: &Formats) -> Vec<String> {
    let mut k = vec![];
    if has(data, CF_HDROP.0) {
        k.push("files".into());
    }
    if has(data, f.png) || has(data, CF_DIB.0) {
        k.push("image".into());
    }
    if has(data, f.url) {
        k.push("link".into());
    }
    if has(data, CF_UNICODETEXT.0) {
        k.push("text".into());
    }
    k
}

fn extract(data: &IDataObject, f: &Formats) -> Vec<Dropped> {
    unsafe {
        if let Ok(mut medium) = data.GetData(&fmt(CF_HDROP.0)) {
            let files = hdrop_paths(HDROP(medium.u.hGlobal.0));
            ReleaseStgMedium(&mut medium);
            if !files.is_empty() {
                return vec![Dropped::Files(files)];
            }
        }
    }
    if let Some(b) = bytes(data, f.png) {
        return vec![Dropped::Png(b)];
    }
    if let Some(url) = bytes(data, f.url).map(|b| utf16(&b)).filter(|s| !s.trim().is_empty()) {
        return vec![Dropped::Url(url.trim().to_string())];
    }
    if let Some(text) = bytes(data, CF_UNICODETEXT.0).map(|b| utf16(&b)).filter(|s| !s.trim().is_empty()) {
        return vec![Dropped::Text(text)];
    }
    if let Some(b) = bytes(data, CF_DIB.0) {
        return vec![Dropped::Dib(b)];
    }
    vec![]
}

#[implement(IDropTarget)]
struct Target {
    handler: Handler,
    formats: Formats,
    effect: Cell<DROPEFFECT>,
}

#[allow(non_snake_case)]
impl IDropTarget_Impl for Target_Impl {
    fn DragEnter(
        &self,
        pdataobj: Ref<'_, IDataObject>,
        _keys: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        pdweffect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        let k = pdataobj.as_ref().map(|d| kinds(d, &self.formats)).unwrap_or_default();
        let accept = !k.is_empty() && (self.handler)(DropMsg::Enter { x: pt.x, y: pt.y, kinds: k });
        let effect = if accept { DROPEFFECT_COPY } else { DROPEFFECT_NONE };
        self.effect.set(effect);
        unsafe { *pdweffect = effect };
        Ok(())
    }

    fn DragOver(&self, _keys: MODIFIERKEYS_FLAGS, pt: &POINTL, pdweffect: *mut DROPEFFECT) -> windows::core::Result<()> {
        if self.effect.get() != DROPEFFECT_NONE {
            (self.handler)(DropMsg::Over { x: pt.x, y: pt.y });
        }
        // Prefer copy; fall back to link if the source only allows that.
        unsafe {
            let allowed = *pdweffect;
            *pdweffect = if self.effect.get() == DROPEFFECT_NONE {
                DROPEFFECT_NONE
            } else if allowed.0 & DROPEFFECT_COPY.0 != 0 {
                DROPEFFECT_COPY
            } else if allowed.0 & DROPEFFECT_LINK.0 != 0 {
                DROPEFFECT_LINK
            } else {
                DROPEFFECT_COPY
            };
        }
        Ok(())
    }

    fn DragLeave(&self) -> windows::core::Result<()> {
        if self.effect.get() != DROPEFFECT_NONE {
            (self.handler)(DropMsg::Leave);
        }
        self.effect.set(DROPEFFECT_NONE);
        Ok(())
    }

    fn Drop(
        &self,
        pdataobj: Ref<'_, IDataObject>,
        _keys: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        pdweffect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        if self.effect.get() == DROPEFFECT_NONE {
            unsafe { *pdweffect = DROPEFFECT_NONE };
            return Ok(());
        }
        let items = pdataobj.as_ref().map(|d| extract(d, &self.formats)).unwrap_or_default();
        (self.handler)(DropMsg::Drop { x: pt.x, y: pt.y, items });
        self.effect.set(DROPEFFECT_NONE);
        unsafe { *pdweffect = DROPEFFECT_COPY };
        Ok(())
    }
}

/// Register the drop target on `top` and all its child windows. Must run on
/// the UI (STA) thread. Returns how many windows accepted the registration.
pub fn register(top: isize, handler: Handler) -> usize {
    unsafe {
        let _ = OleInitialize(None);
    }
    let target: IDropTarget = Target { handler, formats: formats(), effect: Cell::new(DROPEFFECT_NONE) }.into();
    let mut windows = vec![HWND(top as *mut c_void)];
    unsafe extern "system" fn collect(h: HWND, l: LPARAM) -> BOOL {
        let v = unsafe { &mut *(l.0 as *mut Vec<HWND>) };
        v.push(h);
        BOOL(1)
    }
    unsafe {
        let _ = EnumChildWindows(Some(HWND(top as *mut c_void)), Some(collect), LPARAM(&mut windows as *mut Vec<HWND> as isize));
    }
    let mut ok = 0;
    for h in windows {
        unsafe {
            let _ = RevokeDragDrop(h);
            if RegisterDragDrop(h, &target).is_ok() {
                ok += 1;
            }
        }
    }
    ok
}
