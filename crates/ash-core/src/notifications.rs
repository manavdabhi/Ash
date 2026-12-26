//! Messages from other apps: Windows toast notifications turned into
//! something Ash can show in its own way.
//!
//! Windows keeps every toast an app posts in the notification centre's store.
//! The Windows layer reads new rows from it (read-only) and hands the toast
//! XML to this module, which is pure and testable anywhere:
//!
//! 1. [`parse_toast`] pulls the texts, attribution, actions and image out of
//!    the toast XML.
//! 2. [`identify`] recognises the app (WhatsApp, Discord, … or a chat site in
//!    a browser) from its AppUserModelID and the attribution line.
//! 3. [`classify`] decides what it is: a message, a sign-in code, a meeting
//!    about to start, an incoming or missed call.
//! 4. [`Inbox`] keeps the last messages in memory, grouped into threads.
//!
//! Privacy: nothing here touches the disk. Each app has a rule (off,
//! important only, sender only, sender + text) and apps Ash doesn't know are
//! off until you turn them on — their toasts aren't even parsed.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::settings::NotificationSettings;
use crate::types::{Banner, BannerAction, BannerKind, BannerPriority};

// ───────────────────────────── toast XML ─────────────────────────────

/// The useful parts of a toast's XML payload.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Toast {
    /// `<text>` elements of the binding, in order (attribution excluded).
    pub texts: Vec<String>,
    /// `<text placement="attribution">` (browsers put the site here).
    pub attribution: Option<String>,
    /// `<header title="…">` (some apps group a conversation under it).
    pub header: Option<String>,
    pub launch: Option<String>,
    /// `scenario` on `<toast>`: `reminder`, `alarm`, `incomingCall`, `urgent`.
    pub scenario: Option<String>,
    pub actions: Vec<ToastAction>,
    /// Image sources; the app-logo override (usually the sender's avatar) first.
    pub images: Vec<String>,
    /// The `id` of the box to type in, if the toast has one.
    pub input: Option<String>,
}

/// How to answer a toast that has its own reply box: what Windows would hand
/// the app if you typed there and pressed its button.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToastReply {
    pub aumid: String,
    pub input: String,
    pub arguments: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ToastAction {
    pub content: String,
    pub arguments: String,
    /// `foreground` (default), `background` or `protocol`.
    pub activation: String,
    /// The input this button sits beside (`hint-inputId`).
    pub input: Option<String>,
}

impl Toast {
    /// The box and the button that sends it.
    pub fn reply(&self, aumid: &str) -> Option<ToastReply> {
        let input = self.input.as_ref()?;
        let usable = |a: &&ToastAction| !matches!(a.activation.to_ascii_lowercase().as_str(), "protocol" | "system");
        let says_reply = |a: &&ToastAction| {
            let c = a.content.to_lowercase();
            ["reply", "send", "respond"].iter().any(|w| c.contains(w)) || a.arguments.to_lowercase().contains("reply")
        };
        let mut buttons = self.actions.iter().filter(usable);
        let action = buttons
            .clone()
            .find(|a| a.input.as_ref() == Some(input))
            .or_else(|| buttons.clone().find(says_reply))
            // One button and one box: they belong together.
            .or_else(|| buttons.next().filter(|_| self.actions.len() == 1))?;
        Some(ToastReply { aumid: aumid.into(), input: input.clone(), arguments: action.arguments.clone() })
    }
}

/// The class a packaged app registers to be told about its toasts, from its
/// `AppxManifest.xml`.
pub fn activator_in_manifest(xml: &str) -> Option<String> {
    let rest = &xml[xml.find("ToastActivatorCLSID")? + "ToastActivatorCLSID".len()..];
    let rest = rest.trim_start().strip_prefix('=')?.trim_start();
    let quote = rest.chars().next().filter(|c| matches!(c, '"' | '\''))?;
    let id = rest[1..].split(quote).next()?.trim().trim_matches(['{', '}']);
    let ok = id.len() == 36 && id.chars().enumerate().all(|(i, c)| if matches!(i, 8 | 13 | 18 | 23) { c == '-' } else { c.is_ascii_hexdigit() });
    ok.then(|| id.to_ascii_uppercase())
}

const MAX_TEXTS: usize = 8;
const MAX_TEXT_CHARS: usize = 1200;

/// Parse a toast payload. Returns `None` for anything that isn't a `<toast>`
/// (tiles, badges, raw notifications) or isn't well-formed.
pub fn parse_toast(xml: &str) -> Option<Toast> {
    use quick_xml::events::Event;
    use quick_xml::Reader;

    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(false);

    let mut toast = Toast::default();
    let mut saw_toast = false;
    let mut stack: Vec<String> = Vec::new();
    // The <text> being read: (placement, content).
    let mut text: Option<(Option<String>, String)> = None;
    let mut logo: Option<String> = None;
    let mut bindings = 0;

    loop {
        let ev = reader.read_event().ok()?;
        match ev {
            Event::Start(ref e) | Event::Empty(ref e) => {
                let empty = matches!(ev, Event::Empty(_));
                let name = e.local_name().as_ref().to_ascii_lowercase();
                let attr = |key: &str| -> Option<String> {
                    e.attributes()
                        .flatten()
                        .find(|a| a.key.local_name().as_ref().eq_ignore_ascii_case(key))
                        .and_then(|a| a.normalized_value(quick_xml::XmlVersion::Implicit1_0).ok().map(|v| v.into_owned()))
                };
                match name.as_str() {
                    "toast" if stack.is_empty() => {
                        saw_toast = true;
                        toast.launch = attr("launch").filter(|s| !s.is_empty());
                        toast.scenario = attr("scenario").filter(|s| !s.is_empty());
                    }
                    "binding" => bindings += 1,
                    // Only the first binding: some apps add a second one for other shells.
                    "text" if bindings <= 1 && in_visual(&stack) && !empty => {
                        text = Some((attr("placement"), String::new()));
                    }
                    "image" if bindings <= 1 && in_visual(&stack) => {
                        if let Some(src) = attr("src").filter(|s| !s.is_empty()) {
                            if attr("placement").is_some_and(|p| p.eq_ignore_ascii_case("appLogoOverride")) {
                                logo = Some(src);
                            } else if toast.images.len() < 4 {
                                toast.images.push(src);
                            }
                        }
                    }
                    "header" => toast.header = attr("title").filter(|s| !s.trim().is_empty()),
                    "action" if toast.actions.len() < 6 => toast.actions.push(ToastAction {
                        content: attr("content").unwrap_or_default(),
                        arguments: attr("arguments").unwrap_or_default(),
                        activation: attr("activationType").unwrap_or_else(|| "foreground".into()),
                        input: attr("hint-inputId").filter(|s| !s.is_empty()),
                    }),
                    "input" if toast.input.is_none() && attr("type").is_some_and(|t| t.eq_ignore_ascii_case("text")) => {
                        toast.input = attr("id").filter(|s| !s.is_empty());
                    }
                    _ => {}
                }
                if !empty {
                    stack.push(name);
                }
            }
            Event::Text(t) => {
                if let Some((_, buf)) = text.as_mut() {
                    push_capped(buf, &t.xml10_content());
                }
            }
            Event::CData(t) => {
                if let Some((_, buf)) = text.as_mut() {
                    push_capped(buf, &t.xml10_content());
                }
            }
            Event::GeneralRef(r) => {
                if let Some((_, buf)) = text.as_mut() {
                    let ch = match &*r {
                        "amp" => Some('&'),
                        "lt" => Some('<'),
                        "gt" => Some('>'),
                        "quot" => Some('"'),
                        "apos" => Some('\''),
                        _ => r.resolve_char_ref().ok().flatten(),
                    };
                    if let Some(c) = ch {
                        push_capped(buf, c.encode_utf8(&mut [0; 4]));
                    }
                }
            }
            Event::End(e) => {
                let name = e.local_name().as_ref().to_ascii_lowercase();
                if name == "text" {
                    if let Some((placement, buf)) = text.take() {
                        let clean = clean_text(&buf);
                        if !clean.is_empty() {
                            if placement.is_some_and(|p| p.eq_ignore_ascii_case("attribution")) {
                                toast.attribution = Some(clean);
                            } else if toast.texts.len() < MAX_TEXTS {
                                toast.texts.push(clean);
                            }
                        }
                    }
                }
                stack.pop();
            }
            Event::Eof => break,
            _ => {}
        }
    }
    if !saw_toast {
        return None;
    }
    if let Some(l) = logo {
        toast.images.insert(0, l);
    }
    Some(toast)
}

fn in_visual(stack: &[String]) -> bool {
    stack.iter().any(|s| s == "binding")
}

fn push_capped(buf: &mut String, s: &str) {
    if buf.len() < MAX_TEXT_CHARS * 4 {
        buf.push_str(s);
    }
}

/// Collapse whitespace runs (keeping single line breaks) and drop control
/// and invisible formatting characters.
fn clean_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = 0;
    for line in s.lines() {
        let line: String = line
            .chars()
            .filter(|c| !c.is_control() && !matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{FEFF}'))
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if line.is_empty() {
            continue;
        }
        if !out.is_empty() {
            out.push('\n');
        }
        for c in line.chars() {
            if chars >= MAX_TEXT_CHARS {
                out.push('…');
                return out;
            }
            out.push(c);
            chars += 1;
        }
    }
    out
}

// ───────────────────────────── apps ─────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AppCategory {
    Chat,
    Phone,
    Mail,
    Calendar,
    Meetings,
    Other,
}

struct Known {
    key: &'static str,
    name: &'static str,
    accent: &'static str,
    category: AppCategory,
    /// Sends meeting reminders / "meeting started" toasts.
    meets: bool,
    /// Case-insensitive substrings of the AppUserModelID.
    aumids: &'static [&'static str],
    /// Sites (as shown in a browser toast's attribution line).
    hosts: &'static [&'static str],
}

const KNOWN: &[Known] = &[
    Known { key: "whatsapp", name: "WhatsApp", accent: "#25D366", category: AppCategory::Chat, meets: false, aumids: &["WhatsApp"], hosts: &["web.whatsapp.com", "whatsapp.com"] },
    Known { key: "discord", name: "Discord", accent: "#5865F2", category: AppCategory::Chat, meets: false, aumids: &["Discord"], hosts: &["discord.com", "discordapp.com"] },
    Known { key: "telegram", name: "Telegram", accent: "#2AABEE", category: AppCategory::Chat, meets: false, aumids: &["Telegram"], hosts: &["web.telegram.org"] },
    Known { key: "teams", name: "Teams", accent: "#7B83EB", category: AppCategory::Chat, meets: true, aumids: &["MSTeams", "Teams"], hosts: &["teams.microsoft.com", "teams.live.com"] },
    Known { key: "phonelink", name: "Phone Link", accent: "#4CC2FF", category: AppCategory::Phone, meets: false, aumids: &["YourPhone", "PhoneLink", "CrossDevice"], hosts: &[] },
    Known { key: "instagram", name: "Instagram", accent: "#C13584", category: AppCategory::Chat, meets: false, aumids: &["Instagram"], hosts: &["instagram.com", "www.instagram.com"] },
    Known { key: "messenger", name: "Messenger", accent: "#0084FF", category: AppCategory::Chat, meets: false, aumids: &["Messenger", "317180B0BB486"], hosts: &["messenger.com", "www.messenger.com"] },
    Known { key: "facebook", name: "Facebook", accent: "#1877F2", category: AppCategory::Chat, meets: false, aumids: &["Facebook.Facebook"], hosts: &["facebook.com", "www.facebook.com"] },
    Known { key: "slack", name: "Slack", accent: "#36C5F0", category: AppCategory::Chat, meets: false, aumids: &["slack"], hosts: &["app.slack.com"] },
    Known { key: "signal", name: "Signal", accent: "#3A76F0", category: AppCategory::Chat, meets: false, aumids: &["Signal"], hosts: &[] },
    Known { key: "skype", name: "Skype", accent: "#00AFF0", category: AppCategory::Chat, meets: true, aumids: &["Skype"], hosts: &["web.skype.com"] },
    Known { key: "snapchat", name: "Snapchat", accent: "#FFFC00", category: AppCategory::Chat, meets: false, aumids: &["Snapchat"], hosts: &["web.snapchat.com", "www.snapchat.com"] },
    Known { key: "linkedin", name: "LinkedIn", accent: "#0A66C2", category: AppCategory::Chat, meets: false, aumids: &["LinkedIn"], hosts: &["linkedin.com", "www.linkedin.com"] },
    Known { key: "x", name: "X", accent: "#E7E9EA", category: AppCategory::Chat, meets: false, aumids: &["9E2F88E3.Twitter", "Twitter"], hosts: &["x.com", "twitter.com"] },
    Known { key: "zoom", name: "Zoom", accent: "#2D8CFF", category: AppCategory::Meetings, meets: true, aumids: &["Zoom"], hosts: &["zoom.us", "app.zoom.us"] },
    Known { key: "meet", name: "Google Meet", accent: "#00AC47", category: AppCategory::Meetings, meets: true, aumids: &[], hosts: &["meet.google.com"] },
    Known { key: "outlook", name: "Outlook", accent: "#0F78D4", category: AppCategory::Mail, meets: true, aumids: &["Outlook", "microsoft.windowscommunicationsapps_8wekyb3d8bbwe!microsoft.windowslive.mail"], hosts: &["outlook.live.com", "outlook.office.com", "outlook.office365.com"] },
    Known { key: "gmail", name: "Gmail", accent: "#8AB4F8", category: AppCategory::Mail, meets: false, aumids: &[], hosts: &["mail.google.com"] },
    Known { key: "calendar", name: "Calendar", accent: "#4285F4", category: AppCategory::Calendar, meets: true, aumids: &["microsoft.windowslive.calendar"], hosts: &["calendar.google.com"] },
];

const BROWSERS: &[(&str, &str)] = &[
    ("MSEdge", "Edge"),
    ("Chrome", "Chrome"),
    ("Brave", "Brave"),
    ("Firefox", "Firefox"),
    ("308046B0AF4A39CB", "Firefox"),
    ("Opera", "Opera"),
    ("Vivaldi", "Vivaldi"),
    ("TheBrowserCompany.Arc", "Arc"),
];

/// Which app a toast came from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppId {
    /// Stable key used for rules: `whatsapp`, `web:example.com`, or the AUMID.
    pub key: String,
    pub name: String,
    pub accent: String,
    pub category: AppCategory,
    pub meets: bool,
    /// One of Ash's known apps (or a known site in a browser).
    pub known: bool,
    /// The AppUserModelID that posted it (used to open the app).
    pub aumid: String,
    /// For browser toasts: the site, e.g. `web.whatsapp.com`.
    pub site: Option<String>,
}

fn contains_ci(hay: &str, needle: &str) -> bool {
    hay.to_ascii_lowercase().contains(&needle.to_ascii_lowercase())
}

/// The browser that owns this AUMID, if it's one.
pub fn browser_name(aumid: &str) -> Option<&'static str> {
    // Edge's AUMID contains "MSEdge"; check before Chrome ("Chrome" never appears in it).
    BROWSERS.iter().find(|(needle, _)| contains_ci(aumid, needle)).map(|(_, name)| *name)
}

/// The site in a browser toast's attribution line ("web.whatsapp.com",
/// "Google Chrome • discord.com", "https://app.slack.com/").
pub fn attribution_host(attribution: &str) -> Option<String> {
    attribution
        .split(|c: char| c.is_whitespace() || c == '•' || c == '·' || c == '|')
        .rev()
        .map(|t| t.trim_start_matches("https://").trim_start_matches("http://"))
        .map(|t| t.split('/').next().unwrap_or("").trim_end_matches('.'))
        .find(|t| {
            t.contains('.')
                && t.len() <= 253
                && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':')
                && t.chars().any(|c| c.is_ascii_alphabetic())
        })
        .map(|t| t.split(':').next().unwrap_or(t).to_ascii_lowercase())
}

fn host_matches(host: &str, pattern: &str) -> bool {
    host == pattern || host.ends_with(&format!(".{pattern}"))
}

fn from_known(k: &Known, aumid: &str, site: Option<String>) -> AppId {
    AppId {
        key: k.key.into(),
        name: k.name.into(),
        accent: k.accent.into(),
        category: k.category,
        meets: k.meets,
        known: true,
        aumid: aumid.into(),
        site,
    }
}

/// Recognise the app behind a toast. `attribution` is only needed for
/// browsers (pass `None` when it isn't known yet).
pub fn identify(aumid: &str, attribution: Option<&str>) -> AppId {
    if browser_name(aumid).is_some() {
        let host = attribution.and_then(attribution_host);
        if let Some(h) = &host {
            if let Some(k) = KNOWN.iter().find(|k| k.hosts.iter().any(|p| host_matches(h, p))) {
                return from_known(k, aumid, host.clone());
            }
            return AppId {
                key: format!("web:{h}"),
                name: h.trim_start_matches("www.").to_string(),
                accent: "#A78BFA".into(),
                category: AppCategory::Other,
                meets: false,
                known: false,
                aumid: aumid.into(),
                site: host,
            };
        }
        let name = browser_name(aumid).unwrap_or("Browser");
        return unknown(aumid, name.to_string());
    }
    if let Some(k) = KNOWN.iter().find(|k| k.aumids.iter().any(|n| contains_ci(aumid, n))) {
        return from_known(k, aumid, None);
    }
    unknown(aumid, fallback_name(aumid))
}

fn unknown(aumid: &str, name: String) -> AppId {
    AppId {
        key: aumid.to_string(),
        name,
        accent: "#A78BFA".into(),
        category: AppCategory::Other,
        meets: false,
        known: false,
        aumid: aumid.into(),
        site: None,
    }
}

/// A readable name from an AUMID when Windows can't tell us one:
/// `Microsoft.WindowsStore_8wekyb3d8bbwe!App` → "Windows Store",
/// `com.squirrel.Foo.Foo` → "Foo", `C:\…\Bar.exe` → "Bar".
pub fn fallback_name(aumid: &str) -> String {
    let base = if let Some((pfn, _)) = aumid.split_once('!') {
        let name = pfn.split('_').next().unwrap_or(pfn);
        name.rsplit('.').next().unwrap_or(name).to_string()
    } else if aumid.contains('\\') || aumid.contains('/') {
        let file = aumid.rsplit(['\\', '/']).next().unwrap_or(aumid);
        file.rsplit_once('.').map(|(s, _)| s).unwrap_or(file).to_string()
    } else {
        aumid
            .split('.')
            .rev()
            .find(|s| {
                let l = s.to_ascii_lowercase();
                !s.is_empty() && !s.chars().all(|c| c.is_ascii_digit()) && !matches!(l.as_str(), "exe" | "app" | "com" | "desktop")
            })
            .unwrap_or(aumid)
            .to_string()
    };
    split_camel(&base).chars().take(40).collect()
}

fn split_camel(s: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = s.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        if i > 0 && c.is_uppercase() {
            let prev = chars[i - 1];
            let next_lower = chars.get(i + 1).is_some_and(|n| n.is_lowercase());
            if prev.is_lowercase() || (prev.is_uppercase() && next_lower) {
                out.push(' ');
            }
        }
        out.push(if c == '_' || c == '-' { ' ' } else { c });
    }
    out.trim().to_string()
}

// ───────────────────────────── rules ─────────────────────────────

/// What Ash does with an app's notifications.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum NotifyMode {
    /// Ignore the app completely.
    Off,
    /// Only codes, meetings and calls.
    Important,
    /// Who messaged, without the text.
    Sender,
    /// Sender and message preview.
    Full,
}

/// A per-app choice saved in settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppRule {
    /// App key (`whatsapp`, `web:example.com`, or an AppUserModelID).
    pub app: String,
    /// Display name, remembered so the settings list stays readable.
    pub name: String,
    pub mode: NotifyMode,
}

/// The mode for an app when you haven't chosen one.
pub fn default_mode(app: &AppId) -> NotifyMode {
    if !app.known {
        return NotifyMode::Off;
    }
    match app.category {
        AppCategory::Chat | AppCategory::Phone | AppCategory::Meetings => NotifyMode::Full,
        AppCategory::Mail | AppCategory::Calendar => NotifyMode::Important,
        AppCategory::Other => NotifyMode::Off,
    }
}

pub fn mode_for(settings: &NotificationSettings, app: &AppId) -> NotifyMode {
    settings.rules.iter().find(|r| r.app == app.key).map(|r| r.mode).unwrap_or_else(|| default_mode(app))
}

/// An app as listed in Settings → Messages.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NotifApp {
    pub key: String,
    pub name: String,
    pub accent: String,
    pub category: AppCategory,
    pub known: bool,
    pub mode: NotifyMode,
    pub default_mode: NotifyMode,
    /// Posted a notification recently (seen in Windows' notification centre).
    pub seen: bool,
}

/// Ash's known apps, as `AppId`s (for the settings list).
pub fn known_apps() -> Vec<AppId> {
    KNOWN.iter().map(|k| from_known(k, "", None)).collect()
}

/// The list shown in settings: every known app, then other apps that have
/// posted notifications (or have a saved rule), each with its current mode.
pub fn app_list(settings: &NotificationSettings, seen: &[AppId]) -> Vec<NotifApp> {
    let mut out: Vec<NotifApp> = Vec::new();
    let mut push = |app: &AppId, seen_now: bool| {
        if let Some(existing) = out.iter_mut().find(|a| a.key == app.key) {
            existing.seen |= seen_now;
            return;
        }
        out.push(NotifApp {
            key: app.key.clone(),
            name: app.name.clone(),
            accent: app.accent.clone(),
            category: app.category,
            known: app.known,
            mode: mode_for(settings, app),
            default_mode: default_mode(app),
            seen: seen_now,
        });
    };
    for a in seen.iter().filter(|a| a.known) {
        push(a, true);
    }
    for a in known_apps() {
        push(&a, false);
    }
    for a in seen.iter().filter(|a| !a.known) {
        push(a, true);
    }
    for r in &settings.rules {
        if !out.iter().any(|a| a.key == r.app) {
            out.push(NotifApp {
                key: r.app.clone(),
                name: r.name.clone(),
                accent: "#A78BFA".into(),
                category: AppCategory::Other,
                known: false,
                mode: r.mode,
                default_mode: NotifyMode::Off,
                seen: false,
            });
        }
    }
    // Known apps that are in use first, then the rest of the known ones, then others.
    out.sort_by_key(|a| (!a.known, !a.seen));
    out
}

// ───────────────────────────── classification ─────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum NotifKind {
    Message,
    /// A sign-in / verification code.
    Code,
    Meeting,
    /// Someone is calling right now.
    Call,
    MissedCall,
}

/// What a toast means, before rules are applied.
#[derive(Debug, Clone, PartialEq)]
pub struct Classified {
    pub kind: NotifKind,
    /// Who it's from (or the meeting / conversation name).
    pub sender: String,
    /// Group / channel, when the app says so.
    pub group: Option<String>,
    /// The message text (may be several lines).
    pub text: Option<String>,
    pub code: Option<String>,
    pub join_url: Option<String>,
}

/// Turn a parsed toast into a [`Classified`] notification.
pub fn classify(app: &AppId, toast: &Toast) -> Option<Classified> {
    let texts: Vec<&str> = toast.texts.iter().map(|s| s.as_str()).collect();
    if texts.is_empty() {
        return None;
    }
    let (mut sender, mut text) = if texts.len() == 1 {
        (app.name.clone(), Some(texts[0].to_string()))
    } else {
        (texts[0].to_string(), Some(texts[1..].join("\n")))
    };
    let mut group = toast.header.clone().filter(|h| *h != sender);

    // Discord: "name (#channel, Server)".
    if app.key == "discord" {
        if let Some((name, rest)) = sender.split_once(" (#") {
            if let Some(inner) = rest.strip_suffix(')') {
                group = Some(format!("#{inner}"));
                sender = name.to_string();
            }
        }
    }

    let all = texts.join("\n");
    let lower_body = text.as_deref().unwrap_or("").to_lowercase();
    let lower_title = texts[0].to_lowercase();
    let short = |s: &str| s.chars().count() <= 48;

    // Calls.
    let is_missed = |s: &str| short(s) && s.starts_with("missed") && s.contains("call");
    let is_incoming = |s: &str| short(s) && (s.starts_with("incoming") && s.contains("call") || s.ends_with("is calling") || s.ends_with("is calling you"));
    let callish = matches!(app.category, AppCategory::Chat | AppCategory::Phone);
    if callish && (is_missed(&lower_body) || is_missed(&lower_title)) {
        if is_missed(&lower_title) && texts.len() > 1 {
            sender = texts[1].lines().next().unwrap_or(texts[1]).to_string();
        }
        return Some(Classified { kind: NotifKind::MissedCall, sender, group, text, code: None, join_url: None });
    }
    let scenario_call = toast.scenario.as_deref().is_some_and(|s| s.eq_ignore_ascii_case("incomingCall"));
    if scenario_call || callish && (is_incoming(&lower_body) || is_incoming(&lower_title)) {
        if is_incoming(&lower_title) && texts.len() > 1 {
            sender = texts[1].lines().next().unwrap_or(texts[1]).to_string();
        }
        return Some(Classified { kind: NotifKind::Call, sender, group, text, code: None, join_url: None });
    }

    // Meetings.
    let action_url = toast
        .actions
        .iter()
        .map(|a| a.arguments.as_str())
        .chain(toast.launch.as_deref())
        .find_map(meeting_url);
    let text_url = if matches!(app.category, AppCategory::Mail | AppCategory::Calendar | AppCategory::Meetings) {
        find_urls(&all).into_iter().find_map(|u| meeting_url(&u))
    } else {
        None
    };
    let reminder = toast.scenario.as_deref().is_some_and(|s| s.eq_ignore_ascii_case("reminder"));
    let lower_all = all.to_lowercase();
    let talks_meeting = lower_all.contains("meeting")
        && (lower_all.contains("start") || lower_all.contains("join") || lower_all.contains(" now"));
    let meeting = app.category == AppCategory::Calendar
        || (app.meets && (action_url.is_some() || reminder || talks_meeting))
        || (app.category == AppCategory::Meetings && text_url.is_some());
    if meeting {
        return Some(Classified {
            kind: NotifKind::Meeting,
            sender: texts[0].to_string(),
            group: None,
            text: if texts.len() > 1 { Some(texts[1..].join("\n")) } else { None },
            code: None,
            join_url: action_url.or(text_url),
        });
    }

    // Sign-in codes.
    if let Some(code) = find_code(&all) {
        return Some(Classified { kind: NotifKind::Code, sender, group, text, code: Some(code), join_url: None });
    }

    if text.as_deref().is_some_and(|t| t.trim().is_empty()) {
        text = None;
    }
    Some(Classified { kind: NotifKind::Message, sender, group, text, code: None, join_url: None })
}

/// Apply the app's rule and the feature switches. `None` means "ignore".
pub fn apply_rules(mut c: Classified, mode: NotifyMode, s: &NotificationSettings) -> Option<Classified> {
    // A switched-off feature falls back to an ordinary message.
    let feature_on = match c.kind {
        NotifKind::Code => s.codes,
        NotifKind::Meeting => s.meetings,
        NotifKind::Call | NotifKind::MissedCall => s.calls,
        NotifKind::Message => true,
    };
    if !feature_on {
        c.kind = NotifKind::Message;
        c.code = None;
        c.join_url = None;
    }
    match mode {
        NotifyMode::Off => None,
        NotifyMode::Important if c.kind == NotifKind::Message => None,
        NotifyMode::Important => Some(c),
        NotifyMode::Sender => {
            if c.kind == NotifKind::Message {
                c.text = None;
            }
            Some(c)
        }
        NotifyMode::Full => Some(c),
    }
}

// ───────────────────────────── codes & links ─────────────────────────────

const CODE_WORDS: &[&str] = &[
    "otp", "code", "codes", "passcode", "verification", "verify", "pin", "2fa", "mfa", "token", "one-time", "onetime",
    "login", "sign-in", "signin", "security", "authentication", "confirmation",
];

/// Find a one-time code (4–8 digits, maybe split "123 456" / "123-456") in a
/// message that talks about codes. Picks the candidate nearest a keyword.
pub fn find_code(text: &str) -> Option<String> {
    let lower = text.to_lowercase();
    // Word positions (char index of each keyword).
    let mut keys: Vec<usize> = Vec::new();
    let mut word = String::new();
    let mut start = 0;
    let chars: Vec<char> = lower.chars().collect();
    for (i, &c) in chars.iter().chain(std::iter::once(&' ')).enumerate() {
        if c.is_alphanumeric() || c == '-' {
            if word.is_empty() {
                start = i;
            }
            word.push(c);
        } else if !word.is_empty() {
            let w = word.trim_matches('-');
            if CODE_WORDS.contains(&w) || w.starts_with("otp") {
                keys.push(start);
            }
            word.clear();
        }
    }
    if lower.contains("one time") {
        keys.push(lower.find("one time").map(|b| lower[..b].chars().count()).unwrap_or(0));
    }
    if keys.is_empty() {
        return None;
    }

    // Digit runs: (start, end, digits).
    let mut runs: Vec<(usize, usize, String)> = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if chars[i].is_ascii_digit() {
            let s = i;
            while i < chars.len() && chars[i].is_ascii_digit() {
                i += 1;
            }
            runs.push((s, i, chars[s..i].iter().collect()));
        } else {
            i += 1;
        }
    }
    let bounded = |s: usize, e: usize| {
        let before = s.checked_sub(1).map(|j| chars[j]);
        let after = chars.get(e).copied();
        let ok_before = before.is_none_or(|c| !c.is_alphanumeric() && !matches!(c, '₹' | '$' | '€' | '£' | '.' | ','));
        let ok_after = after.is_none_or(|c| !c.is_alphanumeric() && !matches!(c, '%' | ',') && !(c == '.' && chars.get(e + 1).is_some_and(|n| n.is_ascii_digit())));
        // "Rs 1234" / "INR 1234" are amounts, not codes.
        let prefix: String = chars[s.saturating_sub(4)..s].iter().collect();
        let money = prefix.trim_end().ends_with("rs") || prefix.trim_end().ends_with("rs.") || prefix.trim_end().ends_with("inr");
        ok_before && ok_after && !money
    };

    let mut candidates: Vec<(usize, String)> = Vec::new();
    let mut k = 0;
    while k < runs.len() {
        let (s, e, d) = &runs[k];
        // "123 456" or "123-456": two short groups joined by one separator.
        if let Some((s2, e2, d2)) = runs.get(k + 1) {
            let sep = chars[*e];
            if *s2 == e + 1 && (sep == ' ' || sep == '-') && (3..=4).contains(&d.len()) && (3..=4).contains(&d2.len()) && bounded(*s, *e2) {
                candidates.push((*s, format!("{d}{d2}")));
                k += 2;
                continue;
            }
        }
        // A run glued to another by one space or hyphen is part of a longer
        // number (a phone number like "98765 43210"), not a code.
        let glued = |at: usize, dir: isize| {
            let sep = if dir < 0 { at.checked_sub(1) } else { Some(at) };
            let digit = if dir < 0 { at.checked_sub(2) } else { Some(at + 1) };
            matches!((sep.and_then(|i| chars.get(i)), digit.and_then(|i| chars.get(i))), (Some(' ' | '-'), Some(c)) if c.is_ascii_digit())
        };
        if (4..=8).contains(&d.len()) && bounded(*s, *e) && !glued(*s, -1) && !glued(*e, 1) {
            candidates.push((*s, d.clone()));
        }
        k += 1;
    }
    candidates
        .into_iter()
        .min_by_key(|(pos, d)| {
            let dist = keys.iter().map(|k| pos.abs_diff(*k)).min().unwrap_or(usize::MAX);
            (dist, usize::from(d.len() != 6))
        })
        .map(|(_, d)| d)
}

/// URLs in free text (http/https only).
fn find_urls(text: &str) -> Vec<String> {
    text.split(|c: char| c.is_whitespace() || c == '<' || c == '>' || c == '"' || c == '(' || c == ')')
        .filter(|t| t.starts_with("https://") || t.starts_with("http://"))
        .map(|t| t.trim_end_matches(['.', ',', ';']).to_string())
        .take(8)
        .collect()
}

/// If `s` is (or starts with) a meeting link Ash may open, return it.
///
/// Only `https` links on known meeting hosts and the Teams/Zoom app schemes
/// are accepted, so a notification can't make Ash open arbitrary things.
pub fn meeting_url(s: &str) -> Option<String> {
    let s = s.trim();
    if s.len() > 2048 || s.chars().any(|c| c.is_control() || c.is_whitespace() || c == '"') {
        return None;
    }
    let lower = s.to_ascii_lowercase();
    for scheme in ["msteams:", "zoommtg:", "zoomus:"] {
        if lower.starts_with(scheme) {
            return Some(s.to_string());
        }
    }
    let rest = lower.strip_prefix("https://")?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = host.split(':').next().unwrap_or(host);
    let path = &rest[host.len()..];
    let ok = (host == "teams.microsoft.com" && path.contains("meetup-join"))
        || (host == "teams.live.com" && path.starts_with("/meet"))
        || ((host == "zoom.us" || host.ends_with(".zoom.us")) && (path.starts_with("/j/") || path.starts_with("/my/") || path.starts_with("/w/")))
        || (host == "meet.google.com" && path.len() > 1)
        || (host.ends_with(".webex.com") && path.len() > 1);
    ok.then(|| s.to_string())
}

/// Windows FILETIME (100 ns ticks since 1601) → Unix milliseconds.
pub fn filetime_to_unix_ms(ft: i64) -> i64 {
    ft / 10_000 - 11_644_473_600_000
}

/// Resolve a toast image `src` to a local file path, if it is one.
///
/// Only plain local paths, `file:///` URLs and `ms-appdata:///` (a packaged
/// app's own folders) are allowed — never network shares or web URLs, so
/// showing an avatar can't make Ash touch the network.
pub fn local_image_path(src: &str, aumid: &str, local_appdata: &str) -> Option<String> {
    let src = src.trim();
    let decoded = percent_decode(src);
    let path = if let Some(rest) = decoded.strip_prefix("file:///") {
        rest.replace('/', "\\")
    } else if let Some(rest) = decoded.strip_prefix("ms-appdata:///") {
        let pfn = aumid.split_once('!').map(|(p, _)| p)?;
        let (folder, file) = rest.split_once('/')?;
        let state = match folder.to_ascii_lowercase().as_str() {
            "local" => "LocalState",
            "temp" => "TempState",
            "roaming" => "RoamingState",
            _ => return None,
        };
        format!("{}\\Packages\\{}\\{}\\{}", local_appdata.trim_end_matches('\\'), pfn, state, file.replace('/', "\\"))
    } else {
        decoded.clone()
    };
    let bytes = path.as_bytes();
    let drive = bytes.len() > 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\';
    if !drive || path.contains("..") || path.contains('?') || path.contains('*') {
        return None;
    }
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "bmp").then_some(path)
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

// ───────────────────────────── inbox ─────────────────────────────

/// Where clicking a notification takes you.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum OpenTarget {
    #[default]
    None,
    /// Launch the app by its AppUserModelID.
    App(String),
    /// Open a site (for messages that came through a browser).
    Site(String),
}

/// A conversation in the in-memory inbox.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NotifItem {
    #[ts(type = "number")]
    pub id: i64,
    /// App key.
    pub app: String,
    pub app_name: String,
    /// Badge colour.
    pub accent: String,
    pub kind: NotifKind,
    pub sender: String,
    pub group: Option<String>,
    /// Latest lines, oldest first (empty when the app shows sender only).
    pub lines: Vec<String>,
    /// Messages in this thread.
    pub count: u32,
    pub code: Option<String>,
    pub join_url: Option<String>,
    /// Sender avatar as a small data URL.
    pub avatar: Option<String>,
    #[ts(type = "number")]
    pub at: i64,
    pub unread: bool,
    /// You can answer right here: the app's notification has a reply box.
    pub reply: bool,
    /// The chat can open inside Ash (see `chats.rs`).
    pub chat: bool,
    #[serde(skip)]
    #[ts(skip)]
    pub target: OpenTarget,
    /// Always the newest message's box: older ones may be gone.
    #[serde(skip)]
    #[ts(skip)]
    pub reply_to: Option<ToastReply>,
}

/// Messages from the same conversation within this window join one thread.
const THREAD_WINDOW_MS: i64 = 30 * 60_000;
const MAX_LINES: usize = 4;
const MAX_LINE_CHARS: usize = 280;

/// The last notifications, newest first. In memory only.
#[derive(Debug, Default)]
pub struct Inbox {
    items: Vec<NotifItem>,
    next_id: i64,
    cap: usize,
}

impl Inbox {
    pub fn new(cap: usize) -> Self {
        Inbox { items: Vec::new(), next_id: 1, cap: cap.max(1) }
    }

    /// Add a notification; returns the (possibly merged) thread.
    pub fn add(&mut self, app: &AppId, c: Classified, avatar: Option<String>, at: i64, reply_to: Option<ToastReply>) -> NotifItem {
        let reply_to = reply_to.filter(|_| c.kind == NotifKind::Message);
        let line = c.text.as_deref().map(|t| truncate(t, MAX_LINE_CHARS));
        let target = match &app.site {
            Some(site) => OpenTarget::Site(format!("https://{site}/")),
            None if !app.aumid.is_empty() => OpenTarget::App(app.aumid.clone()),
            None => OpenTarget::None,
        };
        let pos = (c.kind == NotifKind::Message)
            .then(|| {
                self.items.iter().position(|i| {
                    i.kind == NotifKind::Message && i.app == app.key && i.sender == c.sender && i.group == c.group && at - i.at < THREAD_WINDOW_MS
                })
            })
            .flatten();
        let item = if let Some(p) = pos {
            let mut it = self.items.remove(p);
            it.count += 1;
            it.at = at;
            it.unread = true;
            if let Some(l) = line {
                it.lines.push(l);
                if it.lines.len() > MAX_LINES {
                    it.lines.remove(0);
                }
            } else {
                it.lines.clear();
            }
            if avatar.is_some() {
                it.avatar = avatar;
            }
            it.reply = reply_to.is_some();
            it.reply_to = reply_to;
            it
        } else {
            let id = self.next_id;
            self.next_id += 1;
            NotifItem {
                id,
                app: app.key.clone(),
                app_name: app.name.clone(),
                accent: app.accent.clone(),
                kind: c.kind,
                sender: truncate(&c.sender, 80),
                group: c.group.map(|g| truncate(&g, 80)),
                lines: line.into_iter().collect(),
                count: 1,
                code: c.code,
                join_url: c.join_url,
                avatar,
                at,
                unread: true,
                reply: reply_to.is_some(),
                chat: c.kind == NotifKind::Message && crate::chats::site(&app.key).is_some(),
                target,
                reply_to,
            }
        };
        self.items.insert(0, item.clone());
        self.items.truncate(self.cap);
        item
    }

    pub fn list(&self) -> Vec<NotifItem> {
        self.items.clone()
    }

    pub fn get(&self, id: i64) -> Option<&NotifItem> {
        self.items.iter().find(|i| i.id == id)
    }

    pub fn remove(&mut self, id: i64) -> bool {
        let before = self.items.len();
        self.items.retain(|i| i.id != id);
        self.items.len() != before
    }

    pub fn clear(&mut self) {
        self.items.clear();
    }

    pub fn mark_read(&mut self) {
        for i in &mut self.items {
            i.unread = false;
        }
    }

    pub fn read_one(&mut self, id: i64) {
        if let Some(i) = self.items.iter_mut().find(|i| i.id == id) {
            i.unread = false;
        }
    }

    pub fn unread(&self) -> u32 {
        self.items.iter().filter(|i| i.unread).map(|i| i.count).sum()
    }

    /// Drop everything from one app (when its rule is turned off).
    pub fn forget_app(&mut self, app: &str) {
        self.items.retain(|i| i.app != app);
    }

    /// Make what's already in the inbox match a stricter rule for one app.
    pub fn restrict(&mut self, app: &str, mode: NotifyMode) {
        match mode {
            NotifyMode::Off => self.forget_app(app),
            NotifyMode::Important => self.items.retain(|i| !(i.app == app && i.kind == NotifKind::Message)),
            NotifyMode::Sender => {
                for i in self.items.iter_mut().filter(|i| i.app == app && i.kind == NotifKind::Message) {
                    i.lines.clear();
                }
            }
            NotifyMode::Full => {}
        }
    }
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut t: String = s.chars().take(max - 1).collect();
        t.push('…');
        t
    }
}

/// "While you were away" — a one-line summary of what arrived.
pub fn away_summary(items: &[NotifItem]) -> Option<(String, String)> {
    if items.is_empty() {
        return None;
    }
    let mut messages = 0;
    let mut people: Vec<String> = Vec::new();
    let (mut missed, mut codes, mut meetings) = (0, 0, 0);
    for i in items {
        match i.kind {
            NotifKind::Message => {
                messages += i.count;
                let who = i.group.clone().unwrap_or_else(|| i.sender.clone());
                if !people.contains(&who) {
                    people.push(who);
                }
            }
            NotifKind::Call | NotifKind::MissedCall => missed += i.count,
            NotifKind::Code => codes += 1,
            NotifKind::Meeting => meetings += 1,
        }
    }
    let plural = |n: u32, one: &str, many: &str| if n == 1 { format!("1 {one}") } else { format!("{n} {many}") };
    let mut parts = Vec::new();
    if messages > 0 {
        let from = match people.len() {
            0 => String::new(),
            1 => format!(" from {}", people[0]),
            2 => format!(" from {} and {}", people[0], people[1]),
            n => format!(" from {}, {} +{}", people[0], people[1], n - 2),
        };
        parts.push(format!("{}{from}", plural(messages, "message", "messages")));
    }
    if missed > 0 {
        parts.push(plural(missed, "missed call", "missed calls"));
    }
    if meetings > 0 {
        parts.push(plural(meetings, "meeting", "meetings"));
    }
    if codes > 0 {
        parts.push(plural(codes, "code", "codes"));
    }
    Some(("While you were away".into(), parts.join(" · ")))
}

// ───────────────────────────── banners ─────────────────────────────

/// Is reading the notification store working? (Shown in Settings.)
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NotifStatus {
    pub enabled: bool,
    pub available: bool,
    /// Why not, in plain words (empty when it works).
    pub message: String,
}

/// Codes older than this aren't worth a banner any more.
pub const CODE_FRESH_MS: i64 = 5 * 60_000;

fn spaced_code(code: &str) -> String {
    match code.len() {
        6 => format!("{} {}", &code[..3], &code[3..]),
        8 => format!("{} {}", &code[..4], &code[4..]),
        _ => code.to_string(),
    }
}

/// The Live Activity for an inbox thread.
pub fn banner_for(item: &NotifItem) -> Banner {
    let accent = Some(item.accent.clone());
    match item.kind {
        NotifKind::Message => {
            let latest = item.lines.last().cloned();
            let chars = latest.as_deref().map(|l| l.chars().count()).unwrap_or(0) as u32;
            let title = match &item.group {
                Some(g) if item.app == "discord" => format!("{} · {g}", item.sender),
                _ => item.sender.clone(),
            };
            let subtitle = match (&item.group, &latest) {
                (Some(_), _) if item.app == "discord" => None,
                (Some(g), _) => Some(g.clone()),
                (None, None) => Some(if item.count > 1 { format!("{} new messages", item.count) } else { "New message".into() }),
                (None, Some(_)) => None,
            };
            let mut b = Banner::new(BannerKind::Message, format!("msg:{}", item.id), title)
                .body(latest)
                .badge(item.app_name.clone(), item.count)
                .image(item.avatar.clone())
                .accent(accent)
                .duration((5000 + chars * 35).min(9000))
                .click("open");
            b.subtitle = subtitle;
            if item.reply || item.chat {
                // Time to read it and reach for the button.
                b = b.action(BannerAction::new("reply", "Reply", true)).duration((7000 + chars * 35).min(11_000));
            }
            b
        }
        NotifKind::Code => {
            let code = item.code.clone().unwrap_or_default();
            Banner::new(BannerKind::Code, format!("code:{}", item.id), spaced_code(&code))
                .subtitle(format!("Code from {} · click to copy", item.sender))
                .badge(item.app_name.clone(), 0)
                .accent(accent)
                .priority(BannerPriority::High)
                .duration(15_000)
                .action(BannerAction::new("copy", "Copy", true))
                .click("copy")
        }
        NotifKind::Meeting => {
            let when = item.lines.last().cloned().unwrap_or_else(|| "Starting soon".into());
            let mut b = Banner::new(BannerKind::Meeting, format!("meet:{}", item.id), item.sender.clone())
                .subtitle(format!("{when} · {}", item.app_name))
                .badge(item.app_name.clone(), 0)
                .accent(accent)
                .priority(BannerPriority::High)
                .duration(12_000);
            if item.join_url.is_some() {
                b = b.action(BannerAction::new("join", "Join", true)).click("join");
            } else {
                b = b.click("open");
            }
            b
        }
        NotifKind::Call => Banner::new(BannerKind::Call, format!("call:{}", item.id), format!("{} is calling", item.sender))
            .subtitle(item.app_name.clone())
            .badge(item.app_name.clone(), 0)
            .image(item.avatar.clone())
            .accent(accent)
            .priority(BannerPriority::High)
            .duration(15_000)
            .action(BannerAction::new("open", "Open", true))
            .click("open"),
        NotifKind::MissedCall => {
            let title = if item.count > 1 { format!("{} missed calls", item.count) } else { "Missed call".into() };
            Banner::new(BannerKind::MissedCall, format!("call:{}", item.id), title)
                .subtitle(format!("{} · {}", item.sender, item.app_name))
                .badge(item.app_name.clone(), 0)
                .image(item.avatar.clone())
                .accent(accent)
                .duration(8000)
                .action(BannerAction::new("open", "Call back", true))
                .click("open")
        }
    }
}

/// One card for everything that arrived while you were away.
pub fn away_banner(items: &[NotifItem]) -> Option<Banner> {
    let (title, subtitle) = away_summary(items)?;
    let count: u32 = items.iter().map(|i| i.count).sum();
    Some(
        Banner::new(BannerKind::Away, "away", title)
            .subtitle(subtitle)
            .badge(String::new(), count)
            .duration(9000)
            .action(BannerAction::new("inbox", "Open inbox", true))
            .click("inbox"),
    )
}

/// Split a banner key like `msg:12` into its kind and inbox id.
pub fn parse_banner_key(key: &str) -> Option<(&str, i64)> {
    let (kind, id) = key.split_once(':')?;
    Some((kind, id.parse().ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings() -> NotificationSettings {
        NotificationSettings::default()
    }

    const WHATSAPP: &str = r#"<toast launch="chat?jid=123" activationType="foreground"><visual><binding template="ToastGeneric"><text hint-maxLines="1">Ammi</text><text>Dinner is ready &amp; it&apos;s getting cold 🍲</text><image placement="appLogoOverride" hint-crop="circle" src="ms-appdata:///temp/avatars/ammi.png"/></binding></visual><actions><input id="reply" type="text" placeHolderContent="Type a reply"/><action content="Send" arguments="action=reply" activationType="background"/></actions></toast>"#;
    const WA_AUMID: &str = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App";

    #[test]
    fn parses_whatsapp_toast() {
        let t = parse_toast(WHATSAPP).unwrap();
        assert_eq!(t.texts, vec!["Ammi", "Dinner is ready & it's getting cold 🍲"]);
        assert_eq!(t.launch.as_deref(), Some("chat?jid=123"));
        assert_eq!(t.images, vec!["ms-appdata:///temp/avatars/ammi.png"]);
        assert_eq!(t.actions.len(), 1);
        assert_eq!(t.actions[0].activation, "background");
        let app = identify(WA_AUMID, None);
        assert_eq!(app.key, "whatsapp");
        let c = classify(&app, &t).unwrap();
        assert_eq!(c.kind, NotifKind::Message);
        assert_eq!(c.sender, "Ammi");
        assert_eq!(c.text.as_deref(), Some("Dinner is ready & it's getting cold 🍲"));
    }

    #[test]
    fn rejects_non_toasts_and_garbage() {
        assert!(parse_toast(r#"<tile><visual><binding template="TileMedium"><text>x</text></binding></visual></tile>"#).is_none());
        assert!(parse_toast(r#"<badge value="3"/>"#).is_none());
        assert!(parse_toast("not xml at all <<<").is_none());
        assert!(parse_toast("").is_none());
    }

    #[test]
    fn legacy_template_and_char_refs() {
        let xml = r#"<?xml version="1.0" encoding="utf-8"?><toast><visual><binding template="ToastImageAndText02"><image id="1" src="C:\Users\z\AppData\Local\Temp\a.png"/><text id="1">Sara</text><text id="2">caf&#233; at 5? &#x1F600;</text></binding></visual></toast>"#;
        let t = parse_toast(xml).unwrap();
        assert_eq!(t.texts, vec!["Sara", "café at 5? 😀"]);
        assert_eq!(t.images, vec![r"C:\Users\z\AppData\Local\Temp\a.png"]);
    }

    #[test]
    fn discord_channel_is_split_out() {
        let xml = r#"<toast><visual><binding template="ToastGeneric"><text>zayd (#general, Code Club)</text><text>who's up for a match</text></binding></visual></toast>"#;
        let app = identify("com.squirrel.Discord.Discord", None);
        assert_eq!(app.name, "Discord");
        let c = classify(&app, &parse_toast(xml).unwrap()).unwrap();
        assert_eq!(c.sender, "zayd");
        assert_eq!(c.group.as_deref(), Some("#general, Code Club"));
    }

    #[test]
    fn browser_toasts_use_the_site() {
        let xml = r#"<toast launch="x"><visual><binding template="ToastGeneric"><text>Family</text><text>Ali: reached home</text><text placement="attribution">web.whatsapp.com</text></binding></visual></toast>"#;
        let t = parse_toast(xml).unwrap();
        assert_eq!(t.attribution.as_deref(), Some("web.whatsapp.com"));
        assert_eq!(t.texts.len(), 2, "attribution isn't a body line");
        let app = identify("Chrome", t.attribution.as_deref());
        assert_eq!(app.key, "whatsapp");
        assert_eq!(app.site.as_deref(), Some("web.whatsapp.com"));
        let edge = identify("MSEdge", Some("Microsoft Edge • app.slack.com"));
        assert_eq!(edge.key, "slack");
        let other = identify("Chrome.ABCDEF", Some("news.example.org"));
        assert_eq!(other.key, "web:news.example.org");
        assert!(!other.known);
        assert_eq!(default_mode(&other), NotifyMode::Off);
        let bare = identify("Chrome", None);
        assert!(!bare.known);
        assert_eq!(bare.name, "Chrome");
    }

    #[test]
    fn attribution_hosts() {
        assert_eq!(attribution_host("web.whatsapp.com").as_deref(), Some("web.whatsapp.com"));
        assert_eq!(attribution_host("Google Chrome • discord.com").as_deref(), Some("discord.com"));
        assert_eq!(attribution_host("https://App.Slack.com/client").as_deref(), Some("app.slack.com"));
        assert_eq!(attribution_host("localhost:3000").as_deref(), None);
        assert_eq!(attribution_host("Via Phone").as_deref(), None);
    }

    #[test]
    fn fallback_names() {
        assert_eq!(fallback_name("Microsoft.WindowsStore_8wekyb3d8bbwe!App"), "Windows Store");
        assert_eq!(fallback_name("com.squirrel.Notion.Notion"), "Notion");
        assert_eq!(fallback_name(r"C:\Program Files\Tool\MyTool.exe"), "My Tool");
        assert_eq!(fallback_name("Microsoft.Office.OUTLOOK.EXE.15"), "OUTLOOK");
    }

    #[test]
    fn otp_codes() {
        assert_eq!(find_code("482913 is your Instagram code. Don't share it.").as_deref(), Some("482913"));
        assert_eq!(find_code("G-723410 is your Google verification code.").as_deref(), Some("723410"));
        assert_eq!(find_code("Your OTP for txn of Rs 2500 at AMAZON is 918273. Valid for 10 mins.").as_deref(), Some("918273"));
        assert_eq!(find_code("Use 482 913 to sign in").as_deref(), None, "no code keyword");
        assert_eq!(find_code("Use 482 913 as your login code").as_deref(), Some("482913"));
        assert_eq!(find_code("Your verification code: 7731-0042").as_deref(), Some("77310042"));
        assert_eq!(find_code("Meet me at 5:30, code word is pineapple").as_deref(), None);
        assert_eq!(find_code("call me on 98765 43210 about the code").as_deref(), None);
        assert_eq!(find_code("Your PIN 1234").as_deref(), Some("1234"));
        assert_eq!(find_code("Paid ₹4500 with code ABC").as_deref(), None);
        assert_eq!(find_code("Use code 99.5% sure").as_deref(), None);
    }

    #[test]
    fn otp_via_phone_link_is_a_code() {
        let xml = r#"<toast><visual><binding template="ToastGeneric"><text>VM-HDFCBK</text><text>OTP is 551204 for your login. Do not share with anyone.</text></binding></visual></toast>"#;
        let app = identify("Microsoft.YourPhone_8wekyb3d8bbwe!App", None);
        assert_eq!(app.key, "phonelink");
        let c = classify(&app, &parse_toast(xml).unwrap()).unwrap();
        assert_eq!(c.kind, NotifKind::Code);
        assert_eq!(c.code.as_deref(), Some("551204"));
        assert_eq!(c.sender, "VM-HDFCBK");
    }

    #[test]
    fn calls() {
        let missed = r#"<toast><visual><binding template="ToastGeneric"><text>Missed call</text><text>Abbu</text></binding></visual></toast>"#;
        let app = identify("Microsoft.YourPhone_8wekyb3d8bbwe!App", None);
        let c = classify(&app, &parse_toast(missed).unwrap()).unwrap();
        assert_eq!(c.kind, NotifKind::MissedCall);
        assert_eq!(c.sender, "Abbu");

        let wa = r#"<toast><visual><binding template="ToastGeneric"><text>Ali</text><text>Missed voice call</text></binding></visual></toast>"#;
        let c = classify(&identify(WA_AUMID, None), &parse_toast(wa).unwrap()).unwrap();
        assert_eq!(c.kind, NotifKind::MissedCall);
        assert_eq!(c.sender, "Ali");

        let chat = r#"<toast><visual><binding template="ToastGeneric"><text>Ali</text><text>missed your call yesterday, sorry! will call back tonight</text></binding></visual></toast>"#;
        let c = classify(&identify(WA_AUMID, None), &parse_toast(chat).unwrap()).unwrap();
        assert_eq!(c.kind, NotifKind::Message, "a long chat line about a call is just a message");

        let ringing = r#"<toast scenario="incomingCall"><visual><binding template="ToastGeneric"><text>Sara</text><text>Incoming video call</text></binding></visual><actions><action content="Accept" arguments="accept"/><action content="Decline" arguments="decline"/></actions></toast>"#;
        let c = classify(&identify(WA_AUMID, None), &parse_toast(ringing).unwrap()).unwrap();
        assert_eq!(c.kind, NotifKind::Call);
        assert_eq!(c.sender, "Sara");
    }

    #[test]
    fn meetings() {
        let teams = r#"<toast scenario="reminder" launch="msteams:/l/meetup-join/abc"><visual><binding template="ToastGeneric"><text>Design review</text><text>Starting now</text></binding></visual><actions><action content="Join" arguments="https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0" activationType="protocol"/><action content="Dismiss" arguments="dismiss" activationType="background"/></actions></toast>"#;
        let app = identify("MSTeams_8wekyb3d8bbwe!MSTeams", None);
        let c = classify(&app, &parse_toast(teams).unwrap()).unwrap();
        assert_eq!(c.kind, NotifKind::Meeting);
        assert_eq!(c.sender, "Design review");
        assert_eq!(c.join_url.as_deref(), Some("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0"));

        let outlook = r#"<toast scenario="reminder"><visual><binding template="ToastGeneric"><text>Weekly sync</text><text>10:00 AM – 10:30 AM</text><text>https://us02web.zoom.us/j/8123456789?pwd=abc</text></binding></visual></toast>"#;
        let c = classify(&identify("Microsoft.Office.OUTLOOK.EXE.15", None), &parse_toast(outlook).unwrap()).unwrap();
        assert_eq!(c.kind, NotifKind::Meeting);
        assert_eq!(c.join_url.as_deref(), Some("https://us02web.zoom.us/j/8123456789?pwd=abc"));

        // A friend pasting a Zoom link in WhatsApp is still just a message.
        let wa = r#"<toast><visual><binding template="ToastGeneric"><text>Ali</text><text>join here https://zoom.us/j/123</text></binding></visual></toast>"#;
        let c = classify(&identify(WA_AUMID, None), &parse_toast(wa).unwrap()).unwrap();
        assert_eq!(c.kind, NotifKind::Message);
    }

    #[test]
    fn meeting_urls_are_restricted() {
        assert!(meeting_url("https://meet.google.com/abc-defg-hij").is_some());
        assert!(meeting_url("msteams:/l/meetup-join/x").is_some());
        assert!(meeting_url("zoommtg://zoom.us/join?confno=1").is_some());
        assert!(meeting_url("https://evil.example/meetup-join").is_none());
        assert!(meeting_url("https://zoom.us.evil.example/j/1").is_none());
        assert!(meeting_url("http://meet.google.com/abc").is_none(), "https only");
        assert!(meeting_url("file:///C:/Windows/System32/calc.exe").is_none());
        assert!(meeting_url("https://meet.google.com/abc\" & calc").is_none());
    }

    #[test]
    fn rules_and_modes() {
        let s = settings();
        let wa = identify(WA_AUMID, None);
        assert_eq!(mode_for(&s, &wa), NotifyMode::Full);
        let outlook = identify("Microsoft.Office.OUTLOOK.EXE.15", None);
        assert_eq!(mode_for(&s, &outlook), NotifyMode::Important);
        let other = identify("Contoso.Updater_abc!App", None);
        assert_eq!(mode_for(&s, &other), NotifyMode::Off);

        let msg = Classified { kind: NotifKind::Message, sender: "Ammi".into(), group: None, text: Some("hi".into()), code: None, join_url: None };
        assert_eq!(apply_rules(msg.clone(), NotifyMode::Full, &s).unwrap().text.as_deref(), Some("hi"));
        assert_eq!(apply_rules(msg.clone(), NotifyMode::Sender, &s).unwrap().text, None);
        assert!(apply_rules(msg.clone(), NotifyMode::Important, &s).is_none());
        assert!(apply_rules(msg, NotifyMode::Off, &s).is_none());

        let code = Classified { kind: NotifKind::Code, sender: "Bank".into(), group: None, text: Some("OTP 123456".into()), code: Some("123456".into()), join_url: None };
        assert_eq!(apply_rules(code.clone(), NotifyMode::Important, &s).unwrap().kind, NotifKind::Code);
        let mut no_codes = settings();
        no_codes.codes = false;
        let c = apply_rules(code.clone(), NotifyMode::Full, &no_codes).unwrap();
        assert_eq!((c.kind, c.code), (NotifKind::Message, None));
        assert!(apply_rules(code, NotifyMode::Important, &no_codes).is_none());

        let mut custom = settings();
        custom.rules.push(AppRule { app: "whatsapp".into(), name: "WhatsApp".into(), mode: NotifyMode::Sender });
        assert_eq!(mode_for(&custom, &wa), NotifyMode::Sender);
    }

    #[test]
    fn app_list_orders_known_first() {
        let mut s = settings();
        s.rules.push(AppRule { app: "Contoso.App_x!App".into(), name: "Contoso".into(), mode: NotifyMode::Full });
        let seen = vec![identify("Fabrikam.Thing_y!App", None), identify("com.squirrel.Discord.Discord", None)];
        let list = app_list(&s, &seen);
        assert_eq!(list[0].key, "discord");
        assert!(list[0].seen);
        assert!(list.iter().any(|a| a.key == "whatsapp" && !a.seen && a.mode == NotifyMode::Full));
        let contoso = list.iter().find(|a| a.key == "Contoso.App_x!App").unwrap();
        assert_eq!(contoso.mode, NotifyMode::Full);
        let fab = list.iter().position(|a| a.key == "Fabrikam.Thing_y!App").unwrap();
        assert!(list[fab].seen && !list[fab].known);
        assert!(fab > list.iter().position(|a| a.key == "whatsapp").unwrap());
        assert_eq!(list.iter().filter(|a| a.key == "discord").count(), 1);
    }

    #[test]
    fn inbox_threads_and_caps() {
        let wa = identify(WA_AUMID, None);
        let mut inbox = Inbox::new(3);
        let msg = |sender: &str, text: &str| Classified { kind: NotifKind::Message, sender: sender.into(), group: None, text: Some(text.into()), code: None, join_url: None };
        let a = inbox.add(&wa, msg("Ammi", "one"), None, 1_000, None);
        let b = inbox.add(&wa, msg("Ammi", "two"), None, 2_000, None);
        assert_eq!(a.id, b.id);
        assert_eq!(b.count, 2);
        assert_eq!(b.lines, vec!["one", "two"]);
        assert_eq!(b.target, OpenTarget::App(WA_AUMID.into()));
        inbox.add(&wa, msg("Sara", "x"), None, 3_000, None);
        // Long after: a new thread.
        let c = inbox.add(&wa, msg("Ammi", "later"), None, 3_000 + THREAD_WINDOW_MS, None);
        assert_ne!(c.id, a.id);
        assert_eq!(inbox.list()[0].id, c.id);
        for i in 0..5 {
            inbox.add(&wa, msg(&format!("p{i}"), "x"), None, 10_000_000 + i, None);
        }
        assert_eq!(inbox.list().len(), 3);
        assert!(inbox.unread() > 0);
        inbox.mark_read();
        assert_eq!(inbox.unread(), 0);
        let first = inbox.list()[0].id;
        assert!(inbox.remove(first));
        assert!(!inbox.remove(first));
        inbox.forget_app("whatsapp");
        assert!(inbox.list().is_empty());

        inbox.add(&wa, msg("Ammi", "secret"), None, 20_000_000, None);
        inbox.add(&wa, Classified { kind: NotifKind::Code, sender: "Bank".into(), group: None, text: Some("OTP 123456".into()), code: Some("123456".into()), join_url: None }, None, 20_000_001, None);
        inbox.restrict("whatsapp", NotifyMode::Sender);
        assert!(inbox.list().iter().all(|i| i.kind != NotifKind::Message || i.lines.is_empty()));
        inbox.restrict("whatsapp", NotifyMode::Important);
        assert_eq!(inbox.list().len(), 1);
        assert_eq!(inbox.list()[0].kind, NotifKind::Code);
    }

    #[test]
    fn many_lines_keep_the_latest() {
        let wa = identify(WA_AUMID, None);
        let mut inbox = Inbox::new(10);
        for i in 0..7 {
            inbox.add(&wa, Classified { kind: NotifKind::Message, sender: "A".into(), group: None, text: Some(format!("m{i}")), code: None, join_url: None }, None, i, None);
        }
        let t = &inbox.list()[0];
        assert_eq!(t.count, 7);
        assert_eq!(t.lines, vec!["m3", "m4", "m5", "m6"]);
    }

    #[test]
    fn summary_text() {
        let wa = identify(WA_AUMID, None);
        let mut inbox = Inbox::new(10);
        let msg = |s: &str| Classified { kind: NotifKind::Message, sender: s.into(), group: None, text: None, code: None, join_url: None };
        inbox.add(&wa, msg("Ammi"), None, 1, None);
        inbox.add(&wa, msg("Ammi"), None, 2, None);
        inbox.add(&wa, msg("Sara"), None, 3, None);
        inbox.add(&wa, msg("Zayd"), None, 4, None);
        inbox.add(&wa, Classified { kind: NotifKind::MissedCall, sender: "Abbu".into(), group: None, text: None, code: None, join_url: None }, None, 5, None);
        let (title, sub) = away_summary(&inbox.list()).unwrap();
        assert_eq!(title, "While you were away");
        assert_eq!(sub, "4 messages from Zayd, Sara +1 · 1 missed call");
        assert!(away_summary(&[]).is_none());
    }

    #[test]
    fn image_paths_stay_local() {
        let la = r"C:\Users\z\AppData\Local";
        assert_eq!(
            local_image_path("ms-appdata:///temp/avatars/a%20b.png", WA_AUMID, la).as_deref(),
            Some(r"C:\Users\z\AppData\Local\Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\TempState\avatars\a b.png")
        );
        assert_eq!(local_image_path("file:///C:/x/y.jpg", "a", la).as_deref(), Some(r"C:\x\y.jpg"));
        assert_eq!(local_image_path(r"C:\x\y.png", "a", la).as_deref(), Some(r"C:\x\y.png"));
        assert!(local_image_path(r"\\server\share\a.png", "a", la).is_none());
        assert!(local_image_path("https://example.com/a.png", "a", la).is_none());
        assert!(local_image_path("ms-appx:///Assets/a.png", WA_AUMID, la).is_none());
        assert!(local_image_path(r"C:\x\..\..\secret.png", "a", la).is_none());
        assert!(local_image_path(r"C:\x\a.exe", "a", la).is_none());
        assert!(local_image_path("ms-appdata:///local/a.png", "Win32App", la).is_none());
    }

    #[test]
    fn banners_for_each_kind() {
        let wa = identify(WA_AUMID, None);
        let mut inbox = Inbox::new(10);
        let mk = |kind, sender: &str, text: Option<&str>, code: Option<&str>, url: Option<&str>| Classified {
            kind,
            sender: sender.into(),
            group: None,
            text: text.map(str::to_string),
            code: code.map(str::to_string),
            join_url: url.map(str::to_string),
        };
        let m = inbox.add(&wa, mk(NotifKind::Message, "Ammi", Some("Dinner?"), None, None), None, 1, None);
        let b = banner_for(&m);
        assert_eq!((b.kind, b.key.as_str(), b.title.as_str()), (BannerKind::Message, "msg:1", "Ammi"));
        assert_eq!(b.body.as_deref(), Some("Dinner?"));
        assert_eq!(b.badge.as_deref(), Some("WhatsApp"));
        assert_eq!(b.click.as_deref(), Some("open"));
        assert_eq!(b.priority, BannerPriority::Normal, "messages wait during focus");

        let hidden = inbox.add(&wa, mk(NotifKind::Message, "Sara", None, None, None), None, 2, None);
        let b = banner_for(&hidden);
        assert_eq!(b.body, None);
        assert_eq!(b.subtitle.as_deref(), Some("New message"));

        let c = inbox.add(&wa, mk(NotifKind::Code, "Bank", Some("OTP 551204"), Some("551204"), None), None, 3, None);
        let b = banner_for(&c);
        assert_eq!(b.title, "551 204");
        assert_eq!(b.priority, BannerPriority::High);
        assert_eq!(b.actions[0].id, "copy");

        let meet = inbox.add(&wa, mk(NotifKind::Meeting, "Standup", Some("Starting now"), None, Some("https://meet.google.com/a")), None, 4, None);
        let b = banner_for(&meet);
        assert_eq!(b.actions[0].id, "join");
        assert_eq!(b.subtitle.as_deref(), Some("Starting now · WhatsApp"));

        let missed = inbox.add(&wa, mk(NotifKind::MissedCall, "Abbu", None, None, None), None, 5, None);
        assert_eq!(banner_for(&missed).title, "Missed call");
        assert_eq!(parse_banner_key("msg:12"), Some(("msg", 12)));
        assert_eq!(parse_banner_key("away"), None);
        assert_eq!(parse_banner_key("msg:x"), None);

        let away = away_banner(&inbox.list()).unwrap();
        assert_eq!(away.kind, BannerKind::Away);
        assert_eq!(away.click.as_deref(), Some("inbox"));
    }

    #[test]
    fn filetime() {
        // 2024-01-01T00:00:00Z
        assert_eq!(filetime_to_unix_ms(133_485_408_000_000_000), 1_704_067_200_000);
    }

    #[test]
    fn cleans_text() {
        assert_eq!(clean_text("  hi\u{200B}  there \n\n  bye\t "), "hi there\nbye");
        let long = "a".repeat(5000);
        assert!(clean_text(&long).chars().count() <= MAX_TEXT_CHARS + 1);
    }

    #[test]
    fn a_reply_box_is_answered_with_its_own_button() {
        let xml = |mid: &str| format!(r#"<toast launch="x"><visual><binding template="ToastGeneric"><text>Ammi</text><text>Dinner?</text></binding></visual><actions>{mid}</actions></toast>"#);
        let reply = |mid: &str| parse_toast(&xml(mid)).unwrap().reply("Telegram.TelegramDesktop");
        // Telegram and WhatsApp put the button beside the box.
        let r = reply(r#"<input id="fastReply" type="text" placeHolderContent="Reply"/><action content="Mark as read" arguments="read&amp;7"/><action content="Send" arguments="reply&amp;7" hint-inputId="fastReply" activationType="background"/>"#).unwrap();
        assert_eq!((r.input.as_str(), r.arguments.as_str(), r.aumid.as_str()), ("fastReply", "reply&7", "Telegram.TelegramDesktop"));
        // Not beside it, but it says so.
        assert_eq!(reply(r#"<input id="t" type="text"/><action content="Like" arguments="l"/><action content="Reply" arguments="r"/>"#).unwrap().arguments, "r");
        assert_eq!(reply(r#"<input id="t" type="text"/><action content="Senden?" arguments="only"/>"#).unwrap().arguments, "only");
        // Never a guess, a link, a snooze list or a toast without a box.
        assert!(reply(r#"<input id="t" type="text"/><action content="Like" arguments="l"/><action content="Mute" arguments="m"/>"#).is_none());
        assert!(reply(r#"<input id="t" type="text"/><action content="Reply" arguments="https://x" activationType="protocol"/>"#).is_none());
        assert!(reply(r#"<input id="t" type="selection"/><action content="Reply" arguments="r"/>"#).is_none());
        assert!(reply(r#"<action content="Reply" arguments="r"/>"#).is_none());
    }

    #[test]
    fn the_class_that_hears_about_toasts() {
        let id = "A1B2C3D4-0000-1111-2222-333344445555";
        let m = format!(r#"<desktop:Extension Category="windows.toastNotificationActivation"><desktop:ToastNotificationActivation ToastActivatorCLSID="{}" /></desktop:Extension>"#, id.to_lowercase());
        assert_eq!(activator_in_manifest(&m).as_deref(), Some(id));
        assert_eq!(activator_in_manifest(&m.replace(&id.to_lowercase(), &format!("{{{id}}}"))).as_deref(), Some(id));
        assert_eq!(activator_in_manifest(r#"<x ToastActivatorCLSID="nope"/>"#), None);
        assert_eq!(activator_in_manifest("<Package/>"), None);
    }

    #[test]
    fn replies_go_to_the_newest_message() {
        let msg = |t: &str| Classified { kind: NotifKind::Message, sender: "Ammi".into(), group: None, text: Some(t.into()), code: None, join_url: None };
        let to = |a: &str| Some(ToastReply { aumid: "x".into(), input: "i".into(), arguments: a.into() });
        let mut inbox = Inbox::new(5);
        let tg = identify("Telegram.TelegramDesktop", None);
        let a = inbox.add(&tg, msg("one"), None, 1, to("1"));
        assert!(a.reply && a.chat);
        assert_eq!(banner_for(&a).actions[0].id, "reply");
        let b = inbox.add(&tg, msg("two"), None, 2, to("2"));
        assert_eq!((b.id, b.reply_to.unwrap().arguments.as_str()), (a.id, "2"));
        // A box that isn't there any more isn't offered.
        assert!(!inbox.add(&tg, msg("three"), None, 3, None).reply);
        // Neither a box nor a site: nothing to press.
        let signal = identify("org.whispersystems.signal-desktop", None);
        assert!(banner_for(&inbox.add(&signal, msg("x"), None, 4, None)).actions.is_empty());
    }
}
