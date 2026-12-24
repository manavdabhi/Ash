//! "Ash Setup.exe": one double-click and Ash is installed and running. Closes
//! an older Ash, installs over it without questions (settings, notes and
//! reminders stay), and starts the new one.
#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(windows)]
fn main() {
    use std::os::windows::process::CommandExt;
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
    // /P: only a progress bar, no questions. /R: start Ash when done.
    let done = Command::new(&file).raw_arg("/P /R").status();
    let problem = match done {
        Ok(s) if s.success() => None,
        Ok(s) => Some(format!("code {}", s.code().unwrap_or(-1))),
        Err(e) => Some(e.to_string()),
    };
    if let Some(p) = problem {
        say(&format!("Installing Ash didn't work ({p}).\n\nThe step-by-step installer opens next."));
        let _ = Command::new(&file).status();
    }
    let _ = std::fs::remove_file(&file);
}

#[cfg(not(windows))]
fn main() {
    println!("Ash Setup runs on Windows.");
}
