//! The local hook for Ashley: a tiny WebSocket server on 127.0.0.1.
//!
//! ```text
//! ws://127.0.0.1:47653   →   {"state": "listening" | "thinking" | "working" | "done" | "idle"}
//! ```
//! Bound to loopback only; connections carrying a browser `Origin` header are
//! refused so web pages can't drive it. See `ash_core::ashley` for the protocol.

use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use ash_core::ashley::{origin_allowed, parse_message, reply_err, reply_ok};
use tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tungstenite::http::StatusCode;
use tungstenite::Message;

use crate::ctx::{self, AppCtx};
use crate::services::mood::MoodCmd;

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

#[allow(clippy::result_large_err)] // the error type is dictated by tungstenite's callback
fn serve(ctx: &AppCtx, stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(600)));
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
    loop {
        match ws.read() {
            Ok(Message::Text(text)) => {
                let reply = match parse_message(text.as_str()) {
                    Ok(state) => {
                        ctx.mood.send(MoodCmd::Ashley(state));
                        reply_ok()
                    }
                    Err(e) => reply_err(&e),
                };
                if ws.send(Message::text(reply)).is_err() {
                    return;
                }
            }
            Ok(Message::Close(_)) | Err(_) => return,
            Ok(_) => {}
        }
    }
}
