//! Claude Code, live. Claude Code's own *hooks* start `ash.exe --claude-hook`,
//! which hands each event to this service over 127.0.0.1 with a private token
//! (see `ash_core::relay`); Ash shows the progress and can answer permission
//! prompts. "Ask" runs your installed `claude` command, so it uses
//! your own Claude login and Ash never sees a key.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::claude::{
    self as cc, parse_ask_line, permission_reply, AskLine, ClaudeState, ClaudeTracker, Outcome, PermissionChoice,
};
use ash_core::mood::Pulse;
use ash_core::{relay, time};
use ash_core::types::{AskChunk, Banner, BannerAction, BannerKind, BannerPriority};
use parking_lot::Mutex;
use serde_json::Value;

use crate::ctx::{self, AppCtx};
use crate::{events, services};

/// Give up holding a prompt just before Claude Code's own 600 s hook limit.
const HOLD: Duration = Duration::from_secs(590);
const MAX_BODY: u64 = 8 * 1024 * 1024;

#[derive(Default)]
pub struct ClaudeService {
    tracker: Mutex<ClaudeTracker>,
    waiting: Mutex<HashMap<u32, Sender<PermissionChoice>>>,
    connected: Mutex<bool>,
    ask: Mutex<Option<(u32, Child)>>,
}

// ───────────── settings.json ─────────────

fn home() -> PathBuf {
    std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default()
}

fn settings_path() -> PathBuf {
    std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).unwrap_or_else(|| home().join(".claude")).join("settings.json")
}

fn read_settings() -> Result<Value, String> {
    match std::fs::read_to_string(settings_path()) {
        Ok(t) if t.trim().is_empty() => Ok(Value::Null),
        Ok(t) => serde_json::from_str(t.trim_start_matches('\u{feff}'))
            .map_err(|_| "Claude Code's settings.json isn't valid JSON, so Ash left it alone".to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Value::Null),
        Err(e) => Err(format!("Couldn't read Claude Code's settings: {e}")),
    }
}

/// Keeps one backup (`settings.json.before-ash`), writes beside and swaps in.
fn write_settings(v: &Value) -> Result<(), String> {
    let path = settings_path();
    let err = |e: std::io::Error| format!("Couldn't write Claude Code's settings: {e}");
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(err)?;
    }
    let backup = path.with_file_name("settings.json.before-ash");
    if path.exists() && !backup.exists() {
        std::fs::copy(&path, &backup).map_err(err)?;
    }
    let tmp = path.with_file_name("settings.json.ash-tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(v).unwrap_or_default() + "\n").map_err(err)?;
    std::fs::rename(&tmp, &path).map_err(err)
}

fn this_exe() -> String {
    std::env::current_exe().map(|p| p.to_string_lossy().trim_start_matches(r"\\?\").to_string()).unwrap_or_default()
}

fn push(ctx: &AppCtx) {
    let state = state(ctx);
    ctx.live.lock().claude = state.clone();
    events::emit(&ctx.app, events::CLAUDE, state);
}

pub fn state(ctx: &AppCtx) -> ClaudeState {
    ClaudeState { connected: *ctx.claude.connected.lock(), sessions: ctx.claude.tracker.lock().sessions() }
}

pub fn connect(ctx: &AppCtx) -> Result<ClaudeState, String> {
    let mut s = read_settings()?;
    cc::add_hooks(&mut s, &this_exe())?;
    write_settings(&s)?;
    *ctx.claude.connected.lock() = true;
    log::info!("Claude Code connected");
    push(ctx);
    Ok(state(ctx))
}

pub fn disconnect(ctx: &AppCtx) -> Result<ClaudeState, String> {
    let mut s = read_settings()?;
    cc::remove_hooks(&mut s);
    write_settings(&s)?;
    *ctx.claude.connected.lock() = false;
    push(ctx);
    Ok(state(ctx))
}

// ───────────── the local listener ─────────────

pub fn start(ctx: Arc<AppCtx>) {
    let cfg = ctx.settings.read().claude.clone();
    *ctx.claude.connected.lock() = read_settings().is_ok_and(|s| cc::has_hooks(&s, &this_exe()));
    push(&ctx);
    if !cfg.enabled {
        return;
    }
    ctx::spawn("claude", move || {
        // Last run's link: if the port is taken now, events must not go to whoever has it.
        let _ = std::fs::remove_file(ctx.paths.root.join(relay::LINK_FILE));
        let server = match tiny_http::Server::http(("127.0.0.1", cfg.port)) {
            Ok(s) => s,
            Err(e) => {
                log::warn!("Claude link: cannot listen on 127.0.0.1:{}: {e}", cfg.port);
                return;
            }
        };
        // A fresh token each start; only the messenger reads it.
        let token = crate::win::random_token();
        if let Err(e) = relay::write_link(&ctx.paths.root, cfg.port, &token) {
            log::warn!("Claude link: {e}");
        }
        log::info!("Claude link listening on 127.0.0.1:{}", cfg.port);
        for mut req in server.incoming_requests() {
            let header = |n: &str| {
                req.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(n)).map(|h| h.value.as_str().to_string())
            };
            let ok = *req.method() == tiny_http::Method::Post
                && req.url() == cc::HOOK_PATH
                && header("origin").is_none()
                && header("x-ash-token").as_deref() == Some(token.as_str());
            if !ok {
                let _ = req.respond(tiny_http::Response::empty(403));
                continue;
            }
            let mut body = Vec::new();
            let _ = req.as_reader().take(MAX_BODY).read_to_end(&mut body);
            let event: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            on_event(&ctx, event, req);
        }
    });
}

fn reply(req: tiny_http::Request, v: Value) {
    let json = tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]).expect("static header");
    let _ = req.respond(tiny_http::Response::from_string(v.to_string()).with_header(json));
}

fn on_event(ctx: &Arc<AppCtx>, event: Value, req: tiny_http::Request) {
    let cfg = ctx.settings.read().claude.clone();
    let outcome = ctx.claude.tracker.lock().apply(&event, time::now_ms());
    match outcome {
        Outcome::Ignore => reply(req, serde_json::json!({})),
        Outcome::Update => {
            reply(req, serde_json::json!({}));
            push(ctx);
        }
        Outcome::Finished { failed } => {
            reply(req, serde_json::json!({}));
            push(ctx);
            finished(ctx, failed, cfg.done_banner);
        }
        Outcome::Ask { permission, suggestions } => {
            if !cfg.permissions || !ctx.overlay.is_visible() {
                // Not showing it: the terminal asks as usual.
                reply(req, serde_json::json!({}));
                push(ctx);
                return;
            }
            let (tx, rx) = mpsc::channel();
            ctx.claude.waiting.lock().insert(permission, tx);
            push(ctx);
            let ctx = ctx.clone();
            ctx::spawn("claude-ask", move || {
                let until = Instant::now() + HOLD;
                let choice = loop {
                    match rx.recv_timeout(Duration::from_millis(400)) {
                        Ok(c) => break Some(c),
                        // Answered in the terminal, or nobody answered at all.
                        Err(RecvTimeoutError::Timeout)
                            if ctx.claude.tracker.lock().pending(permission) && Instant::now() < until => {}
                        Err(_) => break None,
                    }
                };
                ctx.claude.waiting.lock().remove(&permission);
                reply(req, choice.map(|c| permission_reply(c, &suggestions)).unwrap_or_else(|| serde_json::json!({})));
                if ctx.claude.tracker.lock().resolved(permission) {
                    push(&ctx);
                }
            });
        }
    }
}

fn finished(ctx: &AppCtx, failed: bool, banner: bool) {
    if !failed {
        ctx.mood.pulse(Pulse::Happy);
    }
    let Some(s) = ctx.claude.tracker.lock().sessions().into_iter().next() else { return };
    // Quick answers don't need a fanfare.
    if !banner || s.updated_at - s.started_at < 8_000 {
        return;
    }
    let title = if failed { format!("{} stopped", s.project) } else { format!("{} · done", s.project) };
    services::banner(
        ctx,
        Banner::new(BannerKind::Claude, format!("claude:{}", s.id), title)
            .body(s.message.or_else(|| (!s.prompt.is_empty()).then_some(s.prompt)))
            .accent(Some("#D97757".into()))
            .priority(BannerPriority::High)
            .duration(7000)
            .action(BannerAction::new("claude", "View", true))
            .click("claude"),
    );
}

pub fn decide(ctx: &AppCtx, permission: u32, choice: PermissionChoice) -> bool {
    ctx.claude.waiting.lock().remove(&permission).is_some_and(|tx| tx.send(choice).is_ok())
}

pub fn forget(ctx: &AppCtx, id: &str) {
    ctx.claude.tracker.lock().forget(id);
    push(ctx);
}

// ───────────── Ask ─────────────

/// The installed `claude` command: the native build, or npm's shim.
fn find_claude() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    dirs.push(home().join(".local").join("bin"));
    if let Some(a) = std::env::var_os("APPDATA") {
        dirs.push(PathBuf::from(a).join("npm"));
    }
    dirs.iter().flat_map(|d| [d.join("claude.exe"), d.join("claude.cmd")]).find(|p| p.is_file())
}

fn chunk(ctx: &AppCtx, id: u32, text: String, done: bool, error: Option<String>) {
    events::emit_overlay(&ctx.app, events::ASK, AskChunk { id, text, done, error, need: None });
}

pub fn ask(ctx: &Arc<AppCtx>, id: u32, prompt: String) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    stop_ask(ctx);
    let exe = find_claude().ok_or("Claude Code isn't installed on this PC yet (claude.com/claude-code)")?;
    let model = ctx.settings.read().claude.ask_model.clone();
    let mut child = Command::new(exe)
        .args(["-p", "--model", &model, "--tools", "", "--setting-sources", "", "--strict-mcp-config"])
        .args(["--no-session-persistence", "--output-format", "stream-json", "--verbose", "--include-partial-messages"])
        .args(["--system-prompt", cc::ASK_SYSTEM])
        .current_dir(&ctx.paths.root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Couldn't start Claude: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(prompt.as_bytes());
    }
    let out = child.stdout.take().ok_or("Couldn't read Claude's answer")?;
    *ctx.claude.ask.lock() = Some((id, child));
    let ctx = ctx.clone();
    ctx::spawn("ask", move || {
        let mut ended = false;
        for line in BufReader::new(out).lines().map_while(Result::ok) {
            match parse_ask_line(&line) {
                AskLine::Text(t) => chunk(&ctx, id, t, false, None),
                AskLine::Finished { error } => {
                    ended = true;
                    chunk(&ctx, id, String::new(), true, error);
                    break;
                }
                AskLine::Other => {}
            }
        }
        // Still ours (not stopped or replaced)? Then clean up, and say so if it died early.
        let mut slot = ctx.claude.ask.lock();
        if slot.as_ref().is_some_and(|(i, _)| *i == id) {
            if let Some((_, mut c)) = slot.take() {
                drop(slot);
                let _ = c.wait();
                if !ended {
                    chunk(&ctx, id, String::new(), true, Some("Claude stopped before answering. Run `claude` once in a terminal to check you're signed in.".into()));
                }
            }
        }
    });
    Ok(())
}

pub fn stop_ask(ctx: &AppCtx) {
    if let Some((_, mut c)) = ctx.claude.ask.lock().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}
