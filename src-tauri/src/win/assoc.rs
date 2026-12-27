//! Which app opens which file: tells Windows what Ash can open, asks it who
//! else can, and hands files on to them.

use windows::core::w;
use windows::Win32::Foundation::{ERROR_SUCCESS, SIZE};
use windows::Win32::System::Com::{CoTaskMemFree, IDataObject};
use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegDeleteTreeW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ};
use windows::Win32::UI::Shell::{
    AssocQueryStringW, BHID_DataObject, IAssocHandler, IShellItem, IShellItemImageFactory, SHAssocEnumHandlers, SHChangeNotify, SHCreateItemFromParsingName, ASSOCF_NONE, ASSOCSTR_EXECUTABLE,
    ASSOC_FILTER_RECOMMENDED, SHCNE_ASSOCCHANGED, SHCNF_IDLIST, SIIGBF_BIGGERSIZEOK, SIIGBF_THUMBNAILONLY,
};

use super::{from_wide, icons, pcwstr, shell, wide};

const PROG: &str = "Ash.File";
const CAPABLE: &str = "Software\\Ash\\Capabilities";

fn set(key: &str, name: &str, value: &str) {
    let (k, n, v) = (wide(key), wide(name), wide(value));
    let r = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, pcwstr(&k), pcwstr(&n), REG_SZ.0, Some(v.as_ptr().cast()), (v.len() * 2) as u32) };
    if r != ERROR_SUCCESS {
        log::warn!("files: {key} couldn't be written ({})", r.0);
    }
}

fn get(key: &str, name: &str) -> Option<String> {
    let (k, n) = (wide(key), wide(name));
    let mut buf = [0u16; 1024];
    let mut len = std::mem::size_of_val(&buf) as u32;
    let r = unsafe { RegGetValueW(HKEY_CURRENT_USER, pcwstr(&k), pcwstr(&n), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut len)) };
    (r == ERROR_SUCCESS).then(|| from_wide(&buf))
}

/// "Open with ▸ Ash", and Ash in Windows' list of default apps. Which app is
/// the default stays the user's own choice: Windows only lets them make it.
pub fn register(exts: &[&str]) {
    let Ok(exe) = std::env::current_exe() else { return };
    let exe = exe.to_string_lossy().into_owned();
    let command = format!("\"{exe}\" \"%1\"");
    let class = format!("Software\\Classes\\{PROG}");
    let known = format!("{command}|{}", exts.join(" "));
    if get("Software\\Ash", "Registered").as_deref() == Some(&known) {
        return;
    }
    set(&class, "", "Opens in Ash");
    set(&format!("{class}\\DefaultIcon"), "", &format!("\"{exe}\",0"));
    set(&format!("{class}\\Application"), "ApplicationName", "Ash");
    set(&format!("{class}\\shell\\open\\command"), "", &command);
    set(CAPABLE, "ApplicationName", "Ash");
    set(CAPABLE, "ApplicationDescription", "Opens books, comics, documents, tables, pictures and more on Ash's own card.");
    set(CAPABLE, "ApplicationIcon", &format!("\"{exe}\",0"));
    for e in exts {
        set(&format!("{CAPABLE}\\FileAssociations"), &format!(".{e}"), PROG);
        set(&format!("Software\\Classes\\.{e}\\OpenWithProgids"), PROG, "");
    }
    set("Software\\RegisteredApplications", "Ash", CAPABLE);
    set("Software\\Ash", "Registered", &known);
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    log::info!("files: Windows knows what Ash opens");
}

/// As if Ash had never been there (when it's uninstalled).
pub fn unregister(exts: &[&str]) {
    let tree = |k: &str| unsafe {
        let k = wide(k);
        let _ = RegDeleteTreeW(HKEY_CURRENT_USER, pcwstr(&k));
    };
    let value = |k: &str, n: &str| unsafe {
        let (k, n) = (wide(k), wide(n));
        let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, pcwstr(&k), pcwstr(&n));
    };
    for e in exts {
        value(&format!("Software\\Classes\\.{e}\\OpenWithProgids"), PROG);
    }
    value("Software\\RegisteredApplications", "Ash");
    tree(&format!("Software\\Classes\\{PROG}"));
    tree("Software\\Ash");
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
}

/// Does Windows open this kind with Ash?
pub fn is_mine(ext: &str) -> bool {
    let e = wide(&format!(".{ext}"));
    let mut buf = [0u16; 520];
    let mut len = buf.len() as u32;
    let r = unsafe { AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_EXECUTABLE, pcwstr(&e), w!("open"), Some(windows::core::PWSTR(buf.as_mut_ptr())), &mut len) };
    r.is_ok() && std::env::current_exe().is_ok_and(|exe| ash_core::files::same_path(&exe.to_string_lossy(), &from_wide(&buf)))
}

/// The other apps for this kind of file; the most fitting first.
fn handlers(ext: &str) -> Vec<(String, String, IAssocHandler)> {
    let own = std::env::current_exe().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
    let e = wide(&format!(".{ext}"));
    let mut out: Vec<(String, String, IAssocHandler)> = vec![];
    unsafe {
        let Ok(all) = SHAssocEnumHandlers(pcwstr(&e), ASSOC_FILTER_RECOMMENDED) else { return out };
        while out.len() < 12 {
            let mut one = [None];
            let mut n = 0;
            if all.Next(&mut one, Some(&mut n)).is_err() || n == 0 {
                break;
            }
            let Some(h) = one[0].take() else { break };
            let text = |p: windows::core::Result<windows::core::PWSTR>| {
                let p = p.ok()?;
                let s = p.to_string().ok();
                CoTaskMemFree(Some(p.0 as *const _));
                s
            };
            let id = text(h.GetName()).unwrap_or_default();
            let name = text(h.GetUIName()).unwrap_or_default();
            if name.is_empty() || ash_core::files::same_path(&id, &own) || out.iter().any(|(n, ..)| *n == name) {
                continue;
            }
            out.push((name, id, h));
        }
    }
    out
}

pub fn others(ext: &str) -> Vec<(String, String)> {
    shell::init_com();
    handlers(ext).into_iter().map(|(n, i, _)| (n, i)).collect()
}

/// Open it in another app: the one named, or the most fitting.
pub fn open_other(path: &str, ext: &str, id: Option<&str>) -> bool {
    shell::init_com();
    let all = handlers(ext);
    let Some((name, _, h)) = all.iter().find(|(_, i, _)| id.is_none_or(|w| w == i)) else { return false };
    let p = wide(path);
    let went = unsafe {
        SHCreateItemFromParsingName::<_, _, IShellItem>(pcwstr(&p), None)
            .and_then(|item| item.BindToHandler::<_, IDataObject>(None, &BHID_DataObject))
            .and_then(|data| h.Invoke(&data))
    };
    if let Err(e) = &went {
        log::warn!("files: {name} didn't take it: {e}");
    }
    went.is_ok()
}

/// The picture Windows itself shows for a file (photos of phones and cameras,
/// drawings, films: whatever an installed program knows how to draw).
pub fn picture(path: &str, size: i32) -> Option<Vec<u8>> {
    shell::init_com();
    let p = wide(path);
    unsafe {
        let f: IShellItemImageFactory = SHCreateItemFromParsingName(pcwstr(&p), None).ok()?;
        let bitmap = f.GetImage(SIZE { cx: size, cy: size }, SIIGBF_BIGGERSIZEOK | SIIGBF_THUMBNAILONLY).ok()?;
        let png = icons::bitmap_png(bitmap);
        let _ = windows::Win32::Graphics::Gdi::DeleteObject(bitmap.into());
        png
    }
}
