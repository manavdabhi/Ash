//! Ask, answered on this PC: a small client for Ollama's local HTTP API.
//! Only ever talks to 127.0.0.1.

use std::io::{BufRead, BufReader};
use std::time::Duration;

use serde_json::{json, Value};

use crate::claude::ASK_SYSTEM;
use crate::types::AskTurn;

/// How long the model stays in memory (gigabytes of it) after the last question.
const KEEP: &str = "3m";
/// Room for a long pasted text plus the answer. Ollama silently drops the
/// start of anything longer, so the text is cut to fit instead.
const CONTEXT: u32 = 8192;
const MAX_CHARS: usize = 18_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Problem {
    /// Nothing answers on the port.
    NotRunning,
    /// Ollama runs, but this model hasn't been downloaded.
    NoModel,
    Other(String),
}

pub struct Ollama {
    base: String,
    agent: ureq::Agent,
}

/// "llama3.2" means "llama3.2:latest", as in `ollama run`.
pub fn full_name(model: &str) -> String {
    let m = model.trim();
    if m.rsplit('/').next().unwrap_or(m).contains(':') { m.to_string() } else { format!("{m}:latest") }
}

/// The conversation as Ollama wants it. Older turns are dropped first when it
/// gets long; the newest question always goes along.
pub fn chat_body(model: &str, history: &[AskTurn], prompt: &str) -> Value {
    let prompt: String = prompt.chars().take(MAX_CHARS).collect();
    let mut room = MAX_CHARS.saturating_sub(prompt.chars().count());
    let mut turns = Vec::new();
    for t in history.iter().rev() {
        let len = t.q.chars().count() + t.a.chars().count();
        if len > room {
            break;
        }
        room -= len;
        turns.push(t);
    }
    let mut messages = vec![json!({ "role": "system", "content": ASK_SYSTEM })];
    for t in turns.into_iter().rev() {
        messages.push(json!({ "role": "user", "content": t.q }));
        messages.push(json!({ "role": "assistant", "content": t.a }));
    }
    messages.push(json!({ "role": "user", "content": prompt }));
    json!({
        "model": model,
        "messages": messages,
        "stream": true,
        "keep_alive": KEEP,
        "options": { "num_ctx": CONTEXT, "temperature": 0.4, "num_predict": 1500 },
    })
}

/// Download progress, 0–100, across the model's parts (the big one dominates).
pub fn pull_percent(line: &Value) -> Option<u8> {
    let total = line["total"].as_u64().filter(|t| *t > 1_000_000)?;
    let done = line["completed"].as_u64().unwrap_or(0);
    Some((done.min(total) * 100 / total) as u8)
}

impl Ollama {
    pub fn new(port: u16) -> Self {
        let agent = ureq::Agent::config_builder()
            .http_status_as_error(false)
            // A system-wide proxy must never see this.
            .proxy(None)
            .timeout_connect(Some(Duration::from_millis(600)))
            .build()
            .into();
        Self { base: format!("http://127.0.0.1:{port}"), agent }
    }

    pub fn running(&self) -> bool {
        self.agent.get(format!("{}/api/version", self.base)).call().is_ok_and(|r| r.status() == 200)
    }

    /// Names of the downloaded models.
    pub fn models(&self) -> Result<Vec<String>, Problem> {
        let mut res = self.agent.get(format!("{}/api/tags", self.base)).call().map_err(|_| Problem::NotRunning)?;
        let text = res.body_mut().read_to_string().map_err(|e| Problem::Other(e.to_string()))?;
        let v: Value = serde_json::from_str(&text).map_err(|e| Problem::Other(e.to_string()))?;
        Ok(v["models"].as_array().into_iter().flatten().filter_map(|m| m["name"].as_str().map(str::to_string)).collect())
    }

    fn stream(&self, path: &str, body: &Value, mut each: impl FnMut(&Value) -> bool) -> Result<(), Problem> {
        let mut res = self
            .agent
            .post(format!("{}{path}", self.base))
            .header("Content-Type", "application/json")
            .send(body.to_string())
            .map_err(|_| Problem::NotRunning)?;
        if res.status() != 200 {
            let missing = res.status() == 404;
            let text = res.body_mut().read_to_string().unwrap_or_default();
            let error = serde_json::from_str::<Value>(&text).ok().and_then(|v| v["error"].as_str().map(str::to_string));
            return Err(if missing { Problem::NoModel } else { Problem::Other(error.unwrap_or(text)) });
        }
        for line in BufReader::new(res.body_mut().as_reader()).lines() {
            let line = line.map_err(|e| Problem::Other(e.to_string()))?;
            let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
            if let Some(e) = v["error"].as_str() {
                return Err(Problem::Other(e.to_string()));
            }
            // Returning closes the connection, which makes Ollama stop too.
            if !each(&v) {
                return Ok(());
            }
        }
        Ok(())
    }

    /// Stream an answer; `on_text` returns false to stop.
    pub fn chat(&self, model: &str, history: &[AskTurn], prompt: &str, mut on_text: impl FnMut(&str) -> bool) -> Result<(), Problem> {
        self.stream("/api/chat", &chat_body(model, history, prompt), |v| {
            let text = v["message"]["content"].as_str().unwrap_or("");
            (text.is_empty() || on_text(text)) && v["done"] != true
        })
    }

    /// Load the model ahead of the question, so the answer starts sooner.
    pub fn warm(&self, model: &str) {
        let _ = self.stream("/api/chat", &json!({ "model": model, "messages": [], "keep_alive": KEEP, "options": { "num_ctx": CONTEXT } }), |_| true);
    }

    pub fn pull(&self, model: &str, mut on_progress: impl FnMut(Option<u8>, &str)) -> Result<(), Problem> {
        self.stream("/api/pull", &json!({ "model": model }), |v| {
            on_progress(pull_percent(v), v["status"].as_str().unwrap_or(""));
            true
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    fn turn(q: &str, a: &str) -> AskTurn {
        AskTurn { q: q.into(), a: a.into() }
    }

    #[test]
    fn names_like_ollama() {
        assert_eq!(full_name(" llama3.2:3b "), "llama3.2:3b");
        assert_eq!(full_name("llama3.2"), "llama3.2:latest");
        assert_eq!(full_name("host:5000/me/model"), "host:5000/me/model:latest");
    }

    #[test]
    fn conversation_fits() {
        let b = chat_body("m", &[turn("hi", "hello")], "and?");
        let roles: Vec<_> = b["messages"].as_array().unwrap().iter().map(|m| m["role"].as_str().unwrap()).collect();
        assert_eq!(roles, ["system", "user", "assistant", "user"]);
        let long = "x".repeat(MAX_CHARS - 10);
        let b = chat_body("m", &[turn("old", "older"), turn("q", "a")], &long);
        let m = b["messages"].as_array().unwrap();
        assert_eq!(m.len(), 6, "both short turns still fit: {}", m.len());
        let b = chat_body("m", &[turn("old", "a much longer answer"), turn("q", "a")], &long);
        assert_eq!(b["messages"].as_array().unwrap().len(), 4, "the older turn is dropped");
        let b = chat_body("m", &[], &"ä".repeat(MAX_CHARS * 2));
        assert_eq!(b["messages"][1]["content"].as_str().unwrap().chars().count(), MAX_CHARS);
    }

    #[test]
    fn progress() {
        assert_eq!(pull_percent(&json!({ "status": "pulling manifest" })), None);
        assert_eq!(pull_percent(&json!({ "total": 2_000_000_000u64, "completed": 500_000_000u64 })), Some(25));
        assert_eq!(pull_percent(&json!({ "total": 400, "completed": 400 })), None, "tiny parts don't count");
    }

    /// One canned reply per connection.
    fn fake(replies: Vec<(u16, &'static str)>) -> Ollama {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for (status, body) in replies {
                let (mut s, _) = l.accept().unwrap();
                // Read the whole request: hanging up on unread bytes resets the
                // connection, and the reply may be lost with it.
                let mut req = Vec::new();
                let mut buf = [0; 4096];
                while let Ok(n @ 1..) = s.read(&mut buf) {
                    req.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&req).to_ascii_lowercase();
                    let Some((head, _)) = text.split_once("\r\n\r\n") else { continue };
                    let len = head.lines().find_map(|l| l.strip_prefix("content-length:")?.trim().parse().ok()).unwrap_or(0);
                    if req.len() >= head.len() + 4 + len {
                        break;
                    }
                }
                let _ = write!(s, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
            }
        });
        Ollama::new(port)
    }

    #[test]
    fn streams_and_stops() {
        let body = "{\"message\":{\"content\":\"Blue \"},\"done\":false}\n{\"message\":{\"content\":\"light\"},\"done\":false}\n{\"message\":{\"content\":\"\"},\"done\":true}\n";
        let o = fake(vec![(200, body), (200, body), (404, "{\"error\":\"model 'x' not found\"}"), (500, "{\"error\":\"out of memory\"}"), (200, "{\"error\":\"broke\"}\n")]);
        let mut got = String::new();
        o.chat("m", &[], "why", |t| { got += t; true }).unwrap();
        assert_eq!(got, "Blue light");
        let mut n = 0;
        o.chat("m", &[], "why", |_| { n += 1; false }).unwrap();
        assert_eq!(n, 1, "stopped after the first piece");
        assert_eq!(o.chat("x", &[], "why", |_| true), Err(Problem::NoModel));
        assert_eq!(o.chat("x", &[], "why", |_| true), Err(Problem::Other("out of memory".into())));
        assert_eq!(o.chat("x", &[], "why", |_| true), Err(Problem::Other("broke".into())));
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert_eq!(Ollama::new(closed).chat("m", &[], "why", |_| true), Err(Problem::NotRunning));
        assert!(!Ollama::new(closed).running());
    }
}
