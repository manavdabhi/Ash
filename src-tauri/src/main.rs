// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Started by Claude Code to pass an event on (CLAUDE_PROJECT_DIR is only set
    // for its hooks), not to open another Ash.
    if std::env::args().any(|a| a == ash_core::claude::HOOK_FLAG) || std::env::var_os("CLAUDE_PROJECT_DIR").is_some() {
        let base = std::env::var_os("APPDATA").map(std::path::PathBuf::from).unwrap_or_default();
        return ash_core::relay::run(&base.join("Ash"));
    }
    if std::env::args().any(|a| a == "--unregister") {
        return ash_lib::unregister();
    }
    ash_lib::run();
}
