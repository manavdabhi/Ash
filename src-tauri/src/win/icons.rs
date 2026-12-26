//! File/app icons → PNG, via the shell's system image list (48 px icons).

use std::ffi::c_void;

use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    DIB_RGB_COLORS, HBITMAP, HGDIOBJ,
};
use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
use windows::Win32::UI::Controls::{IImageList, ILD_TRANSPARENT};
use windows::Win32::UI::Shell::{
    SHGetFileInfoW, SHGetImageList, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGFI_SYSICONINDEX, SHIL_EXTRALARGE,
};
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};

use super::{pcwstr, wide};

/// PNG bytes of the icon the shell shows for `path` (an exe, a document, a folder).
pub fn file_icon_png(path: &str) -> Option<Vec<u8>> {
    let icon = large_icon(path)?;
    let png = hicon_to_png(icon);
    unsafe {
        let _ = DestroyIcon(icon);
    }
    png
}

fn large_icon(path: &str) -> Option<HICON> {
    let wpath = wide(path);
    unsafe {
        let mut info = SHFILEINFOW::default();
        let ok = SHGetFileInfoW(
            pcwstr(&wpath),
            FILE_FLAGS_AND_ATTRIBUTES(0),
            Some(&mut info),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_SYSICONINDEX,
        );
        if ok != 0 {
            if let Ok(list) = SHGetImageList::<IImageList>(SHIL_EXTRALARGE as i32) {
                if let Ok(icon) = list.GetIcon(info.iIcon, ILD_TRANSPARENT.0) {
                    return Some(icon);
                }
            }
        }
        // Fallback: 32 px.
        let mut info = SHFILEINFOW::default();
        let ok = SHGetFileInfoW(
            pcwstr(&wpath),
            FILE_FLAGS_AND_ATTRIBUTES(0),
            Some(&mut info),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        (ok != 0 && !info.hIcon.is_invalid()).then_some(info.hIcon)
    }
}

/// Convert an HICON to PNG (keeps alpha; falls back to the AND mask for old icons).
fn hicon_to_png(icon: HICON) -> Option<Vec<u8>> {
    unsafe {
        let mut ii = ICONINFO::default();
        GetIconInfo(icon, &mut ii).ok()?;
        let color = ii.hbmColor;
        let mask = ii.hbmMask;
        let result = (|| {
            if color.is_invalid() {
                return None;
            }
            let mut bm = BITMAP::default();
            if GetObjectW(HGDIOBJ(color.0), std::mem::size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as *mut c_void)) == 0 {
                return None;
            }
            let (w, h) = (bm.bmWidth, bm.bmHeight);
            let pixels = read_bits(HGDIOBJ(color.0), w, h)?;
            let mut rgba = vec![0u8; (w * h * 4) as usize];
            let mut any_alpha = false;
            for (i, px) in pixels.chunks_exact(4).enumerate() {
                rgba[i * 4] = px[2];
                rgba[i * 4 + 1] = px[1];
                rgba[i * 4 + 2] = px[0];
                rgba[i * 4 + 3] = px[3];
                any_alpha |= px[3] != 0;
            }
            if !any_alpha {
                // No alpha channel: use the AND mask (white = transparent).
                if let Some(m) = read_bits(HGDIOBJ(mask.0), w, h) {
                    for (i, px) in m.chunks_exact(4).enumerate() {
                        rgba[i * 4 + 3] = if px[0] > 127 { 0 } else { 255 };
                    }
                } else {
                    rgba.chunks_exact_mut(4).for_each(|p| p[3] = 255);
                }
            }
            let img = ash_core::imaging::rgba_image(w as u32, h as u32, rgba)?;
            ash_core::imaging::encode_png(&img)
        })();
        if !color.is_invalid() {
            let _ = DeleteObject(HGDIOBJ(color.0));
        }
        if !mask.is_invalid() {
            let _ = DeleteObject(HGDIOBJ(mask.0));
        }
        result
    }
}

/// A bitmap from the shell (its colours are already multiplied by alpha) → PNG.
pub fn bitmap_png(bitmap: HBITMAP) -> Option<Vec<u8>> {
    unsafe {
        let mut bm = BITMAP::default();
        let size = std::mem::size_of::<BITMAP>() as i32;
        if GetObjectW(HGDIOBJ(bitmap.0), size, Some(&mut bm as *mut _ as *mut c_void)) == 0 {
            return None;
        }
        let mut px = read_bits(HGDIOBJ(bitmap.0), bm.bmWidth, bm.bmHeight)?;
        for p in px.chunks_exact_mut(4) {
            p.swap(0, 2);
            let a = p[3] as u32;
            if a > 0 && a < 255 {
                for c in &mut p[..3] {
                    *c = (*c as u32 * 255 / a).min(255) as u8;
                }
            }
        }
        let img = ash_core::imaging::rgba_image(bm.bmWidth as u32, bm.bmHeight as u32, px)?;
        ash_core::imaging::encode_png(&img)
    }
}

/// Read a bitmap as 32-bit BGRA, top-down.
unsafe fn read_bits(bitmap: HGDIOBJ, w: i32, h: i32) -> Option<Vec<u8>> {
    unsafe {
        let dc = GetDC(None);
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut buf = vec![0u8; (w * h * 4) as usize];
        let lines = GetDIBits(
            dc,
            HBITMAP(bitmap.0),
            0,
            h as u32,
            Some(buf.as_mut_ptr() as *mut c_void),
            &mut bmi,
            DIB_RGB_COLORS,
        );
        ReleaseDC(None, dc);
        (lines != 0).then_some(buf)
    }
}
