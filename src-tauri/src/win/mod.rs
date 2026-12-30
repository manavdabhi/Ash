//! Thin, safe-ish wrappers over the Win32 / WinRT APIs Ash uses.
//! Each file covers one OS area; callers never touch `unsafe` directly.

pub mod assoc;
pub mod bluetooth;
pub mod clipboard;
pub mod drop;
pub mod folders;
pub mod foreground;
pub mod glint;
pub mod host;
pub mod icons;
pub mod loopback;
pub mod msgloop;
pub mod network;
pub mod power;
pub mod reply;
pub mod resources;
pub mod shell;
pub mod smtc;
pub mod sound;
pub mod uia;
pub mod volume;
pub mod thermals;
pub mod watch;
pub mod webview;
pub mod window;

use windows::core::PCWSTR;

/// UTF-16, NUL-terminated.
pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Keep the buffer alive while the PCWSTR is in use.
pub fn pcwstr(buf: &[u16]) -> PCWSTR {
    PCWSTR(buf.as_ptr())
}

/// UTF-16 buffer (possibly NUL-terminated) → String.
pub fn from_wide(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

/// Initialise the Windows Runtime (multi-threaded apartment) on this thread.
pub fn init_winrt_mta() {
    unsafe {
        let _ = windows::Win32::System::WinRT::RoInitialize(windows::Win32::System::WinRT::RO_INIT_MULTITHREADED);
    }
}

/// 32 random hex digits from Windows' generator.
pub fn random_token() -> String {
    let g = windows::core::GUID::new().unwrap_or_else(|_| windows::core::GUID::from_u128(ash_core::time::now_ms() as u128));
    format!("{:032x}", g.to_u128())
}
