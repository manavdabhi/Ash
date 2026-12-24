//! Opening apps and links, app display names, and where Windows keeps its
//! notification store.

use std::path::PathBuf;
use std::process::Command;

use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_MULTITHREADED};
use windows::Win32::UI::Shell::{IShellItem, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY};

use super::{pcwstr, wide};

fn local_appdata_dir() -> PathBuf {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default()
}

pub fn local_appdata() -> String {
    local_appdata_dir().to_string_lossy().into_owned()
}

/// `%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`
pub fn notification_store() -> PathBuf {
    local_appdata_dir().join("Microsoft").join("Windows").join("Notifications").join("wpndatabase.db")
}

/// COM for the shell calls below (once per thread; harmless if already done).
pub fn init_com() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

fn safe_aumid(aumid: &str) -> bool {
    !aumid.is_empty() && aumid.len() <= 512 && !aumid.chars().any(|c| c.is_control() || c == '"')
}

/// The name Windows shows for an app (Start menu), from its AppUserModelID.
pub fn app_display_name(aumid: &str) -> Option<String> {
    if !safe_aumid(aumid) {
        return None;
    }
    let path = wide(&format!("shell:AppsFolder\\{aumid}"));
    unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(pcwstr(&path), None).ok()?;
        let name = item.GetDisplayName(SIGDN_NORMALDISPLAY).ok()?;
        let s = name.to_string().ok();
        CoTaskMemFree(Some(name.0 as *const _));
        s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty() && s != aumid)
    }
}

/// Launch (or bring forward) an app by its AppUserModelID.
pub fn open_app(aumid: &str) -> bool {
    if !safe_aumid(aumid) {
        return false;
    }
    Command::new("explorer.exe").arg(format!("shell:AppsFolder\\{aumid}")).spawn().is_ok()
}

/// Open a link with its default handler (browser, Teams, Zoom…). Callers
/// validate the link first.
pub fn open_url(url: &str) -> bool {
    if url.is_empty() || url.len() > 2048 || url.chars().any(|c| c.is_control() || c == '"') {
        return false;
    }
    Command::new("explorer.exe").arg(url).spawn().is_ok()
}
