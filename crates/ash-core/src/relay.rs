//! The messenger between Claude Code and Ash.
//!
//! Claude Code runs `ash.exe --claude-hook` for each event. It passes the
//! event to the running Ash over 127.0.0.1 and prints Ash's answer. If Ash
//! isn't running it says nothing and succeeds, so Claude never notices.

use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;

use crate::claude::HOOK_PATH;

/// Written by the running Ash: port and private token.
pub const LINK_FILE: &str = "claude-link";

pub fn write_link(dir: &Path, port: u16, token: &str) -> std::io::Result<()> {
    std::fs::write(dir.join(LINK_FILE), format!("{port} {token}"))
}

pub fn read_link(dir: &Path) -> Option<(u16, String)> {
    let s = std::fs::read_to_string(dir.join(LINK_FILE)).ok()?;
    let (port, token) = s.trim().split_once(' ')?;
    (token.len() >= 32).then_some(())?;
    Some((port.parse().ok()?, token.to_string()))
}

/// Pass one event on. `None` when Ash isn't there or has nothing to say.
pub fn forward(dir: &Path, event: &[u8]) -> Option<String> {
    let (port, token) = read_link(dir)?;
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    // Loopback answers at once; Windows would otherwise retry a closed port for seconds.
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(150)).ok()?;
    let _ = s.set_nodelay(true);
    // Permission prompts wait for you.
    s.set_read_timeout(Some(Duration::from_secs(600))).ok()?;
    let head = format!(
        "POST {HOOK_PATH} HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Ash-Token: {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        event.len()
    );
    s.write_all(head.as_bytes()).ok()?;
    s.write_all(event).ok()?;
    let mut res = Vec::new();
    s.read_to_end(&mut res).ok()?;
    let res = String::from_utf8(res).ok()?;
    let (head, body) = res.split_once("\r\n\r\n")?;
    let ok = head.split(' ').nth(1) == Some("200");
    // Only an answer that says something is passed back.
    (ok && body.contains("hookSpecificOutput")).then(|| body.trim().to_string())
}

/// The whole job of `--claude-hook`.
pub fn run(dir: &Path) {
    let mut event = Vec::new();
    if std::io::stdin().lock().take(8 * 1024 * 1024).read_to_end(&mut event).is_ok() {
        if let Some(answer) = forward(dir, &event) {
            let _ = std::io::stdout().write_all(answer.as_bytes());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passes_events_and_answers() {
        let dir = std::env::temp_dir().join(format!("ash-relay-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(forward(&dir, b"{}"), None, "Ash never started");
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        write_link(&dir, port, &"t".repeat(32)).unwrap();
        let server = std::thread::spawn(move || {
            for reply in ["{\"hookSpecificOutput\":{}}", "{}"] {
                let (mut s, _) = l.accept().unwrap();
                let mut buf = [0; 2048];
                let mut got = String::new();
                while !got.ends_with("{\"a\":1}") {
                    let n = s.read(&mut buf).unwrap();
                    got.push_str(std::str::from_utf8(&buf[..n]).unwrap());
                }
                assert!(got.starts_with("POST /ash/claude-hook") && got.contains(&"t".repeat(32)));
                write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{reply}", reply.len()).unwrap();
            }
        });
        assert_eq!(forward(&dir, b"{\"a\":1}").as_deref(), Some("{\"hookSpecificOutput\":{}}"));
        assert_eq!(forward(&dir, b"{\"a\":1}"), None, "nothing to say");
        server.join().unwrap();
        assert_eq!(forward(&dir, b"{}"), None, "Ash was closed");
        let _ = std::fs::remove_dir_all(dir);
    }
}
