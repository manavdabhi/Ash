#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(windows)]
fn main() {
    use std::process::Command;

    static INSTALLER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/installer.bin"));

    fn say(text: &str) {
        use windows::core::HSTRING;
        use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONWARNING, MB_OK};
        unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from("Ash Setup"), MB_OK | MB_ICONWARNING) };
    }

    let file = std::env::temp_dir().join(format!("ash-installer-{}.exe", std::process::id()));
    if INSTALLER.is_empty() {
        return say("This copy of Ash Setup is incomplete. Please download it again.");
    }
    if let Err(e) = std::fs::write(&file, INSTALLER) {
        return say(&format!("Ash couldn't be unpacked: {e}"));
    }
    let done = Command::new(&file).args(std::env::args_os().skip(1)).status();
    let _ = std::fs::remove_file(&file);
    match done {
        Ok(status) => std::process::exit(status.code().unwrap_or(1)),
        Err(error) => {
            say(&format!("Could not start the installer: {error}"));
            std::process::exit(1);
        }
    }
}

#[cfg(not(windows))]
fn main() {
    println!("Ash Setup runs on Windows.");
}
