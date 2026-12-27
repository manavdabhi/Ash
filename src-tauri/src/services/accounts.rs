//! Signing in once for every page inside Ash. The sign-in is the real one of
//! Google or Spotify, in a window of its own that shares the pages' profile:
//! Ash never sees a password. Afterwards it asks Google which addresses are
//! signed in, to show them in Settings.

use std::sync::Arc;

use ash_core::sites::{self, Accounts};
use parking_lot::Mutex;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use super::pages;
use crate::ctx::{self, AppCtx};
use crate::events;

const LABEL: &str = "sign-in";
static ACCOUNTS: Mutex<Option<Accounts>> = Mutex::new(None);

/// Ends on YouTube, so that it's signed in as well.
const GOOGLE: &str = "https://accounts.google.com/AddSession?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26app%3Ddesktop%26next%3D%252F";
const GOOGLE_OUT: &str = "https://accounts.google.com/Logout";
const SPOTIFY: &str = "https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F";
const SPOTIFY_OUT: &str = "https://accounts.spotify.com/logout?continue=https%3A%2F%2Fopen.spotify.com%2F";
/// A plain page of Google's: the question can be asked from here.
const ASK: &str = "https://accounts.google.com/robots.txt";
const WHO: &str = r#"fetch("/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard", { method: "POST", body: " " })
  .then((r) => r.text()).then((text) => window.chrome.webview.postMessage({ ash: "who", text }), () => window.chrome.webview.postMessage({ ash: "who" }))"#;

fn file(ctx: &AppCtx) -> std::path::PathBuf {
    ctx.paths.root.join("accounts.json")
}

pub fn get(ctx: &AppCtx) -> Accounts {
    let mut a = ACCOUNTS.lock();
    let mut now = a.get_or_insert_with(|| std::fs::read(file(ctx)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()).clone();
    now.signing_in = ctx.app.get_webview_window(LABEL).is_some();
    now
}

fn change(ctx: &AppCtx, f: impl FnOnce(&mut Accounts)) {
    let mut now = get(ctx);
    f(&mut now);
    *ACCOUNTS.lock() = Some(now.clone());
    if let Err(e) = serde_json::to_vec(&now).map_err(std::io::Error::other).and_then(|b| std::fs::write(file(ctx), b)) {
        log::warn!("accounts: couldn't save: {e}");
    }
    events::emit(&ctx.app, events::ACCOUNTS, now);
}

/// Everything was signed out.
pub fn forget(ctx: &AppCtx) {
    change(ctx, |a| *a = Accounts::default());
}

pub fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.destroy();
    }
}

/// Where a sign-in window has got to.
fn arrived(app: &AppHandle, google: bool, out: bool, url: &Url) {
    let Some(ctx) = ctx::get() else { return };
    let Some(w) = app.get_webview_window(LABEL) else { return };
    let host = url.host_str().unwrap_or_default();
    if google {
        let done = out || (host == "www.youtube.com" && !url.path().starts_with("/signin"));
        if url.as_str() == ASK {
            let _ = w.hide();
            let _ = w.eval(WHO);
        } else if done {
            if let Ok(u) = ASK.parse() {
                let _ = w.navigate(u);
            }
        }
    } else if host == "open.spotify.com" {
        log::info!("accounts: spotify {}", if out { "out" } else { "in" });
        change(ctx, |a| a.spotify = !out);
        let _ = w.destroy();
        if !out {
            pages::refresh(ctx, "spotify.com");
        }
    }
}

fn who(text: Option<&str>) {
    let Some(ctx) = ctx::get() else { return };
    if let Some(t) = text {
        let list = sites::emails(t);
        log::info!("accounts: {} at Google", list.len());
        change(ctx, |a| a.google = list);
    }
    close(&ctx.app);
    pages::refresh(ctx, "google.com");
    pages::refresh(ctx, "youtube.com");
}

/// Open the window to sign in (or out). `which`: "google" or "spotify".
pub fn open(ctx: &Arc<AppCtx>, which: &str, out: bool) -> Result<(), String> {
    let google = match which {
        "google" => true,
        "spotify" => false,
        _ => return Err("Ash doesn't know this account".into()),
    };
    let app = &ctx.app;
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    let start = match (google, out) {
        (true, false) => GOOGLE,
        (true, true) => GOOGLE_OUT,
        (false, false) => SPOTIFY,
        (false, true) => SPOTIFY_OUT,
    };
    let app2 = app.clone();
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(start.parse().map_err(|_| "bad address")?))
        .title(if google { "Google account · Ash" } else { "Spotify account · Ash" })
        .inner_size(520.0, 720.0)
        .min_inner_size(400.0, 500.0)
        .center()
        .focused(true)
        // Signing out needs nobody to look.
        .visible(!out)
        .background_color(tauri::window::Color(10, 10, 15, 255))
        .data_directory(pages::profile(app)?)
        .additional_browser_args(pages::BROWSER_ARGS)
        .on_navigation(sites::may_load)
        .on_page_load(move |_, p| {
            if matches!(p.event(), PageLoadEvent::Finished) {
                arrived(&app2, google, out, p.url());
            }
        })
        .build()
        .map_err(|e| format!("Couldn't open the sign-in window: {e}"))?;
    let _ = w.with_webview(|v| {
        crate::win::webview::hook(
            &v,
            crate::win::webview::Hooks {
                dark: true,
                force_dark: false,
                blocks: |_, _, _| false,
                says: Box::new(|m, from| {
                    if m["ash"] == "who" && from == ASK {
                        let text = m["text"].as_str().map(String::from);
                        ctx::spawn("accounts", move || who(text.as_deref()));
                    }
                }),
                back: Box::new(|_| {}),
            },
        )
    });
    let app3 = app.clone();
    w.on_window_event(move |e| {
        if let (WindowEvent::Destroyed, Some(ctx)) = (e, ctx::get()) {
            let mut now = get(ctx);
            now.signing_in = false;
            events::emit(&app3, events::ACCOUNTS, now);
        }
    });
    let mut now = get(ctx);
    now.signing_in = true;
    events::emit(app, events::ACCOUNTS, now);
    Ok(())
}
