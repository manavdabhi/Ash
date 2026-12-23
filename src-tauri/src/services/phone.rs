//! "To your phone": offers chosen shelf items on your own Wi-Fi. The phone
//! scans a QR code and downloads straight from this PC; nothing goes through
//! the internet. The address holds a random token and closes after an hour.

use std::io::Read;
use std::net::UdpSocket;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::types::{PhoneShare, ShelfItem};
use ash_core::{qr, time};
use parking_lot::Mutex;

use crate::ctx::{self, AppCtx};
use crate::{events, services};

const LIFETIME: Duration = Duration::from_secs(3600);

#[derive(Default)]
pub struct PhoneService {
    state: Mutex<PhoneShare>,
    /// Bumped to end the running share.
    run: AtomicU64,
}

/// This PC's address on the local network (no packet is sent).
fn lan_ip() -> Option<std::net::IpAddr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    let ip = s.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then_some(ip)
}

fn push(ctx: &AppCtx) {
    let st = ctx.phone.state.lock().clone();
    events::emit_overlay(&ctx.app, events::PHONE, st);
}

pub fn stop(ctx: &AppCtx) {
    ctx.phone.run.fetch_add(1, Ordering::SeqCst);
    *ctx.phone.state.lock() = PhoneShare::default();
    push(ctx);
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn page(items: &[ShelfItem]) -> String {
    let rows: String = items
        .iter()
        .enumerate()
        .map(|(i, it)| match (&it.path, &it.text) {
            (Some(_), _) => format!("<a href=\"f/{i}\" download><b>{}</b><span>Download</span></a>", escape(&it.name)),
            (None, Some(t)) => format!("<p>{}</p>", escape(t)),
            _ => String::new(),
        })
        .collect();
    format!(
        "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><title>From Ash</title><style>\
         body{{margin:0;padding:32px 20px;background:#0a0a0f;color:#f4f2ff;font:17px system-ui}}h1{{font-size:22px}}\
         a,p{{display:flex;justify-content:space-between;gap:16px;padding:18px;margin:0 0 12px;border-radius:18px;background:#1a1826;color:inherit;text-decoration:none;word-break:break-word;white-space:pre-wrap}}\
         span{{color:#a78bfa;flex:none}}</style><h1>From your PC</h1>{rows}"
    )
}

pub fn share(ctx: &Arc<AppCtx>, ids: Vec<i64>) -> Result<PhoneShare, String> {
    let items: Vec<ShelfItem> = services::shelf::list(ctx)
        .into_iter()
        .filter(|i| ids.is_empty() || ids.contains(&i.id))
        .filter(|i| i.path.as_ref().is_none_or(|p| std::path::Path::new(p).is_file()))
        .collect();
    if items.is_empty() {
        return Err("Nothing here can be sent (folders can't)".into());
    }
    let ip = lan_ip().ok_or("This PC isn't on a network")?;
    let server = tiny_http::Server::http((ip, 0)).map_err(|e| format!("Couldn't open the share: {e}"))?;
    let port = server.server_addr().to_ip().map(|a| a.port()).ok_or("Couldn't open the share")?;
    let token = &crate::win::random_token()[..20];
    let url = format!("http://{ip}:{port}/{token}/");
    let (qr_path, qr_size) = qr::svg_path(&url).ok_or("Couldn't draw the code")?;
    let run = ctx.phone.run.fetch_add(1, Ordering::SeqCst) + 1;
    let st = PhoneShare {
        active: true,
        url,
        qr_path,
        qr_size,
        names: items.iter().map(|i| i.name.clone()).collect(),
        opened: false,
        downloads: 0,
        expires_at: time::now_ms() + LIFETIME.as_millis() as i64,
    };
    *ctx.phone.state.lock() = st.clone();
    push(ctx);

    let prefix = format!("/{token}/");
    let c = ctx.clone();
    ctx::spawn("phone", move || {
        let until = Instant::now() + LIFETIME;
        let live = || c.phone.run.load(Ordering::SeqCst) == run && Instant::now() < until;
        let items = Arc::new(items);
        while live() {
            let Ok(Some(req)) = server.recv_timeout(Duration::from_millis(500)) else { continue };
            let Some(rest) = req.url().strip_prefix(&prefix).map(str::to_string) else {
                let _ = req.respond(tiny_http::Response::empty(404));
                continue;
            };
            let (c, items) = (c.clone(), items.clone());
            ctx::spawn("phone-req", move || serve(&c, run, &items, &rest, req));
        }
        if c.phone.run.load(Ordering::SeqCst) == run {
            stop(&c);
        }
    });
    Ok(st)
}

/// Counts a download once the last byte has been read out.
struct Counted<'a> {
    file: std::fs::File,
    left: u64,
    ctx: &'a AppCtx,
    run: u64,
}

impl Read for Counted<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = self.file.read(buf)?;
        if self.left > 0 {
            self.left = self.left.saturating_sub(n as u64);
            if self.left == 0 && self.ctx.phone.run.load(Ordering::SeqCst) == self.run {
                self.ctx.phone.state.lock().downloads += 1;
                push(self.ctx);
            }
        }
        Ok(n)
    }
}

fn serve(ctx: &AppCtx, run: u64, items: &[ShelfItem], rest: &str, req: tiny_http::Request) {
    let head = |k: &str, v: &str| tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes());
    if rest.is_empty() {
        if ctx.phone.run.load(Ordering::SeqCst) == run && !std::mem::replace(&mut ctx.phone.state.lock().opened, true) {
            push(ctx);
        }
        let mut res = tiny_http::Response::from_string(page(items));
        if let Ok(h) = head("Content-Type", "text/html; charset=utf-8") {
            res = res.with_header(h);
        }
        let _ = req.respond(res);
        return;
    }
    let item = rest.strip_prefix("f/").and_then(|n| n.parse::<usize>().ok()).and_then(|i| items.get(i));
    let file = item.and_then(|i| Some((i, std::fs::File::open(i.path.as_ref()?).ok()?)));
    let Some((item, file)) = file else {
        let _ = req.respond(tiny_http::Response::empty(404));
        return;
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let name: String = item.name.bytes().map(|b| if b.is_ascii_alphanumeric() || b".-_".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    let headers = [head("Content-Disposition", &format!("attachment; filename*=UTF-8''{name}")), head("Content-Type", "application/octet-stream")]
        .into_iter()
        .flatten()
        .collect();
    let body = Counted { file, left: len, ctx, run };
    let _ = req.respond(tiny_http::Response::new(tiny_http::StatusCode(200), headers, body, Some(len as usize), None));
}
