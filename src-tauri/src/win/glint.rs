//! The hair of light that marks a tucked island. While the UI sleeps, this
//! tiny click-through window shows it: a still picture, drawn once, that
//! costs nothing to keep. Main thread only.

use std::sync::atomic::{AtomicIsize, Ordering};

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, SIZE, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO,
    BITMAPINFOHEADER, BLENDFUNCTION, DIB_RGB_COLORS,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, RegisterClassW, UpdateLayeredWindow, ULW_ALPHA, WNDCLASSW, WS_EX_LAYERED,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};

use super::{pcwstr, wide, window};

static HWND_GLINT: AtomicIsize = AtomicIsize::new(0);

/// Logical size: the light itself is 72×2 (see `.edge-glint`), the rest its glow.
const W: f64 = 92.0;
const H: f64 = 12.0;
const BAR: f64 = 72.0;

unsafe extern "system" fn wndproc(h: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe { DefWindowProcW(h, msg, w, l) }
}

fn create() -> Option<HWND> {
    unsafe {
        let instance = GetModuleHandleW(None).ok()?;
        let class = wide("AshGlint");
        let wc = WNDCLASSW {
            lpfnWndProc: Some(wndproc),
            hInstance: instance.into(),
            lpszClassName: pcwstr(&class),
            ..Default::default()
        };
        RegisterClassW(&wc);
        CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST,
            pcwstr(&class),
            pcwstr(&wide("Ash")),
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

/// Premultiplied BGRA pixels of the light.
fn draw(w: usize, h: usize, scale: f64, [r, g, b]: [u8; 3]) -> Vec<u32> {
    let half = BAR / 2.0;
    let mut out = Vec::with_capacity(w * h);
    for py in 0..h {
        for px in 0..w {
            let x = ((px as f64 + 0.5) / scale - W / 2.0).abs();
            let y = (py as f64 + 0.5) / scale;
            let (dx, dy) = ((x - half).max(0.0), (y - 2.0).max(0.0));
            let d = (dx * dx + dy * dy).sqrt();
            let a = if d <= 0.0 { 0.75 } else { 0.3 * (1.0 - d / 9.0).max(0.0).powi(2) };
            let c = |v: u8| (v as f64 * a).round() as u32;
            out.push(((a * 255.0).round() as u32) << 24 | c(r) << 16 | c(g) << 8 | c(b));
        }
    }
    out
}

/// Show the light centred on `cx`, at the top edge `top` (physical pixels).
pub fn show(cx: i32, top: i32, scale: f64, color: [u8; 3]) {
    let mut raw = HWND_GLINT.load(Ordering::Relaxed);
    if raw == 0 {
        let Some(h) = create() else { return };
        raw = h.0 as isize;
        HWND_GLINT.store(raw, Ordering::Relaxed);
    }
    let (w, h) = ((W * scale).round() as i32, (H * scale).round() as i32);
    let pixels = draw(w as usize, h as usize, scale, color);
    unsafe {
        let dc = CreateCompatibleDC(None);
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h, // top-down
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits = std::ptr::null_mut();
        if let Ok(bmp) = CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0) {
            std::ptr::copy_nonoverlapping(pixels.as_ptr(), bits as *mut u32, pixels.len());
            let old = SelectObject(dc, bmp.into());
            let blend = BLENDFUNCTION {
                BlendOp: AC_SRC_OVER as u8,
                BlendFlags: 0,
                SourceConstantAlpha: 255,
                AlphaFormat: AC_SRC_ALPHA as u8,
            };
            let res = UpdateLayeredWindow(
                window::hwnd(raw),
                None,
                Some(&POINT { x: cx - w / 2, y: top }),
                Some(&SIZE { cx: w, cy: h }),
                Some(dc),
                Some(&POINT::default()),
                Default::default(),
                Some(&blend),
                ULW_ALPHA,
            );
            if let Err(e) = res {
                log::warn!("glint: {e}");
            }
            SelectObject(dc, old);
            let _ = DeleteObject(bmp.into());
        }
        let _ = DeleteDC(dc);
    }
    window::show_now(raw, true);
}

pub fn hide() {
    let raw = HWND_GLINT.load(Ordering::Relaxed);
    if raw != 0 {
        window::show_now(raw, false);
    }
}

/// Another topmost window may have been raised above it.
pub fn raise() {
    let raw = HWND_GLINT.load(Ordering::Relaxed);
    if raw != 0 {
        window::bring_topmost(raw);
    }
}
