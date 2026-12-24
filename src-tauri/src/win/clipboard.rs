//! Reading and writing the Windows clipboard.
//!
//! Privacy: entries flagged by the standard "don't record me" formats that
//! password managers use are skipped before any content is read.

use std::ffi::c_void;

use windows::Win32::Foundation::{HANDLE, HGLOBAL, HWND};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardOwner, GetClipboardSequenceNumber,
    IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::System::Ole::{CF_DIB, CF_DIBV5, CF_HDROP, CF_UNICODETEXT};
use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};
use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;

use super::foreground::{file_name, process_path};
use super::{pcwstr, wide};

/// Raw clipboard content, read quickly so the clipboard is released at once.
#[derive(Debug, Clone)]
pub enum RawClip {
    Text(String),
    Files(Vec<String>),
    Png(Vec<u8>),
    Dib(Vec<u8>),
}

#[derive(Debug)]
pub enum ReadResult {
    /// Marked private (password managers) — never stored.
    Private,
    Content { data: RawClip, owner_exe: Option<String> },
    Empty,
}

fn format(name: &str) -> u32 {
    let w = wide(name);
    unsafe { RegisterClipboardFormatW(pcwstr(&w)) }
}

pub fn sequence() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}

/// Open the clipboard, retrying briefly if another app holds it.
fn open(owner: isize) -> bool {
    for _ in 0..8 {
        if unsafe { OpenClipboard(Some(HWND(owner as *mut c_void))) }.is_ok() {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(15));
    }
    false
}

struct Guard;
impl Drop for Guard {
    fn drop(&mut self) {
        let _ = unsafe { CloseClipboard() };
    }
}

unsafe fn global_bytes(h: HANDLE) -> Option<Vec<u8>> {
    unsafe {
        let g = HGLOBAL(h.0);
        let p = GlobalLock(g);
        if p.is_null() {
            return None;
        }
        let size = GlobalSize(g);
        let out = std::slice::from_raw_parts(p as *const u8, size).to_vec();
        let _ = GlobalUnlock(g);
        Some(out)
    }
}

fn owner_exe() -> Option<String> {
    unsafe {
        let h = GetClipboardOwner().ok()?;
        let mut pid = 0;
        GetWindowThreadProcessId(h, Some(&mut pid));
        process_path(pid).map(|p| file_name(&p))
    }
}

/// Read the clipboard. Text beyond `max_text` characters is skipped.
pub fn read(owner: isize, max_text: usize) -> ReadResult {
    let ignore = format("Clipboard Viewer Ignore");
    let exclude = format("ExcludeClipboardContentFromMonitorProcessing");
    let history = format("CanIncludeInClipboardHistory");
    let png = format("PNG");
    unsafe {
        if IsClipboardFormatAvailable(ignore).is_ok() || IsClipboardFormatAvailable(exclude).is_ok() {
            return ReadResult::Private;
        }
        if !open(owner) {
            return ReadResult::Empty;
        }
        let _guard = Guard;
        if IsClipboardFormatAvailable(history).is_ok() {
            if let Ok(h) = GetClipboardData(history) {
                if let Some(b) = global_bytes(h) {
                    if b.len() >= 4 && u32::from_le_bytes([b[0], b[1], b[2], b[3]]) == 0 {
                        return ReadResult::Private;
                    }
                }
            }
        }
        let owner_exe = owner_exe();

        if IsClipboardFormatAvailable(CF_HDROP.0 as u32).is_ok() {
            if let Ok(h) = GetClipboardData(CF_HDROP.0 as u32) {
                let files = hdrop_paths(HDROP(h.0));
                if !files.is_empty() {
                    return ReadResult::Content { data: RawClip::Files(files), owner_exe };
                }
            }
        }
        if IsClipboardFormatAvailable(CF_UNICODETEXT.0 as u32).is_ok() {
            if let Ok(h) = GetClipboardData(CF_UNICODETEXT.0 as u32) {
                if let Some(b) = global_bytes(h) {
                    let units: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
                    let end = units.iter().position(|&c| c == 0).unwrap_or(units.len());
                    if end > 0 && end <= max_text * 2 {
                        let text = String::from_utf16_lossy(&units[..end]);
                        if !text.trim().is_empty() && text.chars().count() <= max_text {
                            return ReadResult::Content { data: RawClip::Text(text), owner_exe };
                        }
                    }
                    if end > max_text * 2 {
                        return ReadResult::Empty;
                    }
                }
            }
        }
        if png != 0 && IsClipboardFormatAvailable(png).is_ok() {
            if let Ok(h) = GetClipboardData(png) {
                if let Some(b) = global_bytes(h) {
                    return ReadResult::Content { data: RawClip::Png(b), owner_exe };
                }
            }
        }
        for f in [CF_DIBV5.0 as u32, CF_DIB.0 as u32] {
            if IsClipboardFormatAvailable(f).is_ok() {
                if let Ok(h) = GetClipboardData(f) {
                    if let Some(b) = global_bytes(h) {
                        return ReadResult::Content { data: RawClip::Dib(b), owner_exe };
                    }
                }
            }
        }
        ReadResult::Empty
    }
}

pub(crate) unsafe fn hdrop_paths(h: HDROP) -> Vec<String> {
    unsafe {
        let count = DragQueryFileW(h, u32::MAX, None);
        (0..count)
            .filter_map(|i| {
                let len = DragQueryFileW(h, i, None) as usize;
                let mut buf = vec![0u16; len + 1];
                DragQueryFileW(h, i, Some(&mut buf));
                let s = String::from_utf16_lossy(&buf[..len]);
                (!s.is_empty()).then_some(s)
            })
            .collect()
    }
}

unsafe fn put(format: u32, bytes: &[u8]) -> bool {
    unsafe {
        let Ok(g) = GlobalAlloc(GMEM_MOVEABLE, bytes.len()) else { return false };
        let p = GlobalLock(g);
        if p.is_null() {
            return false;
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), p as *mut u8, bytes.len());
        let _ = GlobalUnlock(g);
        // On success the system owns the memory.
        SetClipboardData(format, Some(HANDLE(g.0))).is_ok()
    }
}

fn utf16_bytes(s: &str) -> Vec<u8> {
    s.encode_utf16().chain(std::iter::once(0)).flat_map(|u| u.to_le_bytes()).collect()
}

pub fn write_text(owner: isize, text: &str) -> bool {
    if !open(owner) {
        return false;
    }
    let _guard = Guard;
    unsafe { EmptyClipboard().is_ok() && put(CF_UNICODETEXT.0 as u32, &utf16_bytes(text)) }
}

/// Copy text that shouldn't linger (a sign-in code): it's marked so Windows'
/// clipboard history, cloud clipboard and clipboard managers — Ash's own
/// history included — leave it alone.
pub fn write_text_private(owner: isize, text: &str) -> bool {
    if !open(owner) {
        return false;
    }
    let _guard = Guard;
    let exclude = format("ExcludeClipboardContentFromMonitorProcessing");
    let history = format("CanIncludeInClipboardHistory");
    let cloud = format("CanUploadToCloudClipboard");
    unsafe {
        EmptyClipboard().is_ok()
            && put(CF_UNICODETEXT.0 as u32, &utf16_bytes(text))
            && (exclude == 0 || put(exclude, &0u32.to_le_bytes()))
            && (history == 0 || put(history, &0u32.to_le_bytes()))
            && (cloud == 0 || put(cloud, &0u32.to_le_bytes()))
    }
}

/// Empty the clipboard, but only if nothing new was copied since `seq`.
pub fn clear_if_unchanged(owner: isize, seq: u32) -> bool {
    if sequence() != seq || !open(owner) {
        return false;
    }
    let _guard = Guard;
    sequence() == seq && unsafe { EmptyClipboard().is_ok() }
}

/// Put files on the clipboard as if copied in Explorer.
pub fn write_files(owner: isize, paths: &[String]) -> bool {
    if paths.is_empty() || !open(owner) {
        return false;
    }
    let _guard = Guard;
    // DROPFILES { pFiles: u32, pt: POINT, fNC: BOOL, fWide: BOOL } = 20 bytes.
    let mut data = Vec::new();
    data.extend_from_slice(&20u32.to_le_bytes());
    data.extend_from_slice(&[0u8; 8]);
    data.extend_from_slice(&0u32.to_le_bytes());
    data.extend_from_slice(&1u32.to_le_bytes());
    for p in paths {
        data.extend(p.encode_utf16().chain(std::iter::once(0)).flat_map(|u| u.to_le_bytes()));
    }
    data.extend_from_slice(&[0, 0]);
    let effect = format("Preferred DropEffect");
    unsafe {
        EmptyClipboard().is_ok() && put(CF_HDROP.0 as u32, &data) && (effect == 0 || put(effect, &1u32.to_le_bytes()))
    }
}

/// Put an image on the clipboard (PNG for modern apps, DIB for everyone else).
pub fn write_image(owner: isize, png: &[u8]) -> bool {
    let Some(img) = ash_core::imaging::decode(png) else { return false };
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    // BITMAPINFOHEADER, 32-bit BI_RGB, bottom-up BGRA rows.
    let mut dib = Vec::with_capacity(40 + (w * h * 4) as usize);
    dib.extend_from_slice(&40u32.to_le_bytes());
    dib.extend_from_slice(&(w as i32).to_le_bytes());
    dib.extend_from_slice(&(h as i32).to_le_bytes());
    dib.extend_from_slice(&1u16.to_le_bytes());
    dib.extend_from_slice(&32u16.to_le_bytes());
    dib.extend_from_slice(&0u32.to_le_bytes());
    dib.extend_from_slice(&(w * h * 4).to_le_bytes());
    dib.extend_from_slice(&[0u8; 16]);
    for y in (0..h).rev() {
        for x in 0..w {
            let p = rgba.get_pixel(x, y).0;
            dib.extend_from_slice(&[p[2], p[1], p[0], p[3]]);
        }
    }
    if !open(owner) {
        return false;
    }
    let _guard = Guard;
    let png_fmt = format("PNG");
    unsafe {
        EmptyClipboard().is_ok() && put(CF_DIB.0 as u32, &dib) && (png_fmt == 0 || put(png_fmt, png))
    }
}
