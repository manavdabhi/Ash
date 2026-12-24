//! Recognising "Allow?" questions in the windows of AI desktop apps, from the
//! names of their buttons and the text beside them. Pure rules; reading the
//! windows and pressing the buttons is the app's job.
//!
//! Better to miss a question than to invent one: there must be a clear yes
//! *and* a clear no close together, and text that says what it's about.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::settings::AppsSettings;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AiApp {
    Claude,
    Chatgpt,
    Gemini,
    Antigravity,
}

impl AiApp {
    pub const ALL: [AiApp; 4] = [AiApp::Claude, AiApp::Chatgpt, AiApp::Gemini, AiApp::Antigravity];

    pub fn name(self) -> &'static str {
        match self {
            AiApp::Claude => "Claude",
            AiApp::Chatgpt => "ChatGPT",
            AiApp::Gemini => "Gemini",
            AiApp::Antigravity => "Antigravity",
        }
    }

    /// Does this program belong to the app?
    pub fn owns(self, exe: &str) -> bool {
        let list: &[&str] = match self {
            AiApp::Claude => &["claude.exe"],
            AiApp::Chatgpt => &["chatgpt.exe", "codex.exe"],
            AiApp::Gemini => &["gemini.exe"],
            AiApp::Antigravity => &["antigravity.exe"],
        };
        list.iter().any(|e| e.eq_ignore_ascii_case(exe))
    }

    /// Installed from a browser ("Install Gemini…"): such windows are titled
    /// after the app.
    pub fn owns_web_app(self, title: &str) -> bool {
        self != AiApp::Antigravity && title.trim_start().to_lowercase().starts_with(&self.name().to_lowercase())
    }

    pub fn enabled(self, s: &AppsSettings) -> bool {
        match self {
            AiApp::Claude => s.claude,
            AiApp::Chatgpt => s.chatgpt,
            AiApp::Gemini => s.gemini,
            AiApp::Antigravity => s.antigravity,
        }
    }
}

/// An app waiting for your yes or no.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppQuestion {
    pub id: u32,
    pub app: AiApp,
    pub title: String,
    pub detail: String,
    /// The app's own words on its buttons.
    pub yes: String,
    pub no: String,
    pub always: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppsState {
    /// The connected apps that are open right now.
    pub open: Vec<AiApp>,
    pub questions: Vec<AppQuestion>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// Only ever means "go ahead with what you asked".
    Yes,
    /// Means it only beside a matching no: "Run", "Commit".
    Maybe,
    Always,
    No,
    /// Only a no beside one of the others: "Cancel".
    Weak,
}

/// The words on a button, without its keyboard hint: "Allow once Ctrl+⏎" → "Allow once".
pub fn label(raw: &str) -> String {
    const KEYS: &[&str] = &["ctrl", "cmd", "alt", "shift", "enter", "return", "esc", "escape", "tab", "win"];
    let raw = raw.split(['(', '[']).next().unwrap_or("").replace('+', " + ");
    let mut w: Vec<&str> = raw.split_whitespace().collect();
    let hint = |x: &str| x.chars().all(|c| !c.is_alphanumeric()) || KEYS.contains(&x.to_lowercase().as_str());
    let mut keys = false;
    while w.len() > 1 {
        let last = w[w.len() - 1];
        // A single letter or digit only counts as part of "Ctrl+Y".
        let single = last.chars().count() == 1 && w.len() > 2 && w[w.len() - 2] == "+";
        if !(hint(last) || single) || (last == "&" && !keys) {
            break;
        }
        keys = true;
        w.pop();
    }
    w.join(" ")
}

fn kind(label: &str) -> Option<Kind> {
    let l = label.to_lowercase().replace('’', "'");
    let l = l.trim_end_matches(['.', '!', '…']);
    if l.is_empty() || l.chars().count() > 80 {
        return None;
    }
    let starts = |list: &[&str]| list.iter().any(|w| l == *w || l.strip_prefix(w).is_some_and(|r| r.starts_with([' ', ',', ':'])));
    if starts(&["don't allow", "do not allow", "deny", "reject", "decline", "disallow"]) {
        return Some(Kind::No);
    }
    if starts(&["always", "allow always", "always allow", "always run", "always approve"])
        || (starts(&["allow", "yes", "approve"])
            && ["always", "don't ask", "for this session", "for this chat", "for this conversation", "for this project"].iter().any(|w| l.contains(w)))
    {
        return Some(Kind::Always);
    }
    if starts(&["allow", "approve", "accept"]) {
        return Some(Kind::Yes);
    }
    if starts(&["run", "yes", "proceed", "commit", "apply", "grant", "authorize"]) {
        return Some(Kind::Maybe);
    }
    if starts(&["no", "skip", "cancel", "not now", "block"]) {
        return Some(Kind::Weak);
    }
    None
}

/// Could this button be somebody's "yes"? (Worth looking around it.)
pub fn is_yes(raw: &str) -> bool {
    matches!(kind(&label(raw)), Some(Kind::Yes | Kind::Maybe | Kind::Always))
}

/// Which buttons of a group (by position) mean what.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Choice {
    pub yes: usize,
    pub no: usize,
    pub always: Option<usize>,
}

/// Do these neighbouring buttons ask for a yes or no?
pub fn choose(labels: &[String]) -> Option<Choice> {
    let kinds: Vec<Option<Kind>> = labels.iter().map(|l| kind(&label(l))).collect();
    let find = |k: Kind| kinds.iter().position(|x| *x == Some(k));
    let count = |f: &dyn Fn(Kind) -> bool| kinds.iter().flatten().filter(|k| f(**k)).count();
    // Two questions at once (or a whole page of buttons): too wide a group.
    if labels.len() > 12 || count(&|k| matches!(k, Kind::Yes | Kind::Maybe)) > 2 || count(&|k| matches!(k, Kind::No | Kind::Weak)) > 2 {
        return None;
    }
    let always = find(Kind::Always);
    let yes = find(Kind::Yes).or(find(Kind::Maybe)).or(always)?;
    let no = find(Kind::No).or(find(Kind::Weak))?;
    Some(Choice { yes, no, always: always.filter(|a| *a != yes) })
}

const TITLE: usize = 110;
const DETAIL: usize = 700;

/// A text's height on the screen (its middle), when that isn't known.
pub const NO_LINE: i32 = i32::MIN;

/// What the question says, from the texts in its card (in reading order) and
/// how high each one is on the screen, so a line drawn in pieces stays whole.
/// `None`: nothing that explains it, so there's nothing to say yes to.
pub fn describe(texts: &[(String, i32)], buttons: &[String]) -> Option<(String, String)> {
    let names: Vec<String> = buttons.iter().map(|b| label(b).to_lowercase()).collect();
    let mut parts: Vec<(String, i32)> = Vec::new();
    for (t, line) in texts {
        let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
        let bare = label(&t).to_lowercase();
        if !t.chars().any(char::is_alphanumeric) || names.contains(&bare) || names.contains(&t.to_lowercase()) || parts.last().is_some_and(|(l, _)| *l == t) {
            continue;
        }
        parts.push((t, *line));
    }
    if parts.iter().map(|(p, _)| p.chars().count()).sum::<usize>() < 6 {
        return None;
    }
    // Sentences arrive in pieces ("Claude wants to run", "npm test", "in", "ash").
    let (mut title, line) = parts.remove(0);
    let level = |l: i32| line != NO_LINE && l != NO_LINE && l.abs_diff(line) <= 6;
    while !parts.is_empty() && !title.ends_with(['?', '.', ':']) && (title.chars().count() < 18 || level(parts[0].1)) {
        title = format!("{title} {}", parts.remove(0).0);
    }
    let detail = parts.into_iter().map(|(p, _)| p).collect::<Vec<_>>().join(" ");
    if title.chars().count() > TITLE {
        let whole = format!("{title} {detail}");
        let (a, b) = cut(&whole, TITLE);
        return Some((format!("{a}…"), limit(b)));
    }
    Some((title, limit(&detail)))
}

/// Split after at most `n` characters, between words if possible.
fn cut(s: &str, n: usize) -> (&str, &str) {
    let Some((end, _)) = s.char_indices().nth(n) else { return (s, "") };
    let at = s[..end].rfind(' ').filter(|i| *i > end / 2).unwrap_or(end);
    (s[..at].trim_end(), s[at..].trim_start())
}

fn limit(s: &str) -> String {
    let (a, b) = cut(s, DETAIL);
    if b.is_empty() { a.trim().to_string() } else { format!("{a} … (there's more: open the app to read it all)") }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(l: &[&str]) -> Vec<String> {
        l.iter().map(|s| s.to_string()).collect()
    }
    fn picks(l: &[&str]) -> Option<(String, String, Option<String>)> {
        choose(&v(l)).map(|c| (label(l[c.yes]), label(l[c.no]), c.always.map(|a| label(l[a]))))
    }
    fn is(y: &str, n: &str, a: Option<&str>) -> Option<(String, String, Option<String>)> {
        Some((y.into(), n.into(), a.map(Into::into)))
    }

    #[test]
    fn keyboard_hints_are_not_part_of_the_words() {
        for (raw, want) in [
            ("Allow once Ctrl+⏎", "Allow once"),
            ("Allow once (Enter)", "Allow once"),
            ("Deny Esc", "Deny"),
            ("Run Alt+Enter", "Run"),
            ("Accept Ctrl+Y", "Accept"),
            ("Commit & Push", "Commit & Push"),
            ("Enter", "Enter"),
            ("⏎", "⏎"),
        ] {
            assert_eq!(label(raw), want);
        }
    }

    #[test]
    fn knows_each_apps_buttons() {
        assert_eq!(picks(&["Deny", "Always allow", "Allow once"]), is("Allow once", "Deny", Some("Always allow")));
        assert_eq!(picks(&["Allow for this session", "Allow once Ctrl+Enter", "Deny Esc"]), is("Allow once", "Deny", Some("Allow for this session")));
        assert_eq!(picks(&["Don't allow", "Allow", "Always allow"]), is("Allow", "Don't allow", Some("Always allow")));
        assert_eq!(picks(&["Don’t allow", "Allow once"]), is("Allow once", "Don’t allow", None));
        assert_eq!(picks(&["Reject", "Accept"]), is("Accept", "Reject", None));
        assert_eq!(picks(&["Reject all", "Accept all"]), is("Accept all", "Reject all", None));
        assert_eq!(picks(&["Run Alt+⏎", "Reject", "Always run"]), is("Run", "Reject", Some("Always run")));
        assert_eq!(picks(&["Skip", "Run"]), is("Run", "Skip", None));
        assert_eq!(picks(&["Yes", "Yes, and don't ask again for this command", "No, and tell Codex what to do differently"]),
            is("Yes", "No, and tell Codex what to do differently", Some("Yes, and don't ask again for this command")));
        assert_eq!(picks(&["Cancel", "Commit"]), is("Commit", "Cancel", None));
        assert_eq!(picks(&["Copy", "Expand", "Deny", "Approve"]), is("Approve", "Deny", None));
        assert_eq!(picks(&["Deny", "Always allow"]), is("Always allow", "Deny", None));
    }

    #[test]
    fn leaves_everything_else_alone() {
        for l in [
            &["Cancel", "Save"][..],
            &["Cancel", "Delete"],
            &["OK", "Cancel"],
            &["Allow"],
            &["Deny"],
            &["Run"],
            &["Copy", "Retry", "Share"],
            &["Running", "Notes"],
            &["Accepted", "Rejected"],
            &["Send", "Stop"],
            &["Nova", "Runway"],
            // Two cards at once: look closer to each button instead.
            &["Allow", "Deny", "Allow", "Deny", "Allow", "Deny"],
        ] {
            assert_eq!(picks(l), None, "{l:?}");
        }
        assert!(is_yes("Allow once") && is_yes("Commit") && !is_yes("Commits") && !is_yes("Deny"));
    }

    #[test]
    fn says_what_it_is_about() {
        let b = v(&["Deny", "Allow once Ctrl+Enter"]);
        let d = |t: &[&str]| describe(&v(t).into_iter().map(|t| (t, NO_LINE)).collect::<Vec<_>>(), &b);
        let line = [("Claude wants to run", 300), ("a command", 301), ("npm test", 340), ("Deny", 380)].map(|(t, y)| (t.to_string(), y));
        assert_eq!(describe(&line, &b), Some(("Claude wants to run a command".into(), "npm test".into())));
        assert_eq!(d(&["Claude wants to run", "npm test", "in ash", "Deny", "Allow once"]), Some(("Claude wants to run".into(), "npm test in ash".into())));
        assert_eq!(d(&["Bash", "rm -rf build", "Removes the build folder"]), Some(("Bash rm -rf build Removes the build folder".into(), "".into())));
        assert_eq!(d(&["Allow Claude to use Gmail?", "search_threads", "from:bank"]).unwrap().0, "Allow Claude to use Gmail?");
        assert_eq!(d(&["Deny", "Allow once", "⏎"]), None, "never a yes to nothing");
        let long = "word ".repeat(400);
        let (t, rest) = d(&["Run this command?", &long]).unwrap();
        assert_eq!(t, "Run this command? ".trim());
        assert!(rest.len() < 780 && rest.ends_with("read it all)"));
        let (t, rest) = d(&[&"é".repeat(300)]).unwrap();
        assert!(t.chars().count() <= TITLE + 1 && !rest.is_empty());
    }

    #[test]
    fn finds_the_right_apps() {
        assert!(AiApp::Claude.owns("Claude.exe") && AiApp::Chatgpt.owns("Codex.exe") && !AiApp::Gemini.owns("chrome.exe"));
        assert!(AiApp::Gemini.owns_web_app("Gemini - Trip plan") && !AiApp::Gemini.owns_web_app("News about Gemini"));
        let s = AppsSettings { gemini: true, ..Default::default() };
        assert_eq!(AiApp::ALL.into_iter().filter(|a| a.enabled(&s)).collect::<Vec<_>>(), [AiApp::Gemini]);
    }
}
