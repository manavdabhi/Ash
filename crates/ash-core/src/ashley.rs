//! The door left open for Ashley, Ash's sibling voice agent.
//!
//! Ashley (or anything local) connects to `ws://127.0.0.1:<port>` and sends
//! `{"state": "listening" | "thinking" | "working" | "done" | "idle"}`.
//! Ash replies `{"ok": true}` or `{"ok": false, "error": "…"}`.
//!
//! Security: the server binds to 127.0.0.1 only, and connections that carry a
//! browser `Origin` header are refused, so a web page open in your browser
//! cannot drive Ash's eyes. Native clients (Python, Node, Rust…) don't send one.

use serde::Deserialize;

use crate::mood::AshleyState;

#[derive(Deserialize)]
struct Message {
    state: AshleyState,
}

/// Parse one text frame from Ashley.
pub fn parse_message(text: &str) -> Result<AshleyState, String> {
    let text = text.trim();
    if text.len() > 4096 {
        return Err("message too large".into());
    }
    serde_json::from_str::<Message>(text).map(|m| m.state).map_err(|e| {
        format!("expected {{\"state\": \"listening|thinking|working|done|idle\"}} ({e})")
    })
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
    fn origin_policy() {
        assert!(origin_allowed(None));
        assert!(!origin_allowed(Some("https://evil.example")));
        assert!(!origin_allowed(Some("null")));
    }
}
