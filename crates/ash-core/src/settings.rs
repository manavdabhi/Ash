//! User settings, stored as human-readable JSON at `%APPDATA%\Ash\settings.json`.
//!
//! Every struct uses `#[serde(default)]`, so an older or hand-edited file with
//! missing fields still loads: missing values fall back to defaults. Unknown
//! fields are ignored. Values are clamped by [`Settings::sanitize`] so a typo in
//! the file can't break the app.

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::notifications::AppRule;

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct Settings {
    pub general: GeneralSettings,
    pub appearance: AppearanceSettings,
    pub activity: ActivitySettings,
    pub clipboard: ClipboardSettings,
    pub claude: ClaudeSettings,
    pub apps: AppsSettings,
    pub web: WebSettings,
    pub ask: AskSettings,
    pub media: MediaSettings,
    pub bluetooth: BluetoothSettings,
    pub system: SystemSettings,
    pub ashley: AshleySettings,
    pub personality: PersonalitySettings,
    pub reminders: ReminderSettings,
    pub notifications: NotificationSettings,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct GeneralSettings {
    /// Start Ash silently when Windows starts.
    pub autostart: bool,
    /// Global hotkey that toggles the expanded card (F1/F2 belong to Ashley).
    pub hotkey: String,
    /// Gap between the top of the screen and the pill, in logical pixels.
    pub offset_y: i32,
    /// Horizontal nudge from the exact centre, in logical pixels.
    pub offset_x: i32,
    /// Small icon in the notification area with Settings / Pause / Quit.
    pub show_tray_icon: bool,
    /// Floating pill or a notch hanging from the edge.
    pub dock: DockStyle,
    /// Slid up out of the way; it peeks out while you hover its place.
    pub tucked: bool,
    /// Hide while a fullscreen app or game is in front (primary monitor).
    pub hide_in_fullscreen: bool,
    /// Eyes get sleepy after midnight.
    pub late_night_sleepy: bool,
}

impl Default for GeneralSettings {
    fn default() -> Self {
        Self {
            autostart: true,
            hotkey: "F3".into(),
            offset_y: 8,
            offset_x: 0,
            dock: DockStyle::Floating,
            tucked: false,
            show_tray_icon: true,
            hide_in_fullscreen: true,
            late_night_sleepy: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum IslandReadout { Cpu, Gpu, Clock, Disk, Memory, Battery, Volume, Off }

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum EyePreset { Classic, Round, Pixel, Diamond, Crescent, Slit }

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct AppearanceSettings {
    pub left_readout: IslandReadout,
    pub right_readout: IslandReadout,
    pub eye_preset: EyePreset,
    pub island_width: u16,
    pub accent: String,
    /// Opacity of the black glass (0.6 – 1.0).
    pub glass_opacity: f32,
    /// Multiplier for every purple glow (0 – 1.6).
    pub glow_intensity: f32,
    /// Overall pill size (0.8 – 1.3).
    pub pill_scale: f32,
    /// Use gentler, shorter motion.
    pub reduce_motion: bool,
    pub home_look: HomeLook,
}

impl Default for AppearanceSettings {
    fn default() -> Self {
        Self { left_readout: IslandReadout::Cpu, right_readout: IslandReadout::Gpu, eye_preset: EyePreset::Classic, island_width: 228, accent: "#8b5cf6".into(), glass_opacity: 0.92, glow_intensity: 1.0, pill_scale: 1.0, reduce_motion: false, home_look: HomeLook::Clock }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct ActivitySettings {
    /// Master switch; when off nothing is recorded.
    pub enabled: bool,
    /// Store window titles with sessions (app name and time are always stored).
    pub track_titles: bool,
    /// Executable names (e.g. `KeePass.exe`) that are never recorded.
    pub exclude_apps: Vec<String>,
    /// Executables that count as "work" for the focused mood.
    pub work_apps: Vec<String>,
    /// Minutes without input before Ash stops counting and gets sleepy.
    pub idle_minutes: u32,
    /// Show a gentle "take a short break" nudge.
    pub break_nudge: bool,
    /// Continuous screen time before the nudge, in minutes.
    pub break_minutes: u32,
    /// Minutes in a work app before the eyes look focused.
    pub focus_minutes: u32,
}

impl Default for ActivitySettings {
    fn default() -> Self {
        Self {
            enabled: true,
            track_titles: true,
            exclude_apps: vec![],
            work_apps: [
                "Code.exe", "Cursor.exe", "Windsurf.exe", "zed.exe", "devenv.exe", "idea64.exe",
                "pycharm64.exe", "webstorm64.exe", "rider64.exe", "clion64.exe", "goland64.exe",
                "studio64.exe", "sublime_text.exe", "notepad++.exe", "WindowsTerminal.exe",
                "powershell.exe", "pwsh.exe", "cmd.exe", "WINWORD.EXE", "EXCEL.EXE",
                "POWERPNT.EXE", "Obsidian.exe", "Notion.exe", "Figma.exe", "blender.exe",
            ]
            .iter()
            .map(|s| s.to_string())
            .collect(),
            idle_minutes: 5,
            break_nudge: true,
            break_minutes: 90,
            focus_minutes: 25,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct ClipboardSettings {
    pub enabled: bool,
    /// Unpinned entries to keep (pinned ones are always kept).
    pub history_size: u32,
    /// Copies made while one of these apps owns the clipboard are skipped.
    pub exclude_apps: Vec<String>,
    /// Keep unpinned history across restarts (pins are always kept).
    pub keep_after_restart: bool,
}

impl Default for ClipboardSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            history_size: 50,
            exclude_apps: [
                "KeePass.exe", "KeePassXC.exe", "1Password.exe", "Bitwarden.exe",
                "Dashlane.exe", "LastPass.exe", "NordPass.exe", "Proton Pass.exe", "Enpass.exe",
                "RoboForm.exe", "Keeper Password Manager.exe",
            ]
            .iter()
            .map(|s| s.to_string())
            .collect(),
            keep_after_restart: true,
        }
    }
}

/// Ash and Claude Code: live progress, permission prompts and "Ask".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct ClaudeSettings {
    /// Listen for Claude Code's hooks on 127.0.0.1.
    pub enabled: bool,
    pub port: u16,
    /// Show Allow / Deny cards when Claude wants to do something.
    pub permissions: bool,
    /// Banner and a cheer when Claude finishes.
    pub done_banner: bool,
    /// Model for "Ask" (`haiku`, `sonnet`, `opus`).
    pub ask_model: String,
}

impl Default for ClaudeSettings {
    fn default() -> Self {
        Self { enabled: true, port: 47654, permissions: true, done_banner: true, ask_model: "sonnet".into() }
    }
}

/// Who answers in the Ask card.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AskEngine {
    /// A model on this PC, through Ollama. Nothing leaves the PC.
    #[default]
    Local,
    /// Your installed Claude Code (`claude.askModel`).
    Claude,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct AskSettings {
    pub engine: AskEngine,
    /// The Ollama model, as in `ollama run <model>`.
    pub model: String,
    /// Ollama's port on 127.0.0.1.
    pub port: u16,
}

impl Default for AskSettings {
    fn default() -> Self {
        Self { engine: AskEngine::Local, model: "llama3.2:3b".into(), port: 11434 }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct BluetoothSettings {
    /// Watch Bluetooth devices at all.
    pub enabled: bool,
    /// Ask earbuds for left, right and case charge. Turn off if their own
    /// Windows app can't connect while Ash runs.
    pub buds: bool,
    pub connect_banner: bool,
    pub low_banner: bool,
}

impl Default for BluetoothSettings {
    fn default() -> Self {
        Self { enabled: true, buds: true, connect_banner: true, low_banner: true }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct MediaSettings {
    /// Look lyrics up on lrclib.net while the Music card is open. It's the
    /// only thing Ash itself sends to the internet (song title and artist).
    pub find_lyrics: bool,
    /// Wireless headphones play this much later (ms); the bars wait for them.
    pub wireless_delay: u16,
}

impl Default for MediaSettings {
    fn default() -> Self {
        Self { find_lyrics: true, wireless_delay: 180 }
    }
}

/// The AI apps Ash watches for "Allow?" questions. Off until you connect one:
/// it means reading the buttons and the question in that app's window.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct AppsSettings {
    pub claude: bool,
    pub chatgpt: bool,
    pub gemini: bool,
    pub antigravity: bool,
}

/// Web pages inside Ash.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct WebSettings {
    pub block_ads: bool,
    /// Dark mode and Ash's looks for websites.
    pub dark: bool,
}

impl Default for WebSettings {
    fn default() -> Self {
        WebSettings { block_ads: true, dark: true }
    }
}

/// How the island sits on the screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum DockStyle {
    /// A pill a few pixels below the edge.
    #[default]
    Floating,
    /// Hanging from the top edge like a notch.
    Notch,
}

/// The Home card's look.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum HomeLook {
    #[default]
    Clock,
    Dials,
    Colours,
    Apps,
}

/// When to leave out decoration that costs power (glances, nodding, equaliser).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Efficiency {
    /// In battery saver and on small PCs.
    #[default]
    Auto,
    Always,
    Off,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct SystemSettings {
    pub efficiency: Efficiency,
    pub battery_banners: bool,
    pub network_banners: bool,
    pub download_banners: bool,
    pub disk_warning: bool,
    pub media_banners: bool,
    pub clipboard_file_banners: bool,
    /// Show the volume bar when the volume changes.
    pub volume_hud: bool,
}

impl Default for SystemSettings {
    fn default() -> Self {
        Self {
            efficiency: Efficiency::Auto,
            battery_banners: true,
            network_banners: true,
            download_banners: true,
            disk_warning: true,
            media_banners: true,
            clipboard_file_banners: true,
            volume_hud: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct AshleySettings {
    /// Listen for Ashley's state on a localhost WebSocket.
    pub enabled: bool,
    /// Port on 127.0.0.1.
    pub port: u16,
}

impl Default for AshleySettings {
    fn default() -> Self {
        Self { enabled: true, port: 47653 }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct PersonalitySettings {
    /// What Ash calls you in its daily greeting (empty: no name).
    pub name: String,
    /// Cursor games: petting, dizzy circles, startle, shy, squeeze, scroll.
    pub playful: bool,
    /// One "Good morning" banner the first time you're active each day.
    pub greet: bool,
    /// Glow colour follows the time of day; eyes droop after long sessions.
    pub ambient: bool,
    /// Eyes nod along while music plays.
    pub vibe_to_music: bool,
    /// How often Ash glances around and yawns (0.5 calm – 1.5 lively).
    pub liveliness: f32,
}

impl Default for PersonalitySettings {
    fn default() -> Self {
        Self {
            name: String::new(),
            playful: true,
            greet: true,
            ambient: true,
            vibe_to_music: true,
            liveliness: 1.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct ReminderSettings {
    /// Soft chime with reminder banners.
    pub chime: bool,
    /// Hour of the morning a countdown announces "Today: …".
    pub countdown_hour: u32,
}

impl Default for ReminderSettings {
    fn default() -> Self {
        Self { chime: true, countdown_hour: 9 }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct NotificationSettings {
    /// Show messages from other apps (read from Windows' notification centre).
    pub enabled: bool,
    /// Per-app choices; apps without one use their default (known chat apps
    /// on, mail and calendar for important things only, everything else off).
    pub rules: Vec<AppRule>,
    /// Spot sign-in codes and offer to copy them.
    pub codes: bool,
    /// "Starting now" cards with a Join button.
    pub meetings: bool,
    /// Incoming and missed calls.
    pub calls: bool,
    /// While you're away (idle, locked, or Ash hidden), collect messages and
    /// show one summary when you're back.
    pub away_summary: bool,
    /// Let Ashley ask for recent messages (for "what did I miss?").
    pub share_with_ashley: bool,
}

impl Default for NotificationSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            rules: vec![],
            codes: true,
            meetings: true,
            calls: true,
            away_summary: true,
            share_with_ashley: false,
        }
    }
}

/// Why loading settings fell back to defaults (shown in the log, not to the user).
#[derive(Debug)]
pub enum LoadIssue {
    Missing,
    Corrupt(String),
}

impl Settings {
    /// Load settings from `path`. A missing file gives defaults; a corrupt file
    /// is renamed to `settings.corrupt.json` and defaults are used.
    pub fn load(path: &Path) -> (Settings, Option<LoadIssue>) {
        match std::fs::read_to_string(path) {
            Ok(text) => match serde_json::from_str::<Settings>(&text) {
                Ok(mut s) => {
                    s.sanitize();
                    (s, None)
                }
                Err(e) => {
                    let backup = path.with_file_name("settings.corrupt.json");
                    let _ = std::fs::rename(path, backup);
                    (Settings::default(), Some(LoadIssue::Corrupt(e.to_string())))
                }
            },
            Err(_) => (Settings::default(), Some(LoadIssue::Missing)),
        }
    }

    /// Atomically write settings (write to a temp file, then rename).
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_string_pretty(self).map_err(std::io::Error::other)?;
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, path)
    }

    /// Clamp every numeric value into a safe range.
    pub fn sanitize(&mut self) {
        let g = &mut self.general;
        g.offset_y = g.offset_y.clamp(0, 200);
        g.offset_x = g.offset_x.clamp(-2000, 2000);
        if g.hotkey.trim().is_empty() {
            g.hotkey = "F3".into();
        }
        let a = &mut self.appearance;
        if a.accent.len() != 7 || !a.accent.starts_with('#') || !a.accent.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit) {
            a.accent = AppearanceSettings::default().accent;
        }
        a.glass_opacity = clamp_f32(a.glass_opacity, 0.6, 1.0, 0.92);
        a.glow_intensity = clamp_f32(a.glow_intensity, 0.0, 1.6, 1.0);
        a.island_width = a.island_width.clamp(200, 360);
        a.pill_scale = clamp_f32(a.pill_scale, 0.8, 1.3, 1.0);
        let act = &mut self.activity;
        act.idle_minutes = act.idle_minutes.clamp(1, 60);
        act.break_minutes = act.break_minutes.clamp(15, 300);
        act.focus_minutes = act.focus_minutes.clamp(5, 240);
        let c = &mut self.clipboard;
        c.history_size = c.history_size.clamp(5, 500);
        let c = &mut self.claude;
        if c.port < 1024 {
            c.port = ClaudeSettings::default().port;
        }
        if !matches!(c.ask_model.as_str(), "haiku" | "sonnet" | "opus") {
            c.ask_model = ClaudeSettings::default().ask_model;
        }
        let a = &mut self.ask;
        a.model = a.model.trim().to_string();
        let plain = |c: char| c.is_ascii_alphanumeric() || "._:/-".contains(c);
        if a.model.is_empty() || a.model.len() > 120 || !a.model.chars().all(plain) {
            a.model = AskSettings::default().model;
        }
        if a.port < 1024 {
            a.port = AskSettings::default().port;
        }
        self.media.wireless_delay = self.media.wireless_delay.min(600);
        self.reminders.countdown_hour = self.reminders.countdown_hour.min(23);
        let p = &mut self.personality;
        p.liveliness = clamp_f32(p.liveliness, 0.5, 1.5, 1.0);
        p.name = p.name.trim().chars().take(32).collect();
        let n = &mut self.notifications;
        let mut seen = std::collections::HashSet::new();
        n.rules.retain(|r| !r.app.trim().is_empty() && r.app.len() <= 512 && seen.insert(r.app.clone()));
        n.rules.truncate(200);
        for r in &mut n.rules {
            r.name = r.name.trim().chars().take(60).collect();
        }
        if self.ashley.port < 1024 {
            self.ashley.port = AshleySettings::default().port;
        }
    }
}

fn clamp_f32(v: f32, lo: f32, hi: f32, fallback: f32) -> f32 {
    if v.is_finite() {
        v.clamp(lo, hi)
    } else {
        fallback
    }
}

/// Case-insensitive membership test for executable-name lists.
pub fn exe_in(list: &[String], exe_name: &str) -> bool {
    list.iter().any(|e| e.eq_ignore_ascii_case(exe_name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_json_fills_defaults() {
        let s: Settings = serde_json::from_str(r#"{"general":{"hotkey":"F4"}}"#).unwrap();
        assert_eq!(s.general.hotkey, "F4");
        assert!(s.general.autostart);
        assert_eq!(s.general.dock, DockStyle::Floating);
        assert_eq!(s.apps, AppsSettings::default(), "no app is watched unless you connect it");
        // Settings saved by older versions (with prayer times) still load.
        let old: Settings = serde_json::from_str(r#"{"salah":{"city":"X"},"general":{"dock":"notch"}}"#).unwrap();
        assert_eq!(old.general.dock, DockStyle::Notch);
    }

    #[test]
    fn roundtrip() {
        let s = Settings::default();
        let text = serde_json::to_string(&s).unwrap();
        let back: Settings = serde_json::from_str(&text).unwrap();
        assert_eq!(s, back);
    }

    #[test]
    fn sanitize_clamps() {
        let mut s = Settings::default();
        s.appearance.glass_opacity = 9.0;
        s.activity.idle_minutes = 0;
        s.claude.ask_model = "--evil".into();
        s.ask.model = "bad name".into();
        s.ask.port = 80;
        s.sanitize();
        assert_eq!(s.appearance.glass_opacity, 1.0);
        assert_eq!(s.activity.idle_minutes, 1);
        assert_eq!(s.claude.ask_model, "sonnet");
        assert_eq!(s.ask, AskSettings::default());
    }

    #[test]
    fn notification_rules_are_deduped() {
        use crate::notifications::{AppRule, NotifyMode};
        let mut s = Settings::default();
        let rule = |app: &str, mode| AppRule { app: app.into(), name: "  X  ".into(), mode };
        s.notifications.rules = vec![rule("whatsapp", NotifyMode::Sender), rule("whatsapp", NotifyMode::Off), rule(" ", NotifyMode::Full)];
        s.sanitize();
        assert_eq!(s.notifications.rules.len(), 1);
        assert_eq!(s.notifications.rules[0].mode, NotifyMode::Sender);
        assert_eq!(s.notifications.rules[0].name, "X");
        let old: Settings = serde_json::from_str(r#"{"general":{}}"#).unwrap();
        assert!(old.notifications.enabled && old.notifications.codes && !old.notifications.share_with_ashley);
    }

    #[test]
    fn exe_matching_is_case_insensitive() {
        let list = vec!["KeePass.exe".to_string()];
        assert!(exe_in(&list, "keepass.EXE"));
        assert!(!exe_in(&list, "notepad.exe"));
    }
}
