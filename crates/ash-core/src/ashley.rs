//! The door left open for Ashley, Ash's sibling voice agent.
//!
//! Ashley (or anything local) connects to `ws://127.0.0.1:<port>` and sends
//! one JSON object per text frame. Ash answers every frame with
//! `{"ok": true}` or `{"ok": false, "error": "…"}`.
//!
//! | Ashley sends | Ash does |
//! |---|---|
//! | `{"state": "listening" \| "thinking" \| "working" \| "done" \| "idle"}` | the eyes follow along |
//! | `{"confirm": {"id", "title", "text", "app"?, "timeout_ms"?}}` | shows "Sending …" with Cancel / Send now, then later sends `{"confirm_result": {"id", "decision"}}` |
//! | `{"done": {"id"?, "ok", "text"?}}` | "Sent ✓" (or a quiet "Couldn't send") banner |
//! | `{"notify": {"title", "text"?}}` | a plain Ashley banner |
//! | `{"get": "messages"}` | replies `{"ok": true, "messages": […]}` (only if allowed in Settings → Messages) |
//!
//! `decision` is `"send"` (confirmed, or the countdown ran out), `"cancel"`,
//! or `"unseen"` (Ash couldn't show it — hidden in a fullscreen app, say — so
//! Ashley should ask by voice instead).
//!
//! Security: the server binds to 127.0.0.1 only, and connections that carry a
//! browser `Origin` header are refused, so a web page open in your browser
//! cannot drive Ash. Native clients (Python, Node, Rust…) don't send one.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::mood::AshleyState;

/// One message from Ashley.
#[derive(Debug, Clone, PartialEq)]
pub enum Incoming {
    State(AshleyState),
    Confirm(ConfirmRequest),
    Done(DoneReport),
    Notify(NotifyRequest),
    GetMessages,
}

/// "I'm about to send this — stop me if it's wrong."
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ConfirmRequest {
    pub id: String,
    /// Where it goes, e.g. "Family group" or "Ammi".
    pub title: String,
    /// What will be sent.
    pub text: String,
    /// The app, e.g. "WhatsApp" (drawn as a badge).
    pub app: Option<String>,
    /// How long Ash waits before sending on its own.
    pub timeout_ms: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DoneReport {
    pub id: Option<String>,
    pub ok: bool,
    pub text: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NotifyRequest {
    pub title: String,
    pub text: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Decision {
    Send,
    Cancel,
    Unseen,
}

pub const DEFAULT_CONFIRM_MS: u32 = 5000;
const MAX_FRAME: usize = 16 * 1024;

#[derive(Deserialize)]
struct RawConfirm {
    id: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    text: String,
    #[serde(default)]
    app: Option<String>,
    #[serde(default, alias = "timeoutMs")]
    timeout_ms: Option<u32>,
}

#[derive(Deserialize)]
struct RawDone {
    #[serde(default)]
    id: Option<String>,
    #[serde(default = "yes")]
    ok: bool,
    #[serde(default)]
    text: Option<String>,
}

fn yes() -> bool {
    true
}

#[derive(Deserialize)]
struct RawNotify {
    title: String,
    #[serde(default)]
    text: Option<String>,
}

fn clip(s: &str, max: usize) -> String {
    let s = s.trim();
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut t: String = s.chars().take(max - 1).collect();
        t.push('…');
        t
    }
}

fn field<T: for<'de> Deserialize<'de>>(v: &Value, what: &str, usage: &str) -> Result<T, String> {
    serde_json::from_value(v.clone()).map_err(|e| format!("bad \"{what}\": {e}; expected {usage}"))
}

/// Parse one text frame from Ashley.
pub fn parse(text: &str) -> Result<Incoming, String> {
    let text = text.trim();
    if text.len() > MAX_FRAME {
        return Err("message too large".into());
    }
    let v: Value = serde_json::from_str(text).map_err(|e| format!("not JSON ({e})"))?;
    let obj = v.as_object().ok_or("expected a JSON object")?;

    if let Some(c) = obj.get("confirm") {
        let r: RawConfirm = field(c, "confirm", r#"{"id", "title", "text", "app"?, "timeout_ms"?}"#)?;
        let id = r.id.trim();
        if id.is_empty() || id.len() > 64 {
            return Err("confirm.id must be 1–64 characters".into());
        }
        if r.title.trim().is_empty() && r.text.trim().is_empty() {
            return Err("confirm needs a title or a text".into());
        }
        return Ok(Incoming::Confirm(ConfirmRequest {
            id: id.to_string(),
            title: clip(&r.title, 80),
            text: clip(&r.text, 500),
            app: r.app.map(|a| clip(&a, 30)).filter(|a| !a.is_empty()),
            timeout_ms: r.timeout_ms.unwrap_or(DEFAULT_CONFIRM_MS).clamp(2000, 30_000),
        }));
    }
    if let Some(d) = obj.get("done") {
        let r: RawDone = field(d, "done", r#"{"id"?, "ok", "text"?}"#)?;
        return Ok(Incoming::Done(DoneReport {
            id: r.id.map(|s| clip(&s, 64)),
            ok: r.ok,
            text: r.text.map(|t| clip(&t, 120)).filter(|t| !t.is_empty()),
        }));
    }
    if let Some(n) = obj.get("notify") {
        let r: RawNotify = field(n, "notify", r#"{"title", "text"?}"#)?;
        if r.title.trim().is_empty() {
            return Err("notify.title is empty".into());
        }
        return Ok(Incoming::Notify(NotifyRequest {
            title: clip(&r.title, 80),
            text: r.text.map(|t| clip(&t, 200)).filter(|t| !t.is_empty()),
        }));
    }
    if let Some(g) = obj.get("get") {
        return match g.as_str() {
            Some("messages") => Ok(Incoming::GetMessages),
            _ => Err(r#"unknown "get"; try {"get": "messages"}"#.into()),
        };
    }
    if let Some(s) = obj.get("state") {
        return field::<AshleyState>(s, "state", r#""listening|thinking|working|done|idle""#).map(Incoming::State);
    }
    Err(r#"expected one of "state", "confirm", "done", "notify", "get""#.into())
}

/// Parse a `{"state": …}` frame (kept for callers that only care about state).
pub fn parse_message(text: &str) -> Result<AshleyState, String> {
    match parse(text)? {
        Incoming::State(s) => Ok(s),
        _ => Err("not a state message".into()),
    }
}

/// Only clients without a browser `Origin` header may connect.
pub fn origin_allowed(origin: Option<&str>) -> bool {
    origin.is_none()
}

pub fn reply_ok() -> String {
    r#"{"ok":true}"#.to_string()
}

pub fn reply_err(msg: &str) -> String {
    serde_json::json!({ "ok": false, "error": msg }).to_string()
}

pub fn reply_with(key: &str, value: Value) -> String {
    let mut obj = serde_json::Map::new();
    obj.insert("ok".into(), Value::Bool(true));
    obj.insert(key.into(), value);
    Value::Object(obj).to_string()
}

/// The frame Ash sends once you've decided (or the countdown ran out).
pub fn confirm_result(id: &str, decision: Decision) -> String {
    serde_json::json!({ "confirm_result": { "id": id, "decision": decision } }).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_states() {
        assert_eq!(parse_message(r#"{"state":"listening"}"#), Ok(AshleyState::Listening));
        assert_eq!(parse_message(r#" {"state": "done", "extra": 1} "#), Ok(AshleyState::Done));
        assert!(parse_message(r#"{"state":"dancing"}"#).is_err());
        assert!(parse_message("nope").is_err());
    }

    #[test]
    fn parses_confirm() {
        let m = parse(r#"{"confirm":{"id":"m1","title":"Family group","text":"Reached home","app":"WhatsApp","timeout_ms":60000}}"#).unwrap();
        let Incoming::Confirm(c) = m else { panic!("{m:?}") };
        assert_eq!(c.id, "m1");
        assert_eq!(c.title, "Family group");
        assert_eq!(c.app.as_deref(), Some("WhatsApp"));
        assert_eq!(c.timeout_ms, 30_000, "clamped");
        let Incoming::Confirm(c) = parse(r#"{"confirm":{"id":"x","text":"hi","timeoutMs":3000}}"#).unwrap() else { panic!() };
        assert_eq!((c.timeout_ms, c.title.as_str(), c.app), (3000, "", None));
        let Incoming::Confirm(c) = parse(r#"{"confirm":{"id":"x","title":"Ammi","text":"ok"}}"#).unwrap() else { panic!() };
        assert_eq!(c.timeout_ms, DEFAULT_CONFIRM_MS);
        assert!(parse(r#"{"confirm":{"id":"","text":"hi"}}"#).is_err());
        assert!(parse(r#"{"confirm":{"id":"a"}}"#).is_err());
        assert!(parse(r#"{"confirm":{"text":"hi"}}"#).is_err());
        let long = "x".repeat(2000);
        let Incoming::Confirm(c) = parse(&format!(r#"{{"confirm":{{"id":"a","text":"{long}"}}}}"#)).unwrap() else { panic!() };
        assert_eq!(c.text.chars().count(), 500);
    }

    #[test]
    fn parses_done_notify_get() {
        assert_eq!(
            parse(r#"{"done":{"id":"m1","ok":true,"text":"Sent to Ammi"}}"#),
            Ok(Incoming::Done(DoneReport { id: Some("m1".into()), ok: true, text: Some("Sent to Ammi".into()) }))
        );
        assert_eq!(parse(r#"{"done":{}}"#), Ok(Incoming::Done(DoneReport { id: None, ok: true, text: None })));
        assert_eq!(
            parse(r#"{"notify":{"title":"Timer set","text":"10 minutes"}}"#),
            Ok(Incoming::Notify(NotifyRequest { title: "Timer set".into(), text: Some("10 minutes".into()) }))
        );
        assert!(parse(r#"{"notify":{"title":" "}}"#).is_err());
        assert_eq!(parse(r#"{"get":"messages"}"#), Ok(Incoming::GetMessages));
        assert!(parse(r#"{"get":"passwords"}"#).is_err());
        assert!(parse(r#"{"hello":1}"#).is_err());
        assert!(parse("[1,2]").is_err());
        assert!(parse(&"x".repeat(MAX_FRAME + 1)).is_err());
    }

    #[test]
    fn replies() {
        assert_eq!(confirm_result("m1", Decision::Send), r#"{"confirm_result":{"decision":"send","id":"m1"}}"#);
        let v: Value = serde_json::from_str(&reply_with("messages", serde_json::json!([]))).unwrap();
        assert_eq!(v["ok"], true);
        assert!(v["messages"].is_array());
    }

    #[test]
    fn origin_policy() {
        assert!(origin_allowed(None));
        assert!(!origin_allowed(Some("https://evil.example")));
        assert!(!origin_allowed(Some("null")));
    }
}
