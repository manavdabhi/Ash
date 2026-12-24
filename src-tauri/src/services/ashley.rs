//! The local hook for Ashley: a tiny WebSocket server on 127.0.0.1.
//!
//! ```text
//! ws://127.0.0.1:47653   →   {"state": "listening" | "thinking" | "working" | "done" | "idle"}
//!                            {"confirm": {"id", "title", "text", "app"?, "timeout_ms"?}}
//!                            {"done": {"id"?, "ok", "text"?}}   {"notify": {"title", "text"?}}
//!                            {"get": "messages"}
//! ```
//! Bound to loopback only; connections carrying a browser `Origin` header are
//! refused so web pages can't drive it. See `ash_core::ashley` for the protocol.
//!
//! A `confirm` shows "Sending … to …" with Cancel / Send now and a countdown.
//! The answer goes back on the same connection as
//! `{"confirm_result": {"id", "decision": "send" | "cancel" | "unseen"}}`.

use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

use ash_core::ashley::{
    confirm_result, origin_allowed, parse, reply_err, reply_ok, reply_with, ConfirmRequest, Decision, DoneReport,
    Incoming,
};
use ash_core::mood::{AshleyState, Pulse};
use ash_core::types::{Banner, BannerAction, BannerKind, BannerPriority};
use parking_lot::Mutex;
use tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tungstenite::http::StatusCode;
use tungstenite::Message;

use crate::ctx::{self, AppCtx};
use crate::services::mood::MoodCmd;
use crate::services::{self, notifications};

/// If you neither answer nor see a confirm (it's stuck behind something),
/// tell Ashley "unseen" after this long past its countdown.
const CONFIRM_GRACE: Duration = Duration::from_secs(45);

struct Pending {
    conn: u64,
    deadline: Instant,
}

static NEXT_CONN: AtomicU64 = AtomicU64::new(1);
/// Outgoing frames per open connection.
static CONNS: LazyLock<Mutex<HashMap<u64, Sender<String>>>> = LazyLock::new(Default::default);
/// Confirms waiting for a decision, by id.
static CONFIRMS: LazyLock<Mutex<HashMap<String, Pending>>> = LazyLock::new(Default::default);

pub fn start(ctx: Arc<AppCtx>) {
    let settings = ctx.settings.read().ashley.clone();
    if !settings.enabled {
        log::info!("Ashley hook disabled");
        return;
    }
    ctx::spawn("ashley", move || {
        let listener = match TcpListener::bind((Ipv4Addr::LOCALHOST, settings.port)) {
            Ok(l) => l,
            Err(e) => {
                log::warn!("Ashley hook: cannot listen on 127.0.0.1:{}: {e}", settings.port);
                return;
            }
        };
        log::info!("Ashley hook listening on ws://127.0.0.1:{}", settings.port);
        for stream in listener.incoming().flatten() {
            let ctx = ctx.clone();
            ctx::spawn("ashley-conn", move || serve(&ctx, stream));
        }
    });
}

/// You decided (or the countdown ran out): tell Ashley and update the banner.
pub fn decide(ctx: &AppCtx, id: &str, decision: Decision) {
    let Some(p) = CONFIRMS.lock().remove(id) else { return };
    if let Some(tx) = CONNS.lock().get(&p.conn) {
        let _ = tx.send(confirm_result(id, decision));
    }
    log::info!("Ashley confirm {id}: {decision:?}");
    let key = format!("ashley:{id}");
    let follow = match decision {
        Decision::Send => Some(Banner::new(BannerKind::Ashley, key, "Sending…").duration(2500)),
        Decision::Cancel => Some(Banner::new(BannerKind::Ashley, key, "Cancelled").subtitle("Nothing was sent").duration(1800)),
        Decision::Unseen => None,
    };
    if let Some(b) = follow {
        services::banner(ctx, b);
    }
}

fn confirm_banner(c: &ConfirmRequest) -> Banner {
    let title = if c.title.is_empty() { "Send this?".to_string() } else { format!("To {}", c.title) };
    let mut b = Banner::new(BannerKind::AshleyConfirm, format!("ashley:{}", c.id), title)
        .body((!c.text.is_empty()).then(|| c.text.clone()))
        .priority(BannerPriority::High)
        .duration(c.timeout_ms)
        .action(BannerAction::new("cancel", "Cancel", false))
        .action(BannerAction::new("send", "Send now", true));
    if let Some(app) = &c.app {
        b = b.badge(app.clone(), 0);
    }
    b
}

fn done_banner(d: &DoneReport) -> Banner {
    let key = d.id.as_ref().map(|id| format!("ashley:{id}")).unwrap_or_else(|| "ashley".into());
    let (title, default_sub) = if d.ok { ("Sent ✓", "Done") } else { ("Couldn't send", "Ashley will tell you more") };
    Banner::new(BannerKind::Ashley, key, title).subtitle(d.text.clone().unwrap_or_else(|| default_sub.into())).duration(3200)
}

fn handle(ctx: &AppCtx, conn: u64, text: &str) -> String {
    match parse(text) {
        Ok(Incoming::State(state)) => {
            ctx.mood.send(MoodCmd::Ashley(state));
            reply_ok()
        }
        Ok(Incoming::Confirm(c)) => {
            if !ctx.overlay.is_visible() {
                // Hidden behind a fullscreen app: Ashley should ask out loud instead.
                return reply_with("confirm_result", serde_json::json!({ "id": c.id, "decision": Decision::Unseen }));
            }
            let deadline = Instant::now() + Duration::from_millis(c.timeout_ms as u64) + CONFIRM_GRACE;
            CONFIRMS.lock().insert(c.id.clone(), Pending { conn, deadline });
            services::banner(ctx, confirm_banner(&c));
            reply_ok()
        }
        Ok(Incoming::Done(d)) => {
            if let Some(id) = &d.id {
                CONFIRMS.lock().remove(id);
            }
            if d.ok {
                ctx.mood.pulse(Pulse::Happy);
            }
            ctx.mood.send(MoodCmd::Ashley(AshleyState::Done));
            services::banner(ctx, done_banner(&d));
            reply_ok()
        }
        Ok(Incoming::Notify(n)) => {
            let mut b = Banner::new(BannerKind::Ashley, "ashley:notify", n.title).duration(4500);
            b.subtitle = n.text;
            services::banner(ctx, b);
            reply_ok()
        }
        Ok(Incoming::GetMessages) => match notifications::for_ashley(ctx) {
            Ok(v) => reply_with("messages", v),
            Err(e) => reply_err(&e),
        },
        Err(e) => reply_err(&e),
    }
}

fn has_pending(conn: u64) -> bool {
    CONFIRMS.lock().values().any(|p| p.conn == conn)
}

/// Confirms nobody answered in time count as unseen.
fn expire(ctx: &AppCtx, conn: u64) {
    let now = Instant::now();
    let late: Vec<String> =
        CONFIRMS.lock().iter().filter(|(_, p)| p.conn == conn && p.deadline <= now).map(|(id, _)| id.clone()).collect();
    for id in late {
        decide(ctx, &id, Decision::Unseen);
    }
}

#[allow(clippy::result_large_err)] // the error type is dictated by tungstenite's callback
fn serve(ctx: &AppCtx, stream: TcpStream) {
    let check = |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
        let origin = req.headers().get("origin").and_then(|v| v.to_str().ok());
        if origin_allowed(origin) {
            Ok(resp)
        } else {
            log::warn!("Ashley hook: refused a browser connection from {origin:?}");
            let mut err = ErrorResponse::new(Some("browser connections are not allowed".into()));
            *err.status_mut() = StatusCode::FORBIDDEN;
            Err(err)
        }
    };
    let Ok(mut ws) = tungstenite::accept_hdr(stream, check) else { return };
    let conn = NEXT_CONN.fetch_add(1, Ordering::Relaxed);
    let (tx, rx): (Sender<String>, Receiver<String>) = mpsc::channel();
    CONNS.lock().insert(conn, tx);

    // Quiet connections block in read() (no wake-ups). Only while a confirm
    // is waiting do reads time out briefly, so the answer can be written.
    let mut polling = false;
    loop {
        let want_poll = has_pending(conn);
        if want_poll != polling {
            let _ = ws.get_ref().set_read_timeout(want_poll.then_some(Duration::from_millis(200)));
            polling = want_poll;
        }
        while let Ok(frame) = rx.try_recv() {
            if ws.send(Message::text(frame)).is_err() {
                break;
            }
        }
        match ws.read() {
            Ok(Message::Text(text)) => {
                let reply = handle(ctx, conn, text.as_str());
                if ws.send(Message::text(reply)).is_err() {
                    break;
                }
            }
            Ok(Message::Close(_)) => break,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                expire(ctx, conn);
            }
            Err(_) => break,
        }
    }
    CONNS.lock().remove(&conn);
    CONFIRMS.lock().retain(|_, p| p.conn != conn);
}
