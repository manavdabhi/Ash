//! Answering a notification: hands the text to the app that posted it, the
//! same way Windows does when you type in a toast and press its button. The
//! app itself sends the message; Ash never sees your account.
//!
//! Every app that offers a reply box registers a class with Windows for this
//! (`INotificationActivationCallback`). Finding it is most of the work: it's
//! in the registry, on the app's Start menu entry, or in its package.

use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

use ash_core::notifications::{activator_in_manifest, ToastReply};
use windows::core::{GUID, PWSTR};
use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};
use windows::Win32::Storage::EnhancedStorage::{PKEY_AppUserModel_ID, PKEY_AppUserModel_ToastActivatorCLSID};
use windows::Win32::Storage::Packaging::Appx::{GetPackagePathByFullName, GetPackagesByPackageFamily};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_LOCAL_SERVER};
use windows::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
use windows::Win32::UI::Notifications::{INotificationActivationCallback, NOTIFICATION_USER_INPUT_DATA};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreFromParsingName, GPS_DEFAULT};
use windows::Win32::UI::Shell::{IShellItem2, SHCreateItemFromParsingName};

use super::{pcwstr, wide};

/// Give an app this long to take the reply (it may have to start first).
const PATIENCE: Duration = Duration::from_secs(12);

/// Send `text` as the answer to a toast. The error is fit to show.
pub fn send(to: &ToastReply, text: &str) -> Result<(), String> {
    let (tx, rx) = mpsc::channel();
    let (to, text) = (to.clone(), text.to_string());
    // On its own thread: an app that hangs must not take Ash with it.
    crate::ctx::spawn("reply", move || {
        super::shell::init_com();
        let _ = tx.send(deliver(&to, &text));
    });
    match rx.recv_timeout(PATIENCE) {
        Ok(r) => r,
        Err(_) => Err("The app didn't answer".into()),
    }
}

fn deliver(to: &ToastReply, text: &str) -> Result<(), String> {
    let Some(class) = activator(&to.aumid) else {
        log::info!("reply: {} has no way to take one", to.aumid);
        return Err("This app doesn't take replies from outside".into());
    };
    let (aumid, args, key, value) = (wide(&to.aumid), wide(&to.arguments), wide(&to.input), wide(text));
    let data = [NOTIFICATION_USER_INPUT_DATA { Key: pcwstr(&key), Value: pcwstr(&value) }];
    unsafe {
        let app: INotificationActivationCallback = CoCreateInstance(&class, None, CLSCTX_LOCAL_SERVER).map_err(|e| {
            log::warn!("reply: {} can't be reached: {e}", to.aumid);
            "The app can't be reached; is it still installed?".to_string()
        })?;
        app.Activate(pcwstr(&aumid), pcwstr(&args), &data).map_err(|e| {
            log::warn!("reply: {} refused: {e}", to.aumid);
            "The app didn't take the reply".to_string()
        })
    }
}

fn guid(s: &str) -> Option<GUID> {
    let hex: String = s.trim().trim_matches(['{', '}']).chars().filter(|c| *c != '-').collect();
    (hex.len() == 32).then(|| u128::from_str_radix(&hex, 16).ok()).flatten().map(GUID::from_u128)
}

/// The class that hears about this app's toasts.
fn activator(aumid: &str) -> Option<GUID> {
    if aumid.is_empty() || aumid.len() > 512 || aumid.chars().any(|c| c.is_control() || c == '"') {
        return None;
    }
    from_registry(aumid)
        .or_else(|| from_start_entry(aumid))
        .or_else(|| from_package(aumid))
        .or_else(|| from_shortcuts(aumid))
        .filter(|g| *g != GUID::zeroed())
}

fn reg_string(root: HKEY, key: &str, value: &str) -> Option<String> {
    let (key, value) = (wide(key), wide(value));
    let mut buf = [0u16; 256];
    let mut len = std::mem::size_of_val(&buf) as u32;
    let r = unsafe { RegGetValueW(root, pcwstr(&key), pcwstr(&value), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut len)) };
    (r == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&buf[..(len as usize / 2).saturating_sub(1)]))
}

fn from_registry(aumid: &str) -> Option<GUID> {
    let key = format!("Software\\Classes\\AppUserModelId\\{aumid}");
    [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE].into_iter().find_map(|r| guid(&reg_string(r, &key, "CustomActivator")?))
}

fn from_start_entry(aumid: &str) -> Option<GUID> {
    let path = wide(&format!("shell:AppsFolder\\{aumid}"));
    unsafe {
        let item: IShellItem2 = SHCreateItemFromParsingName(pcwstr(&path), None).ok()?;
        item.GetCLSID(&PKEY_AppUserModel_ToastActivatorCLSID).ok()
    }
}

fn from_package(aumid: &str) -> Option<GUID> {
    let family = wide(aumid.split_once('!')?.0);
    unsafe {
        let (mut count, mut len) = (0u32, 0u32);
        if GetPackagesByPackageFamily(pcwstr(&family), &mut count, None, &mut len, None) != ERROR_INSUFFICIENT_BUFFER || count == 0 {
            return None;
        }
        let mut names = vec![PWSTR::null(); count as usize];
        let mut buf = vec![0u16; len as usize];
        if GetPackagesByPackageFamily(pcwstr(&family), &mut count, Some(names.as_mut_ptr()), &mut len, Some(PWSTR(buf.as_mut_ptr()))) != ERROR_SUCCESS {
            return None;
        }
        names.iter().take(count as usize).find_map(|name| {
            let mut path = [0u16; 1024];
            let mut n = path.len() as u32;
            if GetPackagePathByFullName(*name, &mut n, Some(PWSTR(path.as_mut_ptr()))) != ERROR_SUCCESS {
                return None;
            }
            let dir = PathBuf::from(String::from_utf16_lossy(&path[..(n as usize).saturating_sub(1)]));
            guid(&activator_in_manifest(&std::fs::read_to_string(dir.join("AppxManifest.xml")).ok()?)?)
        })
    }
}

/// The app's shortcut in the Start menu.
fn from_shortcuts(aumid: &str) -> Option<GUID> {
    fn look(dir: &Path, aumid: &str, depth: u32) -> Option<GUID> {
        for e in std::fs::read_dir(dir).ok()?.flatten() {
            let p = e.path();
            if p.is_dir() {
                if let Some(g) = (depth < 4).then(|| look(&p, aumid, depth + 1)).flatten() {
                    return Some(g);
                }
            } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) {
                if let Some(g) = read(&p, aumid) {
                    return Some(g);
                }
            }
        }
        None
    }
    fn read(lnk: &Path, aumid: &str) -> Option<GUID> {
        let path = wide(&lnk.to_string_lossy());
        unsafe {
            let store: IPropertyStore = SHGetPropertyStoreFromParsingName(pcwstr(&path), None, GPS_DEFAULT).ok()?;
            if store.GetValue(&PKEY_AppUserModel_ID).ok()?.to_string() != aumid {
                return None;
            }
            guid(&store.GetValue(&PKEY_AppUserModel_ToastActivatorCLSID).ok()?.to_string())
        }
    }
    ["APPDATA", "ProgramData"]
        .iter()
        .filter_map(std::env::var_os)
        .find_map(|d| look(&Path::new(&d).join("Microsoft\\Windows\\Start Menu\\Programs"), aumid, 0))
}
