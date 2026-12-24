//! Payloads that travel between the Rust core and the React UI.
//!
//! Rust → UI: pushed as Tauri events (see `src-tauri/src/events.rs`).
//! UI → Rust: arguments/results of Tauri commands.
//!
//! Timestamps are Unix milliseconds (`i64`, exposed to TypeScript as `number`).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::mood::Mood;
use crate::settings::Settings;

// ───────────────────────────── overlay ──────────────────────────────

/// A rectangle in logical (CSS) pixels relative to the overlay window.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn contains(&self, px: f64, py: f64) -> bool {
        px >= self.x && px <= self.x + self.w && py >= self.y && py <= self.y + self.h
    }

    /// Distance from a point to the rectangle (0 when inside).
    pub fn distance(&self, px: f64, py: f64) -> f64 {
        let dx = (self.x - px).max(0.0).max(px - (self.x + self.w));
        let dy = (self.y - py).max(0.0).max(py - (self.y + self.h));
        (dx * dx + dy * dy).sqrt()
    }

    pub fn inflate(&self, by: f64) -> Rect {
        Rect { x: self.x - by, y: self.y - by, w: self.w + 2.0 * by, h: self.h + 2.0 * by }
    }
}

/// Cursor position relative to the overlay window (logical px). Sent while the
/// cursor is near the pill so the eyes can follow it, and whenever it crosses
/// the pill's edge (`inside` changes).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CursorEvent {
    pub x: f64,
    pub y: f64,
    pub inside: bool,
    pub near: bool,
    /// A drag (mouse held down outside Ash) is hovering near the pill.
    pub dragging: bool,
}

/// Drag-and-drop onto the pill.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DropEvent {
    pub phase: DropPhase,
    pub x: f64,
    pub y: f64,
    /// What is being dragged: "files", "text", "link", "image".
    pub kinds: Vec<String>,
    /// Number of items caught on `drop`.
    pub caught: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum DropPhase {
    Enter,
    Over,
    Leave,
    Drop,
}

// ───────────────────────────── banners ──────────────────────────────

/// A Live Activity: the pill briefly expands into a banner.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Banner {
    /// Banners with the same key replace each other in the queue
    /// (e.g. skipping five songs gives one banner).
    pub key: String,
    pub kind: BannerKind,
    pub title: String,
    pub subtitle: Option<String>,
    /// Optional image (data URL), e.g. album art.
    pub image: Option<String>,
    /// Optional accent colour (hex) for the banner glow.
    pub accent: Option<String>,
    pub priority: BannerPriority,
    pub duration_ms: u32,
    /// Longer text under the title (a message preview), up to two lines.
    pub body: Option<String>,
    /// Small app badge: the app's name (its first letter is drawn) …
    pub badge: Option<String>,
    /// … and the number of messages it stands for (shown when > 1).
    #[serde(default)]
    pub count: u32,
    /// Buttons; clicking one calls `banner_action(key, id)`.
    #[serde(default)]
    pub actions: Vec<BannerAction>,
    /// What clicking the banner itself does (an action id), if not "open the card".
    pub click: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BannerAction {
    pub id: String,
    pub label: String,
    /// The main button (filled).
    pub primary: bool,
}

impl BannerAction {
    pub fn new(id: &str, label: &str, primary: bool) -> Self {
        BannerAction { id: id.into(), label: label.into(), primary }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum BannerKind {
    Media,
    /// Claude Code finished, or needs you.
    Claude,
    /// A Bluetooth device connected, or its battery is low.
    Bluetooth,
    Battery,
    BatteryLow,
    Charged,
    NetworkDown,
    NetworkUp,
    Download,
    Disk,
    Clipboard,
    Shelf,
    Nudge,
    Ashley,
    Greeting,
    Reminder,
    Countdown,
    Focus,
    Info,
    /// A message from another app (WhatsApp, Discord, …).
    Message,
    /// A sign-in code, ready to copy.
    Code,
    Meeting,
    /// Someone is calling now.
    Call,
    MissedCall,
    /// "While you were away" summary.
    Away,
    /// Ashley is about to send something: Cancel / Send now.
    AshleyConfirm,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum BannerPriority {
    Low,
    Normal,
    High,
    Alert,
}

impl Banner {
    pub fn new(kind: BannerKind, key: impl Into<String>, title: impl Into<String>) -> Self {
        Banner {
            key: key.into(),
            kind,
            title: title.into(),
            subtitle: None,
            image: None,
            accent: None,
            priority: BannerPriority::Normal,
            duration_ms: 4000,
            body: None,
            badge: None,
            count: 0,
            actions: Vec::new(),
            click: None,
        }
    }
    pub fn body(mut self, s: Option<String>) -> Self {
        self.body = s;
        self
    }
    pub fn badge(mut self, app: impl Into<String>, count: u32) -> Self {
        self.badge = Some(app.into());
        self.count = count;
        self
    }
    pub fn action(mut self, a: BannerAction) -> Self {
        self.actions.push(a);
        self
    }
    pub fn click(mut self, action: &str) -> Self {
        self.click = Some(action.into());
        self
    }
    pub fn subtitle(mut self, s: impl Into<String>) -> Self {
        self.subtitle = Some(s.into());
        self
    }
    pub fn image(mut self, data_url: Option<String>) -> Self {
        self.image = data_url;
        self
    }
    pub fn accent(mut self, hex: Option<String>) -> Self {
        self.accent = hex;
        self
    }
    pub fn priority(mut self, p: BannerPriority) -> Self {
        self.priority = p;
        self
    }
    pub fn duration(mut self, ms: u32) -> Self {
        self.duration_ms = ms;
        self
    }
}

// ───────────────────────────── media ────────────────────────────────

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MediaState {
    /// Some app exposes a media session right now.
    pub active: bool,
    pub playing: bool,
    /// Friendly source name ("Spotify", "Chrome", …).
    pub source: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    /// Playback position when it was sampled, in ms.
    pub position_ms: u32,
    pub duration_ms: u32,
    /// When `position_ms` was sampled (Unix ms); the UI extrapolates from it.
    #[ts(type = "number")]
    pub sampled_at: i64,
    pub rate: f64,
    /// Album art as a small data URL.
    pub art: Option<String>,
    /// Dominant colour of the art (hex), used to tint the glow.
    pub accent: Option<String>,
    pub can_prev: bool,
    pub can_next: bool,
    pub can_toggle: bool,
    /// The player lets others move the position.
    pub can_seek: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum MediaAction {
    Toggle,
    Next,
    /// The previous song, or the start of this one if the player has none.
    Prev,
    /// Ten seconds back.
    Back,
    /// Ten seconds on.
    Forward,
}

// ──────────────────────────── activity ──────────────────────────────

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppRef {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub exe: String,
}

/// Live activity state, pushed when it changes (and once a minute).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ActivityNow {
    /// Tracking is on and not paused.
    pub tracking: bool,
    pub paused: bool,
    pub idle: bool,
    /// The app in front right now (None for desktop / excluded / locked).
    pub app: Option<AppRef>,
    /// Seconds of focus in `app` (brief switches under a minute don't break it).
    pub focus_secs: u32,
    /// Continuous screen time since the last real break.
    pub continuous_secs: u32,
    /// Total tracked time today.
    pub today_secs: u32,
    #[ts(type = "number")]
    pub sampled_at: i64,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppUsage {
    pub app: AppRef,
    pub secs: u32,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DayTotal {
    /// `YYYY-MM-DD`
    pub date: String,
    pub secs: u32,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ActivityStats {
    pub today_secs: u32,
    pub top_apps: Vec<AppUsage>,
    /// Oldest first, today last.
    pub week: Vec<DayTotal>,
    pub longest_focus_secs: u32,
    pub focus_secs: u32,
    pub focus_app: Option<AppRef>,
}

// ───────────────────────────── system ───────────────────────────────

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BatteryState {
    pub percent: u8,
    pub charging: bool,
    pub plugged: bool,
    /// Estimated minutes left on battery, when Windows knows.
    pub minutes_left: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NetworkState {
    /// Windows reports internet access.
    pub online: bool,
    /// Connected to some network (maybe without internet).
    pub connected: bool,
    pub wifi: bool,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DiskState {
    pub drive: String,
    #[ts(type = "number")]
    pub free_bytes: u64,
    #[ts(type = "number")]
    pub total_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SystemState {
    pub battery: Option<BatteryState>,
    pub network: NetworkState,
    pub disk: Option<DiskState>,
    /// Leave out decoration that costs power (battery, small PC, or by choice).
    pub saving: bool,
}

/// CPU/RAM sample, only streamed while the System card is open.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ResourceSample {
    pub cpu: f32,
    #[ts(type = "number")]
    pub ram_used: u64,
    #[ts(type = "number")]
    pub ram_total: u64,
}

// ─────────────────────────── clipboard / shelf ──────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ClipKind {
    Text,
    Link,
    Color,
    Image,
    Files,
}

impl ClipKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            ClipKind::Text => "text",
            ClipKind::Link => "link",
            ClipKind::Color => "color",
            ClipKind::Image => "image",
            ClipKind::Files => "files",
        }
    }
    pub fn parse(s: &str) -> ClipKind {
        match s {
            "link" => ClipKind::Link,
            "color" => ClipKind::Color,
            "image" => ClipKind::Image,
            "files" => ClipKind::Files,
            _ => ClipKind::Text,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClipItem {
    #[ts(type = "number")]
    pub id: i64,
    pub kind: ClipKind,
    /// Short preview (first ~300 chars) for text/link; file names for files.
    pub preview: String,
    /// Normalised `#rrggbb` for colour entries.
    pub color: Option<String>,
    /// Thumbnail data URL for images.
    pub thumb: Option<String>,
    pub source_app: Option<String>,
    #[ts(type = "number")]
    pub created_at: i64,
    pub pinned: bool,
    /// Characters in the full text (for "1,204 chars").
    pub length: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ShelfKind {
    File,
    Folder,
    Text,
    Link,
    Image,
}

impl ShelfKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            ShelfKind::File => "file",
            ShelfKind::Folder => "folder",
            ShelfKind::Text => "text",
            ShelfKind::Link => "link",
            ShelfKind::Image => "image",
        }
    }
    pub fn parse(s: &str) -> ShelfKind {
        match s {
            "folder" => ShelfKind::Folder,
            "text" => ShelfKind::Text,
            "link" => ShelfKind::Link,
            "image" => ShelfKind::Image,
            _ => ShelfKind::File,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShelfItem {
    #[ts(type = "number")]
    pub id: i64,
    pub kind: ShelfKind,
    /// File name, link host, or first line of text.
    pub name: String,
    /// Full path for files/folders/images (images are copies in Ash's folder).
    pub path: Option<String>,
    /// Text or URL.
    pub text: Option<String>,
    /// Thumbnail/icon data URL.
    pub thumb: Option<String>,
    #[ts(type = "number | null")]
    pub size: Option<u64>,
    /// For references: does the file still exist?
    pub exists: bool,
    #[ts(type = "number")]
    pub created_at: i64,
}

// ───────────────────────────── volume ───────────────────────────────

/// The speakers' volume, pushed when it changes.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VolumeState {
    /// 0 – 100.
    pub level: u8,
    pub muted: bool,
}

// ───────────────────────────── notes ────────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Note {
    #[ts(type = "number")]
    pub id: i64,
    pub text: String,
    #[ts(type = "number")]
    pub updated_at: i64,
}

// ───────────────────────── send to phone ────────────────────────────

/// Files offered to a phone on the same Wi-Fi.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PhoneShare {
    pub active: bool,
    pub url: String,
    /// The QR code as an SVG path on a `qr_size` × `qr_size` grid.
    pub qr_path: String,
    pub qr_size: u32,
    /// Names of what is offered.
    pub names: Vec<String>,
    /// The phone opened the page.
    pub opened: bool,
    /// How many downloads finished.
    pub downloads: u32,
    #[ts(type = "number")]
    pub expires_at: i64,
}

/// A piece of an answer from "Ask".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AskChunk {
    pub id: u32,
    pub text: String,
    pub done: bool,
    pub error: Option<String>,
    /// What's missing to answer, so the card can offer it.
    #[serde(default)]
    pub need: Option<AskNeed>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AskNeed {
    /// Ollama isn't installed.
    Ollama,
    /// The chosen model isn't downloaded yet.
    Model,
}

/// One question and its answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct AskTurn {
    pub q: String,
    pub a: String,
}

/// Is the local model ready?
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AskStatus {
    pub installed: bool,
    pub running: bool,
    pub has_model: bool,
    pub models: Vec<String>,
}

/// Download of a local model.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AskPull {
    pub model: String,
    pub percent: Option<u8>,
    pub done: bool,
    pub error: Option<String>,
}

// ───────────────────────────── Bluetooth ────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum BtKind {
    Earbuds,
    Headphones,
    Speaker,
    Phone,
    Computer,
    Watch,
    Keyboard,
    Mouse,
    Gamepad,
    Pen,
    #[default]
    Other,
}

/// One battery.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BtCell {
    pub percent: u8,
    pub charging: bool,
}

/// A paired Bluetooth device. Anything it doesn't tell is `null`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BtDevice {
    /// The Bluetooth address, `AABBCCDDEEFF`.
    pub id: String,
    pub name: String,
    pub kind: BtKind,
    pub connected: bool,
    /// Connecting or disconnecting right now, because you asked.
    pub busy: bool,
    /// The one number Windows (or an over-ear headphone) gives.
    pub battery: Option<u8>,
    pub charging: bool,
    pub left: Option<BtCell>,
    pub right: Option<BtCell>,
    pub case: Option<BtCell>,
    pub left_in_ear: Option<bool>,
    pub right_in_ear: Option<bool>,
    /// Told by the device, or worked out from how fast the charge falls.
    pub minutes_left: Option<u16>,
    pub firmware: Option<String>,
    pub model: Option<String>,
    /// Windows plays sound through it.
    pub output: bool,
    /// It has a sound output Ash can connect and disconnect.
    pub can_connect: bool,
    #[ts(type = "number | null")]
    pub connected_at: Option<i64>,
}

// ──────────────────────── focus timer / reminders ───────────────────

/// The focus timer, pushed whenever it changes.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TimerState {
    /// A session exists (running or paused).
    pub active: bool,
    pub paused: bool,
    pub label: String,
    #[ts(type = "number")]
    pub started_at: i64,
    /// When it ends if it keeps running (Unix ms).
    #[ts(type = "number")]
    pub ends_at: i64,
    pub total_ms: u32,
    /// Remaining time when sampled (exact while paused).
    pub remaining_ms: u32,
    /// Focus time recorded today, in seconds (finished and stopped sessions).
    pub focus_today_secs: u32,
    pub sessions_today: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ReminderKind {
    /// Fires at a time.
    Reminder,
    /// A date to count down to.
    Countdown,
}

impl ReminderKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            ReminderKind::Reminder => "reminder",
            ReminderKind::Countdown => "countdown",
        }
    }
    pub fn parse(s: &str) -> ReminderKind {
        if s == "countdown" {
            ReminderKind::Countdown
        } else {
            ReminderKind::Reminder
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Repeat {
    None,
    Daily,
    Weekly,
    Yearly,
}

impl Repeat {
    pub fn as_str(&self) -> &'static str {
        match self {
            Repeat::None => "none",
            Repeat::Daily => "daily",
            Repeat::Weekly => "weekly",
            Repeat::Yearly => "yearly",
        }
    }
    pub fn parse(s: &str) -> Repeat {
        match s {
            "daily" => Repeat::Daily,
            "weekly" => Repeat::Weekly,
            "yearly" => Repeat::Yearly,
            _ => Repeat::None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Reminder {
    #[ts(type = "number")]
    pub id: i64,
    pub kind: ReminderKind,
    pub title: String,
    /// Reminder: when it fires. Countdown: local midnight of the day.
    #[ts(type = "number")]
    pub due_at: i64,
    pub repeat: Repeat,
    /// Reminder: already fired. Countdown: already announced today.
    pub done: bool,
}

/// A reminder or countdown typed into the Today card (parsed in the UI).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewReminder {
    pub kind: ReminderKind,
    pub title: String,
    #[ts(type = "number")]
    pub due_at: i64,
    pub repeat: Repeat,
}

// ───────────────────────────── snapshot ─────────────────────────────

/// Everything the overlay needs to render immediately after it loads.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Snapshot {
    pub settings: Settings,
    pub mood: Mood,
    pub media: MediaState,
    pub activity: ActivityNow,
    pub system: SystemState,
    pub claude: crate::claude::ClaudeState,
    pub apps: crate::approvals::AppsState,
    pub volume: VolumeState,
    pub bluetooth: Vec<BtDevice>,
    pub timer: TimerState,
    /// Unread messages in the inbox.
    pub unread: u32,
    pub visible: bool,
    pub version: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rect_distance() {
        let r = Rect { x: 10.0, y: 10.0, w: 100.0, h: 20.0 };
        assert!(r.contains(50.0, 20.0));
        assert_eq!(r.distance(50.0, 20.0), 0.0);
        assert_eq!(r.distance(0.0, 20.0), 10.0);
        assert_eq!(r.distance(110.0, 60.0), 30.0);
    }
}
