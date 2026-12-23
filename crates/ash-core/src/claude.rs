//! Claude Code, live: turns the events of Claude Code's own *hooks* into what
//! the island shows (Read → Edit → Run → Done, the diff, the command and its
//! output), answers permission prompts, and adds or removes those hooks in
//! `~/.claude/settings.json`.
//!
//! Everything here is pure and stays in memory; nothing is written to disk
//! except the hook entries, and only when you press Connect or Disconnect.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClaudeState {
    /// Ash's hooks are in Claude Code's settings.
    pub connected: bool,
    /// Most recently active first.
    pub sessions: Vec<ClaudeSession>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ClaudePhase {
    Working,
    /// Needs you: a permission or a question.
    Waiting,
    Done,
    /// Stopped on an error.
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ClaudeStep {
    Think,
    Read,
    Edit,
    Run,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClaudeSession {
    pub id: String,
    /// Folder name.
    pub project: String,
    pub phase: ClaudePhase,
    pub step: ClaudeStep,
    pub did_read: bool,
    pub did_edit: bool,
    pub did_run: bool,
    /// "Editing Header.tsx"
    pub action: String,
    pub prompt: String,
    #[ts(type = "number")]
    pub started_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
    pub edit: Option<ClaudeEdit>,
    pub run: Option<ClaudeRun>,
    /// Claude's closing words.
    pub message: Option<String>,
    pub permission: Option<ClaudePermission>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClaudeEdit {
    pub file: String,
    /// Path relative to the project.
    pub path: String,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DiffLine {
    /// `+`, `-` or a space.
    pub kind: String,
    pub no: u32,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClaudeRun {
    pub command: String,
    /// The last lines printed.
    pub output: Vec<String>,
    /// `None` while it runs.
    pub ok: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClaudePermission {
    pub id: u32,
    /// "Claude wants to run a command"
    pub title: String,
    /// The command, file or address.
    pub detail: String,
    /// What "Always allow" would allow; `None` when Claude offers no rule.
    pub always: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum PermissionChoice {
    Allow,
    Always,
    Deny,
}

/// What the app should do after an event.
#[derive(Debug, Clone, PartialEq)]
pub enum Outcome {
    /// Not something Ash follows.
    Ignore,
    Update,
    /// Hold the reply until you choose.
    Ask { permission: u32, suggestions: Value },
    Finished { failed: bool },
}

const MAX_SESSIONS: usize = 8;
const STALE_MS: i64 = 6 * 3_600_000;

#[derive(Debug, Default)]
pub struct ClaudeTracker {
    sessions: Vec<ClaudeSession>,
    next_permission: u32,
}

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}

fn clip(s: &str, max: usize) -> String {
    let s = s.trim();
    if s.chars().count() <= max {
        s.to_string()
    } else {
        s.chars().take(max - 1).chain(['…']).collect()
    }
}

/// Last part of a Windows or Unix path.
fn base(path: &str) -> &str {
    path.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().unwrap_or(path)
}

fn relative(path: &str, cwd: &str) -> String {
    let rest = path.strip_prefix(cwd).unwrap_or(path);
    rest.trim_start_matches(['/', '\\']).replace('\\', "/")
}

/// Remove terminal colour codes.
fn plain(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.next() == Some('[') {
                for d in chars.by_ref() {
                    if d.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
        } else if c == '\t' {
            out.push_str("  ");
        } else if !c.is_control() || c == '\n' {
            out.push(c);
        }
    }
    out
}

fn tail(s: &str, n: usize) -> Vec<String> {
    let s = plain(s);
    let lines: Vec<&str> = s.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(n)..].iter().map(|l| l.trim_end().chars().take(160).collect()).collect()
}

fn step_of(tool: &str) -> ClaudeStep {
    match tool {
        "Read" | "Grep" | "Glob" | "LS" | "WebFetch" | "WebSearch" | "NotebookRead" => ClaudeStep::Read,
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" => ClaudeStep::Edit,
        "Bash" | "PowerShell" | "BashOutput" => ClaudeStep::Run,
        _ => ClaudeStep::Think,
    }
}

fn action_of(tool: &str, input: &Value) -> String {
    let file = base(text(input, "file_path"));
    match tool {
        "Read" => format!("Reading {file}"),
        "Grep" | "Glob" => format!("Searching {}", clip(text(input, "pattern"), 24)),
        "Edit" | "MultiEdit" | "NotebookEdit" => format!("Editing {file}"),
        "Write" => format!("Writing {file}"),
        "Bash" | "PowerShell" => {
            let d = text(input, "description");
            clip(if d.is_empty() { "Running a command" } else { d }, 48)
        }
        "WebFetch" | "WebSearch" => "Looking things up".into(),
        "Task" | "Agent" => "Working with a helper".into(),
        "TodoWrite" | "TaskCreate" | "TaskUpdate" => "Planning".into(),
        t if t.starts_with("mcp__") => format!("Using {}", t.split("__").nth(1).unwrap_or("a tool").replace('_', " ")),
        t => format!("Using {t}"),
    }
}

const MAX_DIFF: usize = 14;

fn diff_lines(kind: &str, start: u32, s: &str) -> Vec<DiffLine> {
    s.lines()
        .take(MAX_DIFF)
        .enumerate()
        .map(|(i, l)| DiffLine { kind: kind.into(), no: start + i as u32, text: plain(&l.chars().take(200).collect::<String>()) })
        .collect()
}

/// What an edit is about to change (before line numbers are known).
fn planned_edit(input: &Value, cwd: &str) -> Option<ClaudeEdit> {
    let path = text(input, "file_path");
    if path.is_empty() {
        return None;
    }
    let mut lines = diff_lines("-", 1, text(input, "old_string"));
    let new = if input.get("content").is_some() { text(input, "content") } else { text(input, "new_string") };
    lines.extend(diff_lines("+", 1, new));
    lines.truncate(MAX_DIFF);
    Some(ClaudeEdit { file: base(path).into(), path: relative(path, cwd), lines })
}

/// The real diff, with line numbers, from the tool's result.
fn patched_edit(resp: &Value) -> Option<Vec<DiffLine>> {
    let hunk = resp.get("structuredPatch")?.as_array()?.first()?;
    let mut old = hunk.get("oldStart")?.as_u64()? as u32;
    let mut new = hunk.get("newStart")?.as_u64()? as u32;
    let mut out = Vec::new();
    for l in hunk.get("lines")?.as_array()? {
        let l = l.as_str()?;
        let mut c = l.chars();
        let kind = c.next().unwrap_or(' ');
        let body = plain(&c.take(200).collect::<String>());
        let no = match kind {
            '-' => {
                old += 1;
                old - 1
            }
            '+' => {
                new += 1;
                new - 1
            }
            ' ' => {
                old += 1;
                new += 1;
                new - 1
            }
            _ => continue,
        };
        out.push(DiffLine { kind: kind.to_string(), no, text: body });
    }
    // Start one line of context before the first change.
    let first = out.iter().position(|l| l.kind != " ").unwrap_or(0).saturating_sub(1);
    Some(out.into_iter().skip(first).take(MAX_DIFF).collect())
}

/// The rules Claude suggests for "always allow" (never a wider mode change).
pub fn rule_suggestions(suggestions: &Value) -> Vec<Value> {
    suggestions
        .as_array()
        .map(|a| a.iter().filter(|s| text(s, "type") == "addRules" && text(s, "behavior") != "deny").cloned().collect())
        .unwrap_or_default()
}

fn rule_label(suggestions: &Value) -> Option<String> {
    let rules = rule_suggestions(suggestions);
    let names: Vec<String> = rules
        .iter()
        .filter_map(|s| s.get("rules")?.as_array())
        .flatten()
        .map(|r| match text(r, "ruleContent") {
            "" => text(r, "toolName").to_string(),
            c => c.to_string(),
        })
        .collect();
    (!names.is_empty()).then(|| clip(&names.join(", "), 80))
}

fn permission_text(tool: &str, input: &Value, cwd: &str) -> (String, String) {
    match tool {
        "Bash" | "PowerShell" => ("Claude wants to run a command".into(), clip(&plain(text(input, "command")), 400)),
        "Edit" | "MultiEdit" | "NotebookEdit" => ("Claude wants to edit a file".into(), relative(text(input, "file_path"), cwd)),
        "Write" => ("Claude wants to write a file".into(), relative(text(input, "file_path"), cwd)),
        "Read" => ("Claude wants to read a file".into(), relative(text(input, "file_path"), cwd)),
        "WebFetch" => ("Claude wants to open a page".into(), clip(text(input, "url"), 300)),
        t => {
            let name = t.strip_prefix("mcp__").map(|n| n.replace("__", " · ").replace('_', " ")).unwrap_or_else(|| t.to_string());
            (format!("Claude wants to use {}", clip(&name, 40)), clip(&input.to_string(), 300))
        }
    }
}

impl ClaudeTracker {
    pub fn sessions(&self) -> Vec<ClaudeSession> {
        self.sessions.clone()
    }

    fn session(&mut self, ev: &Value, now: i64) -> usize {
        let id = text(ev, "session_id");
        if let Some(i) = self.sessions.iter().position(|s| s.id == id) {
            let s = self.sessions.remove(i);
            self.sessions.insert(0, s);
        } else {
            self.sessions.insert(
                0,
                ClaudeSession {
                    id: id.into(),
                    project: clip(base(text(ev, "cwd")), 40),
                    phase: ClaudePhase::Working,
                    step: ClaudeStep::Think,
                    did_read: false,
                    did_edit: false,
                    did_run: false,
                    action: "Thinking".into(),
                    prompt: String::new(),
                    started_at: now,
                    updated_at: now,
                    edit: None,
                    run: None,
                    message: None,
                    permission: None,
                },
            );
            self.sessions.truncate(MAX_SESSIONS);
        }
        self.sessions[0].updated_at = now;
        0
    }

    /// Apply one hook event.
    pub fn apply(&mut self, ev: &Value, now: i64) -> Outcome {
        self.sessions.retain(|s| now - s.updated_at < STALE_MS);
        let name = text(ev, "hook_event_name");
        if text(ev, "session_id").is_empty() {
            return Outcome::Ignore;
        }
        if name == "SessionEnd" {
            let before = self.sessions.len();
            self.sessions.retain(|s| s.id != text(ev, "session_id"));
            return if self.sessions.len() != before { Outcome::Update } else { Outcome::Ignore };
        }
        let cwd = text(ev, "cwd").to_string();
        let tool = text(ev, "tool_name").to_string();
        let empty = json!({});
        let input = ev.get("tool_input").unwrap_or(&empty);
        match name {
            "UserPromptSubmit" => {
                let i = self.session(ev, now);
                let s = &mut self.sessions[i];
                let (id, project) = (s.id.clone(), s.project.clone());
                *s = ClaudeSession {
                    id,
                    project,
                    phase: ClaudePhase::Working,
                    step: ClaudeStep::Think,
                    did_read: false,
                    did_edit: false,
                    did_run: false,
                    action: "Thinking".into(),
                    prompt: clip(text(ev, "prompt"), 200),
                    started_at: now,
                    updated_at: now,
                    edit: None,
                    run: None,
                    message: None,
                    permission: None,
                };
                Outcome::Update
            }
            "PreToolUse" => {
                let i = self.session(ev, now);
                let s = &mut self.sessions[i];
                s.phase = ClaudePhase::Working;
                s.permission = None;
                s.action = action_of(&tool, input);
                s.step = step_of(&tool);
                match s.step {
                    ClaudeStep::Edit => s.edit = planned_edit(input, &cwd).or(s.edit.take()),
                    ClaudeStep::Run => {
                        s.run = Some(ClaudeRun { command: clip(&plain(text(input, "command")), 200), output: vec![], ok: None })
                    }
                    _ => {}
                }
                Outcome::Update
            }
            "PostToolUse" | "PostToolUseFailure" => {
                let failed = name == "PostToolUseFailure";
                let i = self.session(ev, now);
                let s = &mut self.sessions[i];
                s.permission = None;
                if s.phase == ClaudePhase::Waiting {
                    s.phase = ClaudePhase::Working;
                }
                let resp = ev.get("tool_response").unwrap_or(&empty);
                match step_of(&tool) {
                    ClaudeStep::Read => s.did_read = true,
                    ClaudeStep::Edit if !failed => {
                        s.did_edit = true;
                        if let Some(e) = s.edit.as_mut() {
                            if let Some(lines) = patched_edit(resp).filter(|l| !l.is_empty()) {
                                e.lines = lines;
                            }
                        }
                    }
                    ClaudeStep::Run => {
                        s.did_run = true;
                        let out = format!("{}\n{}\n{}", text(resp, "stdout"), text(resp, "stderr"), text(ev, "error"));
                        if let Some(r) = s.run.as_mut() {
                            r.output = tail(&out, 5);
                            r.ok = Some(!failed);
                        }
                    }
                    _ => {}
                }
                Outcome::Update
            }
            "PermissionRequest" => {
                self.next_permission = self.next_permission.wrapping_add(1).max(1);
                let id = self.next_permission;
                let i = self.session(ev, now);
                let s = &mut self.sessions[i];
                s.phase = ClaudePhase::Waiting;
                // Questions and plans need a real answer, not a yes or no.
                if matches!(tool.as_str(), "AskUserQuestion" | "ExitPlanMode") {
                    s.action = if tool == "ExitPlanMode" { "Has a plan for you".into() } else { "Has a question for you".into() };
                    return Outcome::Update;
                }
                let suggestions = ev.get("permission_suggestions").cloned().unwrap_or(Value::Null);
                let (title, detail) = permission_text(&tool, input, &cwd);
                s.action = "Waiting for you".into();
                s.permission = Some(ClaudePermission { id, title, detail, always: rule_label(&suggestions) });
                Outcome::Ask { permission: id, suggestions }
            }
            "Stop" | "StopFailure" => {
                let failed = name == "StopFailure";
                let i = self.session(ev, now);
                let s = &mut self.sessions[i];
                s.permission = None;
                s.phase = if failed { ClaudePhase::Failed } else { ClaudePhase::Done };
                s.action = if failed { "Stopped".into() } else { "Done".into() };
                let msg = text(ev, "last_assistant_message");
                let msg = if msg.is_empty() { text(ev, "error") } else { msg };
                s.message = (!msg.is_empty()).then(|| clip(&msg.replace(['*', '`', '#'], ""), 600));
                Outcome::Finished { failed }
            }
            _ => Outcome::Ignore,
        }
    }

    /// The prompt was answered (here or in the terminal) or gave up waiting.
    pub fn resolved(&mut self, permission: u32) -> bool {
        for s in &mut self.sessions {
            if s.permission.as_ref().is_some_and(|p| p.id == permission) {
                s.permission = None;
                s.phase = ClaudePhase::Working;
                s.action = "Working".into();
                return true;
            }
        }
        false
    }

    pub fn pending(&self, permission: u32) -> bool {
        self.sessions.iter().any(|s| s.permission.as_ref().is_some_and(|p| p.id == permission))
    }

    pub fn forget(&mut self, id: &str) {
        self.sessions.retain(|s| s.id != id);
    }
}

/// The reply that answers a `PermissionRequest` hook.
pub fn permission_reply(choice: PermissionChoice, suggestions: &Value) -> Value {
    let decision = match choice {
        PermissionChoice::Deny => json!({ "behavior": "deny", "message": "Denied from Ash." }),
        PermissionChoice::Allow => json!({ "behavior": "allow" }),
        PermissionChoice::Always => json!({ "behavior": "allow", "updatedPermissions": rule_suggestions(suggestions) }),
    };
    json!({ "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision } })
}

// ───────────── connecting: hooks in ~/.claude/settings.json ─────────────

pub const HOOK_PATH: &str = "/ash/claude-hook";
const EVENTS: &[&str] = &[
    "UserPromptSubmit",
    "PreToolUse",
    "PermissionRequest",
    "PostToolUse",
    "PostToolUseFailure",
    "Stop",
    "StopFailure",
    "SessionEnd",
];

/// The flag that makes `ash.exe` act as the messenger (see `relay`).
pub const HOOK_FLAG: &str = "--claude-hook";

fn is_ours(hook: &Value) -> bool {
    hook["args"][0] == HOOK_FLAG || text(hook, "url").contains(HOOK_PATH)
}

/// Forward slashes, so it also works where Claude Code uses a Unix-like shell.
fn hook_command(exe: &str) -> String {
    exe.replace('\\', "/")
}

/// Remove Ash's entries, leaving everyone else's exactly as they were.
pub fn remove_hooks(settings: &mut Value) {
    let Some(root) = settings.as_object_mut() else { return };
    let Some(hooks) = root.get_mut("hooks").and_then(Value::as_object_mut) else { return };
    let mut touched = false;
    hooks.retain(|_, groups| {
        let Some(list) = groups.as_array_mut() else { return true };
        let mut ours = false;
        list.retain_mut(|g| {
            let Some(inner) = g.get_mut("hooks").and_then(Value::as_array_mut) else { return true };
            let before = inner.len();
            inner.retain(|h| !is_ours(h));
            let removed = inner.len() != before;
            ours |= removed;
            !(removed && inner.is_empty())
        });
        touched |= ours;
        !(ours && list.is_empty())
    });
    if touched && hooks.is_empty() {
        root.remove("hooks");
    }
}

/// Add Ash's hooks (replacing older ones of ours). Fails, changing nothing,
/// when the file has a shape Ash doesn't understand.
pub fn add_hooks(settings: &mut Value, exe: &str) -> Result<(), String> {
    let odd = || "Claude Code's settings.json has an unexpected layout, so Ash left it alone".to_string();
    if settings.is_null() {
        *settings = json!({});
    }
    let mut next = settings.clone();
    remove_hooks(&mut next);
    let root = next.as_object_mut().ok_or_else(odd)?;
    let hooks = root.entry("hooks").or_insert_with(|| json!({})).as_object_mut().ok_or_else(odd)?;
    for ev in EVENTS {
        let wait = if *ev == "PermissionRequest" { 600 } else { 5 };
        let entry = json!({ "hooks": [{
            "type": "command",
            "command": hook_command(exe),
            "args": [HOOK_FLAG],
            "timeout": wait,
        }]});
        hooks.entry(*ev).or_insert_with(|| json!([])).as_array_mut().ok_or_else(odd)?.push(entry);
    }
    *settings = next;
    Ok(())
}

/// Are Ash's hooks installed, for this copy of Ash?
pub fn has_hooks(settings: &Value, exe: &str) -> bool {
    let command = hook_command(exe);
    EVENTS.iter().all(|ev| {
        settings["hooks"][ev].as_array().is_some_and(|groups| {
            groups.iter().filter_map(|g| g["hooks"].as_array()).flatten().any(|h| is_ours(h) && h["command"] == command.as_str())
        })
    })
}

// ───────────── asking ─────────────

pub const ASK_SYSTEM: &str = "You are Ash, a small friendly companion living in a pill at the top of the user's Windows screen. \
Answer in plain text without markdown headings or tables, in at most a few short sentences unless asked for more. \
When asked to translate, rewrite, fix or summarise text, reply with only the result.";

/// One line of `claude --output-format stream-json`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AskLine {
    Text(String),
    Finished { error: Option<String> },
    Other,
}

pub fn parse_ask_line(line: &str) -> AskLine {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return AskLine::Other };
    match text(&v, "type") {
        "stream_event" if v["event"]["delta"]["type"] == "text_delta" => {
            AskLine::Text(text(&v["event"]["delta"], "text").to_string())
        }
        "result" => AskLine::Finished {
            error: (v["is_error"] == true).then(|| {
                let m = text(&v, "result");
                clip(if m.is_empty() { "Claude couldn't answer" } else { m }, 300)
            }),
        },
        _ => AskLine::Other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Shapes recorded from Claude Code 2.1.357.
    fn ev(name: &str, extra: Value) -> Value {
        let mut v = json!({ "session_id": "s1", "cwd": "C:\\code\\travel-app", "hook_event_name": name });
        v.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        v
    }

    #[test]
    fn follows_a_whole_turn() {
        let mut t = ClaudeTracker::default();
        assert_eq!(t.apply(&ev("UserPromptSubmit", json!({"prompt": "add a theme switch"})), 1000), Outcome::Update);
        t.apply(&ev("PreToolUse", json!({"tool_name": "Read", "tool_input": {"file_path": "C:\\code\\travel-app\\src\\Header.tsx"}})), 1100);
        assert_eq!(t.sessions()[0].action, "Reading Header.tsx");
        assert_eq!(t.sessions()[0].project, "travel-app");
        t.apply(&ev("PostToolUse", json!({"tool_name": "Read", "tool_input": {}, "tool_response": {"type": "text"}})), 1200);
        let edit = json!({"file_path": "C:\\code\\travel-app\\src\\Header.tsx", "old_string": "a", "new_string": "b\nc"});
        t.apply(&ev("PreToolUse", json!({"tool_name": "Edit", "tool_input": edit})), 1300);
        assert_eq!(t.sessions()[0].edit.as_ref().unwrap().path, "src/Header.tsx");
        assert_eq!(t.sessions()[0].edit.as_ref().unwrap().lines.len(), 3);
        t.apply(
            &ev("PostToolUse", json!({"tool_name": "Edit", "tool_input": edit, "tool_response": {"structuredPatch": [
                {"oldStart": 5, "oldLines": 3, "newStart": 5, "newLines": 4, "lines": [" x", " y", "-a", "+b", "+c", " z"]}]}})),
            1400,
        );
        let s = &t.sessions()[0];
        let got: Vec<_> = s.edit.as_ref().unwrap().lines.iter().map(|l| (l.kind.as_str(), l.no)).collect();
        assert_eq!(got, [(" ", 6), ("-", 7), ("+", 7), ("+", 8), (" ", 9)]);
        t.apply(&ev("PreToolUse", json!({"tool_name": "Bash", "tool_input": {"command": "npm test", "description": "Run tests"}})), 1500);
        assert_eq!(t.sessions()[0].run.as_ref().unwrap().ok, None);
        t.apply(&ev("PostToolUse", json!({"tool_name": "Bash", "tool_response": {"stdout": "\u{1b}[32mPASS\u{1b}[0m a\n\n48 passed", "stderr": ""}})), 1600);
        let s = &t.sessions()[0];
        assert_eq!(s.run.as_ref().unwrap().output, ["PASS a", "48 passed"]);
        assert!(s.did_read && s.did_edit && s.did_run);
        assert_eq!(t.apply(&ev("Stop", json!({"last_assistant_message": "**Done.**"})), 1700), Outcome::Finished { failed: false });
        assert_eq!(t.sessions()[0].message.as_deref(), Some("Done."));
        assert_eq!(t.sessions()[0].started_at, 1000);
        t.apply(&ev("SessionEnd", json!({})), 1800);
        assert!(t.sessions().is_empty());
    }

    #[test]
    fn permissions() {
        let mut t = ClaudeTracker::default();
        let sug = json!([
            {"type": "setMode", "mode": "acceptEdits", "destination": "session"},
            {"type": "addRules", "rules": [{"toolName": "Bash", "ruleContent": "npm install *"}], "behavior": "allow", "destination": "localSettings"}
        ]);
        let out = t.apply(&ev("PermissionRequest", json!({"tool_name": "Bash", "tool_input": {"command": "npm install stripe"}, "permission_suggestions": sug})), 1);
        let Outcome::Ask { permission, suggestions } = out else { panic!("{out:?}") };
        let p = t.sessions()[0].permission.clone().unwrap();
        assert_eq!((p.detail.as_str(), p.always.as_deref()), ("npm install stripe", Some("npm install *")));
        // "Always" applies only the rule, never the wider mode change.
        let r = permission_reply(PermissionChoice::Always, &suggestions);
        let up = r["hookSpecificOutput"]["decision"]["updatedPermissions"].as_array().unwrap();
        assert_eq!((up.len(), up[0]["type"].as_str()), (1, Some("addRules")));
        assert_eq!(permission_reply(PermissionChoice::Deny, &suggestions)["hookSpecificOutput"]["decision"]["behavior"], "deny");
        assert!(t.pending(permission));
        // Answered in the terminal instead: the tool simply runs.
        t.apply(&ev("PostToolUse", json!({"tool_name": "Bash", "tool_response": {}})), 2);
        assert!(!t.pending(permission));
        // No rule offered → no "Always allow".
        t.apply(&ev("PermissionRequest", json!({"tool_name": "Bash", "tool_input": {}, "permission_suggestions": [{"type": "setMode", "mode": "acceptEdits"}]})), 3);
        assert_eq!(t.sessions()[0].permission.as_ref().unwrap().always, None);
        // Questions are left to the terminal.
        assert_eq!(t.apply(&ev("PermissionRequest", json!({"tool_name": "AskUserQuestion", "tool_input": {}})), 4), Outcome::Update);
    }

    const EXE: &str = "C:\\Users\\Zain S\\Ash\\ash.exe";

    #[test]
    fn hooks_are_added_and_removed_cleanly() {
        let original = json!({
            "model": "opus",
            "hooks": { "Stop": [{"hooks": [{"type": "command", "command": "beep"}]}], "PreToolUse": [{"matcher": "Bash", "hooks": []}] }
        });
        let mut s = original.clone();
        add_hooks(&mut s, EXE).unwrap();
        assert!(has_hooks(&s, EXE) && !has_hooks(&s, "C:\\other\\ash.exe"));
        assert_eq!(s["hooks"]["Stop"][1]["hooks"][0]["command"], "C:/Users/Zain S/Ash/ash.exe");
        assert_eq!(s["hooks"]["Stop"].as_array().unwrap().len(), 2);
        let once = s.clone();
        add_hooks(&mut s, EXE).unwrap();
        assert_eq!(s, once, "connecting twice changes nothing");
        remove_hooks(&mut s);
        assert_eq!(s, original);
        let mut fresh = Value::Null;
        add_hooks(&mut fresh, EXE).unwrap();
        remove_hooks(&mut fresh);
        assert_eq!(fresh, json!({}));
        let mut odd = json!({"hooks": []});
        assert!(add_hooks(&mut odd, EXE).is_err());
        assert_eq!(odd, json!({"hooks": []}));
    }

    #[test]
    fn ask_stream() {
        let l = r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"4"}}}"#;
        assert_eq!(parse_ask_line(l), AskLine::Text("4".into()));
        assert_eq!(parse_ask_line(r#"{"type":"result","is_error":false,"result":"4"}"#), AskLine::Finished { error: None });
        assert_eq!(parse_ask_line(r#"{"type":"result","is_error":true,"result":"Not logged in"}"#), AskLine::Finished { error: Some("Not logged in".into()) });
        assert_eq!(parse_ask_line("garbage"), AskLine::Other);
    }
}
